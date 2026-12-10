# Automatizaciones n8n — Vértice CR

Esta carpeta contiene los 3 flujos completos listos para importar en tu instancia de `n8n` (local en `http://localhost:5678` o en tu servidor de casa):

1. `WF-01-notificaciones-pedidos-y-resumen.json` (22 nodos): verificación HMAC-SHA256, deduplicación idempotente por `eventId`, correos transaccionales de cotizaciones y pedidos, y resúmenes automáticos.
2. `WF-02-alerta-stock-bajo.json` (10 nodos): verificación HMAC + idempotencia, cálculo automático de reposición sugerida en colones y separación entre alerta crítica (`<= 1 ud.`) y aviso regular de reposición.
3. `WF-03-alerta-seguridad-dante.json` (10 nodos): verificación HMAC, sanitización OWASP (IP enmascarada, cero secretos), clasificación de amenaza (`BRUTE_FORCE_LOGIN`, `MALICIOUS_3D_OR_IMAGE`, `PROMPT_INJECTION` / bots) y alerta inmediata al correo admin.

## Configuración rápida
1. Abrí `http://localhost:5678`, entrá a **Workflows → Import from File** e importá los 3 archivos `.json`.
2. Configurá tu credencial SMTP (Gmail App Password o Resend SMTP) en los nodos `Enviar Correo...`.
3. Configurá las variables sin valores de prueba:
   - En Railway/backend: `N8N_BASE_URL=<URL pública base de n8n>` y `N8N_WEBHOOK_SECRET=<la misma clave secreta configurada en n8n>`.
   - En el entorno de `n8n`: `N8N_WEBHOOK_SECRET=<la misma clave configurada en Railway/backend>` y `VERTICE_ADMIN_EMAIL=<correo real del taller>`.
   - `N8N_BASE_URL` no lleva `/webhook/vertice-wf01`; el backend agrega esa ruta. La URL debe ser estable y accesible desde Railway. Un Quick Tunnel de Cloudflare cambia al reiniciarse y requiere actualizar Railway.
   - Las notificaciones al cliente usan únicamente el correo del perfil enviado por el backend. Si falta, WF-01 falla y lo registra; nunca envía a una cuenta de QA.
4. Activá los 3 flujos en `n8n` y probalos desde `POST /api/v1/admin/webhooks/test`.

## Correos transaccionales de WF-01
- Una solicitud nueva avisa al taller (`QUOTE_REQUEST_CREATED`).
- El presupuesto enviado avisa al cliente e incluye el enlace al detalle de la cotización (`QUOTE_SENT`).
- Si el taller rechaza una solicitud, el cliente recibe el motivo y el enlace a su detalle (`QUOTE_REJECTED`).
- Un pago confirmado genera dos entregas independientes del recibo: cliente y taller (`ORDER_PAID_PRODUCTION`). Cada destinatario tiene su propio `eventId` para poder reintentar su entrega sin duplicar la otra.
- Al pasar el pedido a `LISTO`, el cliente recibe el aviso de entrega (`ORDER_READY`). No se envían correos por estados intermedios, SINPE en espera/rechazado ni por etapas posteriores.
- Los resúmenes diarios y semanales siguen siendo automatizaciones separadas del seguimiento de pedidos.
