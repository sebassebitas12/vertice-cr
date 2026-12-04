# Plan de Catálogo Pro — Vértice CR (Fotos Reales 100 % Verificadas)

Documento operativo para ejecutar después de cerrar el Bloque 3, siguiendo estrictamente el skill `.agents/skills/curacion-catalogo-3d/SKILL.md`.

## 1. Estándar obligatorio
- **Tamaño inicial:** **70 productos individuales** (`~32` piezas 3D + `38` insumos/filamentos).
- **Mínimo 3 fotos reales, nítidas y coherentes por producto** (`gallery_urls.length >= 3`), todas con `HTTP 200` (`0` enlaces `404`).
- **Prohibido usar APIs de generación de imágenes** (`GEMINI_API_KEY` u otras).
- **Prohibido marcas de agua / banners promocionales** (ej. `Flexi Factory`, `MatMire Makes`) y fotos stock sin la pieza 3D impresa (consolas sueltas, llaves Allen sin soporte, Arduino desnudo, goma Pritt, bobinas de otro color).

## 2. Balance de las ~32 piezas 3D (~80 % taller y utilidad · ~20 % gadgets/figuras)

### A. Piezas útiles de taller, electrónica, escritorio, repuestos y hogar (~26 piezas)
- **Ya verificadas de fotos reales propias (10 piezas):**
  1. `P3D-001` Estuche Beyblade X 3-Slot Bicolor (3 fotos reales)
  2. `P3D-005` Soporte de Audífonos de Escritorio Pro (3–4 fotos reales)
  3. `P3D-021` Carcasa Raspberry Pi 5 con Montaje Ventilador (3 fotos reales)
  4. `P3D-032` Florero Escultural Espiral Modo Vaso 20 cm (3 fotos reales)
  5. `P3D-003` Organizador Modular de Cables (3 fotos reales limpias)
  6. `P3D-055` Estación Modular Doble Controles Xbox + Audífonos (`organizador-modular/01..04.webp`, 4 fotos reales)
  7. `P3D-067` Placa de Escritorio Personalizada Bicolor (`placa-escritorio/01..04.webp`, 4 fotos reales)
  8. `P3D-068` Llaveros Personalizados Multicolor (`llavero-personalizado/01..02.webp` + completar 3.ª real)
  9. `P3D-069` Organizador Compacto de Llaves Panal (`organizador-llaves/01..02.webp` + completar 3.ª real)
  10. `P3D-036` Engranaje de Repuesto Reforzado PETG/ASA (`pieza-engranaje-repuesto.jpg` + Openverse reales)
- **Ya aprobadas de MyMiniFactory API v2 Tanda 1 (6 piezas, 0 marcas de agua):**
  11. `ID:34864` Brazo Articulado Modular para Celular / Cámara (8 fotos)
  12. `ID:30162` Base Ajustable Nintendo Switch (9 fotos)
  13. `ID:30031` Soporte Pared para Control Pro Gaming (3 fotos)
  14. `ID:21798` Mini Stand Llavero para Celular (7 fotos)
  15. `ID:39132` Maceta Geométrica Facetada (3 fotos)
  16. `ID:40704` Florero Escultural Bicromático 3D (12 fotos)
- **Pendientes de Tanda 2 en MyMiniFactory API v2 (10 piezas de taller/utilidad):**
  - Gavetero modular / Gridfinity (`gridfinity drawer organizer`)
  - Rack vertical de llaves Allen métricas (`allen hex key holder`)
  - Organizador de herramientas y calibrador (`workshop tool holder`)
  - Carcasa protectora Arduino Uno / ESP32 (`arduino uno case`)
  - Estación sujetacables de soldadura (`soldering clamp holder`)
  - Elevador ergonómico para laptop (`laptop stand 3d print`)
  - Bandeja/clips ocultacables bajo escritorio (`under desk cable tray`)
  - Adaptador portavasos / soporte manubrio bici ASA (`bike mount` / `cup holder`)
  - Gabinete intemperie electrónica ASA (`project enclosure box`)
  - Maceta autorriego doble cámara (`self watering planter`)

### B. Selección puntual de gadgets, gaming y figuras (~6 piezas)
- `ID:19395` Cubo Fidget Articulado Print-in-Place (6 fotos `APPROVED`)
- `ID:78918` Figura Gato Bicolor Ensamblable Low-Poly (5 fotos `APPROVED`)
- `ID:25843` Base Exhibición Control Gaming (14 fotos `APPROVED`)
- Pulpo Articulado Flexi (4 fotos reales Openverse)
- Lámpara Escultural 3D Luz Cálida (fotos reales Openverse / MyMiniFactory)
- Torre de Dados D&D sin marcas de agua (MyMiniFactory Tanda 2 + `torre-dados/01.webp`)

## 3. Insumos y filamentos (38 SKUs)
- Reparar las `6` URLs `404` detectadas (`ABS-WHT`, `ABS-ORG`, `ASA-WHT`, `TPU-CLR`, `TPU-RED`).
- Reemplazar fotos de goma escolar Pritt y fotos de impresora en láminas PEI por fotografías reales de lámina PEI dorada, adhesivo 3D, spray y sílica gel naranja.
- Alinear cada bobina de filamento con fotos reales de su color exacto (12 colores) mediante Openverse/Wikimedia/fotografía real verificada.

## 4. Pipeline técnico de ejecución
1. Correr buscador MyMiniFactory API v2 (`MYMINIFACTORY_API_KEY` en `backend/.env`) guardando candidatos en `scratch/mmf-tanda2.json`.
2. Renderizar hoja de contacto con Chrome Headless y marcar manualmente cada foto como `APPROVED` o `REJECTED` (con motivo).
3. Ejecutar `backend/src/db/syncCatalogPro.js`:
   - Sube únicamente imágenes `APPROVED` al bucket público `catalog-media` en Supabase Storage.
   - Actualiza `products_3d` y `supplies` usando **Sequelize ORM**.
   - Marca `is_published = false` en cualquier producto que no cumpla `>= 3` fotos aprobadas.
   - Verifica `HTTP 200` en 100 % de las URLs y genera la hoja de contacto final post-sync.
