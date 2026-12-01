# Auditoría técnica: Analytics, SEO y visibilidad digital

**podcastdelmigrante.com · 1 de diciembre de 2026 · solo diagnóstico.** No se modificó nada.

**Método:**
- código publicado en `main` (commit `83456b80`);
- peticiones de solo lectura al sitio público (estados HTTP, cabeceras y HTML servido).

**Límite:** no hubo acceso a las cuentas de Google Analytics, Search Console, Bing Webmaster Tools ni al panel de Cloudflare. Lo que depende de esas cuentas figura como **no verificable desde aquí**.

**Términos usados (no son intercambiables):**
- **Solicitud al servidor:** cada archivo pedido, incluidos los robots.
- **Visualización contada:** regla propia del contador; se detalla en el punto 9.
- **Evento:** un clic o una acción en una miniweb.
- **Visitante único, sesión e impresión:** métricas de GA4, Search Console o Cloudflare que hoy **no se miden** en el sitio.

---

## Resumen

| # | Componente | Estado |
|---|---|---|
| 1 | Google Analytics 4 | **No instalado** (ninguna página carga GA4 ni Google Tag Manager) |
| 2 | Etiquetas duplicadas u obsoletas | Correcto: ninguna (ni UA, GTM, píxel de Meta, Clarity o TikTok) |
| 3 | Medición por tipo de página | **Parcial**: noticias y guías (contador) y miniwebs (eventos); el resto del sitio, sin medición propia |
| 4 | Sitemap, robots, canónicas, redirecciones | **Errores**: `www` sin redirección; faltan 28 de 45 noticias en el sitemap |
| 5 | «Página alternativa con etiqueta canónica adecuada» | Mayormente legítimas; dos causas corregibles |
| 6 | Bing e IndexNow | Compatibles; IndexNow **no activo** desde el sitio |
| 7 | Datos estructurados e HTML indexable | Correcto en noticias, miniwebs, directorio y Canadá en Datos; falta en la portada y en el archivo de noticias |
| 8 | UTM y fuentes sociales | **Parcial**: solo en las miniwebs; las noticias no registran la fuente |
| 9 | Estadísticas propias y Cloudflare frente a GA4 | Funcionan; la cifra de `www` se pierde |
| 10 | Cookies y datos personales | Correcto y coherente con la política publicada |
| 11 | Exclusión de TEST, vistas previas, panel y finanzas | Correcta en el código; dos puntos requieren comprobación en el panel |
| 12 | Portal público de audiencia | Viable, con condiciones |

---

## 1. Google Analytics 4

- **Evidencia:** ningún archivo de `main` contiene `googletagmanager`, `gtag(` ni `GTM-`. El HTML servido de la portada, una noticia, una miniweb, el directorio, Canadá en Datos y el archivo de noticias tampoco contiene ninguna etiqueta de Google.
- **Conclusión:** no hay identificador de medición instalado y **GA4 no puede estar recibiendo eventos de este sitio**. Si una propiedad de GA4 muestra datos, provienen de otro sitio o de una prueba, y conviene revisarla.
- **Coherencia con lo publicado:** `/cookies` afirma literalmente que el sitio no usa «herramientas de seguimiento entre sitios, como Google Analytics». Instalar GA4 exigiría cambiar esa política y añadir un aviso de consentimiento (ver el punto 10).

## 2. Etiquetas duplicadas u obsoletas

Ninguna:
- ni Universal Analytics (UA-), ni GTM, ni píxel de Meta, ni Microsoft Clarity, ni el píxel de TikTok;
- ni la etiqueta de Cloudflare Web Analytics (`cloudflareinsights`) en el HTML servido.

`js/analytics.js` puede enviar eventos a un `dataLayer` si existe, pero hoy no existe ninguno.

## 3. Cobertura de la medición

| Tipo de página | Medición actual | Páginas |
|---|---|---|
| Noticias y guías (`/articulo-…`) | Contador propio de visualizaciones (`js/vistas.js`) | 46 páginas (45 noticias y la plantilla) |
| Miniwebs Premium (`/perfil-…`) y directorio | Eventos propios (`js/analytics.js` → `/api/events`) | 7 páginas |
| Perfiles gratuitos | Solo como tarjetas del directorio (no tienen página propia) | — |
| Portada, archivo de noticias, Canadá en Datos (4558 páginas), Desafío 100 Empresas, formularios y páginas legales | **Sin medición propia** | ~4600 |

Para esas páginas solo existen las cifras globales del panel de Cloudflare (solicitudes y visitas por dominio), si están activas: no verificable desde aquí.

## 4. Search Console, sitemap, robots.txt, canónicas y redirecciones

