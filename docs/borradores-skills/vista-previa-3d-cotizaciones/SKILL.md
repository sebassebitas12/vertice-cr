---
name: vista-previa-3d-cotizaciones
description: Prepara y verifica vistas previas 3D para cotizaciones de Vértice CR a partir de fotos, descripciones o vistas de planos técnicos. Usala al probar el generador orquestado por API o revisar su GLB antes de mostrarlo al cliente.
---

# Vista previa 3D para cotizaciones

Aplicá el [plan del cotizador](../../COTIZACIONES-VISTA-PREVIA-3D.md) para elegir el caso de prueba y registrar su resultado.

1. Si hay STL o 3MF aportado por el cliente, abrilo como referencia principal. Si falta ese modelo, identificá el objeto, sus rasgos visibles y el cambio que pide el texto. Registrá de dónde sale cada medida. Si una cota no se puede leer, pedí el dato o dejalo pendiente.
2. Elegí la ruta de la API según la entrada real. Para foto más texto, verificá que el campo de texto condicione la geometría en ese flujo. Si solo cambia el acabado, registrá ese alcance. El LLM puede ordenar las instrucciones y señalar contradicciones. La API 3D genera la malla.
3. Asigná el trabajo a la cotización y guardá el ID del proveedor para consultar el estado antes de reenviar. Registrá el modelo, los insumos usados, el tiempo y el consumo cuando el proveedor lo informe.
4. Descargá el GLB y abrilo en el visor. Comprobá la silueta por varios ángulos y compará los rasgos de montaje con las referencias. En un caso combinado, verificá tanto la fidelidad a la foto como el cambio pedido en el texto. Reportá por separado archivo válido, semejanza visual y medidas verificadas.
5. Guardá la malla como **Vista previa generada con IA**. Si falla la geometría, anotá el rasgo que falló. Las medidas y tolerancias para fabricar requieren revisión del taller antes de que el cliente use la vista previa aprobada.
