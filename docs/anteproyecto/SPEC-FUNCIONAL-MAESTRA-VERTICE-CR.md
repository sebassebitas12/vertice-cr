# Especificación Funcional y Técnica Maestra — Vértice CR (Contrato Pre-Código)

**Proyecto:** Vértice CR — Plataforma Web de Impresión 3D e Insumos (Desamparados, San José, Costa Rica)  
**Archivo oficial en repositorio:** `docs/anteproyecto/SPEC-FUNCIONAL-MAESTRA-VERTICE-CR.md`  
**Estado de cobertura:** `18 / 18` pantallas (`01` a `18`, Familias 1, 2, 3, 4 y 5) especificadas botón por botón y sincronizadas con los 18 mockups canónicos.

---

## 0. Contratos Globales Obligatorios (Aplica a las 18 Pantallas)

### 0.1 Navbar Pública (`01`–`09`), Preferencias Globales y `FOOTER-02`
| Control | Acción exacta | Reglas y validaciones |
| :--- | :--- | :--- |
| Logo `Vértice` / `Inicio` / `Tienda` / `Cotizar pieza` | Navegan a `/`, `/tienda`, `/cotizar` | Estado activo con `#ff6a1f` mate. |
| `Carrito N` | Abre **Drawer lateral `05A`** sobre la vista actual | Badge `N` = suma real de cantidades (`localStorage` + sincronización en BD si hay sesión). |
| `[SF · Mi cuenta ⌄]` | Abre popover oscuro personalizado (`CustomPopover`) | Anónimo: `Iniciar sesión / Crear cuenta` (`/acceso`) + `Preferencias`. Autenticado: `Mis pedidos y cotizaciones` (`/cuenta/pedidos`), `Mi perfil y seguridad` (`/cuenta/perfil`), `Panel de taller` (solo roles internos), `Preferencias`, `Cerrar sesión` (`POST /api/auth/logout`, revoca `refresh_tokens`). |
| `Preferencias` (6 controles WCAG) | Aplican en vivo y persisten en `localStorage` | 1. Tema (`Oscuro` / `Claro` / `Sistema`). 2. `Alto contraste`. 3. Idioma (`ES` / `EN`). 4. Tamaño de texto (`85 % – 200 %`). 5. `Menos movimiento` (detiene 3D y carrusel). 6. `Lectura por voz` (`es-CR` / `en-US`). |
| `FOOTER-02` | `Tienda`, `Ayuda y taller`, `Legal` | Rutas reales a `/tienda`, `/cotizar`, `/privacidad`, `/terminos`, `/garantias`. Cero enlaces muertos. |

### 0.2 Sidebar Interno (`10`–`18`) y Matriz RBAC (Frontend + Middleware Backend `requireRole`)
| Ítem | Ruta | `taller` | `admin` | `auditor` | Badge vivo |
| :--- | :--- | :---: | :---: | :---: | :--- |
| `«` Contraer menú | Estado UI (`224px ↔ 68px`) | Sí | Sí | Sí | — |
| `Inicio` | `/panel` | Sí | Sí | No | — |
| `Pedidos y pagos` | `/panel/pedidos` | Sí | Sí | No | Naranja: SINPE pendientes |
| `Cotizaciones` | `/panel/cotizaciones` | Sí | Sí | No | Gris: `RECIBIDA` + `EN_REVISION` |
| `Catálogo e inventario` | `/panel/catalogo` | Sí | Sí | No | — |
| `Proveedores y facturas` | `/panel/proveedores` | Sí | Sí | No | — |
| `Costos y reportes` | `/panel/reportes` | **No (403)** | Sí | No | — |
| `Campañas` | `/panel/campanas` | **No (403)** | Sí | No | — |
| `Agentes IA` | `/panel/agentes` | **No (403)** | Sí (total) | Solo lectura | — |
| `Auditoría` | `/panel/auditoria` | **No (403)** | Solo lectura | Solo lectura | — |
| `Configuración` | `/panel/configuracion` | **No (403)** | Sí | No | — |
| `← Ver tienda pública` | `/` | Sí | Sí | Sí | — |

### 0.3 Estándar `CustomSelect` y Reglas de IA (Alineado a las 19 diapositivas de Barry Vega)
- **Listas desplegables personalizadas (`CustomSelect`):** cero `<select>` blancos nativos; estilo oscuro `#161820`, punto `#ff6a1f`, chevron SVG alineado, navegación `↑/↓/Enter/Esc`, y **listas cerradas de motivos** en todo rechazo/ajuste (validadas con Zod + `CHECK` en Postgres).
- **Arquitectura IA verificable (Diapositivas 3, 6, 7, 8, 10, 13, 14, 15, 17, 18):**
  - **5 Workflows con LLM (JSON + Zod):** `AG-01` (`/cotizar`), `AG-03` (`/panel/cotizaciones`), `AG-04` (`/panel/proveedores`), `AG-06` (`/panel/reportes`), `AG-07` (`/panel/campanas`).
  - **3 Agentes Integrados con Tools + RAG `pgvector`:** `AG-02` (Asesor `/tienda`), `AG-05` (Asistente de inventario/operación), `AG-08` (Asistente de auditoría solo lectura).
  - **Límites y evaluación:** máx. 5 tools por agente con errores corregibles, `max_steps = 4`, timeout `10 s`, presupuesto mensual en USD, `moderationGuard` 4 capas, `tokens_in / tokens_out / cost_usd / latency_ms` en `ai_agent_logs` y suite de `25` casos de evaluación.