**Correcto:**
- `http://` → `https://` con 301.
- `.html` → URL limpia con 308. `index.html` → `/`, también con 308.
- `/articulo?slug=…` y `/articulo.html?slug=…` → la página estática de la noticia, con 301.
- Las noticias, las miniwebs, el directorio, Canadá en Datos y `/registra-tu-empresa` tienen canónica propia y absoluta.
- `robots.txt` permite todo menos las carpetas internas y declara el sitemap.
- Las carpetas internas responden 404.

**Errores encontrados:**

1. **`www.podcastdelmigrante.com` responde 200 y no redirige** al dominio principal. El sitio existe completo en dos dominios. Las canónicas apuntan a `podcastdelmigrante.com`, así que Google lo tolera, pero cada página aparece dos veces y se divide la señal de los enlaces. Además, rompe el contador (punto 9). Hay 3 noticias y `js/articles.js` que enlazan a `www`.
2. **El sitemap está incompleto:** contiene 201 URL.
   - Tiene 17 de las 45 noticias publicadas. Faltan 28, por ejemplo `plan-dental-canada-cdcp`, `primer-arriendo-alberta`, `referendum-alberta-octubre-2026-inmigrantes` y `el-frio-no-pudo-apagar-mi-senal`.
   - Tiene 133 de las 4558 páginas de Canadá en Datos; las de comunidades no están.
   - El sitemap se edita a mano y no lo genera el script de publicación.
3. **`/business-profile?slug=nelson-vahos`** (dirección antigua de las miniwebs) responde 200 con canónica hacia `/quien-puede-ayudarte`. Debería redirigir con 301 a `/perfil-nelson-vahos` o apuntar su canónica allí: hoy apunta a una página con otro contenido.
4. **Páginas sin canónica:** `/desafio-100-empresas/` y la portada de Canadá en Datos sin barra final. Esta última redirige con 308 a la versión con barra, que sí tiene canónica.
5. **Search Console:** no hay meta de verificación en el HTML, así que la propiedad estará verificada por DNS (no verificable desde aquí). Hay que confirmar que el sitemap enviado es `https://podcastdelmigrante.com/sitemap.xml` y que la propiedad es de tipo **Dominio** (cubre `www` y sin `www`).

## 5. Alerta «Página alternativa con etiqueta canónica adecuada»

Google la emite cuando rastrea una URL cuya canónica apunta a **otra** URL que sí indexa. **No es un error en sí.**

| Causa | Ejemplo | ¿Legítima? |
|---|---|---|
| Parámetros de campaña o de redes (`utm_*`, `fbclid`) | `/articulo-…?utm_source=tiktok` → canónica sin parámetros | **Sí**, es lo esperado |
| Dominio `www` | `www.podcastdelmigrante.com/noticias` → canónica en el dominio principal | Legítima, pero **evitable**: una redirección 301 la elimina del informe |
| Dirección antigua de miniweb | `/business-profile?slug=nelson-vahos` → canónica al directorio | **Corregible**: debería redirigir o apuntar a la miniweb |
| `.html`, `?slug=`, `index.html` | — | No aparecen aquí: son redirecciones («Página con redirección») |

**Para cerrar el diagnóstico:** en Search Console → Páginas → «Página alternativa con etiqueta canónica adecuada», exportar la lista de URL. Si todas son de los dos primeros tipos, no hay nada que corregir más allá de la redirección de `www`.

## 6. Bing Webmaster Tools e IndexNow

- **Compatibilidad:** el sitio es compatible. Bing puede importar la propiedad desde Search Console y usar el mismo sitemap.
- **IndexNow:** no hay archivo de clave de IndexNow en el sitio. Solo puede funcionar si Cloudflare Crawler Hints está activado (Caching → Configuration), cosa que no se puede verificar desde aquí.
- **Estado de Bing:** no hay meta `msvalidate`. Si Bing está verificado, lo estará por DNS o importado.

## 7. Datos estructurados e indexabilidad

- **Noticias:** `NewsArticle` o `Article`, con `Organization` e `ImageObject`, en HTML prerenderizado; se leen sin JavaScript.
- **Miniwebs:** `ProfilePage`, `Person`/`Organization` y `BreadcrumbList`.
- **Directorio:** `CollectionPage` e `ItemList`.
- **Canadá en Datos:** `CollectionPage`, `AdministrativeArea` y `BreadcrumbList`.
- **Faltan:**
  - en la **portada**, `WebSite` y `NewsMediaOrganization`/`Organization`, con logotipo y redes oficiales;
  - en **`/noticias`**, `CollectionPage`.
- **Versiones en inglés:** el artículo en inglés tiene canónica propia, que es correcto, pero no hay `hreflang` entre las versiones ES y EN (mejora menor).
- No hay `noindex` en las páginas públicas revisadas.

## 8. Fuentes de tráfico (TikTok, Facebook, Instagram, YouTube)

