# Internacionalización ES/EN: arquitectura, decisiones y plan por fases

Documento interno. La carpeta `docs/` no se publica: responde 404.

**Estado:** fases 1 y 2 implementadas en el PR #147, pendientes de revisión humana. No se fusiona ni se publica sin autorización.

## 1. Auditoría del portal (03-12-2026, `main` en `25cc5714`)

| Componente | Cómo se construye | Volumen |
|---|---|---|
| Portada (`index.html`) | HTML estático. Las secciones las dibuja `js/main.js` con `js/data.js` y `js/articles.js` | 1 página |
| Cabecera, menú y pie | HTML repetido en cada página. El menú lo dibuja `js/nav.js` (`initSiteChrome()`, a partir de `NAV_PRIMARY` y `NAV_MORE` de `data.js`). `nav.js` se carga en 4675 de 4680 páginas | — |
| Noticias y guías | `js/articles.js`, la fuente única. `scripts/build-article-pages.mjs` genera `articulo-<slug>.html`, prerenderizado con NewsArticle | 45 artículos (406 KB de texto) |
| Archivo de noticias | `noticias.html` y `js/noticias-archivo.js` | 1 página |
| Directorio y miniwebs | `js/businesses.js`. `scripts/build-profile-pages.mjs` genera `perfil-<slug>.html` y `quien-puede-ayudarte.html` | 5 miniwebs y fichas gratuitas |
| Formularios | `registra-tu-empresa.html` (`js/directorio/solicitud-form.js` → `functions/registro`) | 1 |
| Membresías | `planes-directorio.html` (estático) | 1 |
| Legales | Páginas estáticas: `privacidad`, `cookies`, `terminos`, `politica-editorial`, `publicidad`, `derechos-de-autor`, `correcciones` | 7 |
| Canadá en Datos | `scripts/build-canada-datos.mjs` | 4558 páginas |
| Desafío 100 Empresas y Ediciones | Generadores propios | ~50 |
| Sitemap | `sitemap.xml`, editado a mano (ver la auditoría SEO del 01-12-2026) | 201 URL |
| Publicación | `scripts/build-public.mjs` copia solo las carpetas autorizadas (`DIRS`) a `dist/` | — |

**Soporte bilingüe que ya existía:**
- un artículo puede tener su versión en otro idioma como **objeto propio** en `articles.js`, con `lang` y `translationSlug` recíprocos;
- el artículo muestra los botones ES | EN;
- hay una pareja publicada: salud rural ↔ *Rural vs Urban Healthcare*.

**Faltaba:**
- `hreflang`;
- un selector global;
- una sección en inglés;
- textos de interfaz en inglés (la plantilla mostraba «min de lectura», «Compartir»… también en el artículo inglés).

**Cine Latino — Navidad Sin Fronteras:** no existe en el repositorio, en ninguna rama, PR ni en el sitio público (`/cine-latino` y variantes responden 404). Tampoco existe ningún sistema de boletas. Ver la sección 6.

## 2. Decisiones técnicas

1. **Sin dependencias nuevas.** Se mantiene el modelo actual: HTML estático y prerenderizado, más generadores en Node. No se añade ningún framework ni librería de i18n.
2. **El español es el idioma principal y la referencia.** Todas las URL actuales en español se conservan con su canónica.
3. **El inglés tiene URL propias e indexables:**
   - secciones bajo `/en/` (`/en/`, `/en/news` y, en fases siguientes, `/en/business-directory`, etc.);
   - **artículos:** la versión inglesa es un artículo propio con `lang: "en"`, publicado en `/articulo-<slug-en>`, el mismo esquema que la pareja ya indexada de salud rural. *Motivo:* no mover ni redirigir una URL inglesa que ya existe, y reutilizar el generador, el contador, `rutas-validas` y el sitemap sin duplicar lógica. Si se quiere `/en/articulo-…` para los artículos nuevos, se puede añadir más adelante con redirecciones 301 aprobadas.
4. **SEO:**
   - `hreflang` recíprocos (es, en y `x-default` = español) en cada página que tiene equivalente;
   - canónica propia en cada versión;
   - `<html lang>` del idioma;
   - `og:locale` `en_CA` o `es_CA`;
   - título y descripción traducidos;
   - contenido en el HTML, sin depender de JavaScript.
   - Las canónicas existentes **no cambian**.
5. **Selector ES | EN** en `js/nav.js`, así que aparece en todas las páginas sin regenerarlas:
   - lleva a la página equivalente declarada en el `<head>` (`link rel="alternate" hreflang`); si no existe, a la portada del otro idioma, y lo indica en el `title`;
   - **nunca redirige automáticamente**. Con la preferencia guardada, o con el navegador en inglés si no hay preferencia, solo muestra una franja de sugerencia que se puede cerrar;
   - la preferencia se guarda en `localStorage` con la clave `pdm_lang` («es» o «en»), sin cookies. Está declarada en `/cookies`, con la fila **marcada para revisión legal**. La verificación técnica y el texto en ES y EN están en `docs/i18n-pdm-lang-legal.md`.
