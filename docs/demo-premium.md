# Miniweb Live Demo y demostración pública `/demo-premium` (OT-004, Fase 2)

Dos piezas que comparten un único módulo de reglas:

| Pieza | Ruta | Quién la ve | Dónde vive |
|---|---|---|---|
| Herramienta comercial | `admin.podcastdelmigrante.com/herramientas/demo` | Solo usuarios administrativos ya autorizados (Cloudflare Access + JWT verificado por el Worker) | `admin-worker/public/herramientas/demo.html`, `admin-worker/public/js/herramientas-demo.js`, `admin-worker/public/css/herramientas-demo.css` |
| Demostración en el celular del empresario | `/demo-premium` y `/en/demo-premium` | Cualquiera con el enlace; **no indexable** | `demo-premium.html`, `en/demo-premium.html`, `js/demo-premium.js`, `css/demo-premium.css`, `_headers` |
| Reglas compartidas | — | — | `js/demo-premium-core.js` (copia idéntica en `admin-worker/public/js/`, verificada por prueba) |

Ninguna de las dos piezas usa D1, R2, Stripe, secretos, variables de entorno,
cookies, `localStorage` ni peticiones de red. No existe ninguna API nueva.

## 1. Formato del enlace (v=1)

```
https://podcastdelmigrante.com[/en]/demo-premium#v=1&t=rest&n=La%20Fonda%20de%20Rosa&a=rest-latina&c=cgy&p=7a1f1f&s=f2b134&sv=0123&x=1797292800
```

| Clave | Contenido | Validación |
|---|---|---|
| `v` | versión del formato | exactamente `1` |
| `t` | plantilla | una de las 10 plantillas (`TPL[].id`) |
| `n` | nombre comercial, con consentimiento del empresario | 2–60 caracteres; sin URL, correo, @usuario, 7+ dígitos, caracteres de control/bidireccionales ni marcas combinantes excesivas |
| `a` | actividad | categoría predefinida de la plantilla |
| `c` | ciudad | lista cerrada (`CITIES`) |
| `p`, `s` | colores | 6 dígitos hexadecimales |
| `sv` | servicios | 1–4 índices predefinidos, sin repetir |
| `x` | caducidad orientativa | fecha Unix; como máximo 8 días en el futuro |

El idioma lo da la ruta. Cualquier clave desconocida, repetida o fuera de las
listas hace que la página muestre el estado «enlace no válido» con un ejemplo
genérico. Longitud máxima del fragmento: 400 caracteres.

**Nunca viajan en el enlace:** fotografías, logotipos, nombres de personas,
teléfonos, correos, direcciones, redes sociales ni enlaces externos.

## 2. Privacidad

- Los datos van en el **fragmento** (`#…`): el navegador no los envía al
  servidor, a Cloudflare ni en la cabecera `Referer`.
- La página pública no carga `analytics.js`, fuentes externas ni ningún
  recurso de otro dominio. CSP: `default-src 'none'`, `connect-src 'none'`,
  `require-trusted-types-for 'script'` (en `<meta>` y en `_headers`).
- `Referrer-Policy: no-referrer`; el botón «Quiero mi Miniweb Premium» abre la
  landing oficial con parámetros UTM, **sin** el fragmento.
- La vCard ficticia (datos `555` y dominio `.example`) se genera y descarga en
  el propio dispositivo (Blob); no se sube nada.
- En la herramienta, las fotos y el video que cargue el representante se
  muestran con URL `blob:` locales y nunca se transmiten ni entran en el enlace.
- La herramienta exige marcar el consentimiento del empresario antes de
  generar el enlace para su celular.

## 3. Caducidad: lo que es y lo que no es

La caducidad de 7 días es **orientativa** y se comprueba **solo en el
navegador**:

- **No es un control de seguridad.** La fecha va dentro del enlace y
  cualquiera puede editarla (el validador rechaza fechas a más de 8 días).
- Depende del reloj del dispositivo que abre el enlace.
- No borra el enlace del historial del navegador, de las capturas ni de los
  mensajes reenviados.
- No se puede revocar un enlace concreto: no hay registro en servidor.

Por eso el enlace solo admite datos que el empresario acepta mostrar y que
son de dominio público (nombre comercial, actividad, ciudad, colores).

## 4. Convención UTM

```
https://podcastdelmigrante.com[/en]/miniweb?utm_source=demo_comercial&utm_medium=<medio>&utm_campaign=premium_sales_center&utm_content=v3
```

| `utm_medium` | Origen |
|---|---|
| `qr` | QR de la landing mostrado en la herramienta |
| `enlace` | botón «Quiero mi Miniweb Premium» de la herramienta |
| `qr_segundo_dispositivo` | botón «Quiero mi Miniweb Premium» de `/demo-premium` |

La landing publicada no se modifica; los parámetros solo se leen con la
analítica existente de la landing.

## 5. Indexación y aislamiento

- `noindex, nofollow, noarchive` en `<meta>` y en `X-Robots-Tag`.
- Fuera de `sitemap.xml`, `robots.txt`, menús, directorio y portada (lo
  verifican `tests/demo-premium.test.mjs` y `tests/e2e-demo-premium.cjs`).
- `_headers` solo contiene reglas para `/demo-premium`, `/demo-premium.html`,
  `/en/demo-premium` y `/en/demo-premium.html`; la prueba e2e comprueba que
  `/`, `/en/`, `/miniweb`, `/en/miniweb` y `/registra-tu-empresa` no reciben
  esas cabeceras.

## 6. Pruebas

```
node --no-warnings --test tests/demo-premium.test.mjs           # reglas, validador, páginas, aislamiento
(cd admin-worker && node --no-warnings --test test/herramientas-demo.test.js)  # acceso, CSP, menú
node scripts/build-public.mjs && npx wrangler pages dev dist --port 8890
BASE=http://127.0.0.1:8890 node tests/e2e-demo-premium.cjs     # 5 perfiles × ES/EN, estados, cabeceras, axe
```

Las pruebas en iPhone y Android físicos siguen el protocolo entregado a
Dirección y **no se dan por superadas** hasta registrar resultados reales.

## 7. Despliegue y reversión

Sitio y panel se publican por separado (cada uno requiere autorización):

- **Sitio** (Cloudflare Pages): merge a `main` → compilación de Pages.
  Reversión: revertir el merge o «Rollback» al despliegue anterior en Pages.
- **Panel** (Worker `admin-worker`, Workers Builds observa `admin-worker/*`):
  el merge a `main` redespliega el **mismo Worker que ejecuta los crons de
  facturación** (código de facturación sin cambios). Reversión: «Rollback»
  en Cloudflare → Workers → Deployments, o revertir el merge.