- **Miniwebs:** cada evento guarda `utm_source`, `utm_medium`, `utm_campaign` y `utm_content`, y el dominio de origen. Los UTM se conservan durante la sesión.
- **Noticias y guías:** el contador **no registra la fuente**, así que hoy no se puede saber cuántas lecturas vienen de TikTok o de Facebook.
- **Advertencia:** los navegadores integrados de TikTok e Instagram a menudo no envían el origen. Sin UTM en los enlaces publicados, ese tráfico aparece como «directo».
- **Recomendación:** una convención fija en cada publicación, por ejemplo `utm_source=tiktok&utm_medium=social&utm_campaign=<slug>`, y registrar `utm_source` también en el contador, sin datos personales.

## 9. Estadísticas propias y Cloudflare frente a GA4

**Contador de visualizaciones:** base `podcastdelmigrante-vistas`, `/api/vistas`. Lectura pública comprobada: ART-2026-045 = 3 y ART-2026-044 = 4.

Cuenta **una visualización** solo si se cumplen todas estas condiciones:
- la pestaña estuvo visible 5 segundos;
- no es un robot conocido;
- es una petición del mismo origen;
- el mismo navegador no contó esa noticia en los últimos 30 minutos;
- la página se sirvió desde `podcastdelmigrante.com`.

No es «visitantes únicos» ni «sesiones».

**Error confirmado:** desde `www.podcastdelmigrante.com` el contador no se muestra ni cuenta. El script se desactiva fuera del dominio principal y el servidor responde 404. **Toda lectura que entra por `www` se pierde.** Esto contribuye a cifras muy bajas, pero no prueba cuánto tráfico real hay.

**Eventos de las miniwebs:** `/api/events/health` responde `{"ok":true,"db":"connected"}`. El número de eventos recibidos no es verificable desde aquí, porque no hay acceso de lectura a esa base.

**Cloudflare frente a GA4:**

| Fuente | Qué cuenta | Qué no cuenta |
|---|---|---|
| Panel de Cloudflare (estadísticas de la zona) | Solicitudes al servidor, incluidos los robots y los archivos; «visitas» aproximadas | Personas reales |
| Cloudflare Web Analytics (no está instalado: no hay etiqueta) | Páginas vistas con JavaScript, sin cookies | Robots y navegadores sin JavaScript |
| GA4 (no instalado) | Usuarios, sesiones y eventos, según el consentimiento | Lo que bloquean los bloqueadores o la falta de consentimiento |

Las tres cifras **nunca coinciden** y no deben compararse ni sumarse.

## 10. Cookies y protección de datos

- **Cookies:** la portada no envía `Set-Cookie`. Las únicas cookies posibles son las de seguridad de Cloudflare (`__cf_bm`, `cf_clearance`) y las de YouTube al pulsar «Reproducir». Así lo declara `/cookies`.
- **Datos que no se guardan:** el contador y los eventos no guardan IP, User-Agent ni cookies. Los UTM se guardan en `sessionStorage`.
- **Conclusión:** hoy **no hace falta un aviso de consentimiento**.
- **Si se instala GA4:** hará falta consentimiento previo, sobre todo para lectores de Quebec (Ley 25), además de actualizar `/cookies` y `/privacidad` y configurar Consent Mode.

## 11. Exclusión de TEST, vistas previas, panel y datos financieros

- **Contador:** solo cuenta en el dominio principal. Las vistas previas `*.pages.dev`, TEST y el panel quedan fuera.
- **Eventos de las miniwebs:** solo aceptan los dos dominios oficiales.
- **Vistas previas:** Cloudflare Pages marca normalmente las vistas previas como no indexables. **No verificado desde aquí**: comprobar en Search Console que no aparece ninguna URL `pages.dev`.
- **Panel:** `admin.` y `admin-pruebas.` están protegidos por Cloudflare Access y no figuran en el sitemap. Comprobar en Cloudflare que Access cubre solo esos subdominios.
- **Datos financieros:** `main` no contiene código ni tablas de facturación. Los datos de TEST están en otra base y no se publican.

## 12. Portal público de audiencia

**Viable, con estas condiciones previas:**
1. Unificar el dominio (redirección de `www`); si no, las cifras quedan incompletas.
2. Definir qué se publica y con qué nombre exacto, por ejemplo:
   - «visualizaciones contadas desde el 26-10-2026» (contador);
   - «interacciones en miniwebs» (eventos);
   - y, solo si se instala una herramienta para ello, «visitantes» o «sesiones».
3. **Fuentes y períodos:** el portal leería las bases propias mediante una función de solo lectura con caché. Mostraría:
   - la fecha de inicio de cada métrica;
   - el período elegido;
   - la hora de la última actualización;
   - y la metodología (las reglas del punto 9).
