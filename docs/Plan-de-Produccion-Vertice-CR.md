# Plan de Producción — Vértice CR

## 1. Portada
- **Proyecto:** Vértice CR — Plataforma Integral de Impresión 3D, Cotizaciones a Medida e Insumos
- **Estudiante:** Sebastián Flores Miranda
- **Programa:** Full Stack Web Development (FWD Costa Rica)
- **Profesor:** Barry Vega
- **URL Pública HTTPS:** `https://vertice-cr.up.railway.app`
- **Repositorio GitHub:** `https://github.com/sebassebitas12/vertice-cr`
- **Fecha:** Diciembre 2026

---

## 2. Índice
1. Portada
2. Índice
3. Introducción
4. Objetivos del Despliegue
5. Arquitectura de Producción
6. Selección de Proveedores
7. Tabla Comparativa de Proveedores
8. Estimación de Costos Mensuales
9. Variables de Entorno en Producción
10. Base de Datos y Almacenamiento en Producción
11. Proceso de Despliegue Automático desde `main`
12. Dominio y HTTPS
13. Seguridad en Producción
14. Estrategia de Respaldos
15. Monitoreo y Logs
16. Plan de Reversión (Rollback)
17. Pruebas Posteriores sobre la URL Pública (8 Evidencias)
18. Limitaciones, Riesgos y Conclusiones

---

## 3. Introducción
Vértice CR es una plataforma comercial y operativa para un taller de impresión 3D y tienda de filamentos en Desamparados, San José, Costa Rica. Integra tres líneas de negocio en un mismo sistema: catálogo de piezas 3D bajo pedido, cotizador personalizado con fotos y modelos `.STL`/`.3MF`/`.GLB`, y tienda de filamentos e insumos con inventario real y Kardex inmutable.

Este Plan de Producción documenta la arquitectura desplegada en internet bajo HTTPS, la selección técnica de proveedores, la seguridad aplicada según estándares OWASP y Ley N.° 8968 de Costa Rica, la política de respaldos, el monitoreo operativo, el plan de reversión ante fallos y el protocolo de verificación sobre la URL pública.

---

## 4. Objetivos del Despliegue
- **Objetivo general:** Mantener disponible la plataforma Vértice CR en internet bajo HTTPS con despliegue continuo desde `main`, integridad transaccional en PostgreSQL y controles verificables de seguridad.
- **Objetivos específicos:**
  1. Servir el frontend React compilado y la API Express en un contenedor Docker unificado en Railway con healthcheck automático en `/api/v1/health`.
  2. Persistir la base de datos relacional en 3FN y los archivos privados/públicos en Supabase con migraciones versionadas antes de cada arranque (`preDeployCommand`).
  3. Operar los 8 agentes de IA (`AG-01` a `AG-08`), la consulta real al Ministerio de Hacienda CR, PayPal Orders v2 Sandbox y los 3 workflows de `n8n` (`WF-01`, `WF-02`, `WF-03`) con trazabilidad en base de datos.
  4. Garantizar recuperación rápida ante fallos mediante respaldos diarios de Supabase y rollback en un clic en Railway.

---

## 5. Arquitectura de Producción

```mermaid
flowchart LR
  U["Navegador Cliente / Taller (HTTPS)"] --> R["Railway · Contenedor Docker Unificado<br/>Express API + Frontend Vite/React"]
  R --> DB["Supabase PostgreSQL (3FN + RLS)"]
  R --> ST["Supabase Storage<br/>(Catálogo público + Comprobantes/STL privados)"]
  R --> AI["Proveedores IA<br/>DeepSeek · Gemini · Cloudflare Workers AI · HF Hunyuan3D-2 Turbo + BRIA RMBG-2.0"]
  R --> EXT["APIs Externas CR / Pagos<br/>Hacienda CR · PayPal Sandbox · Google OAuth"]
  R -->|"Webhooks HMAC-SHA256"| N8N["n8n en Railway 24/7<br/>(WF-01, WF-02, WF-03)"]
  N8N --> GMAIL["Gmail OAuth2 (Notificaciones y Alertas)"]
```

- **Servicio unificado (Frontend + Backend):** `Dockerfile` multi-etapa compila `frontend/dist` con Node 22 y lo sirve desde `backend/src/server.js`, evitando conflictos de cookies entre dominios y manteniendo `SameSite=Lax` + CSRF estricto.
- **Pre-deploy automatizado:** `railway.json` ejecuta `npm --prefix backend run db:migrate` antes de iniciar el servidor.

