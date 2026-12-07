# AGENTS.md — Vértice CR (Proyecto Final Full Stack)

Reglas obligatorias para cualquier IA o colaborador que trabaje en `sebassebitas12/vertice-cr`.

## 1. Principio rector y fuente única de verdad
- **Spec sobre Imagen:** `docs/anteproyecto/SPEC-FUNCIONAL-MAESTRA-VERTICE-CR.md` y `docs/anteproyecto/SPEC-FUNCIONAL-COTIZACIONES.md` mandan siempre sobre los datos de ejemplo que aparezcan en los PNG de mockups.
- **No inventar el negocio:** las reglas cerradas están en `docs/00-DESCUBRIMIENTO-Y-DECISIONES.md` y en los PDFs oficiales de `docs/anteproyecto/`.
- **Idioma, tono y resúmenes cortos (OBLIGATORIO):** hablar con Sebastián en español cotidiano de Costa Rica (`voseo`), **cero emojis**, cero relleno y **SIEMPRE responder en resúmenes ultra cortos** (máximo 5–8 líneas o viñetas puntuales con solo lo accionable; jamás paredes de texto). Probar y validar cada módulo antes de pasar al siguiente.

## 2. Qué es Vértice CR (3 líneas de negocio integradas)
1. **Catálogo de piezas 3D bajo pedido:** modelos probados en planta (sin stock inventado; se fabrican al confirmar pedido).
2. **Impresión 3D personalizada con fotos y/o `.STL/.3MF`:** el cliente describe su problema en lenguaje normal, puede subir `1–4` fotos y/o un archivo `.STL`/`.3MF` (`<= 25 MB`). Toda solicitud sin cotizar queda en `PENDING_QUOTE` (`RECIBIDA`), jamás a precio `₡0`.
3. **Tienda de filamentos e insumos para impresoras 3D:** filamentos (`PLA`, `PETG`, `ASA`, `ABS`, `TPU`), boquillas, láminas PEI, repuestos y accesorios con inventario real, stock visible y Kardex inmutable.

## 3. Reglas obligatorias de diseño y UX
Consultar `docs/01-IDENTIDAD-Y-REGLAS-UX.md`, `docs/04-ESTANDAR-MOCKUPS-VERTICE-CR.md` y los 18 mockups canónicos en `docs/anteproyecto/mockups/`.
- **Identidad visual («La Planta»):** fondo `#161618`, superficies mates `#1e1e22` / `#25252b`, acento `#ff6a1f`, tipografía `Chakra Petch` + `Inter`, Hero con onda 3D PS3 (`docs/referencias-la-planta/Ps3HeroWave.tsx`), visor 3D en despiece (`docs/referencias-la-planta/ExplodedStlViewer.tsx` + `assets/models/gripper/*.stl`).
- **PROHIBIDO** botones que teletransporten hacia abajo con anclas (`#seccion`): usar pestañas en su mismo lugar en pantallas angostas.
- **PROHIBIDO** textos, opciones de `<select>` o placeholders cortados; usar `CustomSelect` oscuro (`#161820`) con punto `#ff6a1f` y listas cerradas de motivos.
- **PROHIBIDO** casillas abiertas a texto basura (medidas en `cm`, dinero en `₡`, teléfonos CR de 8 dígitos, cantidades y porcentajes con validación estricta).
- **Formularios profesionales obligatorios:** todo campo requerido debe llevar indicador visual claro (`*` en color de acento en su etiqueta; los opcionales deben decir `Opcional`). Si falta un dato o es inválido, resaltar cada campo afectado (borde rojo + mensaje puntual debajo del campo + `aria-invalid="true"`), hacer scroll y enfocar el primer campo con error. Pre-llenar datos ya conocidos del perfil (nombre, teléfono) y nunca mostrar un error de pasarela de pago cuando el bloqueo es un campo incompleto del formulario.
- **PC + celular (`390 px`) real:** menú lateral contraíble en PC (`224 px <-> 68 px`), barra inferior y menú deslizable en móvil, tablas convertidas en tarjetas apiladas.

