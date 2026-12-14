# Guía paso a paso: Subir n8n a Railway para Vértice CR

Guía verificada contra la documentación oficial de **n8n** (`docs.n8n.io`), Docker Hub (`n8nio/n8n:2.50.11`, desplegada en producción) y **Railway** (`docs.railway.com`). Todos los valores reales de claves se definen únicamente en el panel de Railway, nunca en el repositorio.

---

## 1. Requisitos previos
- Cuenta activa en **Railway** con saldo/plan suficiente para mantener un servicio siempre activo.
- Proyecto existente de **Vértice CR** en Railway donde ya corre el backend (`https://vertice-cr.up.railway.app`).
- Acceso a la cuenta de Google / Gmail OAuth2 usada para enviar los correos del taller.
- Gestor de contraseñas para respaldar `N8N_ENCRYPTION_KEY` y `N8N_WEBHOOK_SECRET` fuera del repositorio.
- Opcional: **Railway CLI** instalado para revisar logs desde terminal.

---

## 2. Crear el servicio con imagen Docker fija (`2.50.11`)
1. Abrí el proyecto de Vértice CR en el canvas de Railway.
2. Tocá **+ Add** (o `Ctrl/Cmd + K`) -> **Docker Image** *(verificar etiqueta en panel)*.
3. Indicá la imagen oficial en Docker Hub con versión estable fija (no uses `latest`):
   ```text
   n8nio/n8n:2.50.11
   ```

---

## 3. Exponer el puerto 5678 por HTTPS
1. Entrá al servicio `n8n` -> **Settings** -> **Networking -> Public Networking**.
2. Tocá **Generate Domain** para obtener la URL pública HTTPS fija (ej. `https://<servicio-n8n>.up.railway.app`).
3. Editá el dominio (**Edit Port**) y fijá el puerto destino en **`5678`**. Railway gestiona TLS/HTTPS automáticamente.

---

## 4. Montar volumen persistente en `/home/node/.n8n`
Sin volumen persistente, los workflows, cuentas y credenciales se borran en cada reinicio.
1. Hacé clic derecho en la tarjeta `n8n` (o `Ctrl/Cmd + K` -> **Add Volume**) y adjuntá un volumen al servicio `n8n`.
2. Configurá el **Mount Path** exacto en:
   ```text
   /home/node/.n8n
   ```

---

## 5. Variables de entorno en Railway (solo nombres y propósito)

### A. Servicio `n8n` en Railway (**Variables -> Raw Editor**)

| Variable | Valor / formato esperado | Propósito |
| :--- | :--- | :--- |
| `N8N_ENCRYPTION_KEY` | Cadena aleatoria >= 32 caracteres | Cifra credenciales y cuentas en BD. Guardala en gestor de contraseñas; si cambia, se pierden las credenciales guardadas. |
| `N8N_WEBHOOK_SECRET` | Misma clave secreta del backend | Valida la firma HMAC-SHA256 (`X-Vertice-Signature`) en `WF-01`/`WF-02`/`WF-03` y autentica el endpoint `/api/v1/webhooks/n8n/digest` (`X-Vertice-Secret`). |
| `VERTICE_ADMIN_EMAIL` | Correo real del taller | Destinatario de alertas (`WF-02`, `WF-03`), resúmenes y copia oculta (`bccList`) en `WF-01`. |
| `N8N_BLOCK_ENV_ACCESS_IN_NODE` | `false` | Obligatorio en n8n 2.x: desde v2.0 n8n bloquea `$env` en nodos Code y expresiones por defecto (`true`). |
| `N8N_HOST` | `${{RAILWAY_PUBLIC_DOMAIN}}` | Hostname público asignado por Railway. |
| `N8N_PORT` | `5678` | Puerto interno donde escucha n8n. |
| `N8N_PROTOCOL` | `https` | Protocolo público detrás del proxy TLS de Railway. |
| `WEBHOOK_URL` | `https://${{RAILWAY_PUBLIC_DOMAIN}}/` | URL base para generar y recibir webhooks por HTTPS. |
| `N8N_WEBHOOK_URL` | `https://${{RAILWAY_PUBLIC_DOMAIN}}/` | Variable vigente desde n8n `2.30.0` equivalente a `WEBHOOK_URL`. |
| `GENERIC_TIMEZONE` | `America/Costa_Rica` | Zona horaria para los nodos programados (Cron diario y semanal). |
| `TZ` | `America/Costa_Rica` | Zona horaria del contenedor Linux/Node. |
| `N8N_SECURE_COOKIE` | `true` | Restringe cookies de sesión del editor a HTTPS. |
| `RAILWAY_RUN_UID` | `0` | Evita el error `EACCES: permission denied` al escribir en volúmenes montados por Railway como `root`. |
| `N8N_USER_FOLDER` | `/home/node` | Garantiza que n8n escriba en `/home/node/.n8n` (el volumen montado) al correr con `RAILWAY_RUN_UID=0`. |