6. **Textos de interfaz:**
   - `js/article.js` tiene un diccionario `UI` (es/en) que se aplica según el `lang` del artículo;
   - `js/video-cover.js` recibe `lang`;
   - el menú inglés está en `NAV_PRIMARY_EN` y `NAV_MORE_EN`, en `js/data.js`. Las secciones sin versión inglesa se señalan con «(ES)».
7. **Traducciones legales:** no se publican en inglés hasta su revisión jurídica. Mientras tanto, el pie inglés enlaza los textos vigentes en español con el rótulo «Legal (in Spanish)».

## 3. Implementado en la fase 1

- Selector global ES | EN, preferencia y sugerencia sin redirección.
- Menú y pie en inglés en las páginas `/en/`.
- **`/en/`**: portada inglesa, con la presentación institucional y la lista de historias en inglés, y enlaces a las secciones en español.
- **`/en/news`**: historias en inglés. Ambas listas las escribe `build-article-pages.mjs`.
- **Traducción al inglés canadiense** del informe especial del Mosaic Theatre (`ART-2026-046`, pareja de `ART-2026-045`). Lleva la nota «Translated from the original Spanish report» y el enlace al original. El video se presenta como «(in Spanish)».
- `hreflang` recíprocos en las dos parejas de artículos, en la portada y en el archivo de noticias.
- Interfaz de los artículos en inglés: fecha en `en-CA`, «min read», «Sources», «Share», video y «Related stories».
- Sitemap con `/en/`, `/en/news` y el artículo inglés. La carpeta `en/` está en `build-public.mjs`, que antes no la habría publicado.
- Pruebas: `tests/i18n.test.mjs` (SEO) y `tests/e2e-i18n.cjs` (navegador).

## 3 bis. Implementado en la fase 2 (03-12-2026)

- **Cine Latino — Navidad Sin Fronteras**, en dos páginas:
  - `/cine-latino-navidad-sin-fronteras` (ES) y `/en/cine-latino-christmas-without-borders` (EN), con `hreflang` recíprocos;
  - datos estructurados `Event`: 24-12-2026, de 18:00 a 20:00 (hora de Alberta), capacidad 190, gratuito, `inLanguage` es;
  - datos verificados en la página oficial https://go.nelsonvahos.com/navidad-sin-fronteras/ el 03-12-2026;
  - **sin sistema propio de boletas:** la solicitud usa el mecanismo existente, WhatsApp Business +1 (403) 427-6901 (con un mensaje que indica que se viene de podcastdelmigrante.com) y la página oficial del evento;
  - la versión inglesa dice expresamente que **la película se presenta en español**.
  - **Imagen oficial:** pendiente. Se usa un cartel tipográfico con la identidad del sitio, y el aviso «imagen oficial pendiente» solo se muestra en vistas previas (`*.pages.dev`) y en local, nunca en el dominio oficial.
- **Portada inglesa con la estructura de la española:**
  - bloque principal (el evento) y tarjetas secundarias;
  - historias en inglés;
  - vitrina del directorio;
  - «Explore in Spanish»;
  - presentación institucional, publicidad y alianzas.
- **Directorio en inglés** (`/en/business-directory`):
  - generado por `build-profile-pages.mjs` con las mismas tarjetas;
  - interfaz, filtros y **categorías** en inglés;
  - los textos comerciales siguen en su original español (`lang="es"`) hasta su aprobación;
  - el directorio español sale idéntico (comprobado byte a byte).
- **Borradores de los textos comerciales:** cargo, lema y descripción breve de cada perfil, en `docs/i18n-borradores-miniwebs-en.md`, pendientes de la aprobación de cada empresa.
- **Aviso antes de salir:** si la página no tiene versión en el otro idioma, el selector abre un diálogo bilingüe («not available in English yet»). Ofrece ir a la sección inglesa o quedarse; no se envía a nadie a otra sección sin avisar.
- **Menú inglés:** Business Directory y Cine Latino.
- **Navegación móvil:** el selector siempre está en la cabecera, y el cambio de idioma lleva a la página equivalente (probado con el menú móvil).

## 3 ter. Mecanismo escalable: noticias y Canadá en Datos

**Noticias:**
- Se usa el flujo de la sección 4: cada traducción es un objeto propio, se revisa y entonces se publica.
- **Prioridad:** primero las destacadas en portada y las de valor práctico para el público angloparlante (CRA, vivienda, empleo, salud). Después, el resto, por fecha.
- No se generan páginas inglesas de noticias sin traducir.

