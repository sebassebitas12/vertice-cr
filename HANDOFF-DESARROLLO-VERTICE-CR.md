# HANDOFF DE DESARROLLO — Vértice CR

Fecha de corte: **Martes 1 de diciembre de 2026**  
Repositorio: `https://github.com/sebassebitas12/vertice-cr.git`  
Estudiante: **Sebastián Flores Miranda** (`Desamparados · Individual`, Prof. **Barry Vega**)

---

## 1. Prompt listo para abrir chat nuevo en la PC de casa

En la PC de casa elegí **`Orchestrator` · `Gemini 4 Neon High`** abajo en el chat, abrí la carpeta limpia en rama `develop` y pegá esto:

```text
Seguimos con Vértice CR desde la PC de casa en rama `develop`, haciendo 2 días en 1 rumbo al Hito 1 (jueves 03/12).

Reglas obligatorias de trabajo y estilo (heredadas de la sesión anterior):
1. Respondeme SIEMPRE en resúmenes cortos y directos (máximo 5–8 líneas, voseo tico, cero emojis, cero paredes de texto).
2. Leé primero: `AGENTS.md`, `HANDOFF-DESARROLLO-VERTICE-CR.md`, `docs/anteproyecto/SPEC-FUNCIONAL-MAESTRA-VERTICE-CR.md` y `backend/db/schema.sql`.
3. Bloqueantes académicos de Barry Vega: Sequelize ORM obligatorio (cero SQL crudo manual para CRUD), Express en capas, Auth con bcrypt + JWT en cookies HttpOnly (cero localStorage) + CSRF + RBAC/ABAC real (`401/403`) + Git por ramas.
4. Lecciones aprendidas de los 18 mockups (NO repetir errores): cero fondos dibujados en CSS puro (usar `assets/brand/bg-*-3d.jpg` / `Ps3HeroWave`), cero `V` en recuadro naranja sólido, cero jerga técnica al cliente (`06`–`09`), pie mínimo de 1 línea estilo GitHub en `06`–`09`, factura PDF única estilo Pritonic/Vértice CR.
5. Probamos módulo por módulo antes de avanzar (incluyendo los 4 fixtures `.STL/.3MF` en `backend/tests/fixtures-3d/`).

Confirmame en 4 líneas cuando ya leíste todo y arrancamos con `feature/db-sequelize-migration`.
```

---

## 2. Estado actual del proyecto (01/12/2026)

- **Fase 1 (100 % completada el 27/11/2026):**
  - Los 3 entregables oficiales en PDF están compilados en `docs/anteproyecto/`:
    - `Anteproyecto-Vertice-CR.pdf`
    - `Anexo-Mockups-Vertice-CR.pdf`
    - `Libro-de-Marca-Vertice-CR.pdf`
  - Los **18 mockups canónicos** (`mockup-01` a `mockup-18` en `.png` y `.html`) están listos y sincronizados en `docs/anteproyecto/mockups/`.
  - El contrato funcional y técnico pantalla por pantalla está unificado en `docs/anteproyecto/SPEC-FUNCIONAL-MAESTRA-VERTICE-CR.md` y `docs/anteproyecto/SPEC-FUNCIONAL-COTIZACIONES.md`.
  - Los activos reales de marca, fotos de piezas, fondos 3D y los 6 `.stl` del visor en despiece están en `assets/`.
- **Fase 2 (arranca hoy 01/12/2026 haciendo 2 días en 1):**
  - `backend/src/`, `frontend/` y `n8n/` inician limpios desde cero, sin código legado mezclado.
  - **Meta inmediata — Hito 1 (Jueves 03/12/2026):** DB en Supabase + **Sequelize ORM**, Auth completa + RBAC/CSRF, Tienda/Stock/Hacienda CR, Checkout PayPal Sandbox + SINPE, Cotizaciones con fotos + `.STL/.3MF`, Cuenta/Direcciones, Comprobante PDF único y Panel `10`–`12`.
  - **Meta final — Hito 2 (Miércoles 09/12/2026):** 8 asistentes IA (`13`–`16`), Config y Auditoría (`17`–`18`), 3 workflows n8n, Jest `npm test`, deploy público HTTPS y `Plan-de-Produccion-Vertice-CR.pdf`.