### Anti-patrones UX explícitamente prohibidos
- **Cero jerga técnica en UI de cliente (`06`–`09`):** nunca mostrar texto como `NIST SP 800-63B-4`, `WebAuthn FIDO2`, `ARCO`, `JSON`, `pgvector` ni `Protegido por Dante` al usuario final.
- **Pie de página coherente:** usar `FOOTER-02` completo en `01`–`05`, y pie minimalista de 1 sola línea estilo GitHub en `06`–`09` (nunca meter el footer gigante de tienda en Login, Legal, Mis pedidos o Mi perfil).
- **Isotipo oficial:** prohibido meter una `V` negra dentro de un recuadro naranja sólido; usar el isotipo naranja oficial (`assets/brand/vertice-isotipo-v-flat.png` / SVG nativo).
- **Cero rutas técnicas con `/` en botones o dropdowns:** mostrar etiquetas humanas limpias (ej. `Toda la tienda`, nunca `/tienda`).
- **Cero tarifas de envío dentro de direcciones de Perfil (`09`):** las direcciones guardadas en `user_addresses` no muestran badges de tarifa (`Tarifa GAM`); el costo se calcula en Checkout (`05B`).
- **Cero pestañas redundantes en `16`–`17`:** si los bloques ya son visibles juntos en pantalla, no duplicar pestañas innecesarias.

## 4. Reglas técnicas, académicas y de seguridad (Prof. Barry Vega)
Consultar `docs/02-REQUISITOS-OFICIALES-FWD.md` y `docs/SEGURIDAD-Y-HACKATON-VERTICE-CR.md`.
- **Sequelize ORM obligatorio (bloqueante):** prohibido escribir SQL manual crudo para operaciones CRUD sobre modelos de negocio; usar modelos, asociaciones y transacciones de Sequelize conectados a PostgreSQL (Supabase).
- **Backend Express en capas:** `server`, `config`, `models`, `controllers`, `routes`, `middlewares`, `services`, `tests`.
- **Seguridad de sesiones y API:**
  - Contraseñas con `bcrypt` (>= 10–12 rondas).
  - Access JWT (15 min) + Refresh Token rotatorio (7 días) en cookies `HttpOnly, Secure, SameSite=Lax` (**cero `localStorage` para JWT**).
  - Anti-CSRF con Double Submit Cookie (`X-CSRF-Token`) + validación estricta de `Origin`.
  - Autorización `requierePermiso` (RBAC + validación de propiedad ABAC) devolviendo `401` o `403` real desde backend.
  - `helmet` con CSP, validación Zod en backend y cero `dangerouslySetInnerHTML`.
- **Secretos:** nunca leer, imprimir ni subir `.env` ni credenciales reales; mantener `backend/.env.example` limpio.
- **Flujo Git obligatorio:** `main` (estable) -> `develop` (integración) -> `feature/...` / `fix/...`, con commits claros y Pull Requests. Prohibido `git push --force`.
- **Modelos de IA siempre en `.env`:** prohibido quemar nombres de modelo LLM en código JS; leer siempre desde `DEEPSEEK_MODEL` (vigente: `deepseek-flash`) y `GEMINI_MODEL` (ej. `gemini-2.5-flash`) en `backend/src/config/env.js`, verificando vigencia en documentación oficial.
- **Imágenes del catálogo (prohibido usar APIs de generación):** nunca usar `GEMINI_API_KEY` ni otra API para generar fotos de productos. Toda imagen de catálogo debe ser real, revisada visualmente y marcada como aprobada antes de subirla a Supabase (ver skill `curacion-catalogo-3d`).
- **Validar APIs externas antes de diseñar scripts:** probar siempre `HTTP 200` y ausencia de bloqueo Cloudflare anti-bot (`403`) antes de proponer o programar un integrador; nunca intentar evadir retos anti-bot.

## 5. Reglas para informes, auditorías y skills
- **Sin emojis** en ningún informe, auditoría, resumen o mensaje generado por skills, Gemini u otros agentes, aunque la skill o plantilla original los use.
- **Confirmar la rama activa** (`git branch --show-current`) antes de auditar, reportar avance o decir qué está "cerrado". Si la rama no es la de trabajo, decirlo en el informe.
- **SQL crudo permitido solo en migraciones y seeds** (`backend/src/db/`), siempre documentado y ejecutado en transacción. Prohibido para CRUD de la app.
- **Workflows de n8n:** exportados como `.json` dentro de `n8n/` antes del Hito 2. Un workflow solo descrito en un `.md` cuenta como 0.
- **Seguridad mínima verificable:** CSRF con `X-CSRF-Token`, validación de `Origin`, `helmet` activo y límite de intentos en login. Cada punto se confirma en código, no en documentación.
- **Auditorías en solo lectura:** no commitear, no pushear, no abrir `.env` y no ejecutar `npm install` sin autorización explícita.
- **Cierre de módulo:** un módulo solo se marca como cerrado con capturas revisadas (escritorio y 390 px) y typecheck sin errores.
