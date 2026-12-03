# Internacionalización ES/EN: arquitectura, decisiones y plan por fases

Documento interno. La carpeta `docs/` no se publica: responde 404.

**Estado:** fase 1 implementada en el PR de internacionalización, pendiente de revisión humana. No se fusiona ni se publica sin autorización.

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
   - la preferencia se guarda en `localStorage` con la clave `pdm_lang` («es» o «en»), sin cookies. Está declarada en `/cookies`, con la fila **marcada para revisión legal**.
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

## 4. Flujo editorial bilingüe (cómo publicar una noticia en ES y EN)

1. **Se publica primero el original en español**, como hoy (objeto en `js/articles.js`).
2. **La traducción es otro objeto** en `js/articles.js`:
   - `lang: "en"`, un `slug` propio en inglés y un `id` nuevo;
   - `translationSlug` apunta al slug español, y en el objeto español `translationSlug` apunta al inglés.
   - Copia los mismos datos verificables: fecha, autor, ubicación, imagen, video y fuentes.
   - Solo se traduce el texto; **no se añade ni se quita información**. Los nombres propios, las marcas, los teléfonos, las direcciones y los enlaces no se traducen.
   - Al inicio del cuerpo va la nota «Translated from the original Spanish report» con el enlace al original.
   - Si el video está en español, el título del bloque lo indica: «(in Spanish)».
3. **Revisión humana:** la traducción se revisa en el PR antes de fusionar. Si no está revisada, no se publica: no hay traducciones parciales publicadas.
4. Ejecutar:

   ```
   python3 scripts/build-social-images.py
   node scripts/build-article-pages.mjs
   ```

   Esto genera la página, los `hreflang` recíprocos y las listas de `/en/` y `/en/news`.
5. Añadir la URL inglesa al sitemap, que hasta su automatización (auditoría SEO) se edita a mano.
6. **Corregir el original:** la traducción se actualiza en el mismo PR (`updatedAt` en ambos objetos).

## 5. Fases siguientes (no incluidas en la fase 1)

| Fase | Alcance | Notas |
|---|---|---|
| 2 | Directorio (`/en/business-directory`), miniwebs (`/en/profile-<slug>`), membresías (`/en/directory-plans`), formulario de registro y sus mensajes, información para patrocinadores (`/en/advertising`) | Cada miniweb necesita textos en inglés **aprobados por la empresa o profesional**: es información comercial. Los formularios en inglés usan el mismo backend (`functions/registro`), sin duplicar registros |
| 3 | Legales en inglés (privacidad, cookies, términos, política editorial, publicidad, derechos de autor, correcciones) | Se publican solo tras la revisión jurídica. Hasta entonces, rótulo «Legal (in Spanish)» |
| 4 | Traducción progresiva de noticias y guías vigentes, empezando por las más útiles para el público angloparlante | Con el flujo de la sección 4 |
| 5 | Portada inglesa dinámica (bloques de `main.js` en inglés), Desafío 100 Empresas | — |
| 6 | Canadá en Datos en inglés (plantillas del generador; 4558 páginas más) | Evaluar el límite de archivos de Cloudflare Pages (20 000) y el tamaño antes de duplicar |

## 6. Cine Latino — Navidad Sin Fronteras: bloqueado por falta de contenido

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
