# Auditoría del panel administrativo

Revisión del código de las diez rutas, las capturas compartidas y las referencias visuales de Inicio, Cotizaciones e Inventario. Los cambios de esta revisión están en la rama `fix/detalle-cotizaciones-y-auditoria-panel`. Queda pendiente comprobar la interfaz autenticada en escritorio y a 390 px, en ambos temas.

## Qué debería verse primero

| Pantalla | Orden visual recomendado | Decisión de esta revisión |
| --- | --- | --- |
| Inicio | Trabajo pendiente → solicitudes recientes con foto → alertas y entregas → resumen de ventas. Los módulos de contexto van al lado en escritorio y debajo de la cola en móvil. | Se conservan los indicadores y las tarjetas recientes con enlace directo. Pendiente medir cuánto espacio quitan los indicadores antes del primer caso a 390 px. |
| Pedidos y pagos | Filtros → foto, nombre y estado → monto y siguiente acción. En detalle, el comprobante manda mientras se valida SINPE. Al pasar a producción, mandan la referencia y el avance. | Se conserva la fila con foto y la vista de gestión. El fondo uniforme y las capas del panel corrigen la competencia visual de la cabecera con el detalle. Pendiente comparar “Gestionar” con el verbo de cada etapa. |
| Cotizaciones | Cola con estado → referencia → cálculo → total y envío. En pantallas estrechas, primero la cola y luego una pantalla para el caso elegido. | Se separó la navegación en pantallas estrechas. El rechazo exige elegir un motivo y muestra lo que recibirá el cliente. Pendiente probar descripciones largas y volver a la cola con historial de navegación. |
| Catálogo e inventario | Pestaña por tarea → búsqueda y stock → foto, nombre y unidades → ajuste. En Kardex, el movimiento y su origen deben tener el mayor peso. | Se conservan tabla, tarjetas móviles y separación de insumos, piezas y Kardex. Se unificó el fondo de las ventanas. Pendiente revisar que la alerta y el conteo se entiendan aun sin distinguir el color. |
| Proveedores y facturas | Proveedor seleccionado → facturas y estado → documento y líneas → confirmación. El total y la cantidad que entrará a bodega deben verse juntos antes de confirmar. | Se conserva la elección de proveedor y el detalle de líneas. Se unificó el fondo de la ventana. Pendiente comprobar el orden con facturas largas y con datos por confirmar. |
| Costos y reportes | Período → ingresos, costos y margen → gráfico → desglose o exportación. Cada serie necesita nombre y monto legible. | Se conserva la estructura porque ya separa resumen y detalle. Revisar el gráfico horizontal a 390 px y comprobar que los importes se puedan leer sin pasar el cursor. |
| Campañas | Campaña y objetivo → vista previa del anuncio → variantes → aprobación y exportación. El texto y la imagen deben verse juntos al decidir. | Se conserva el kit UTM y de texto de Lucas. La vista previa y la API de imágenes quedan como trabajo posterior de campañas. |
| IA y Seguridad | Indicadores y alertas que requieren acción → consumo por modelo → detalle del agente o incidente. | Se conserva la gráfica y el historial. Pendiente reducir lo que hay que recorrer antes de llegar a una alerta y comprobar que modelo y nombre de agente se distingan. |
| Auditoría | Tipo y período → lista con actor, evento y resultado → detalle. En correos, primero destinatario operativo y estado, después error y reintento. | Se conserva la lista con detalle y el área de correos. Pendiente simplificar etiquetas técnicas y probar el recorrido de un rechazo fallido hasta su reintento. |
| Configuración | Ajustes por tarea → valores y unidades → guardado. En correos, el destino y el estado de la prueba deben quedar junto a su acción. | Se conservan las áreas General y Correos porque resuelven tareas distintas. Se unificó el fondo de sus ventanas. Pendiente verificar legibilidad a 390 px y el foco del primer campo inválido. |

## Reglas para comprobar en pantalla

- El elemento activo se reconoce por fondo, borde o peso de texto, además del color. Una tarjeta informativa mantiene su fondo al pasar el cursor.
- Las ventanas de edición deben cubrir la cabecera y la barra móvil con la misma capa. El patrón del taller queda detrás de las superficies de trabajo.
- Cada fila muestra primero su identidad y estado. Una foto identifica la pieza o producto real. Si falta, se usa el icono correspondiente en lugar de una foto de otro artículo.
- A 390 px, ningún botón crítico puede quedar detrás de la navegación inferior. Los textos largos deben envolver y los filtros deben mostrar cuál está activo.
- Verificar tema claro y oscuro con la misma solicitud, un pedido SINPE, stock bajo, una factura con varias líneas y un evento de correo fallido. Revisar teclado, foco, estados vacíos y mensajes de error.

## Rechazo de una cotización

El taller elige el motivo y confirma en **Rechazar y avisar**. El servidor registra el rechazo antes de pedir el envío. WF‑01 recibe el evento de rechazo, envía el motivo al correo de la cuenta y enlaza al detalle de la solicitud. Si Gmail no confirma, la cotización queda rechazada y Auditoría permite revisar y reintentar el mensaje.

Para habilitarlo en producción, desplegar el código y reimportar y publicar el WF‑01 del repositorio. Probar un rechazo autorizado y comprobar el mensaje en la bandeja del cliente. La compilación y las pruebas locales no certifican recepción.
