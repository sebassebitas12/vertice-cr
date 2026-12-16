# Preferencias de Diseño, UX y Lenguaje — Sebastián (Base para Vértice CR y proyectos)

Reglas explícitas de lo que **SÍ** y lo que **NO** le gusta a Sebastián en interfaces y experiencia de usuario. Consultar antes de diseñar o construir pantallas para **Vértice CR** o cualquier herramienta para usuarios no técnicos.

---

## 1. Reglas de NO hacer (bloqueantes)

1. **PROHIBIDO teletransportar hacia abajo al tocar un botón.**
   - Nunca usar botones o banners con anclas (`#seccion`, `Ir abajo ↓`, `Ver pendientes ↓`) que hagan saltar la página hacia abajo.
   - Si en pantallas pequeñas o medianas hay dos paneles que ya no caben lado a lado, usar **pestañas en su mismo lugar (tabs)** para cambiar de vista sin mover el scroll.
2. **PROHIBIDO dejar textos cortados o incompletos.**
   - Ningún `<select>`, placeholder, título, tarjeta o botón puede cortarse a mitad de palabra (`(recomend`, `o ajuste`).
   - Redactar textos cortos, concretos y comprobar que quepan holgados tanto en PC como en celular (`390 px`).
3. **PROHIBIDO dejar casillas abiertas a basura.**
   - Si un campo es una medida (`cm`), un monto en colones (`₡`), un teléfono, un porcentaje o una cantidad de sesiones, **no debe permitir escribir letras ni texto inválido**.
   - Mostrar la unidad fija integrada en la casilla (`₡`, `cm`, `@`, `%`) y bloquear caracteres inválidos mientras se escribe.
   - Para datos repetitivos (como zona del cuerpo, categorías o estados), ofrecer opciones seleccionables listas para tocar en celular.
4. **PROHIBIDO usar palabras confusas, extranjerismos o jerga técnica en la interfaz.**
   - Evitar términos que un usuario tico cotidiano no usa o no entiende de inmediato (ej.: *"seña"*, *"CTA"*, *"Kanban"*, *"CAC"*, *"Bitácora"*, *"Peso"*, *"Auto-seguimiento"* sin contexto).
   - Usar lenguaje **muy expresivo, natural y directo**: *"Adelanto para apartar cita (SINPE)"*, *"Qué debe hacer quien lo vea"*, *"Clientes por paso"*, *"Costo en anuncios por cita"*, *"Notas e historial"*, *"Ocultar nombres"*.
5. **PROHIBIDO desperdiciar pantalla ni camuflar botones.**
   - Cuando se filtra una sola categoría o etapa, expandir las tarjetas a todo el ancho en cuadrícula (nunca dejar una columna flaca con 70 % de pantalla vacía).
   - Los botones secundarios dentro de tarjetas deben tener contraste propio, jamás el mismo fondo que la tarjeta.
   - Barras de scroll oscuras y sutiles en modo oscuro (nunca las barras grises/blancas por defecto de Windows).
6. **PROHIBIDO el "layout rígido" sin espacio.**
   - El menú lateral en PC debe poder **contraerse y expandirse** para ganar espacio horizontal.
   - En celular, usar **barra inferior cómoda para el pulgar** + menú lateral deslizable (drawer), y convertir cualquier tabla en tarjetas apiladas.

---

## 2. Reglas de SÍ hacer (estándar esperado)

- **Claridad en 3 segundos:** Cualquier persona sin formación técnica debe entender qué hace cada casilla y cada pantalla con solo leerla, usando ayudas cortas de 1 línea cuando un concepto lo requiera.
- **Mobile-first real:** Diseñar asumiendo que el dueño del negocio trabaja desde el celular entre clientes, con botones amplios (`>= 44 px`), copiado en 1 toque y cero tablas que se salgan de la pantalla.
- **Control humano visible:** Cuando exista IA, dejar claro qué hace y que nunca publica ni envía nada sin permiso del usuario.
- **Al cambiar de ruta:** Mostrar la nueva pantalla desde arriba (pero nunca hacer saltos bruscos dentro de la misma pantalla).
