# Activar el estudio creativo de Campañas

1. En Railway, ingresá a **Settings → Deploy → Pre-deploy Command** en el servicio de Vértice y poné `npm --prefix backend run db:migrate` antes de desplegar el PR. La migración `005_campaign_creative_assets.sql` agrega un espacio para las referencias a imágenes en las campañas existentes. [Guía de Railway](https://docs.railway.com/deployments/pre-deploy-command)
2. En Railway, conservá `GEMINI_API_KEY` y agregá `GEMINI_CAMPAIGN_IMAGE_MODEL=gemini-3.1-flash-lite-image` y `GEMINI_CAMPAIGN_IMAGE_ESTIMATED_USD=0.035`. La clave debe pertenecer a un proyecto con acceso de pago al modelo. El costo configurado es una referencia interna por variante y se muestra como estimado. Verificá el precio vigente en [Google AI Studio](https://aistudio.google.com/docs/models/gemini-3.1-flash-lite-image#pricing).
3. En **Campañas → Estudio de anuncios**, seleccioná una campaña. Indicá público e idea si querés afinar el anuncio. Elegí formato y estilo, generá una variante y revisá el modelo y los tokens que devolvió Gemini. Solo al elegirla aparece como imagen elegida de la campaña.
4. Descargá la imagen y copiá el texto y el enlace desde **Campos para copiar en Meta Ads**. El estudio prepara el material para que lo revisés antes de subirlo desde Meta Ads Manager.

Las imágenes se guardan en el bucket privado de Supabase y la API exige rol administrador. Se reutiliza el control de pausa y presupuesto de IA comercial. El estudio mantiene hasta ocho variantes por campaña. Las variantes sin elegir se pueden descartar. La generación de imágenes no está habilitada mientras falten sus variables.

## Fotos reales como referencia

En el Estudio de anuncios, abrí **Elegir fotos de referencia**, buscá una pieza o insumo y elegí de una a tres fotos. Un mismo producto puede aportar varios ángulos. Gemini recibe las fotos junto con el texto para componer el anuncio alrededor del producto. Revisá que respete sus detalles visibles antes de usar la variante. Podés seguir generando solo con texto.

Railway ejecuta las migraciones con el `preDeployCommand` del repo. Si el servicio actual devuelve un error y todavía usa el PR #61, verificá que el comando manual figure en el despliegue que estás viendo y buscá el resultado de `005_campaign_creative_assets.sql` en el log de pre-deploy.
