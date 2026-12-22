# Gran Feria Empresarial Latina — procedimiento de lanzamiento (indexación)

**Estado actual: prelanzamiento.** La página `/feria-empresarial` existe, pero:

- lleva `<meta name="robots" content="noindex, follow">`;
- no está en `sitemap.xml`;
- no está en el menú principal ni en el pie.

Las vistas previas de Cloudflare Pages (`*.pages.dev`) se sirven además con `X-Robots-Tag: noindex`.

Nada de lo siguiente se hace sin la **autorización expresa de la dirección** para el lanzamiento oficial. Cada paso se aplica en un PR propio, revisado y con las pruebas en verde.

## 1. Habilitar la indexación (un solo PR)

1. En `feria-empresarial.html`, eliminar la línea:
   ```html
   <meta name="robots" content="noindex, follow">
   ```
   junto con el comentario «PRELANZAMIENTO» que la precede.
2. En `sitemap.xml`, añadir después de `planes-directorio`, con la fecha real del cambio:
   ```xml
     <url>
       <loc>https://podcastdelmigrante.com/feria-empresarial</loc>
       <lastmod>AAAA-MM-DD</lastmod>
       <priority>0.7</priority>
     </url>
   ```
3. En `tests/feria-empresarial.test.mjs`, cambiar la constante `LANZADA` a `true`. La prueba exigirá entonces lo contrario: sin `noindex` y con la URL en el sitemap.
4. Ejecutar:
   - `node --test tests/*.test.mjs`;
   - `node scripts/build-public.mjs --out=/tmp/dist`;
   - `npx wrangler pages dev /tmp/dist --port 8890`, y después `node tests/e2e-feria-empresarial.cjs`.

## 2. Menú principal (opcional, decisión aparte)

Incorporar el evento al menú es otra decisión de la dirección. Se haría en `js/data.js` (la fuente del menú) y en las pruebas del menú (`tests/e2e-menu.cjs` y `tests/sitio.test.mjs`). La prueba `tests/feria-empresarial.test.mjs` impide hoy cualquier enlace desde el menú: retirar esa comprobación en el mismo PR.

## 3. Después de fusionar

1. Confirmar en producción:
   ```
   curl -sI https://podcastdelmigrante.com/feria-empresarial
   ```
   Debe responder 200 sin `X-Robots-Tag`. El HTML no debe tener `noindex`.
2. Google Search Console:
   - inspeccionar la URL y solicitar la indexación;
   - reenviar el sitemap.
3. Comprobar la vista previa al compartir con el Sharing Debugger de Facebook y el Post Inspector de LinkedIn. Si quedó guardada una versión antigua, pedir que se vuelva a leer.

## 4. Reversión

Si hay que retirar la página de los buscadores, revertir el PR del paso 1: vuelven el `noindex` y la ausencia en el sitemap. Para retirarla por completo, revertir también el PR de la Fase 1, que solo añade archivos propios y no toca el resto del sitio.