---

## 3. Reglas bloqueantes de Prof. Barry Vega (no negociar)

1. **Sequelize ORM obligatorio:** prohibido usar SQL manual crudo para el CRUD normal de la app. Definir modelos, relaciones, hooks y transacciones con Sequelize sobre PostgreSQL (`Supabase`).
2. **Git limpio obligatorio:** trabajar siempre desde `develop` creando ramas `feature/...` o `fix/...` y cerrando hacia `develop` / `main`. Jamás subir `.env`.
3. **Express en capas:** `server`, `config`, `models`, `middlewares`, `routes`, `controllers`, `services`, `tests`.
4. **Seguridad Auth & API:**
   - Contraseñas con `bcrypt` (>= 10–12 rondas).
   - Access JWT (15 min) + Refresh Token rotatorio (7 días) en cookies `HttpOnly, Secure, SameSite=Lax` (**cero `localStorage` para tokens**).
   - Google OAuth 2.0 PKCE + MFA TOTP + Double Submit Cookie (`X-CSRF-Token`) + validación estricta de `Origin`.
   - Middleware `requierePermiso` (RBAC + validación ABAC de dueño) respondiendo `401` / `403` real desde backend.
   - `helmet` con CSP, validación Zod/Joi en servidor y cero `dangerouslySetInnerHTML`.
5. **Integraciones y pruebas reales:** API Ministerio de Hacienda CR desde `backend/services/`, PayPal Sandbox + SINPE Móvil, 8 agentes IA con bitácora en `ai_agent_logs` y tope mensual `$15 USD` (manteniendo activo el escudo de seguridad de Dante), 3 workflows n8n en `n8n/`, pruebas unitarias con Jest (`npm test`) y cumplimiento Ley N.° 8968 + Ley N.° 7472.

---

## 4. Checklist de credenciales para `backend/.env` (nunca compartir en chat)

Copiá `backend/.env.example` a `backend/.env` en tu PC de casa y llenalo según la etapa:

### Para arrancar hoy / Hito 1 (Jueves 03/12)
- [ ] **`DATABASE_URL`**: Supabase (`qbmeattcovfdrosroszz`) → *Project Settings → Database → Connection string (Transaction/Session pooler)* con la contraseña de Postgres.
- [ ] **`SUPABASE_SECRET_KEY`**: Supabase → *Project Settings → API Keys* (`service_role` / Secret Key). `SUPABASE_URL` y `SUPABASE_PUBLISHABLE_KEY` ya vienen en `.env.example`.
- [ ] **`JWT_ACCESS_SECRET`**, **`JWT_REFRESH_SECRET`**, **`MFA_ENCRYPTION_KEY`** (32 bytes hex) y **`CSRF_SECRET`**: los generamos en local con `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
- [ ] **`PAYPAL_CLIENT_ID`** y **`PAYPAL_CLIENT_SECRET`**: `developer.paypal.com` → *Apps & Credentials → Sandbox REST App* + 1 cuenta compradora Personal de Sandbox.
- [ ] **`GOOGLE_CLIENT_ID`** y **`GOOGLE_CLIENT_SECRET`**: Google Cloud Console → *OAuth 2.0 Web App* con redirect URI `http://localhost:4000/api/v1/auth/google/callback` (podemos empezar sin esto en local, pero debe quedar listo antes del 03/12).
- *(Hacienda CR `api.hacienda.go.cr` es pública y no requiere clave).*

### Para Hito 2 (Viernes 04 – Miércoles 09/12)
- [ ] **`GEMINI_API_KEY`** (Google AI Studio — Sofía, Mateo, Elena, Dante).
- [ ] **`DEEPSEEK_API_KEY`** (DeepSeek Platform — Tomás, Bruno, Valeria, Lucas).
- [ ] **SMTP Gmail + n8n:** `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` (Contraseña de aplicación de Gmail), `N8N_WEBHOOK_SECRET` y `N8N_WEBHOOK_BASE_URL`.

---

## 5. Orden exacto del Sprint 2-días-en-1 (rumbo al Hito 1)