---

## 6. Selección de Proveedores
- **Aplicación (Frontend + Backend):** **Railway** (contenedor Docker unificado, HTTPS automático, logs en vivo, rollback por despliegue y pre-deploy command nativo).
- **Base de datos y archivos:** **Supabase** (PostgreSQL gestionado en 3FN con RLS, pooler TLS y Storage con buckets público y privado para comprobantes SINPE, facturas de proveedor y archivos 3D).
- **Automatización de flujos y correos:** **n8n 2.50.11** desplegado en **Railway** (`https://n8n-production-98ae8096.up.railway.app`) ejecutando `WF-01`, `WF-02` y `WF-03` 24/7 mediante webhooks HTTPS firmados con `HMAC-SHA256` y envío vía **Gmail OAuth2**.
- **Agentes de IA:** **DeepSeek** (texto/razonamiento comercial y técnico), **Google Gemini** (soporte multimodal), **Cloudflare Workers AI** (`@cf/black-forest-labs/flux-2-klein-4b` para fondos de campañas) y **Hugging Face Spaces gratuitos** (`Hunyuan3D-2 Turbo` + recorte previo `BRIA RMBG-2.0`, con respaldo automático en `Hunyuan3D-2`, `Hunyuan3D-2.1` y `TRELLIS`, más simulador instantáneo de colores de filamento en Three.js).
- **APIs externas:** **Ministerio de Hacienda CR** (tipo de cambio y verificación de contribuyentes), **PayPal Orders v2 Sandbox** y **Google OAuth 2.0**.

---

## 7. Tabla Comparativa de Proveedores

| Componente | Proveedor elegido | Alternativa 1 | Alternativa 2 | Criterio de decisión |
| :--- | :--- | :--- | :--- | :--- |
| **App Backend + Frontend** | **Railway (Docker unificado)** | Render Web Service | Fly.io | Sin suspensión por inactividad en pruebas, soporte nativo de `preDeployCommand`, rollback inmediato y cookies same-origin sin problemas de CORS. |
| **Base de Datos + Storage** | **Supabase (PostgreSQL + Storage)** | Neon + Cloudflare R2 | AWS RDS + S3 | Reúne PostgreSQL relacional, RLS y Storage privado/público en un solo panel con respaldo gestionado y cero configuración IAM compleja. |
| **Automatización (Workflows)** | **n8n en Railway (24/7)** | Make.com | Zapier | Permite exportar los 3 workflows en `.json` dentro del repositorio (`n8n/`), validar firma `HMAC-SHA256`, operar 24/7 sin depender de una PC encendida y sin límites artificiales por operación. |
| **LLM Agentes Comerciales** | **DeepSeek + Gemini** | OpenAI GPT-4o | Anthropic Claude | Costo por millón de tokens hasta 10x menor, manteniendo tope mensual configurable (`AI_ADVISOR_MONTHLY_BUDGET_USD=15`). |
| **Imágenes de Campañas** | **Cloudflare Workers AI (FLUX Klein)** | Gemini Image Paid | Stability AI | Costo mínimo por mosaico cubierto en gran parte por cuota gratuita y aislamiento detrás de un Worker con token secreto. |

---

## 8. Estimación de Costos Mensuales
Tipo de cambio referencial (Hacienda CR, 15/12/2026): ₡445 / USD.

| Rubro | Plan / Uso estimado | Costo mensual USD | Costo aprox. CRC |
| :--- | :--- | :---: | :---: |
| **Railway (App + n8n)** | Servicio Docker unificado + servicio `n8n` (plan Hobby) | \$5.00 – \$7.00 | ₡2 225 – ₡3 115 |
| **Supabase (Free / Pro inicial)** | PostgreSQL + Storage (< 500 MB DB, < 1 GB archivos) | \$0.00 (escala a \$25 en Pro) | ₡0 |
| **Agentes IA (DeepSeek + Gemini)** | Consumo controlado con tope mensual (`AI_ADVISOR_MONTHLY_BUDGET_USD`) | \$1.00 – \$3.00 (tope \$15) | ₡445 – ₡1 335 |
| **Cloudflare Workers AI + Hugging Face 3D** | Cuota gratuita diaria (anuncios + Hunyuan3D-2 Turbo + BRIA RMBG-2.0) | \$0.00 | ₡0 |
| **APIs Hacienda CR / PayPal Sandbox / Google OAuth** | Acceso oficial sin cargo fijo | \$0.00 | ₡0 |
| **Total estimado arranque** | Operación inicial completa 24/7 | **\$6.00 – \$10.00 / mes** | **₡2 670 – ₡4 450 / mes** |

