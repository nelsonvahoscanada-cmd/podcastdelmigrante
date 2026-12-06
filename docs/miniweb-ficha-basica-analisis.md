# Análisis técnico: convertir una miniweb Premium en ficha básica por impago y restaurarla

**Fecha:** 06-12-2026. **Estado:** solo análisis. **No implementado**; requiere aprobación de la Dirección (decisión 2, 06-12-2026).

---

## 1. Situación actual

- Cada miniweb es una **página estática** `perfil-<slug>.html` que genera `scripts/build-profile-pages.mjs` a partir de `js/businesses.js`. El contenido, el título, la URL canónica, las etiquetas `og:`/`twitter:` y el JSON-LD están escritos en el HTML. El navegador solo activa botones, video y medición.
- El mismo generador escribe las tarjetas del directorio (`quien-puede-ayudarte.html`), el bloque del directorio en `sitemap.xml`, las tarjetas de contacto `vcard/<slug>.vcf`; los QR impresos apuntan a `/perfil-<slug>`.
- Una **ficha básica** (`plan: "gratuito"`) **no tiene página propia**: solo una tarjeta en el directorio (imagen, nombre, categoría, ciudad, descripción corta de 200 caracteres y teléfono).
- La membresía vive en D1 (`business_memberships`); el sitio estático **no la lee**. Por eso suspender en D1 no cambia nada visible hoy.
- Las cinco miniwebs publicadas (`BIZ-001` a `BIZ-005`) son de fundadores o institucionales: están **protegidas** y nunca se convertirían. Hoy ninguna página publicada se vería afectada.
- No hay miniwebs en inglés publicadas (solo borradores: `docs/i18n-borradores-miniwebs-en.md`).

## 2. Opciones

### A. En la compilación (recomendada)

Un campo nuevo en el registro de `js/businesses.js`, por ejemplo `premiumSuspended: "2027-02-10"`, hace que el generador:
- escriba `perfil-<slug>.html` como **ficha básica en la misma URL**: nombre, categoría, ciudad, descripción corta, teléfono y un enlace al directorio; sin galería, video, servicios, botones Premium ni JSON-LD ampliado;
- muestre la tarjeta del directorio como gratuita (sin «destacado» ni insignia Premium);
- conserve la URL en el sitemap con `lastmod` actualizado.

Restaurar = quitar el campo y regenerar: vuelve la miniweb completa, idéntica, porque los datos nunca se borran del registro.

El cambio lo hace un administrador desde el panel o un script que lee los episodios `suspendida` de `billing_suspensions` y propone el commit (PR pequeño); la publicación pasa por la CI (`--check`, e2e) como cualquier cambio del sitio.

| Ventajas | Inconvenientes |
|---|---|
| Sin código en tiempo de ejecución; el sitio sigue 100 % estático y rápido | Tarda lo que tarde el commit y el despliegue (minutos u horas si hay revisión humana) |
| Un fallo nunca deja una página rota: si algo sale mal, la CI lo para | Requiere un paso de publicación (humano o automatizado con permiso de escritura en el repositorio) |
| Historial completo en Git: quién convirtió y quién restauró | Cada conversión es un commit en el repositorio público (sin datos de pago: solo la fecha) |
| Encaja con la regla actual «la publicación es manual» | |

### B. En tiempo de ejecución (función de Pages)

Añadir `/perfil-*` a `_routes.json` y una función que consulte D1 en cada visita; si la membresía está `suspendida` por impago, sirve la ficha básica (o reescribe la miniweb con `HTMLRewriter`).

| Ventajas | Inconvenientes |
|---|---|
| Inmediato al suspender y al reactivar | Cada visita a una miniweb consulta D1: más latencia, más coste y un punto de fallo nuevo en páginas hoy estáticas |
| No requiere commits | Si D1 falla hay que elegir: **abierto** (mostrar la miniweb completa) o **cerrado** (ficha básica a un cliente al día). Recomendable abierto |
| | Caché del CDN y del navegador: hay que fijar `Cache-Control` corto o purgar; si no, la versión anterior sigue visible |
| | El directorio (`quien-puede-ayudarte.html`) también es estático: seguiría mostrando la tarjeta Premium salvo que se añada otra función o una API |
| | Afecta a todas las miniwebs, incluidas las de fundadores (aunque nunca se conviertan, pasan a depender de D1) |
| | Mayor superficie de pruebas: e2e, i18n y rendimiento de las páginas de perfil |