### Nota sobre autenticación en n8n `2.50.11`
- Las variables antiguas `N8N_BASIC_AUTH_ACTIVE/USER/PASSWORD` y `N8N_USER_MANAGEMENT_DISABLED` fueron eliminadas desde n8n 1.0. La seguridad de acceso al editor se gestiona mediante la **Cuenta de propietario (Owner Account)** creada al abrir la URL pública por primera vez.

### Base de datos: SQLite (en volumen) vs PostgreSQL
- **SQLite en `/home/node/.n8n` (recomendada para Vértice CR):** suficiente para los 3 workflows de tráfico bajo/moderado, sin agregar otro contenedor ni consumo adicional de créditos en Railway.
- **PostgreSQL de Railway (opcional si escala):** agregar un servicio PostgreSQL y definir `DB_TYPE=postgresdb`, `DB_POSTGRESDB_HOST`, `DB_POSTGRESDB_PORT`, `DB_POSTGRESDB_DATABASE`, `DB_POSTGRESDB_USER` y `DB_POSTGRESDB_PASSWORD`. Aporta mayor concurrencia a cambio de costo mensual adicional.

### B. Servicio `vertice-cr` (backend) en Railway (**Variables**)
Configurá solamente en el panel de Railway (sin tocar ningún `.env` local):
- `N8N_BASE_URL` (URL pública HTTPS base de n8n, sin `/webhook/...` ni `/` final)
- `N8N_WEBHOOK_SECRET` (exactamente el mismo valor cargado en el servicio de n8n)
- `N8N_WF01_URL` *(opcional: dejar vacía o borrar si usás `N8N_BASE_URL`)*
- `N8N_WF02_URL` *(opcional: dejar vacía o borrar si usás `N8N_BASE_URL`)*
- `N8N_WF03_URL` *(opcional: dejar vacía o borrar si usás `N8N_BASE_URL`)*

---

## 6. Despliegue y verificación inicial
1. Guardá las variables y ejecutá **Deploy** en el servicio `n8n`.
2. Confirmá que respondan **`HTTP 200 {"status":"ok"}`**:
   - `https://<servicio-n8n>.up.railway.app/healthz`
   - `https://<servicio-n8n>.up.railway.app/healthz/readiness`
3. Abrí `https://<servicio-n8n>.up.railway.app` y creá la cuenta de propietario.

---

## 7. Orden exacto de configuración y pruebas

### Paso 7.1 — Importar los 3 JSON del repositorio
Importá en el editor de n8n (**Workflows -> Import from File**, *verificar etiqueta en panel*) los 3 archivos exportados en `n8n/` (un workflow solo descrito en `.md` cuenta como 0):
- `n8n/WF-01-notificaciones-pedidos-y-resumen.json`
- `n8n/WF-02-alerta-stock-bajo.json`
- `n8n/WF-03-alerta-seguridad-dante.json`

### Paso 7.2 — Reasignar credencial Gmail OAuth2 en los 5 nodos
1. En **Credentials** dentro de n8n en Railway, creá tu credencial **Gmail OAuth2** (agregando `https://<servicio-n8n>.up.railway.app/rest/oauth2-credential/callback` en los Authorized Redirect URIs de Google Cloud Console).
2. Reasigná la credencial en los **5 nodos Gmail**:
   - **WF-01 (3):** `Enviar Correo Cliente (Gmail)`, `Enviar Resumen Diario (Gmail)`, `Enviar Resumen Semanal (Gmail)`.
   - **WF-02 (1):** `Enviar Alerta a Taller y Admin (Gmail)`.
   - **WF-03 (1):** `Enviar Alerta Inmediata Admin (Gmail)`.
3. Verificá en el nodo `Enviar Correo Cliente (Gmail)` de `WF-01` que dentro de **Options** figure el campo `BCC` (`bccList`) ya poblado con la expresión que excluye `noBcc` y correos dirigidos al mismo taller.

