# Generador de vista previa 3D del cotizador

## Qué verá el cliente

La cotización se guarda con sus referencias y sigue su revisión normal. Si el cliente adjunta un STL o 3MF, el visor usa ese archivo y la generación queda deshabilitada. Si envía fotos, texto o un PDF técnico sin modelo, la cotización puede incorporar una vista giratoria con la etiqueta **Vista previa generada con IA**. El precio y el archivo para fabricar se definen después de la revisión del taller.

Ejemplo: una persona necesita una tapa de motor y adjunta una foto, escribe lo que debe cubrir y agrega un plano en PDF. La vista previa puede mostrar la forma aproximada. La posición de los tornillos, el encaje y el espesor se verifican con el plano y las medidas de la pieza antes de fabricar.

## Cómo se transforma cada entrada

| Lo que envía el cliente | Preparación | Generación |
| --- | --- | --- |
| Una a cuatro fotos | Usar fotos del mismo objeto. Pedir varios ángulos cuando haya caras ocultas. Mantener la descripción y las medidas declaradas junto a las fotos. | Usar la ruta de imagen a 3D. Si el proveedor permite texto junto con las imágenes, usarlo para guiar la generación según el alcance documentado de ese campo. |
| Solo texto | Extraer del mensaje qué pieza quiere, qué debe hacer y qué datos faltan. Si el objeto es ambiguo, pedir una aclaración. | Usar texto a 3D con la descripción. Mostrar el resultado como propuesta visual y pedir las medidas necesarias. |
| PDF técnico | Habilitar el adjunto PDF en el cotizador. En el servidor, leer el texto y renderizar solo las páginas con vistas o dibujos útiles. Guardar el número de página junto con cada imagen y cada medida extraída. | Enviar las vistas del plano por el flujo de fotos. Si el PDF trae únicamente una descripción, usar el flujo de texto. Si las cotas son ambiguas, solicitar confirmación. |
| Fotos o PDF junto con texto | Consolidar las referencias y señalar contradicciones. Las medidas declaradas por el cliente o visibles en el plano quedan separadas de las estimaciones. | Las vistas guían la forma. El texto aporta función y restricciones. Cuando la ruta solo acepte fotos, usar el texto para preparar las referencias y revisar el resultado. |

El PDF requiere una ampliación del formulario y de la validación del backend. El piloto acepta planos, fichas y bocetos de piezas para el taller. Procesar las páginas en el servidor permite enviar al proveedor solo las vistas o el texto necesarios.

## Integración en Vértice CR

1. **Cotización y cola.** Reutilizar la solicitud existente. Inicialmente, el taller usa **Generar vista previa** desde el panel. Tras validar el piloto, encolar automáticamente la solicitud elegible al guardarla, con autorización del cliente para procesar sus archivos. La API devuelve la cotización enseguida.
2. **Trabajo en segundo plano.** Guardar en PostgreSQL el ID de la cotización, la huella de las referencias y el texto, el ID del trabajo externo y su estado. Conservar los estados **en cola**, **generando**, **lista para revisar**, **visible para el cliente** y **fallida**. Si el usuario adjunta un STL o 3MF mientras se genera, el modelo original toma prioridad.
3. **Proveedor.** Implementar un adaptador en el backend para crear el trabajo y consultar su estado. Persistir su ID antes de reanudar consultas. Si hay un timeout tras enviar la solicitud, comprobar el trabajo existente antes de reenviar y evitar cobros dobles. La clave y el modelo se configuran en el servidor. Registrar modelo, tiempo, créditos facturados y tokens en las etapas cuyo proveedor los reporte.
4. **Visor y archivos.** Descargar y validar el GLB, guardar una copia en almacenamiento privado y asociarla a la cotización como vista previa. Ampliar el visor actual con el cargador GLB de Three.js. El taller puede rotar el modelo y comparar la vista con las fotos o el plano antes de habilitarlo al cliente.
5. **Revisión.** Antes de cotizar para fabricación, comprobar escala, medidas, tolerancias, encajes y viabilidad FDM. Para una pieza de ajuste preciso, preparar o corregir el CAD con medidas verificadas. Conservar el archivo original y la vista previa como adjuntos identificables.

## Piloto y criterios de aceptación

- Probar el mismo objeto con una foto y con varias vistas, una pieza descrita solo con texto, y un PDF propio con vistas y cotas.
- Evaluar fidelidad de la forma, calidad de las caras ocultas, tiempo, costo por intento y facilidad de recuperar trabajos fallidos. Comparar el modelo con una pieza medida en el taller.
- Verificar que con STL o 3MF se abra el visor actual, que una falla de la API permita continuar cotizando y que cada cliente solo pueda ver la vista previa aprobada de su propia solicitud.
- Empezar con **Meshy v2** como candidato del piloto. Sus rutas de [varias imágenes a 3D](https://docs.meshy.ai/en/api/v2/multi-image-to-3d) y [texto a 3D](https://docs.meshy.ai/en/api/v2/text-to-3d) son asíncronas y permiten obtener GLB. El campo de texto para textura en la ruta multivista tiene un alcance distinto al de las cotas o la geometría. [Tripo](https://developers.tripo3d.ai/en) es el segundo candidato si el piloto requiere comparar fidelidad o costo.