---

## 9. Variables de Entorno en Producción
Se listan exclusivamente los nombres configurados en Railway (sin valores ni secretos). Referencia de plantilla en `backend/.env.example`.

- **Entorno y CORS:** `NODE_ENV`, `PORT`, `COOKIE_SECURE`, `FRONTEND_ORIGINS`, `CORS_ORIGIN`, `FRONTEND_ORIGIN`, `PUBLIC_APP_URL`
- **Base de datos y Supabase:** `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_PRIVATE_BUCKET`
- **Seguridad y sesiones:** `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `MFA_ENCRYPTION_KEY`, `CSRF_SECRET`
- **OAuth y pagos:** `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_BASE_URL`
- **Agentes IA y multimedia:** `DEEPSEEK_API_KEY`, `DEEPSEEK_MODEL`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `CAMPAIGN_IMAGE_MODEL`, `CAMPAIGN_IMAGE_WORKER_URL`, `CAMPAIGN_IMAGE_WORKER_TOKEN`, `CAMPAIGN_IMAGE_INPUT_TILE_USD`, `CAMPAIGN_IMAGE_OUTPUT_TILE_USD`, `HUGGINGFACE_TOKEN`, `AI_ADVISOR_MONTHLY_BUDGET_USD`
- **Webhooks n8n y correo:** `N8N_BASE_URL`, `N8N_WEBHOOK_SECRET`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`

---

## 10. Base de Datos y Almacenamiento en Producción
- **Motor:** PostgreSQL gestionado en Supabase (conexión TLS vía pooler en puerto `6543`, ORM Sequelize en todo el CRUD).
- **Normalización (3FN):** tablas independientes para usuarios, roles (`roles`, `user_roles`), sesiones/refresh tokens, MFA (`user_mfa`), direcciones CR (`user_addresses`), catálogo (`products_3d`, `supplies`, `inventory_movements`), cotizaciones (`quote_requests`, `request_attachments`, `quotes`), pedidos y pagos (`orders`, `order_items`, `payments`), proveedores (`supplier_invoices`), campañas (`campaigns`), comunidad (`product_reviews`, `product_questions`), gobernanza Ley 8968 (`privacy_consents`, `account_deletion_requests`) y auditoría (`audit_logs`, `ai_agent_logs`, `n8n_webhook_logs`).
- **Migraciones versionadas:** `backend/db/schema.sql` + `backend/db/migrations/002` a `010` (`008_legal_evidence`, `009_filament_subtypes`, `010_supply_usage_scope`, `010_privacy_cleanup`), ejecutadas idempotentemente con `npm --prefix backend run db:migrate`.
- **Almacenamiento:**
  - Bucket público de Supabase Storage para fotos aprobadas del catálogo.
  - Bucket privado (`vertice-private`) para comprobantes SINPE, facturas de proveedores, adjuntos `.STL`/`.3MF`/`.GLB` y variantes creativas de campañas, entregados solo mediante validación de permisos y URL firmada/proxy en backend.

---

## 11. Proceso de Despliegue Automático desde `main`
1. Todo desarrollo entra por ramas `feature/...` o `fix/...` mediante Pull Request hacia `develop`, donde GitHub Actions (`.github/workflows/ci.yml`) ejecuta `oxlint`, `tsc -b && vite build` y las suites unitarias de Jest.
2. Validado en `develop`, se abre Pull Request `develop -> main` y se realiza merge con autorización del responsable.
3. Railway detecta el push a `main`, construye la imagen con el `Dockerfile` multi-etapa, ejecuta `npm --prefix backend run db:migrate` en `preDeployCommand` y levanta `node backend/src/server.js`.
4. Railway valida `GET /api/v1/health` (timeout 60 s) antes de conmutar el tráfico a la nueva versión sin caída del servicio.

