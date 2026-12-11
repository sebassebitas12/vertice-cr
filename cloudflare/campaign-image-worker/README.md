# Worker de imágenes para campañas

Este Worker procesa únicamente imágenes de referencia del catálogo público aprobado y las envía a Cloudflare Workers AI para crear una escena publicitaria. El titular, precio y logo se superponen después desde la aplicación. La generación queda como borrador hasta que una persona la aprueba.

## Configuración

1. En Cloudflare, desplegá este Worker con el binding de Workers AI activado.
2. Guardá dos valores como secretos del Worker: `API_TOKEN` (un valor aleatorio compartido con Railway) y `SUPABASE_URL` (la URL pública del proyecto).
3. Configurá en Railway:
   - `CAMPAIGN_IMAGE_WORKER_URL`: URL HTTPS del Worker.
   - `CAMPAIGN_IMAGE_WORKER_TOKEN`: el mismo `API_TOKEN`.
   - `CAMPAIGN_IMAGE_MODEL`: identificador del modelo, por ejemplo `@cf/black-forest-labs/flux-2-klein-4b`.
   - `CAMPAIGN_IMAGE_INPUT_TILE_USD` y `CAMPAIGN_IMAGE_OUTPUT_TILE_USD`: tarifas por mosaico que aparecen en la documentación de Cloudflare.
4. No guardés el token en el repositorio ni lo compartás por chat.

El Worker valida que cada URL pertenezca al bucket público `catalog-media` del mismo Supabase configurado. Antes de llamar el modelo, Cloudflare reduce cada referencia a menos de 512 × 512 px, que es el máximo admitido por FLUX.2 Klein 4B.

## Límites y costo

Workers AI incluye 10.000 Neurons diarios sin costo en los planes Free y Paid; la cuota se restablece a las 00:00 UTC. En el plan Free, las solicitudes que superen la cuota diaria fallan hasta el reinicio. Cloudflare Images incluye 5.000 transformaciones únicas gratis al mes; en el plan Paid, el exceso cuesta USD 0,50 por cada 1.000 transformaciones.

El costo que registra Vértice es una estimación con tarifas oficiales por mosaico. La cuota gratuita puede cubrirlo; el uso real de Neurons y transformaciones se revisa en Cloudflare. La generación no publica campañas ni modifica las fotos aprobadas del catálogo.