---

## 1. Familia 1 — Tienda Pública (`01`, `02`, `04`, `05A`, `05B`)

### Pantalla 01 · Portada (`/`)
- **`Cotizar una pieza` / `Cotizar mi pieza con foto`:** abre `/cotizar`.
- **`Explorar tienda completa` / `Abrir tienda unificada`:** abre `/tienda`.
- **Carrusel 3D Hero (`01 Pieza 3D` / `02 Filamento` / `03 Insumo PEI`):** rota cada `5.5 s`, pausa en hover, cambio manual al clic y pausa automática con `Menos movimiento`. `Ver ficha →` navega a `/tienda/:slug`.
- **Tarjetas `Piezas de línea`:** `GET /api/products?featured=true&limit=3`, muestran solo `₡` (sin monto `$ USD` secundario en portada).
- **Chips de polímero (`ASA`, `PETG`, `PLA+`, `ABS`, `TPU`):** filtran **en sitio** la grilla inferior de insumos sin recargar la página (`GET /api/supplies?polymer=...&inStock=true&limit=4`).
- **`Ver los 45 insumos en Tienda →`:** navega a `/tienda?tab=insumos`.

### Pantalla 02 · Tienda Unificada (`/tienda`)
- **Pestañas `Todo` / `Piezas 3D` / `Filamentos e insumos`:** sincronizan URL (`?tab=all|3d|supplies`) y consultan `GET /api/catalog`.
- **Buscador:** filtra nombre, categoría, polímero y SKU (`debounce 300 ms`).
- **`Preguntar al asesor`:** abre **Asesor Vértice (`AG-02`)** con modo **2 clics guiado** + **pregunta libre** (`POST /api/ai/advisor`, `moderationGuard`, tools reales `buscar_productos` / `consultar_stock` / `comparar_polimeros` / `buscar_politicas_rag`, rate limit `20 req/15 min`).
- **Dropdown oscuro `Ordenar` (`CustomSelect`, 5 opciones cerradas):** `Más populares`, `Menor precio`, `Mayor precio`, `Mejor calificados`, `Más recientes`.
- **Filtros laterales:** `Uso o resistencia`, `Categoría`, `Polímero`, `Color`, rango `₡ min–max`, switch `Solo entrega inmediata`, `Diámetro y acabado` y `Limpiar todo`.
- **Tarjetas:** hover desktop cambia a 2.ª foto de galería; clic abre `/tienda/:slug`.

### Pantalla 04 · Producto Completo (`/tienda/:slug`)
- **Breadcrumbs y galería:** `Ampliar` abre lightbox con teclado `←/→/Esc`; `Compartir` copia URL o abre Web Share + toast.
- **`★ 4.7 · 24 reseñas · 7 preguntas`:** activa directo la pestaña `Reseñas verificadas` en sitio (sin salto brusco).
- **Selector `Material` (`PLA+`, `PETG`, `ASA UV`):** recalcula precio y ficha técnica al instante desde `products_3d.variants`.
- **Selector `Color`:** deshabilita colores sin bobina en `supplies` (`Agotado hoy`).
- **Stepper cantidad (`1–20` piezas / `1..stock_qty` insumos) + `Agregar al carrito · ₡X`:** agrega variante y abre Drawer `05A`.
- **`Pedir a medida →`:** abre `/cotizar?baseProductId=:id`.
- **3 Pestañas en sitio:** `Detalles y ficha técnica`, `Reseñas verificadas` (solo clientes con orden `ENTREGADO` pueden opinar) y `Preguntas y respuestas` (entrada moderada con `moderationGuard`).

### Pantalla 05A (Carrito Drawer) y 05B (Checkout `/checkout`)
- **`05A`:** separa `Piezas bajo pedido` vs `Filamentos en stock`; `Cambiar` abre mini-selector inline de color/material; stepper valida stock real; `Eliminar` ofrece toast **`Deshacer` (5 s)**; `Te puede servir` (`+ Agregar`) añade sin cerrar drawer; `Continuar al pago →` redirige a `/acceso?next=/checkout` si no hay sesión.
- **`05B` Modo Cotización (`/checkout?quote=COT-...`):** valida en backend `status = 'ENVIADA'`, fecha vigente y dueño de la solicitud.
- **Entrega (solo 2 métodos):** `Retiro en taller Desamparados (₡0)` o `Correos de Costa Rica` (**3 `CustomSelect` en cascada: Provincia → Cantón → Distrito** + señas mín. 10 chars + teléfono 8 dígitos).
- **Pago `SINPE Móvil`:** muestra número oficial desde `workshop_settings`, pide comprobante (`JPG/PNG/WEBP/PDF ≤ 5 MB`) + N.° opcional; crea orden `PENDIENTE_PAGO` + pago `PENDIENTE` con `Idempotency-Key` + `WF-01`.
- **Pago `PayPal Sandbox`:** calcula USD con tasa oficial `exchange_rates`; captura validada en backend → orden `PAGADO`, pago `CAPTURADO`, descuenta stock de insumos al instante + `WF-01`.

