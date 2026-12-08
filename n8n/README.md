# Automatizaciones n8n — Vértice CR

Esta carpeta contiene los 3 flujos completos listos para importar en tu instancia de `n8n` (local en `http://localhost:5678` o en tu servidor de casa):

1. `WF-01-notificaciones-pedidos-y-resumen.json` (15 nodos): verificación HMAC-SHA256, deduplicación idempotente por `eventId`, enrutamiento por evento (`ORDER_PAID_PRODUCTION`, `PAYMENT_SINPE_REJECTED`, `ORDER_STATUS_CHANGED`, `QUOTE_SENT`), plantillas HTML de correo y resumen semanal automático los lunes a las 07:00 CR.
2. `WF-02-alerta-stock-bajo.json` (10 nodos): verificación HMAC + idempotencia, cálculo automático de reposición sugerida en colones y separación entre alerta crítica (`<= 1 ud.`) y aviso regular de reposición.
3. `WF-03-alerta-seguridad-dante.json` (10 nodos): verificación HMAC, sanitización OWASP (IP enmascarada, cero secretos), clasificación de amenaza (`BRUTE_FORCE_LOGIN`, `MALICIOUS_3D_OR_IMAGE`, `PROMPT_INJECTION` / bots) y alerta inmediata al correo admin.

## Configuración rápida
1. Abrí `http://localhost:5678`, entrá a **Workflows → Import from File** e importá los 3 archivos `.json`.
2. Configurá tu credencial SMTP (Gmail App Password o Resend SMTP) en los nodos `Enviar Correo...`.
3. En `backend/.env` (y en tu entorno de `n8n` o PC de casa), definí:
   - `N8N_BASE_URL=http://localhost:5678` (o la URL pública de tu PC de casa con túnel).
   - `N8N_WEBHOOK_SECRET=<tu-clave-secreta-compartida>`.
   - `VERTICE_ADMIN_EMAIL=sebasseb2109@gmail.com` (correo receptor de alertas admin; la credencial Gmail OAuth que envía usa `sebasflores992@gmail.com`).
4. Activá los 3 flujos en `n8n` y probalos desde `POST /api/v1/admin/webhooks/test`.