---

## 12. Dominio y HTTPS
- **URL pública vigente:** `https://vertice-cr.up.railway.app` con certificado TLS/HTTPS gestionado y renovado automáticamente por Railway.
- **Forzado de seguridad de transporte:** encabezado `Strict-Transport-Security: max-age=31536000; includeSubDomains` y directiva CSP `upgrade-insecure-requests`.
- **Escalabilidad de dominio propio:** al adquirir un dominio personalizado (ej. `verticecr.com`), se agrega un registro `CNAME` apuntando al servicio en Railway y se actualizan `FRONTEND_ORIGINS`, `CORS_ORIGIN` y `GOOGLE_REDIRECT_URI`.

---

## 13. Seguridad en Producción
Controles verificados en código (`backend/src/middlewares/` y `backend/src/services/`):
- **Autenticación y contraseñas:** hashing con `bcrypt`, política de contraseñas fuertes con verificación HIBP, MFA TOTP real con códigos de recuperación y cifrado de secreto (`MFA_ENCRYPTION_KEY`).
- **Sesiones seguras:** Access JWT (15 min) + Refresh Token rotatorio (7 días) en cookies `HttpOnly`, `Secure` y `SameSite=Lax` (cero tokens en `localStorage`).
- **Protección CSRF y orígenes:** patrón Double Submit Cookie (`X-CSRF-Token`) + validación estricta de `Origin` en todas las rutas mutadoras.
- **Autorización por rol y propiedad:** middleware `requierePermiso` (RBAC: `admin`, `taller`, `auditor`, `cliente`) + validación ABAC en recursos propios devolviendo `401`/`403` reales.
- **Cabeceras y validación:** `helmet` con CSP, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, rate limiting por ruta, validación de entrada con `zod`, protección anti-SSRF (`ssrfGuard.js`) y validación binaria de `.STL`/`.3MF`.
- **Seguridad IA y Gobernanza (Ley 8968):** escudo Dante (`AG-08`) contra prompt injection con alertas por `WF-03`, registro de consentimientos legales y flujo real de eliminación/anonimización de cuenta en Mi Perfil.

---

## 14. Estrategia de Respaldos
- **Base de datos PostgreSQL (Supabase):** respaldos automáticos diarios gestionados por Supabase más exportación lógica manual previa a cada hito o migración mayor mediante `pg_dump` en formato custom (`.dump`) almacenado fuera del repositorio.
- **Código y migraciones:** versionados en GitHub (`main` y `develop`) con historial completo de migraciones SQL (`backend/db/migrations/`) y scripts de seed reproducibles (`backend/src/db/seedSequelize.js`).
- **Workflows n8n:** exportados como archivos `.json` dentro de `n8n/` (`WF-01`, `WF-02`, `WF-03`) para restauración inmediata en cualquier instancia de `n8n`.
- **Prueba de restauración:** se valida la integridad de esquemas y conexión con `npm --prefix backend run db:verify` y la suite de integración `npm --prefix backend test`.

---

## 15. Monitoreo y Logs
- **Disponibilidad:** healthcheck automático de Railway cada despliegue en `GET /api/v1/health` con política de reinicio `ON_FAILURE` (hasta 5 reintentos).
- **Logs de infraestructura:** consola centralizada de Railway (logs de build, pre-deploy de migraciones y HTTP/errores de runtime).
- **Observabilidad propia en el panel (`/panel/auditoria` y `/panel/agentes`):**
  - Bitácora de auditoría OWASP A09 (`audit_logs`) exportable a CSV.
  - Monitor de consumo IA (`ai_agent_logs`) con modelo usado, tokens de entrada/salida, latencia, costo USD mensual y gráficos por agente y por día.
  - Registro de webhooks `n8n` (`n8n_webhook_logs`) con código HTTP, estado de entrega y reintento manual desde el panel.
- **Alertas activas al correo del taller (`VERTICE_ADMIN_EMAIL`):** stock bajo (`WF-02`), ataques bloqueados por Dante (`WF-03`) y resumen diario/semanal operativo (`WF-01`).

---

