# Automatizaciones n8n — Vértice CR

Esta carpeta contiene los 3 workflows completos listos para importar en **n8n `2.50.11`** en Railway (guía detallada en `docs/n8n-railway-paso-a-paso.md`):

1. `WF-01-notificaciones-pedidos-y-resumen.json` (23 nodos): verificación HMAC-SHA256 estricta, idempotencia por `eventId`, correos transaccionales de cotizaciones/pedidos/cuenta, copia oculta (`bccList`) al taller cuando corresponde, respuesta `422` para eventos no soportados y resúmenes programados (diario y semanal).
2. `WF-02-alerta-stock-bajo.json` (10 nodos): verificación HMAC-SHA256 estricta e idempotencia, cálculo automático de reposición sugerida en colones y separación entre alerta crítica (`<= 1 ud.`) y aviso regular de reposición.
3. `WF-03-alerta-seguridad-dante.json` (10 nodos): verificación HMAC-SHA256 estricta, enmascaramiento de IP, clasificación de incidentes (`BRUTE_FORCE_LOGIN`, `MALICIOUS_3D_OR_IMAGE`, `PROMPT_INJECTION_BLOCKED` vía salida fallback) y alerta inmediata al correo administrativo.

## Variables requeridas (sin valores reales en el repo)
- **En el servicio de n8n (Railway):** `N8N_ENCRYPTION_KEY`, `N8N_WEBHOOK_SECRET`, `WEBHOOK_URL`, `N8N_WEBHOOK_URL`, `GENERIC_TIMEZONE=America/Costa_Rica`, `TZ=America/Costa_Rica`, `VERTICE_ADMIN_EMAIL`, `N8N_BLOCK_ENV_ACCESS_IN_NODE=false`, `N8N_SECURE_COOKIE=true`, `RAILWAY_RUN_UID=0`, `N8N_USER_FOLDER=/home/node`.
  - En n8n 2.x el acceso a `$env` en nodos Code y expresiones viene bloqueado por defecto (`N8N_BLOCK_ENV_ACCESS_IN_NODE=true`), por lo que es obligatorio configurarlo en `false`.
- **En el servicio del backend (Railway):** `N8N_BASE_URL`, `N8N_WEBHOOK_SECRET` (idéntica a la de n8n), y opcionalmente `N8N_WF01_URL`, `N8N_WF02_URL`, `N8N_WF03_URL`.
  - `N8N_BASE_URL` no lleva `/webhook/vertice-wf01`; el backend agrega la ruta correspondiente.

## Nodos Gmail que requieren reasignar credencial OAuth2 al importar
Los JSON se exportan sin IDs de credenciales locales. Al importar los 3 flujos en Railway, reasigná tu credencial **Gmail OAuth2** en estos **5 nodos**:
- **WF-01 (3 nodos):**
  1. `Enviar Correo Cliente (Gmail)`
  2. `Enviar Resumen Diario (Gmail)`
  3. `Enviar Resumen Semanal (Gmail)`
- **WF-02 (1 nodo):**
  4. `Enviar Alerta a Taller y Admin (Gmail)`
- **WF-03 (1 nodo):**
  5. `Enviar Alerta Inmediata Admin (Gmail)`

## Contrato de eventos y regla de BCC
- **WF-01 (`/webhook/vertice-wf01`):**
  - `QUOTE_REQUEST_CREATED` (alias `QUOTE_REQUESTED`): avisa al taller (`noBcc: true`).
  - `QUOTE_SENT`: envía presupuesto al cliente con enlace al detalle + copia oculta (`bccList`) al taller.
  - `QUOTE_REJECTED`: envía motivo de rechazo al cliente con enlace al detalle + copia oculta (`bccList`) al taller.
  - `ORDER_PAID_PRODUCTION`: el backend despacha dos eventos independientes (`customer` y `admin`) con `eventId` propio, por lo que lleva `noBcc: true` para evitar recibos duplicados al taller.
  - `ORDER_READY`: avisa al cliente que el pedido está listo + copia oculta (`bccList`) al taller.
  - `AUTH_EMAIL`: correos de contraseña, baja de cuenta (Ley 8968) e invitaciones; lleva `noBcc: true` estricto.
  - Cualquier otro evento no contemplado responde **`HTTP 422`** (`UNSUPPORTED_EVENT`) en lugar de descartarse en silencio.
- **WF-02 (`/webhook/vertice-wf02`):** `STOCK_LOW_ALERT` -> correo directo a `VERTICE_ADMIN_EMAIL`.
- **WF-03 (`/webhook/vertice-wf03`):** `BRUTE_FORCE_LOGIN`, `MALICIOUS_3D_OR_IMAGE` y `PROMPT_INJECTION_BLOCKED` (salida fallback) -> correo directo a `VERTICE_ADMIN_EMAIL`.
- **Resúmenes programados (WF-01):** consultan `GET https://vertice-cr.up.railway.app/api/v1/webhooks/n8n/digest?range=1d` y `range=7d` enviando el encabezado `X-Vertice-Secret` desde `$env.N8N_WEBHOOK_SECRET`.