### Paso 7.3 — Verificar variables y activar los 3 flujos
1. Confirmá que tanto el servicio `n8n` como el servicio `vertice-cr` (backend) tienen todas las variables de la sección 5 y el mismo `N8N_WEBHOOK_SECRET`.
2. Activá (**Publish / Active**) `WF-01`, `WF-02` y `WF-03`.

### Paso 7.4 — Probar webhooks con firma inválida y válida
1. **Firma inválida (debe rechazar con `HTTP 401` en `WF-01`, `WF-02` y `WF-03`):** enviá un `POST` sin firma válida a `/webhook/vertice-wf01`, `/webhook/vertice-wf02` y `/webhook/vertice-wf03`; los 3 deben responder `401` (`INVALID_SIGNATURE`) sin enviar correos.
2. **Evento no soportado en `WF-01` (debe responder `HTTP 422`):** enviá un evento con firma válida y `eventName: "EVENTO_DESCONOCIDO"`; debe responder `422` (`UNSUPPORTED_EVENT`).
3. **Firma válida desde el panel de Vértice CR:** entrá a `https://vertice-cr.up.railway.app/panel/configuracion`, usá **Probar webhook** para `WF-01`, `WF-02` y `WF-03`, y verificá `HTTP 200` en `/panel/auditoria`.
4. **Prueba real de correos de cliente:** dispará un pedido/cotización/recuperación de prueba hacia tu correo de prueba y confirmá recepción en bandeja principal (no spam) y que `AUTH_EMAIL` llegue sin BCC al taller.

---

## 8. Lista de verificación final
- [ ] Imagen fijada en `n8nio/n8n:2.50.11` (no `latest`).
- [ ] Dominio HTTPS fijo de Railway apuntando al puerto `5678`.
- [ ] Volumen persistente montado en `/home/node/.n8n` + `RAILWAY_RUN_UID=0` y `N8N_USER_FOLDER=/home/node`.
- [ ] `N8N_BLOCK_ENV_ACCESS_IN_NODE=false`, `N8N_WEBHOOK_SECRET`, `VERTICE_ADMIN_EMAIL` y `N8N_ENCRYPTION_KEY` configuradas en n8n.
- [ ] `N8N_ENCRYPTION_KEY` respaldada fuera del repositorio.
- [ ] `/healthz` y `/healthz/readiness` respondiendo `HTTP 200`.
- [ ] `WF-01`, `WF-02` y `WF-03` importados desde `n8n/*.json`, con Gmail OAuth2 asignado en los 5 nodos y activos.
- [ ] `N8N_BASE_URL` y `N8N_WEBHOOK_SECRET` actualizadas en el servicio backend de Railway.
- [ ] Firma inválida devuelve `401` en los 3 workflows y prueba desde el panel devuelve `200`.

---

## 9. Costos en Railway
Railway factura por consumo real de recursos (descontado del crédito mensual del plan: $5 USD/mes en Hobby, $20 USD/mes en Pro):
- **RAM:** $10 USD / GB / mes (n8n con 3 workflows consume aprox. 250–450 MB en reposo, unos $2.50–$4.50 USD/mes).
- **CPU:** $20 USD / vCPU / mes (mínimo con tráfico de webhooks puntual).
- **Volumen:** $0.15 USD / GB / mes sobre espacio utilizado.
- **Cómo revisarlo:** en Railway -> **Usage / Billing** *(verificar etiqueta en panel)* podés monitorear el gasto diario por servicio.

---

## 10. Riesgos y plan de rollback
- **Si n8n en Railway cae:** el backend de Vértice CR sigue operando sin perder pedidos ni cotizaciones; registra el fallo en `n8n_webhook_logs` (`/panel/auditoria`) con botón de reintento manual.
- **Rollback rápido a instancia local:**
  1. Iniciá `n8n start` en la PC local (puerto `5678`) y levantá un túnel HTTPS temporal (`npx --yes cloudflared tunnel --protocol http2 --url http://localhost:5678`).
  2. Cambiá `N8N_BASE_URL` en el servicio backend de Railway a la URL del túnel temporal.
  3. Cuando restablezcás n8n en Railway, restaurá `N8N_BASE_URL` a la URL fija de Railway y reintentá envíos pendientes desde `/panel/auditoria`.