### C. Redirigir la miniweb al directorio (302)

Sencillo, pero el negocio desaparece de su propia URL: los QR impresos, las tarjetas de contacto y los enlaces compartidos llevan a una lista genérica. **No recomendado.**

### D. Quitar la página (404/410)

**Descartado:** rompe QR impresos y enlaces, y Google la elimina del índice; recuperarla después tarda semanas.

## 3. Impacto en SEO

| Aspecto | Recomendación |
|---|---|
| Código de respuesta | **200** en la misma URL con la ficha básica (opciones A o B). Nunca 404/410. Evitar 301 (Google lo toma como permanente) |
| `canonical` | Se mantiene `/perfil-<slug>` (autorreferente) |
| `noindex` | **No** añadirlo: con suspensiones cortas, desindexar y volver a indexar cuesta más que mostrar contenido reducido unas semanas. Solo valorar `noindex` si la ficha queda suspendida de forma prolongada (p. ej. > 90 días) o si el negocio pide salir del sitio |
| Sitemap | La URL se queda; `lastmod` cambia al convertir y al restaurar, para que Google vuelva a leerla pronto |
| Datos estructurados | En la ficha básica solo `LocalBusiness` con nombre, dirección/ciudad y teléfono; sin servicios, imágenes ni reseñas |
| Fluctuación | Cada conversión y restauración cambia mucho el contenido. Para evitar idas y vueltas, convertir solo tras **N días suspendida** (propuesta: 14) y restaurar en cuanto se reactive |
| Contenido duplicado | Ninguno: la ficha básica y la tarjeta del directorio son textos distintos de una línea |
| Vistas previas en redes | `og:`/`twitter:` pasan a la descripción corta; las cachés de Facebook/WhatsApp tardan días en actualizarse (aceptable) |

## 4. Impacto en páginas publicadas y en la versión bilingüe

- **Páginas actuales:** ninguna cambia (todas protegidas). La opción A solo cambia el generador; la CI `--check` confirmaría que los cinco perfiles salen idénticos.
- **Inglés:** no hay miniwebs EN publicadas. Cuando existan, la conversión debe aplicarse a las dos versiones a la vez, con el `hreflang` intacto, y la ficha básica necesita textos fijos traducidos («Perfil básico» / «Basic listing»). Las funciones bilingües ya publicadas no cambian.
- **QR y vCard:** siguen funcionando: la URL existe y la tarjeta de contacto conserva los datos básicos.
- **Estadísticas:** el contador de visitas sigue midiendo la URL; el panel puede marcar el período en que estuvo como ficha básica.
- **Privacidad:** la página no menciona impagos ni suspensiones; solo muestra menos contenido.

## 5. Riesgos

| Riesgo | Mitigación |
|---|---|
| Convertir por error a un cliente al día (p. ej. por un evento retrasado) | Convertir solo tras N días suspendida y con el episodio en `suspendida`; opción A con revisión del PR |
| Convertir un perfil protegido | Las mismas tres capas de la suspensión: solo membresías con episodio `suspendida` del sistema, que ya excluye protegidos por código y por disparadores de D1; el generador también se negaría si el registro tiene `foundingProfile` |
| No restaurar tras el pago | Script/panel que lista «reactivada pero aún convertida» como alerta |
| Pérdida de contenido | Nunca se borra nada del registro; la conversión es un campo |
| Caché (opción B) | `Cache-Control` corto y purga; o elegir la opción A |
| Disponibilidad de D1 (opción B) | Fallar abierto (miniweb completa) |

## 6. Recomendación

1. **Ahora:** nada automático en las páginas. Con la suspensión en marcha, el panel ya muestra los episodios `suspendida`; el administrador decide si convierte la miniweb.
2. **Fase siguiente (si se aprueba):** opción **A**, con:
   - campo `premiumSuspended` en el registro y ficha básica generada en la misma URL (200, canónica igual, sin `noindex`);
   - umbral de 14 días suspendida antes de convertir;
   - alerta en el panel: «convertir» / «restaurar» pendientes, con el texto del cambio listo para un PR pequeño;
   - pruebas: generador con y sin el campo, perfiles protegidos intactos, sitemap y JSON-LD, e2e de la ficha básica en escritorio y móvil.
   Estimación: un PR mediano (generador, plantilla básica, panel y pruebas).
3. La opción B solo si más adelante se necesita conversión inmediata y el volumen de miniwebs lo justifica.
