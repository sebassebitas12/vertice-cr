# Generar una vista 3D desde una cotización

1. En Railway, configurá `HUGGINGFACE_TOKEN` en el backend.
2. Abrí una cotización pendiente que tenga una foto y no tenga un modelo del cliente.
3. En **Vista 3D del taller**, seleccioná la referencia y verificá que el cliente autorizó compartirla con el Space de Hugging Face y el servicio que procesa el fondo.
4. Elegí TRELLIS o TRELLIS.2 y presioná **Generar y adjuntar a la cotización**. Revisá el GLB que aparece en el visor antes de publicar el presupuesto.

La vista queda guardada con el mismo mecanismo que la carga manual de GLB y se muestra al cliente cuando se publica el presupuesto. Es una aproximación de forma y color. Las medidas y la posibilidad de imprimir la pieza requieren revisión por separado.

Los Spaces comparten el cupo ZeroGPU de una cuenta. El chat de diseño usa el texto, las medidas y las preguntas del taller. Registra los tokens de cada respuesta y no reenvía la foto al modelo de lenguaje. La generación utiliza tiempo de GPU y registra el modelo y el máximo de tiempo previsto.

- [TRELLIS](https://huggingface.co/spaces/trellis-community/TRELLIS)
- [API de TRELLIS.2](https://huggingface.co/spaces/microsoft/TRELLIS.2/agents.md)
- [Cupo de ZeroGPU](https://huggingface.co/docs/hub/spaces-zerogpu)