## 16. Plan de Reversión (Rollback)
Ante una regresión detectada tras desplegar en `main`:
1. **Reversión inmediata en Railway (< 2 minutos):** en *Deployments*, seleccionar el último despliegue estable previo y ejecutar **Rollback** para restaurar la imagen Docker anterior.
2. **Reversión en Git:** ejecutar `git revert <commit_del_merge>` sobre `main` (nunca `git push --force`) para alinear el código con la versión estable.
3. **Contingencia en base de datos:** las migraciones en `backend/db/migrations/` son aditivas (`IF NOT EXISTS`) para preservar compatibilidad hacia atrás con la versión previa. Si una migración altera datos críticos, se restaura el respaldo lógico previo de Supabase antes de reabrir tráfico.
4. **Verificación post-rollback:** comprobar `GET /api/v1/health`, login, catálogo y checkout SINPE/PayPal antes de dar por cerrado el incidente.

---

## 17. Pruebas Posteriores sobre la URL Pública (8 Evidencias)
> **Nota operativa:** insertar aquí las 8 capturas tomadas sobre `https://vertice-cr.up.railway.app` (desplegado desde `main`) con `n8n` activo antes de exportar el PDF final.

| # | Prueba obligatoria | Ruta / Acción en URL pública | Estado | Captura |
| :-: | :--- | :--- | :---: | :--- |
| 1 | Carga correcta en PC y móvil (`390 px`) | `/` y `/tienda` en escritorio y emulación 390 px | Pendiente captura | `[Insertar captura 1A PC y 1B Móvil]` |
| 2 | Registro y login encriptado (`bcrypt` + cookies `HttpOnly`) | `/acceso` + DevTools Network/Application mostrando cookies `HttpOnly` | Pendiente captura | `[Insertar captura 2]` |
| 3 | Vistas y rutas protegidas por rol (`401`/`403` real) | `/panel` como `admin`/`taller` vs acceso bloqueado como `cliente` | Pendiente captura | `[Insertar captura 3]` |
| 4 | Agentes de IA operando en producción | `/panel/agentes` (gráficos de tokens/modelos) + chat `AG-02` / `AG-03` | Pendiente captura | `[Insertar captura 4]` |
| 5 | APIs externas reales actualizadas | Tipo de cambio y verificación de cédula Hacienda CR en `/panel/cotizaciones` o `/panel/proveedores` | Pendiente captura | `[Insertar captura 5]` |
| 6 | Los 3 workflows de `n8n` ejecutándose | Ejecuciones `200` en `n8n` y correos recibidos de `WF-01`, `WF-02` y `WF-03` | Pendiente captura | `[Insertar captura 6]` |
| 7 | Páginas legales + eliminación/anonimización de cuenta (Ley 8968) | `/privacidad`, `/terminos` y baja de cuenta de prueba en `/mi-perfil` | Pendiente captura | `[Insertar captura 7]` |
| 8 | HTTPS activo sin exponer credenciales | Candado TLS + respuesta de cabeceras (`HSTS`, `CSP`) + consola limpia sin secretos | Pendiente captura | `[Insertar captura 8]` |

---

## 18. Limitaciones, Riesgos y Conclusiones
- **Limitaciones y riesgos actuales:**
  - **Cuota compartida en Spaces gratuitos de generación 3D:** Hugging Face ZeroGPU aplica límites temporales de GPU en horas pico. Mitigación: motor liviano `Hunyuan3D-2 Turbo` (~15 s), respaldo automático entre 4 Spaces gratuitos, carga manual de `.GLB` y simulador local de colores de filamento en Three.js sin llamadas externas.
  - **Pasarela en modo Sandbox:** PayPal opera en `api-m.sandbox.paypal.com` para evaluación académica; antes de cobros reales se cambian credenciales y URL a producción.
  - **Cuota de modelos IA gratuitos/bajo costo:** dependiente de disponibilidad externa; mitigado con fallback determinístico en todos los agentes y presupuesto mensual con pausa global desde `/panel/agentes`.
- **Conclusiones:** Vértice CR cumple con una arquitectura full-stack desacoplada, segura y desplegada bajo HTTPS con trazabilidad contable, fiscal (IVA 13 % y Hacienda CR), de inventario (Kardex con separación tienda/taller y taxonomía de 13 subtipos FDM) y de gobernanza de datos (Ley N.° 8968 con baja verificable y limpieza de adjuntos). Las 29 suites automatizadas de Jest y el despliegue controlado desde `main` dejan el sistema listo para operación real del taller y evaluación final.