**Canadá en Datos:** 4558 páginas, casi todas de comunidades.
- **No se duplican las 4558 páginas.** Los datos (cifras, nombres oficiales de lugares, fechas y fuentes) no dependen del idioma; solo cambian las etiquetas y las frases de la plantilla.
- **Propuesta:**
  1. Extraer los textos de `scripts/build-canada-datos.mjs` y de `js/canada-*.js` a un diccionario ES/EN.
  2. Generar en inglés **solo** la portada de la sección y las 13 fichas provinciales y territoriales (`/en/canada-in-data/<provincia>`), con `hreflang` hacia sus pares españoles.
  3. Las fichas de comunidades siguen en español. Desde las fichas inglesas se enlazan con «(in Spanish)» y el aviso del selector.
  4. Cuando una comunidad tenga una plantilla inglesa revisada, el mismo diccionario la genera, sin trabajo manual por página.
- Antes de ampliar, comprobar el límite de 20 000 archivos de Cloudflare Pages (hoy hay unos 9 550 publicados).

**Miniwebs (siguiente paso):**
- Diccionario de la interfaz común en `js/business-profile.js` (secciones, botones y avisos).
- Las páginas `/en/profile-<slug>` se generan **solo** para los perfiles cuya empresa haya aprobado sus textos, para no publicar páginas mixtas o incompletas indexables.

## 4. Flujo editorial bilingüe (cómo publicar una noticia en ES y EN)

1. **Se publica primero el original en español**, como hoy (objeto en `js/articles.js`).
2. **La traducción es otro objeto** en `js/articles.js`:
   - `lang: "en"`, un `slug` propio en inglés y un `id` nuevo;
   - `translationSlug` apunta al slug español, y en el objeto español `translationSlug` apunta al inglés.
   - Copia los mismos datos verificables: fecha, autor, ubicación, imagen, video y fuentes.
   - Solo se traduce el texto; **no se añade ni se quita información**. Los nombres propios, las marcas, los teléfonos, las direcciones y los enlaces no se traducen.
   - Al inicio del cuerpo va la nota «Translated from the original Spanish report» con el enlace al original.
   - Si el video está en español, el título del bloque lo indica: «(in Spanish)».
3. **Revisión humana:** la traducción se revisa en el PR antes de fusionar. Si no está revisada, no se publica: no hay traducciones parciales publicadas. Las columnas periodísticas siguen además la sección 4 bis, que define quién aprueba y la única excepción.
4. Ejecutar:

   ```
   python3 scripts/build-social-images.py
   node scripts/build-article-pages.mjs
   ```

   Esto genera la página, los `hreflang` recíprocos y las listas de `/en/` y `/en/news`.
5. Añadir la URL inglesa al sitemap, que hasta su automatización (auditoría SEO) se edita a mano.
6. **Corregir el original:** la traducción se actualiza en el mismo PR (`updatedAt` en ambos objetos).

## 4 bis. Estándar permanente de las columnas periodísticas

Establecido por la dirección el 27-12-2026. En las columnas prevalece sobre la sección 4 si hay diferencias.

### Estándar editorial

- Publicación simultánea en español e inglés.
- Conservación íntegra del contenido original: sin resumir ni eliminar párrafos.
- Traducción profesional al inglés canadiense.
- Versión narrada mediante YouTube, opcional: `video.position: "escucha"` en `js/articles.js`. Sin un video válido, el módulo no aparece.
- Identificación clara del idioma de la narración: en el texto del módulo y en `video.audioLang`.
- Metadatos independientes para cada idioma.
- Reutilización de los componentes editoriales existentes.

### Aprobación editorial

- **Regla general:** el director aprueba la traducción inglesa antes de publicarla. Las dos versiones se publican a la vez, después de esa aprobación.
- **Excepción:** si Nelson Vahos autoriza expresamente la publicación inmediata en ambos idiomas, se puede publicar sin revisión editorial previa.
- **Constancia:** en ese caso, la autorización y su fecha se anotan en el PR y en la tabla siguiente.

