# Vértice CR · Auditoría del 15 de diciembre de 2026

Rama codex/legal-cr-93 sobre develop, incluidos los cambios de los PR #91 y #92. Propuesta para revisión técnica y jurídica. No certifica cumplimiento ni aplica una migración a producción.

## Decisiones y fuentes

- [Ley 8968, arts. 5, 7 y 14](https://www.pgrweb.go.cr/DOCS/NORMAS/1/VIGENTE/L/2010-2019/2010-2014/2011/1153F/DCEF7.HTML). Se informa finalidad, destinatarios y derechos. Registro y alta con Google exigen evidencia separada de privacidad y términos. Una sesión previa no prueba consentimiento. Las cuentas anteriores pueden consultar perfil, exportar datos y reclamar sin aceptar una nueva versión.
- [Decreto 40703, arts. 249 a 259 del texto publicado](https://www.pgrweb.go.cr/DOCS/NORMAS/1/VIGENTE/D/2010-2019/2015-2019/2017/14CAA/11B70F.HTML). Identificación comercial, condiciones, resumen corregible, consentimiento expreso, entrega, reclamos y publicidad voluntaria. El servidor compara el total y registra la compra. La aceptación se vincula al pedido. Falta validar el contenido del comprobante contractual duradero y archivar las versiones publicadas.
- [Orientación MEIC](https://www.meic.go.cr/wp-content/uploads/2025/06/CharlaComercio-electronico-2025.pdf) y [retracto](https://www.meic.go.cr/wp-content/uploads/2024/12/Charla_Comercio-Electronico_01Dic2020.pdf#page=26). Diferenciar defectos y retracto. Validar excepciones de fabricación a medida, cómputo y reembolso con asesoría local y texto consolidado vigente antes de publicar.
- El aviso inferior y sus botones son decisiones de diseño preventivo. La elección local controla únicamente persistencia de idioma, tema y accesibilidad. Las funciones esenciales siguen disponibles. No equivale a consentimiento publicitario.

## Comprobaciones y riesgos pendientes

1. Aplicar primero la migración 008 con el ejecutor transaccional existente en una base de prueba. Validar permisos RLS, registros históricos, altas, reclamos, respuestas y revocación desde otra sesión. Mantener sincronizada la versión de legalService y LegalControls al revisar documentos.
2. Confirmar datos del titular y plazos antes de habilitar ventas. Solo para información pública verificada se admiten PUBLIC_LEGAL_NAME, PUBLIC_LEGAL_ID, PUBLIC_LEGAL_ADDRESS, PUBLIC_LEGAL_EMAIL, PUBLIC_LEGAL_PHONE, PUBLIC_LEGAL_RESPONSE_TIME, PUBLIC_LEGAL_PICKUP_TIME y PUBLIC_LEGAL_SHIPPING_TIME. Sin ellos faltan datos y plazos. El canal autenticado está en Mi perfil → Privacidad y el buzón en Configuración. Comprobar un canal alternativo para personas sin cuenta o tras la baja.
3. La baja sustituye nombre y correo, retira teléfono, contraseña, Google, MFA, llaves de acceso y direcciones, revoca sesiones de renovación y permisos voluntarios. No garantiza anonimización integral. Revisar pedidos, direcciones históricas, adjuntos, reclamos, bitácoras, respaldos y copias en proveedores. Definir responsable y calendario de supresión. La meta de borrado de fotos de la especificación sigue pendiente. No borrar evidencia fiscal indiscriminadamente.
4. La guía admite texto sin enviar fotos. La autorización de visión es puntual, queda registrada para usuarios autenticados y se valida sin historial personal para invitados. La autorización 3D se verifica por solicitud antes de subir la foto. Retirarla no deshace envíos anteriores. Revisar contratos y transferencias internacionales de IA, alojamiento, pagos y correo. Toda campaña futura por correo debe consultar permisos vigentes y ofrecer baja. Validar también los flujos externos de automatización.
5. Chromium con frontend compilado y API simulada. La página de cookies solicitó origen local y fonts.googleapis.com antes y después de elegir. No se verificaron tráfico de producción, entrega de fuentes, OAuth externo o pagos reales. Revisar conexiones en todas las rutas y considerar alojar fuentes localmente. Se probó rechazo, recarga, aceptación, retiro y registro con dos casillas requeridas inicialmente desmarcadas.

## Evidencia

[Escritorio oscuro](../evidence/1366-dark.png) · [Escritorio claro](../evidence/1366-light.png) · [Celular oscuro](../evidence/390-dark.png) · [Celular claro](../evidence/390-light.png)

Compilación con TypeScript, sintaxis JS y Oxlint sin errores. Hay advertencias de lint y tamaño de paquetes. ESLint no está configurado. Las cinco suites específicas pasaron 34 pruebas tras integrar el recorte de fondo del PR #92, con dobles de proveedores y persistencia. En la corrida general anterior al PR #92 pasaron 103 de 127. Fallaron 24 en commercial.hacienda, auth.security, hardening.arco, ai.advisor, security.hibp.rls y db.models. PostgreSQL aislado no disponible y verificación HIBP omitida. Investigar cada fallo en integración antes de aprobar. Sin cambios en producción.