4. Registrar la fuente (UTM) en el contador para poder desglosar por red social.
5. **No mezclar** cifras de Cloudflare, del contador y de GA4 en un mismo total.

---

## Recomendaciones por prioridad (requieren autorización)

1. **Alta:** redirección 301 de `www.podcastdelmigrante.com/*` a `https://podcastdelmigrante.com/$1`.
   - Se configura en Cloudflare → Rules → Redirect Rules (la dirección), sin tocar el código.
   - Corrige los duplicados y el contador a la vez.
2. **Alta:** generar `sitemap.xml` automáticamente al publicar, con todas las noticias y guías publicadas, y separarlo en varios sitemaps (noticias, directorio y Canadá en Datos).
3. **Media:**
   - redirección 301 de `/business-profile?slug=X` a `/perfil-X` para las miniwebs con página propia;
   - canónica en `/desafio-100-empresas/`.
4. **Media:** registrar `utm_source` y el dominio de origen en el contador, y adoptar una convención de UTM en redes.
5. **Media:** JSON-LD `WebSite` y `NewsMediaOrganization` en la portada, y `hreflang` ES/EN.
6. **Decisión de la dirección:**
   - si instalar GA4, que requiere aviso de consentimiento y cambios en las políticas;
   - o activar Cloudflare Web Analytics, sin cookies y compatible con la política actual.
7. **Comprobaciones humanas en los paneles:**
   - Search Console: tipo de propiedad, sitemap enviado y lista de páginas «alternativas»;
   - Bing: propiedad y sitemap;
   - Cloudflare: Crawler Hints, Web Analytics y alcance de Access.

---

## Anexo A. Fecha de inicio de cada sistema de medición

Regla de la dirección (01-12-2026): **no se inventan ni se reconstruyen estadísticas históricas que no puedan verificarse.** Cada cifra se publica con la fecha desde la que existe.

| Sistema | Qué mide | Inicio verificable | Fuente de la fecha |
|---|---|---|---|
| Contador de visualizaciones (`/api/vistas`, base `podcastdelmigrante-vistas`) | Visualizaciones contadas de noticias y guías | **26-10-2026, 03:17:04 UTC** | Campo `inicio` de la API pública, igual para todos los artículos; código del PR #70 (25-10-2026) |
| Eventos de miniwebs (`/api/events`, base `podcastdelmigrante-analytics`) | Interacciones en las miniwebs Premium y el directorio | **Pendiente de confirmar:** `SELECT MIN(ts) FROM events` en esa base | El código emisor (`js/analytics.js`) está en el repositorio desde el 04-10-2026, pero solo guarda eventos desde que existe el Worker. El Worker se versionó en el repositorio el 06-11-2026 (PR #112) y existía antes en Cloudflare |
| Panel de Cloudflare (estadísticas de la zona) | Solicitudes y visitas aproximadas por dominio | Según la retención del plan de Cloudflare | Panel de Cloudflare |
| Cloudflare Web Analytics | Páginas vistas (sin cookies) | **No instalado** (01-12-2026) | Ninguna etiqueta en el HTML servido |
| Google Analytics 4 | Usuarios, sesiones y eventos | **No instalado** (01-12-2026) | Ninguna etiqueta en `main` ni en el HTML servido |
| Search Console y Bing | Impresiones, clics y posición en buscadores | Según la fecha de verificación de cada propiedad (hasta 16 meses de historial en Search Console) | Paneles de cada servicio |

## Anexo B. Próxima fase (NO autorizada todavía)

Proyecto independiente de los PR financieros: rama propia y PR propios, nunca mezclados con Stripe.

1. **Unificación del dominio:** redirección 301 de `www` al dominio principal y corrección de las redirecciones.
2. **Sitemap generado automáticamente** al publicar, separado por secciones.
3. **Corrección de canónicas:**
   - `/business-profile?slug=…`;
   - `/desafio-100-empresas/`;
   - JSON-LD de la portada;
   - `hreflang` entre las versiones ES y EN.
4. **GA4 y Cloudflare Web Analytics**, previa revisión de privacidad:
   - aviso de consentimiento (Ley 25 de Quebec);
   - Consent Mode;
   - actualización de `/cookies` y `/privacidad`.
5. **Search Console y Bing Webmaster Tools:** tipo de propiedad, sitemaps e IndexNow.
6. **Medición de todas las páginas públicas.**
7. **Origen del tráfico:**
   - convención de UTM en las redes;
   - `utm_source` y dominio de origen en el contador.
8. **Portal público de audiencia y transparencia comercial:**
   - cada métrica con su nombre exacto, su fecha de inicio y el período elegido;
   - sin sumar fuentes distintas.
9. **Conservación de las estadísticas individuales de las miniwebs empresariales:** los informes por `business` siguen igual.