---

## 2. Familia 2 — Cotizaciones (`03` y `11`)

- **Pantalla 03 (`/cotizar`):** carga de `1–4` fotos privadas (`≤ 5 MB`, magic bytes) **y/o hasta 3 archivos `.STL` / `.3MF` (`≤ 25 MB` cada uno)**: valida la estructura binaria real de cada modelo, extrae sus medidas (`cm`) y volumen (`cm³`) para ayudar a `AG-03`, y permite a tu socio descargar todos los archivos con URL firmada en `11 /panel/cotizaciones` para revisarlos en su slicer local (sin cotización automática a ciegas ni slicer en la nube). El cliente puede seleccionar el modelo que quiere previsualizar; el visor muestra uno a la vez. Incluye `Cantidad (1–99)`, polímero opcional, 1 pregunta guiada por `AG-01` (con `moderationGuard`), límite de **3 solicitudes activas**, código `COT-2026-XXXX` y enlace a `/cuenta/pedidos?tab=cotizaciones`.
- **Pantalla 11 (`/panel/cotizaciones`):** ver contrato detallado y fórmula contable exacta en [SPEC-FUNCIONAL-COTIZACIONES.md](file:///C:/Documentos/vertice-cr-base/VerticeCR-Definitivo/docs/anteproyecto/SPEC-FUNCIONAL-COTIZACIONES.md).
  - **Motivos cerrados al pulsar `Rechazar` (`CustomSelect`, 5 opciones):** `Supera volumen 25×25×25 cm`, `Fotos insuficientes o sin medidas`, `Pieza no viable en FDM`, `Requiere CAD complejo fuera de alcance`, `Uso de riesgo estructural/médico/alimentario`.

---

## 3. Pantallas `10`, `12` y `14` — Contrato Exacto Botón por Botón

### Pantalla 10 · Inicio Operativo + Pedidos y Pagos (`/panel` y `/panel/pedidos`)
| Control | Acción exacta | Transacción / API / Validación |
| :--- | :--- | :--- |
| Selector `Hoy \| 7 días \| 30 días` | Recalcula los 4 KPIs y deltas | `GET /api/admin/dashboard/summary?range=1d\|7d\|30d` |
| Botón `Ir a pedidos y pagos (N)` | Abre `/panel/pedidos?status=PENDIENTE_PAGO` | Vista completa con filtros y buscador. |
| **4 Tarjetas KPI clicables** | `Ventas` → `/panel/reportes` (`admin`) o `/panel/pedidos?status=PAGADO` (`taller`); `SINPE por validar` → activa pestaña `SINPE por validar`; `Cotizaciones` → `/panel/cotizaciones?tab=pending`; `Stock bajo` → `/panel/catalogo?stock=low` | Todos los números vienen de consultas SQL reales (cero datos estáticos). |
| Pestañas `SINPE por validar \| En producción \| Listos` | Cambian la lista de órdenes en sitio | `GET /api/admin/orders?stage=...` |
| `Revisar comprobante` / `Ver foto` | Abre Drawer SINPE con zoom de imagen (URL firmada 15 min), monto esperado y referencia bancaria | `GET /api/admin/orders/:id` |
| `Confirmar pago → En producción` | Aprueba pago SINPE en una sola transacción atómica | `POST /api/admin/payments/:id/verify`: marca `payments.status = 'VERIFICADO'`, `orders.status = 'EN_PRODUCCION'`, descuenta insumos en `inventory_movements`, guarda `audit_logs`, dispara `WF-01` (y `WF-02` si cae bajo mínimo). |
| `Rechazar pago` | Abre **`CustomSelect` cerrado (5 motivos)** + `Confirmar rechazo` | Motivos: `Comprobante ilegible`, `Monto no coincide`, `Comprobante duplicado`, `No reflejado en SINPE`, `Cuenta destino incorrecta`. `POST /api/admin/payments/:id/reject` → notifica al cliente para re-subir comprobante. |
| Chips `Estado de producción` (`3 / 4 / 2 / 1`) | Filtran la cola a ese sub-estado | Suman exacto los `10` pedidos activos. |
| Avance de orden (`Imprimiendo → Listo → Enviado → Entregado`) | Botón de siguiente etapa en drawer de pedido | `PATCH /api/admin/orders/:id/status`. Si es `CORREOS_CR`, exige `tracking_code` (N.° guía ≥ 6 chars) antes de pasar a `ENVIADO`. |
| `Alertas de filamento` (`Ver inventario →` / clic en fila) | Abre `/panel/catalogo?stock=low` o directo el modal de ajuste de esa bobina | Ordenado por criticidad real. |
| `Entregas de hoy` (`Ver pestaña Listos →` / clic en fila) | Activa pestaña `Listos` (o filtra `Listos` por Retiro vs Correos CR) | Cero enlaces muertos. |

### Pantalla 12 · Catálogo e Inventario (`/panel/catalogo`)
| Control | Acción exacta | Transacción / API / Validación |
| :--- | :--- | :--- |
| Pestañas `Filamentos e insumos \| Piezas 3D \| Kardex` | Cambian la vista en sitio (`?tab=supplies\|products\|kardex`) | Columnas dedicadas por pestaña. |
| `+ Nuevo producto` | Abre modal para crear Insumo o Pieza 3D según pestaña activa | `POST /api/admin/supplies` (con `cost_crc`, `price_crc`, `min_stock`, foto) o `POST /api/admin/products` (con `sku`, `unit_cost_crc`, variantes, galería). |
| **3 Tarjetas KPI clicables** | `Stock disponible` → muestra `Todos`; `Por agotarse` → activa `Bajo mínimo y críticos`; `Dinero invertido` → ordena por `stock_qty * cost_crc DESC` | Valor total calculado con `cost_crc` real de compra. |
| Barra `FILTRAR:` (buscador + chips + `Estado de stock`) | Filtran tabla en vivo | **`CustomSelect` `Estado de stock` (4 opciones cerradas):** `Todos (2 alertas)`, `Bajo mínimo y críticos`, `Solo críticos (≤ 1 ud.)`, `Óptimos`. |
| **`Ajustar stock`** (desktop) y **`− / +`** (móvil) | Abren modal de movimiento controlado con **`CustomSelect` cerrado de 6 motivos** | Motivos cerrados (`reason_code`):<br>1. `Reposición de proveedor` (`+`, factura opcional)<br>2. `Consumo en producción (Pedido)` (`−`, pedido opcional)<br>3. `Merma o bobina dañada` (`−`)<br>4. `Devolución de cliente` (`+`)<br>5. `Conteo físico de bodega` (`+/-`)<br>6. `Uso interno / calibración` (`−`)<br>Valida `nuevo_saldo >= 0`; `POST /api/admin/inventory/movements` actualiza `supplies.stock_qty` + inserta fila inmutable en `inventory_movements` + `audit_logs` + `WF-02` si cae `<= min_stock`. |
| `Editar` | Abre drawer para editar nombre, SKU, precios, `min_stock`, foto | **Bloqueado editar `stock_qty` aquí** para proteger la integridad del Kardex. |
| Switch `Publicar / Ocultar` (pestaña `Piezas 3D`) | Publica u oculta al instante en `/tienda` | `PATCH /api/admin/products/:id/publish` + actualiza índice RAG. |
| Pestaña `Kardex` | Historial solo lectura (cero borrar/editar) | Filtros por producto, tipo (`Entrada/Salida/Ajuste`), fechas y exportación CSV. |

### Pantalla 14 · Costos y Reportes (`/panel/reportes` — Solo `admin`)
| Control | Acción exacta | Fórmula / API / Regla |
| :--- | :--- | :--- |
| Selector `7 días \| 30 días \| Trimestre \| Año` | Recalcula todos los KPIs, gráfica y tarjetas | `GET /api/admin/reports/financial?range=...&category=...` |
| Dropdown oscuro `Categoría` (`CustomSelect`) | Filtra todo el reporte por línea | **4 opciones cerradas:** `Todas`, `Piezas 3D catálogo`, `Cotizaciones a medida`, `Filamentos e insumos`. |
| Dropdown oscuro `Exportar` (`CustomSelect`) | Descarga reporte generado en servidor y registra auditoría | **3 opciones cerradas:** `Resumen mensual de ventas y costos (CSV)`, `Reporte IVA 13 % para Hacienda CR (CSV)`, `Rentabilidad por polímero y producto (PDF)`. |
| Switch `Resumen cada lunes a mi correo` | Guarda preferencia de reporte automático semanal | `PATCH /api/admin/settings/weekly-report`; disparado lunes 07:00 CR vía `WF-01`. |
| Botón `Regenerar diagnóstico` | Corre `AG-06` (`temperature = 0.2`, JSON validado) con agregados reales | `POST /api/admin/reports/ai-brief` (límite `5 req/hora`), registra `tokens/cost_usd/latency_ms`. |
| Acción rápida `Revisar y aplicar →` | Abre mini-confirmador en el mismo lugar (sin tener que ir a buscar la tarifa en Configuración) | Muestra `ASA: ₡24/g → ₡26/g` + `[Cancelar]` / **`[Confirmar cambio]`**. Al confirmar ejecuta `PATCH /api/admin/settings/polymer-rates`, guarda en `audit_logs` quién lo aprobó y deja intactas las cotizaciones ya enviadas (Humano en el bucle de 1 clic). |
| Gráfica híbrida y `Rentabilidad por categoría` | Hover muestra detalle semanal; clic en categoría filtra el reporte | Matemática exacta: `Base = round(Bruto / 1.13)`, `IVA = Bruto - Base`, `Ganancia = Base - Costos`. |
| `Cobros por pasarela` e `Histórico Hacienda CR` | Clic en `SINPE`/`PayPal` abre pedidos filtrados; histórico muestra tasa `Oficial` vs `Respaldo` | Consulta `exchange_rates` con anti-SSRF hacia `api.hacienda.go.cr`. |

---

### Pantalla 15 · Campañas Meta Ads y Pauta hacia el Sitio Web (`/panel/campanas` — Solo `admin`)
*(Estándar **Meta Ads Website Conversion + UTM Attribution + Shopify Sidekick AI**).*

| Control | Acción exacta | API / Atribución / Retorno |
| :--- | :--- | :--- |
| Pestañas `Activas N \| Cupones globales N \| Finalizadas N` | Filtran campañas de sitio completo, `/cotizar`, `/tienda` o cupones | `GET /api/admin/campaigns` |
| `Cupón de tienda` / `+ Nueva campaña web` | Elige destino (`Toda la web verticecr.app`, `/tienda`, `/cotizar` o producto), registra presupuesto invertido en Meta Ads (`₡`) y genera URL con rastreo UTM | No exige API compleja de Meta: al entrar desde el anuncio con `?utm_campaign=...`, la sesión del visitante guarda la atribución y suma cualquier compra en `orders.campaign_id`. |
| 4 KPIs (`Invertido en Meta Ads`, `Gente que entró a la web`, `Compras en el e-commerce`, `Ventas generadas / Retorno X×`) | Comparan cuánto invertiste en pauta (`₡45 000`) contra cuánto vendió toda la tienda gracias a esos anuncios (`₡348 900`, `7.8×`) | Calcula `costo_por_visita` y `retorno = ventas_crc / pauta_crc`. |
| Panel derecho **`Ficha lista para pegar en Meta Ads Manager`** | Entrega los **4 campos exactos que pide Meta Ads**: `1. URL con rastreo UTM`, `2. Texto principal`, `3. Título corto en negrita` y `4. Descripción + Botón (Comprar)` | Asistente **`Lucas`** (`AG-07`) redacta sobre toda la tienda o el destino elegido; botones `Copiar`, `Pedir otra versión a la IA` y `Copiar todo el kit`. |

---

### Pantalla 16 · Agentes IA y Seguridad Activa (`/panel/agentes` — `admin` control · `auditor` lectura)
*(Combina la operación de los 8 asistentes en vivo + **`Dante · Agente de Seguridad y Alertas`** con aviso inmediato al correo admin vía `WF-03`).*
- **Regla de Oro de Desarrollo (Spec sobre Imagen):** las imágenes de mockups son referencia visual y traen datos de ejemplo; los textos finales de interfaz, etiquetas limpias (**cero rutas técnicas con `/` dentro de botones o listas desplegables**) y lógica real salen siempre de este Spec escrito.
- **Equipo de 8 asistentes:** `Dante · Agente de Seguridad y Alertas` (`AG-08`), `Mateo · Asesor de Tienda` (`AG-02`), `Sofía · Guía de Solicitudes` (`AG-01`), `Tomás · Calculador de Cotizaciones` (`AG-03`), `Elena · Lectora de Facturas` (`AG-04`), `Bruno · Analista de Bodega` (`AG-05`), `Valeria · Analista de Márgenes` (`AG-06`) y `Lucas · Redactor de Campañas` (`AG-07`).

| Control | Acción exacta | Gobernanza / API |
| :--- | :--- | :--- |
| Pestañas `Mi equipo IA 8 \| Actividad en vivo N \| Alertas de ataque N` | Plantilla de asistentes, stream multi-cliente en vivo y eventos de seguridad recientes | `GET /api/admin/ai/overview` |
| `Sincronizar catálogo` / **`Pausar toda la IA`** | Actualiza catálogo conectado (`pgvector`) o pausa asistentes comerciales (**el escudo de seguridad de Dante nunca se apaga**) | `POST /api/admin/ai/pause-all` + `audit_logs` |
| Switch **`Avisos de ataque al correo (Dante)`** | Activa alertas inmediatas al correo del admin vía `WF-03` ante: fuerza bruta en login, bots/rate-limit, archivos `.STL`/`.3MF` o fotos falsas e inyecciones de prompt | `PATCH /api/admin/settings/security-alerts` (siempre activo incluso si el presupuesto mensual de `$15` llega al tope). |
| Columna derecha **`Actividad en vivo y escudo activo`** | Muestra bloqueos de **`Dante`** (`✓ Alerta enviada a tu correo admin`) + atención simultánea multi-cliente de **`Mateo`** + borradores de **`Tomás`** y **`Valeria`** | Sesiones concurrentes aisladas (`session_id`) + historial completo archivado en `18 Auditoría`. |

---

### Pantalla 13 · Proveedores y Facturas (`/panel/proveedores` — `taller` y `admin`)
*(Estándar **Factura Electrónica Hacienda CR v4.4** + flujo de revisión en 3 preguntas simples estilo **Alegra CR / Ramp** para usuarios no contadores).*

| Control | Acción exacta | Transacción / API / Regla |
| :--- | :--- | :--- |
| Pestañas `Por revisar N \| Ya ingresadas N \| Proveedores N` | Filtran facturas en `BORRADOR`, facturas ya `CONTABILIZADAS` o el directorio de proveedores CR | `GET /api/admin/supplier-invoices?status=...` |
| `+ Subir factura (XML / PDF / foto)` (`+ Subir XML, PDF o foto` móvil) | Sube **`.XML` de Hacienda CR v4.4** (lectura 100 % exacta), **PDF multipágina de orden e-commerce** (ej. proveedores ticos que facturan en **USD `$`** o **CRC `₡`** con SKU del proveedor) o foto (`≤ 10 MB`) a bucket privado y ejecuta **`Elena`** (`AG-04`) | `POST /api/admin/supplier-invoices/extract` (prioriza parser XML; usa Visión/PDF multipágina para comprobantes web/foto; detecta moneda `USD`/`CRC` y convierte USD → CRC con `exchange_rates` de Hacienda CR; prorratea **descuentos globales** antes del IVA 13 %; valida cédula jurídica en API Hacienda CR). |
| Vista dividida (Hoja blanca Factura Electrónica v4.4 a la izquierda + 3 pasos a la derecha) | Permite comprobar a golpe de vista: **1. Proveedor y cédula** · **2. Qué productos entran a bodega** · **3. Totales (Subtotal − Descuento + IVA 13 % = Total)** | Muestra el documento original a la izquierda y el borrador de ingreso a inventario/gasto a la derecha. |
| Selector oscuro `Vincular` (en cada línea) | Permite 3 destinos claros:<br>1. Vincular a un `supply_id` existente en `supplies` (guarda el `SKU` del proveedor como alias)<br>2. **`+ Crear nuevo insumo en bodega`**<br>3. **`Solo gasto de taller (sin sumar stock)`** (para consumibles mezclados como guantes, marcadores acrílicos o herramientas que sí son gasto pero no entran al inventario de filamentos) | Evita duplicados en bodega y evita ensuciar el stock de filamentos con consumibles operativos. |
| `Descartar` / `Guardar para después` / **`Confirmar y sumar al inventario →`** | `Confirmar` ejecuta transacción atómica: marca `supplier_invoices.status = 'CONTABILIZADA'`, suma `qty` en `supplies`, actualiza `cost_crc` promedio, inserta en `inventory_movements` (`SUPPLIER_RESTOCK`), guarda en `audit_logs` y habilita la alerta de costo para `Valeria` en `14 Reportes` | **Cero suma automática de stock sin clic humano.** |

---

### Pantalla 17 · Configuración del Taller, SINPE y Roles (`/panel/configuracion` — Solo `admin`)
*(Nota de limpieza UX: como `Tarifas 3D`, `SINPE y Envíos` y `Equipo y Roles` ya son visibles juntos en esta vista, en producción solo se dejan **2 pestañas reales**: **`General del taller`** y **`Correos automáticos`**, eliminando pestañas redundantes).*
| Control | Acción exacta | API / Regla |
| :--- | :--- | :--- |
| Pestañas `Tarifas 3D \| SINPE y Envíos \| Equipo y Roles \| Notificaciones` | Cambian la vista en sitio sin recargar | `GET /api/admin/settings` |
| Tarifas 3D (`₡/h` máquina, margen `%`, merma `%`, vigencia días, pedido mínimo y `₡/g` por material) | Alimentan los cálculos de `11 Cotizaciones` y las alertas de `14 Reportes` | Al pulsar **`Guardar cambios`**, muestra resumen «Antes vs Después», actualiza `workshop_settings` (`PATCH /api/admin/settings`), deja intactas cotizaciones ya enviadas y guarda evento en `audit_logs`. |
| SINPE y Envíos CR (`8845-2190`, titular, horario Desamparados, tarifas Correos CR GAM / fuera GAM) | Reflejan de inmediato en el Checkout (`05B`) | Validación de teléfono CR (`8 dígitos`) y tarifas `>= 0`. |
| Equipo y Roles (`+ Invitar usuario` con `CustomSelect` cerrado: `Operador Taller`, `Administrador`, `Auditor`) | Crea invitación con expiración `48 h` y asigna `user_roles` | `POST /api/admin/team/invite` · Protege contra auto-degradarse si es el único `admin` activo. |
| Notificaciones (3 switches: reporte lunes, alertas ataques Dante, stock bajo mínimo) | Sincronizan las reglas de envío `WF-01 / WF-02 / WF-03` | `PATCH /api/admin/settings/notifications` |

---

### Pantalla 18 · Auditoría Inmutable OWASP A09 (`/panel/auditoria` — `admin` y `auditor`, SIEMPRE solo lectura)
| Control | Acción exacta | API / Seguridad OWASP A09 |
| :--- | :--- | :--- |
| Pestañas `Historial total \| Seguridad y bloqueos \| Correos y webhooks` | Filtran `audit_logs`, eventos `BLOCKED` de `ai_agent_logs` o entregas de `n8n_webhook_logs` | **Inmutable en BD:** rol de app solo tiene `INSERT` y `SELECT` sobre `audit_logs` (ningún rol puede editar ni borrar). |
| Buscador + 3 `CustomSelect` (`Tipo`, `Usuario`, `Período`) | Filtran eventos en backend con paginación real | `GET /api/admin/audit?type=&actorId=&range=&q=` |
| Clic en fila → Panel lateral `Detalle · #AUD-XXXX` (`Cambios` / `JSON`) | Muestra comparación visual **Antes vs Después** con IP enmascarada (`186.15.•••.42`) | Jamás almacena ni expone contraseñas, tokens JWT ni llaves API en payload. Botones `Copiar ID` y `Bajar evidencia JSON`. |
| Pestaña `Correos y webhooks` → botón **`Reenviar →`** (en filas con fallo `4xx/5xx`) | Reintenta entrega de `WF-01 / WF-02 / WF-03` usando el mismo `event_id` idempotente | `POST /api/admin/webhooks/:id/retry` (incrementa `retry_count` y registra intento). |
| `Exportar CSV` | Descarga los registros filtrados (máx. 10 000 filas) | Registra la propia exportación en `audit_logs`. |

---

### Pantalla 06 · Acceso, Registro y MFA (`/acceso`)
*(Estándar **NIST SP 800-63B-4** + **Linear / GitHub** Passkeys primero).*
| Control | Acción exacta | Seguridad / API |
| :--- | :--- | :--- |
| Pestañas `Iniciar sesión \| Crear cuenta` | Cambian formulario en sitio | Validación Zod en cliente y servidor. |
| `Continuar con Passkey (Huella / Face ID)` | Invoca WebAuthn (`navigator.credentials.get`) con autofill condicional | `POST /api/auth/passkeys/login/options` y `/verify` (phishing-resistant AAL2). |
| `Continuar con Google` | OAuth 2.0 PKCE vía Supabase Auth | Vincula correo verificado sin duplicar cuentas. |
| Correo + Contraseña (`≥ 15 chars` o `≥ 8 con MFA`) | Permite pegar desde gestores, **sin** reglas obsoletas de símbolos, verifica contra listas de claves filtradas | Protegido por `Dante` (rate limit + bloqueo progresivo ante fuerza bruta + alerta admin). |
| Paso 2 · Código TOTP 6 dígitos + `Usar código de respaldo` | Valida código de 30 s cuando el usuario tiene MFA activo | `POST /api/auth/mfa/verify` (bloquea reuso de código). |
| `¿Olvidaste tu contraseña?` | Envía enlace temporal (expira 15 min) con **respuesta neutra anti-enumeración** | Revoca todas las sesiones activas previas al completar el cambio. |

### Pantalla 07 · Centro Legal, Privacidad y Garantías (`/privacidad`, `/terminos`, `/garantias`)
| Control | Acción exacta | Cumplimiento Costa Rica |
| :--- | :--- | :--- |
| Pestañas `Privacidad (Ley 8968) \| Términos y condiciones \| Garantías y envíos (Ley 7472)` | Cambian documento y URL sincronizada (`/privacidad`, `/terminos`, `/garantias`) | Índice anclado con scroll suave. |
| Botón **`Ir a controles ARCO →`** | Lleva directo a `/cuenta/perfil#arco` | Cumple **Ley 8968 (PRODHAB)**: plazo máximo de atención **5 días hábiles**. |
| Cláusulas Garantía y Retracto | Documenta **30 días hábiles** de garantía legal obligatoria y **8 días** de retracto en insumos sellados (aclarando excepción en piezas a medida ya fabricadas) | Cumple **Ley 7472 (MEIC)** y políticas transparentes de Retiro Desamparados + Correos CR. |

### Pantalla 08 · Mis Pedidos y Cotizaciones (`/cuenta/pedidos` — Cliente autenticado)
| Control | Acción exacta | API / Regla |
| :--- | :--- | :--- |
| Pestañas `En curso N \| Historial entregados N` | Filtran pedidos/cotizaciones activos vs historial cerrado (cero pestañas redundantes) | `GET /api/me/orders` + `GET /api/me/quotes` (RLS estricto `user_id = auth.uid()`). |
| Tarjeta de pedido (`Pagado → Imprimiendo → Guía Correos CR → Entregado`) | Muestra avance en vivo, número de guía rastreable y botón **`Comprobante PDF`** | `GET /api/me/orders/:id/invoice.pdf`: genera **comprobante PDF estándar único de Vértice CR** (logo, QR, cliente, pago/auth, tabla con SKUs, Subtotal − Desc. + IVA 13 % + Total, modelado sobre estándar real costarricense). |
| Recuperación `Re-subir comprobante SINPE →` | Visible solo si `payment.status = 'RECHAZADO'`; muestra el motivo exacto del taller | `POST /api/me/orders/:id/payment-proof` sin perder los ítems del pedido. |
| Tarjeta `COT-XXXX` (`Cotizada` → **`Aceptar y pagar →`** / `Rechazar`) | Aceptar lleva a Checkout (`05B`) con precio bloqueado por `7 días`; Rechazar libera cupo | Control anti-spam: máximo **3 solicitudes activas simultáneas** por cliente. |
| `Calificar pieza` (solo en pedidos `ENTREGADO`) | Abre formulario de reseña con insignia `Compra verificada ✓` | `POST /api/products/:id/reviews` (verificado contra `order_items`). |

### Pantalla 09 · Mi Perfil, Seguridad y Privacidad (`/cuenta/perfil` — Cliente autenticado)
| Control | Acción exacta | API / Seguridad |
| :--- | :--- | :--- |
| Datos personales + Libreta de múltiples direcciones (`user_addresses`: `+ Agregar dirección`, `Editar`, `Hacer principal`, `Quitar`; 3 `CustomSelect` oscuros `Provincia`, `Cantón`, `Distrito`, señas y código postal) | Permite guardar Casa, Oficina u otras direcciones CR y seleccionarlas en 1 clic durante Checkout (`05B`) | `GET/POST/PATCH/DELETE /api/me/addresses` con catálogo territorial oficial CR. |
| `+ Agregar Passkey` / `Quitar` | Registra nueva llave WebAuthn (`Touch ID / Face ID / Windows Hello`) nombrada por dispositivo | `POST /api/auth/passkeys/register/*` → tabla `user_passkeys`. |
| `App autenticadora (TOTP)` (`QR` + **clave manual en texto** + `8 códigos de respaldo`) | Permite activar MFA aunque falle la cámara del celular | Secreto cifrado en servidor; códigos de respaldo de un solo uso hasheados. |
| `Sesiones activas` → `Cerrar otras` | Revoca inmediatamente tokens/refresh tokens de otros dispositivos | `POST /api/auth/sessions/revoke-others` + evento en `audit_logs`. |
| **Controles ARCO (Ley 8968):** `Descargar copia de mis datos (JSON)` y `Eliminar cuenta` | Exporta JSON completo (`GET /api/me/privacy/export`); borrado exige escribir `ELIMINAR` + Passkey/clave, anonimiza perfil/fotos en `≤ 5 días hábiles`, envía constancia ARCO y conserva solo facturas fiscales por ley tributaria CR | `POST /api/me/privacy/delete-request` (trazable para PRODHAB). |

---

### Kit de Pruebas `.STL` y `.3MF` (Listo para vos como Orquestador al programar)
Incluiremos `backend/tests/fixtures-3d/` con 4 archivos reales para probar en 1 minuto: `pieza-valida-caja-40x30x20mm.stl` (acepta + detecta `4×3×2 cm`), `pieza-valida-bambu.3mf` (acepta + descarga firmada), `pieza-gigante-400mm.stl` (alerta cama `> 25 cm`) y `archivo-falso-renombrado.stl` (rechaza `400` por estructura inválida).

---

## 4. Migración `002_vertice_cr_production_gaps.sql` (Lista para aplicar antes de codear)

1. `quote_requests`: agregar `quantity` (`1–99`) y `rejection_reason`.
2. `quotes`: agregar `supply_id`, `quantity`, `tax_iva_crc`, `net_profit_crc`, `calc_params JSONB`, `client_note`.
3. `supplies`: agregar `cost_crc` (costo real de compra).
4. `products_3d`: agregar `sku`, `unit_cost_crc`, `stock_mode`, `stock_qty`, `variants JSONB`.
5. `inventory_movements`: agregar `reason_code` con `CHECK` de los 8 códigos cerrados.
6. `orders` / `payments`: quitar `MENSAJERIA_GAM` de `delivery_method`, agregar `shipping_address JSONB`, `tracking_code` en `orders` y `rejection_reason` en `payments`.
7. `ai_agent_logs`: agregar `tokens_in`, `tokens_out`, `cost_usd`, `steps_count` (Diapositivas 14 y 15).
8. `campaigns` y `orders` (atribución Shopify en `15 Campañas`): agregar `name`, `slug UNIQUE`, `coupon_code UNIQUE`, `discount_pct`, `max_uses`, `uses_count`, `clicks_count`, `tokens_used`, `cost_usd`, `approved_by` en `campaigns`; y `campaign_id UUID REFERENCES public.campaigns(id)`, `discount_crc NUMERIC(12,2) DEFAULT 0` en `orders`.
9. Nuevas tablas de producción: `workshop_settings`, `audit_logs` (solo lectura/inserción), `knowledge_chunks` (`pgvector`), `user_passkeys` y `product_reviews` / `product_questions`.