| Fecha | Columna | Autorización | Revisión de la traducción |
|---|---|---|---|
| 27-12-2026 | «¿Recuerdas a qué viniste a Canadá?» / *Do You Remember Why You Came to Canada?* (PR #163 y #164) | Publicación simultánea ordenada por la dirección | Pendiente |

### Pendientes documentados, sin autorización de ejecución

Que figuren aquí **no autoriza a ejecutarlos**: cada uno necesita una orden expresa de la dirección.

- Revisión editorial de la traducción inglesa de *Do You Remember Why You Came to Canada?*
- Versión en inglés de la sección general Entre dos mundos (`/columna?slug=entre-dos-mundos`).
- Pruebas antiguas de navegador que fallan: `e2e-ticker`, `e2e-descubre-canada`, `e2e-menu` y `e2e-i18n`. El 27-12-2026 fallaban igual antes de publicar la columna.

### Confidencialidad

El repositorio es público. Este documento no debe incluir información confidencial, credenciales, estrategias comerciales reservadas ni datos personales innecesarios.

## 5. Fases siguientes (no incluidas en la fase 1)

| Fase | Alcance | Notas |
|---|---|---|
| 2 | Directorio (`/en/business-directory`), miniwebs (`/en/profile-<slug>`), membresías (`/en/directory-plans`), formulario de registro y sus mensajes, información para patrocinadores (`/en/advertising`) | Cada miniweb necesita textos en inglés **aprobados por la empresa o profesional**: es información comercial. Los formularios en inglés usan el mismo backend (`functions/registro`), sin duplicar registros |
| 3 | Legales en inglés (privacidad, cookies, términos, política editorial, publicidad, derechos de autor, correcciones) | Se publican solo tras la revisión jurídica. Hasta entonces, rótulo «Legal (in Spanish)» |
| 4 | Traducción progresiva de noticias y guías vigentes, empezando por las más útiles para el público angloparlante | Con el flujo de la sección 4 |
| 5 | Portada inglesa dinámica (bloques de `main.js` en inglés), Desafío 100 Empresas | — |
| 6 | Canadá en Datos en inglés (plantillas del generador; 4558 páginas más) | Evaluar el límite de archivos de Cloudflare Pages (20 000) y el tamaño antes de duplicar |

## 6. Cine Latino — Navidad Sin Fronteras (resuelto en la fase 2)

Contenido oficial recibido el 03-12-2026 y verificado en la página del evento: ver la sección 3 bis. **Cartel oficial incorporado** el 03-12-2026: `assets/eventos/cine-latino-navidad-sin-fronteras.jpg` (1100 × 1204) y `assets/social/cine-latino-navidad-sin-fronteras.jpg` (1200 × 630). Se retiró el aviso provisional.

### Texto anterior (fase 1): bloqueado por falta de contenido

No existe ninguna página, texto ni sistema de boletas del evento en el repositorio ni en el sitio. **No se inventa nada** (fecha, horario, lugar, capacidad, condiciones de ingreso, organizadores).

Para publicarlo en ES y EN hace falta que la dirección entregue:
- el texto de presentación;
- la fecha, el horario y la dirección;
- las condiciones de la entrada gratuita y la capacidad;
- cómo se solicitan las boletas (formulario existente, si lo hay, o uno nuevo, que habría que autorizar aparte);
- la información para patrocinadores y voluntarios;
- los organizadores y aliados;
- la imagen oficial.

Con eso se crean la página en español y su versión `/en/` con `hreflang`. La versión inglesa dirá expresamente que **la película se presenta en español**.

## 7. Primera etapa institucional bilingüe: publicada y traducciones pendientes

Publicada con la fusión del PR #147, con autorización expresa de la dirección del 03-12-2026.

**Disponible en inglés:**
- portada (`/en/`);
- noticias (`/en/news`), con 2 artículos en inglés;
- directorio empresarial (`/en/business-directory`): interfaz y categorías en inglés, textos comerciales en su original español;
- Cine Latino (`/en/cine-latino-christmas-without-borders`);
- selector ES | EN, sugerencia de idioma y aviso antes de páginas sin traducir.

**Pendiente de traducción** (los enlaces en inglés llevan el rótulo «(ES)» mientras tanto):

| Contenido | Condición para publicarlo | Referencia |
|---|---|---|
| Textos comerciales de las miniwebs y perfiles (`/en/profile-<slug>`) | Aprobación escrita de cada empresa o profesional | `docs/i18n-borradores-miniwebs-en.md` |
| Política de cookies en inglés | Texto de `pdm_lang` **ya aprobado**. Falta traducir y revisar el resto de la política | `docs/i18n-pdm-lang-legal.md` |
| Demás páginas legales: aviso legal y política editorial, privacidad, términos, publicidad, derechos de autor, correcciones | Revisión jurídica | Fase 3 (sección 5) |
| Membresías, formulario de registro e información para anunciantes («Advertising (ES)») | Textos aprobados; mismo backend, sin duplicar registros | Fase 2 de miniwebs (sección 5) |
| Noticias y guías de inmigración («Immigration guides (ES)») | Traducción editorial artículo por artículo | Flujo de la sección 4 |
| Canadá en Datos («Canada in Data (ES)») | Plantillas del generador; evaluar el límite de archivos de Cloudflare Pages | Fase 6 (sección 5) |
| Desafío 100 Empresas («100 Business Challenge (ES)») y edición impresa («Print edition (ES)») | Textos aprobados | Fase 5 (sección 5) |
| Bloques dinámicos de la portada en español (`main.js`) | Traducción de los bloques | Fase 5 (sección 5) |
