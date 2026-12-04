---
name: curacion-catalogo-3d
description: >-
  Procedimiento obligatorio para buscar, revisar visualmente, marcar y sincronizar
  fotos reales del catálogo de piezas 3D e insumos de Vértice CR en Supabase y Sequelize.
  Usar siempre que se agreguen, corrijan o auditen productos o fotografías de la tienda.
---

# Curación Visual de Catálogo 3D — Vértice CR

## 1. Estándar de calidad obligatorio
- **Mínimo 3 fotos reales, nítidas y coherentes por producto** (`gallery_urls.length >= 3`), con `HTTP 200` verificado (`0` enlaces `404`).
- **Coherencia estricta foto ↔ título ↔ color:** la foto debe mostrar explícitamente la pieza 3D impresa o el insumo exacto del título.
  - Prohibido subir consolas, controles, placas Arduino, llaves Allen o multímetros sin la pieza 3D impresa.
  - Prohibido usar goma escolar (Pritt) como adhesivo 3D, impresoras enteras como lámina PEI, o bobinas grises/azules para filamentos rojos/naranjas/verdes/morados.
- **Variedad comercial real:** balancear juguetes articulados, fidgets conocidos (ej. cubo infinito), figuras coleccionables, stands gaming, gadgets de escritorio, hogar y taller (target inicial ~70 productos individuales).
- **Prohibido usar `GEMINI_API_KEY` u otras APIs para generar imágenes de catálogo.**

## 2. Fuentes permitidas y descartadas
- **Permitidas (verificadas sin Cloudflare `CF=false`):**
  1. Fotos reales propias ya verificadas en el repositorio/respaldo y Supabase.
  2. **MyMiniFactory API v2** (`https://www.myminifactory.com/api/v2/search` usando `MYMINIFACTORY_API_KEY` desde `backend/.env`): fuente principal de modelos 3D e impresiones reales multi-ángulo (`images[]`).
  3. **Openverse API** (`https://api.openverse.org/v1/images/`): fotos reales Creative Commons de impresiones 3D.
- **Descartadas (bloqueadas por Cloudflare `403` — no programar scrapers ni evadir retos):** Thingiverse API, Printables GraphQL, Thangs API y MakerWorld API.

## 3. Flujo obligatorio de revisión y marcado (NUNCA subir a ciegas)
1. **Recolección en staging (`scratch/`):** descargar candidatos desde MyMiniFactory/Openverse guardando metadatos (URL, fuente, título original, resolución) en un manifiesto JSON sin tocar la base de datos.
2. **Hoja de contacto visual:** renderizar con Chrome Headless una grilla con `#SKU`, nombre del producto, categoría/color y todas las fotos candidatas numeradas.
3. **Inspección y marcado obligatorio:** abrir la hoja con `read_file`, inspeccionar cada foto y marcar explícitamente cada candidata en el manifiesto como:
   - `APPROVED` (foto nítida, muestra exactamente la pieza/color del título, sin marcas de agua invasivas), o
   - `REJECTED` + motivo breve (ej. `foto stock sin pieza 3D`, `color incorrecto`, `pieza irreconocible`).
4. **Sincronización limpia (Supabase Storage + Sequelize ORM):**
   - Subir a `catalog-media` **únicamente** fotos con estado `APPROVED` (nunca hotlinks externos sin verificar).
   - Actualizar `products_3d` y `supplies` solo mediante modelos Sequelize.
   - Mantener `is_published = false` (o `is_active = false`) en cualquier producto que todavía no alcance el estándar aprobado, evitando incoherencias visibles en la tienda.
5. **Auditoría final post-sync:** generar la hoja de contacto leyendo directo desde `/api/v1/products` y `/api/v1/supplies` y confirmar visualmente `0` fotos rotas y `100 %` coherencia.
