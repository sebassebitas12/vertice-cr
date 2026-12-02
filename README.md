# Vértice CR

Plataforma web full-stack para estudio de impresión 3D bajo pedido, cotizaciones personalizadas con fotos y archivos `.STL`/`.3MF`, y tienda de filamentos e insumos en Desamparados, San José, Costa Rica.

- **Estudiante:** Sebastián Flores Miranda (`Desamparados · Individual`)
- **Programa:** FWD Costa Rica — Proyecto Final Full Stack (Nov–Dic 2026)
- **Profesor:** Barry Vega

---

## Estructura del repositorio

```text
vertice-cr/
├── assets/
│   ├── brand/                 # Logos, isotipo V, favicon y fondos 3D oficiales
│   ├── models/gripper/        # 6 archivos .stl para el visor 3D en despiece
│   └── photos/                # Fotografías oficiales de piezas e insumos
├── backend/
│   ├── db/                    # schema.sql (3FN, 21 tablas) y seed.sql
│   ├── src/                   # API Express + Sequelize ORM (en construcción)
│   ├── tests/fixtures-3d/     # Kit de prueba .STL / .3MF (4 fixtures)
│   └── .env.example           # Plantilla limpia de variables de entorno
├── docs/
│   ├── anteproyecto/          # Anteproyecto, Libro de Marca, Anexo y 18 mockups
│   ├── referencias-la-planta/ # Componentes 3D base (Ps3HeroWave, ExplodedStlViewer)
│   └── *.md                   # Descubrimiento, identidad UX, requisitos FWD y seguridad
├── frontend/                  # App React + Vite + TypeScript (en construcción)
├── n8n/                       # 3 workflows exportados WF-01, WF-02, WF-03 (Hito 2)
├── AGENTS.md                  # Reglas obligatorias UX, seguridad y Sequelize
└── HANDOFF-DESARROLLO-VERTICE-CR.md
```

---

## Stack tecnológico

- **Frontend:** React + Vite + TypeScript, identidad visual «La Planta» (`Chakra Petch`, fondo `#161618`, acento `#ff6a1f`, PC + móvil `390 px`), Three.js / R3F para onda 3D y visor STL en despiece.
- **Backend:** Node.js + Express en arquitectura por capas + **Sequelize ORM** + PostgreSQL en **Supabase** (`qbmeattcovfdrosroszz`).
- **Seguridad:** `bcrypt`, Access/Refresh JWT rotatorio en cookies `HttpOnly`, Google OAuth 2.0 PKCE, MFA TOTP, anti-CSRF (`X-CSRF-Token`), RBAC/ABAC (`401`/`403`), Helmet CSP y auditoría inmutable OWASP A09.
- **Integraciones:** API pública del Ministerio de Hacienda CR (tipo de cambio y contribuyentes), PayPal Orders v2 Sandbox, SINPE Móvil, 8 asistentes IA (Gemini + DeepSeek con `moderationGuard` y tope mensual) y 3 flujos n8n (`WF-01`, `WF-02`, `WF-03`).
- **Cumplimiento Costa Rica:** Ley N.° 8968 (PRODHAB / controles ARCO) y Ley N.° 7472 (MEIC / garantías y envíos Correos CR).

---

## Hitos oficiales y flujo Git

- **Hito 1 (Jueves 3 de diciembre de 2026):** Base de datos + Sequelize ORM, Auth/RBAC/CSRF/MFA/OAuth, módulos comerciales end-to-end (Tienda, Stock, Hacienda CR, PayPal Sandbox + SINPE, Cotizaciones con `.STL/.3MF`, Mi cuenta/Direcciones y Panel operativo `10`–`12`).
- **Hito 2 (Miércoles 9 de diciembre de 2026):** Los 8 asistentes de IA (`13`–`16`), Configuración y Auditoría (`17`–`18`), 3 workflows n8n, pruebas unitarias Jest (`npm test`), despliegue público HTTPS y `Plan-de-Produccion-Vertice-CR.pdf`.

### Flujo de ramas
- `main`: rama estable y desplegable.
- `develop`: integración continua de avances.
- `feature/<modulo>` / `fix/<detalle>`: ramas cortas integradas mediante Pull Request hacia `develop` y luego `main`.
- El histórico previo a la reorganización del `01/12/2026` se conserva íntegro en la rama `archive/pre-reorg-2026-12-01`.
