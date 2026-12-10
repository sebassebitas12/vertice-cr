# Especificación Funcional Completa — Módulo de Cotizaciones (`03 ↔ 11 ↔ 08 ↔ 05B`)

**Proyecto:** Vértice CR  
**Propósito:** Contrato funcional exacto botón por botón, reglas de IA, fórmula contable al colón, estados y ajustes de esquema (`002`) para implementar Cotizaciones sin ambigüedades ni bugs.

---

## 1. Flujo completo de estados (De cliente a pago)

- `03 /cotizar` → crea `quote_requests` con `status = 'RECIBIDA'` (aparece en Pantalla 11 pestaña **Pendientes**).
- Operador abre/edita o guarda borrador → `quote_requests.status = 'EN_REVISION'` y `quotes.status = 'BORRADOR'`.
- Operador pulsa **`Enviar presupuesto`** → `quotes.status = 'ENVIADA'`, `approved_by = operador.id`, `quote_requests.status = 'COTIZADA'` (pasa a pestaña **Cotizadas**, notifica al cliente vía `WF-01` con enlace al detalle de la cotización en Mis pedidos).
- Cliente pulsa **`Aceptar y pagar`** en Pantalla 08 → `/checkout?quote=COT-...` → al completar pago, `orders.quote_id = quote.id`, `quotes.status = 'ACEPTADA'`, `quote_requests.status = 'APROBADA'` (pasa a **Aceptadas** y libera 1 cupo del límite de 3 solicitudes activas).
- Si pasa `valid_until` sin pago → `quotes.status = 'VENCIDA'` (deshabilita el pago. Si la pieza sigue siendo necesaria, se registra una nueva solicitud).
- Si el operador pulsa **`Rechazar`** → `quote_requests.status = 'RECHAZADA'` + `rejection_reason` (notifica al cliente y libera 1 cupo).
- Cada solicitud permite publicar un solo presupuesto. Reenviar el mismo presupuesto conserva monto, versión y vigencia.

### Regla de pestañas en Pantalla 11
- **Pendientes:** solo `RECIBIDA` y `EN_REVISION`.
- **Cotizadas:** solo `COTIZADA` (`quotes` en `ENVIADA` o `VENCIDA`).
- **Aceptadas:** solo `APROBADA`.
- **Todas:** incluye las anteriores + `RECHAZADA` y `CANCELADA`.

---

## 2. Contrato exacto del botón `Estimar con IA`

### Qué lee como entrada
1. Fotos adjuntas (`1–4`, URL firmada privada) y/o hasta `3` archivos 3D (`.STL` o `.3MF`, hasta `25 MB` cada uno, URL firmada privada). El backend valida cada archivo y extrae sus dimensiones `mm` y volumen `cm³` sin requerir slicer en la nube. En `/cotizar`, el cliente puede seleccionar cuál de los modelos adjuntos quiere ver en el visor; se renderiza un modelo a la vez.
2. Descripción, medidas y pregunta/respuesta de la guía en `/cotizar`.
3. Tarifas activas por polímero (`₡/g`) y stock actual en `supplies`.

### Qué SÍ rellena automáticamente
1. **Polímero** (`PLA+`, `PETG`, `ASA` o `TPU`).
2. **Filamento (bobina):** primera bobina activa con `stock_qty > 0` de ese polímero.
3. **`Peso / ud.` (`g`)**, **`Horas máquina` (`h`)**, **`Merma / fallo` (`%`)** y **`CAD y post` (`₡`, fijo por lote)**.
4. **Borrador de `Nota para el cliente`** y texto explicativo en la tarjeta `Sugerencia del asistente IA`.

### Qué NO rellena ni toca NUNCA
- `Cantidad` (lote), `Margen (%)`, `Vigencia (días)`, `Tarifa máquina (₡/h)` ni `Tasa Hacienda CR`.
- Jamás guarda definitivo, aprueba ni envía precios al cliente sin confirmación humana (ADR-0002).

### Protección contra sobreescritura y fallo
- Si la solicitud está `RECIBIDA` (vacía), aplica directo como borrador local (`Aplicada`).
- Si el operador ya editó campos manualmente, muestra barra de confirmación (`[Aplicar valores]` / `[Descartar]`) sin borrar trabajo humano.
- Si la IA falla o excede 10 s, muestra aviso no bloqueante y permite cotizar 100 % manual.

### Obligaciones del operador humano
1. Revisar fotos / `.STL` y verificar viabilidad FDM (`25×25×25 cm`).
2. Ajustar gramos/horas reales del slicer si aplica, confirmar bobina, margen y nota.
3. Guardar borrador, rechazar con motivo claro o aprobar y enviar cotización.

---

## 3. Reglas de todos los controles en Pantalla 11
- **`«`:** contrae/expande el sidebar (`224 px` ↔ `68 px`).
- **Buscador cola:** filtra por código, cliente o pieza (`/` enfoca; `J`/`K` navega).
- **`+ Nueva manual`:** modal compacto para solicitudes recibidas por taller/WhatsApp (opcional según alcance MVP).
- **Ampliar foto:** visor modal con URL firmada temporal + descarga de `.STL`/`.3MF`.
- **Polímeros + Filamento:** cambiar polímero re-filtra el dropdown a bobinas reales de ese polímero en `supplies`; nunca descuenta stock al cotizar (solo al pasar pedido a producción).
- **Stepper `Cantidad` (`1–99`):** multiplica material y máquina; `CAD y post` siempre es fijo por lote.
- **6 campos numéricos:** validación estricta (`peso > 0`, `horas > 0`, `vigencia 1–30 d`), recálculo inmediato en vivo.
- **`Actualizar tasa`:** consulta `api.hacienda.go.cr` con lista blanca anti-SSRF; en fallo usa última tasa guardada (`is_fallback = true`).
- **`Guardar borrador`:** persiste borrador sin notificar al cliente.
- **`Enviar presupuesto`:** congela versión como inmutable, registra `approved_by`, cambia a `COTIZADA` y dispara `WF-01`.
- Una vez publicado, desaparece el editor. El comprobante, la preparación y la entrega se gestionan desde la cotización. Pedidos y pagos contiene solo compras directas.

---

## 4. Fórmula exacta (Frontend = Backend al colón)

```text
material_ud       = peso_g * (1 + merma_pct / 100) * precio_polimero_g
maquina_ud        = horas_maquina * tarifa_maquina_hora
variable_lote     = round((material_ud + maquina_ud) * cantidad)
costo_real        = variable_lote + cad_fijo_lote
subtotal_objetivo = costo_real * (1 + margen_pct / 100)
total_bruto       = subtotal_objetivo * 1.13
total_cliente     = ceil_a_100(total_bruto)
base_imponible    = round(total_cliente / 1.13)
iva_13            = total_cliente - base_imponible
ganancia_neta     = base_imponible - costo_real
ref_usd           = round2(total_cliente / tasa_venta_hacienda)
```

---

## 5. Migración `002` detectada para `backend/db/schema.sql`
1. `quote_requests`: agregar `quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 99)` y `rejection_reason TEXT`.
2. `quotes`: agregar `supply_id UUID REFERENCES public.supplies(id) ON DELETE SET NULL`, `quantity INTEGER NOT NULL DEFAULT 1`, `tax_iva_crc NUMERIC(12,2) NOT NULL DEFAULT 0`, `net_profit_crc NUMERIC(12,2) NOT NULL DEFAULT 0`, `calc_params JSONB NOT NULL DEFAULT '{}'::jsonb`, y `client_note TEXT NOT NULL DEFAULT ''`.