Cada módulo se prueba antes de pasar al siguiente:

1. **`feature/db-sequelize-migration`**
   - Crear y aplicar migración `002_vertice_cr_production_gaps.sql` (ver sección 4 de `SPEC-FUNCIONAL-MAESTRA-VERTICE-CR.md`).
   - Configurar `sequelize` en `backend/src/config/database.js` y definir modelos + asociaciones 3FN en `backend/src/models/`.
   - Actualizar `seed.sql` / seeder Sequelize con los 4 roles reales (`cliente`, `taller`, `admin`, `auditor`) usando hashes `bcrypt` reales y verificar conexión viva a Supabase.
2. **`feature/auth-rbac-security`**
   - Estructura Express en capas + `helmet`, `cors` (whitelist `FRONTEND_ORIGINS`), cookie-parser, CSRF (`X-CSRF-Token`) y rate-limit.
   - Endpoints Auth: registro, login `bcrypt`, refresh rotatorio, logout, recuperación de contraseña, Google OAuth PKCE, MFA TOTP (`QR` + clave manual + 8 códigos de respaldo) y `requierePermiso` RBAC/ABAC (`401`/`403`).
   - Tests Jest de middlewares Auth/RBAC/CSRF antes de cerrar rama.
3. **`feature/commercial-hacienda-payments`**
   - Catálogo público (`products_3d`, `supplies`) + Kardex inmutable (`inventory_movements`).
   - Servicio Hacienda CR (`exchange_rates` con anti-SSRF hacia `api.hacienda.go.cr` + consulta de contribuyentes).
   - Checkout (`user_addresses`, retiro Desamparados vs Correos CR), PayPal Orders v2 Sandbox (captura validada en backend) + SINPE Móvil (`PENDIENTE_PAGO` + comprobante privado), idempotencia.
   - Cotizaciones (`/api/quotes`): `1–4` fotos por magic bytes + `.STL/.3MF` (`<= 25 MB`) con validador binario + 4 archivos de prueba en `backend/tests/fixtures-3d/`.
   - Generador del comprobante PDF estándar único de Vértice CR (logo, QR, tabla con SKUs, Subtotal − Desc. + IVA 13 % + Total) + panel operativo `10`–`12`.
4. **`feature/frontend-hito1`**
   - Inicializar React + Vite + TypeScript en `frontend/` respetando `La Planta`, `CustomSelect`, `Ps3HeroWave` + `ExplodedStlViewer` (`docs/referencias-la-planta/` + `assets/models/gripper/`) y las pantallas prioritarias de Hito 1 (`01` a `12`) fieles a `docs/anteproyecto/mockups/` y `SPEC-FUNCIONAL-MAESTRA-VERTICE-CR.md`.

---

## 6. Decisión de Deploy (pendiente de planificar tras Hito 1)

- No hay dominio propio comprado por ahora.
- Con el Hito 1 andando, definimos entre:
  - **Opción híbrida recomendada:** Frontend en **Vercel** (HTTPS fijo automático desde `main`) + BD/Storage en **Supabase** + Backend en **Render** (URL HTTPS fija sin depender de corte eléctrico/router en casa) + **n8n** en PC de casa (con Cloudflare Tunnel) o en la nube.
  - **Opción PC de casa como server con Cloudflare Tunnel:** viable para n8n o pruebas pesadas, evaluando si conviene comprar un dominio barato (`~US$2–5/año`) para tener subdominio HTTPS fijo en lugar de `trycloudflare.com` temporal.

---

## 7. Pendientes anotados para pulir luego

- **Pasarela PayPal Sandbox (`05B` Checkout):** revisar y probar a fondo el flujo de pago con PayPal Sandbox cuando se tenga acceso a la cuenta/clave PayPal Sandbox.
- **Reseñas verificadas y Preguntas y Respuestas (`04` Detalle):** probar y cerrar ambos flujos después de terminar de validar el login, la separación de sesiones por cuenta y el perfil de administrador (`admin` / `taller`).
- **Catálogo Pro (fotos reales >= 3 c/u):** completado (`42` piezas 3D + `23` insumos reales verificados en Supabase Storage vía `syncCatalogPro.js`).
