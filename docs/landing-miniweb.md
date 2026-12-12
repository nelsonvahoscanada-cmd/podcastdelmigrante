# Landing comercial «Miniweb Premium» (/miniweb y /en/miniweb)

Página de venta del Perfil Empresarial Premium, que se presenta como **tres soluciones en una sola suscripción mensual**:

| Pilar | Concepto | Qué incluye |
|---|---|---|
| Identidad digital | Que te guarden | Tarjeta profesional digital, vCard y dos códigos QR |
| Presencia empresarial | Que te conozcan | Miniweb profesional con servicios, fotos, video y botones de contacto |
| Visibilidad digital | Que te encuentren | SEO, preparación para búsquedas con IA y estadísticas del perfil |

El diseño V2 lo aprobó Dirección (OT-003). Esta página no cambia precios, condiciones, formularios, perfiles, Stripe, Cloudflare ni bases de datos.

## Archivos

| Archivo | Qué es |
|---|---|
| `miniweb.html`, `en/miniweb.html` | Las dos páginas (HTML estático) |
| `css/miniweb.css` | Estilos propios. Solo los cargan estas dos páginas; todas las clases empiezan por `lp-` y no cambian `styles.css`. |
| `js/miniweb.js` | Barra fija de contratación en celular y año del pie |
| `assets/directorio/miniweb-og-{es,en}.jpg` | Imagen Open Graph de 1200 × 630, con el contenido dentro del cuadrado central (x 285–915) para los recortes cuadrados |
| `assets/directorio/logo-pdm-128.webp` | Logo reducido (7 KB) para la cabecera y el pie de esta página |
| `tests/miniweb.test.mjs`, `tests/e2e-miniweb.cjs` | Pruebas |

Reutiliza las imágenes de dispositivos del Directorio V3 (`miniweb-dispositivos{,-en}-{560,878}.webp`), las fuentes del sitio y el pie de página existente (copiado tal cual, con rutas absolutas).

## Botones

| Botón | Destino |
|---|---|
| «Quiero mi Miniweb Premium» (portada, precio, cierre y barra fija) | `/registra-tu-empresa?plan=premium` |
| «Empezar gratis» (portada, precio y cierre) | `/registra-tu-empresa?plan=gratuito` |
| «Ver planes y condiciones» | `/planes-directorio` |

El formulario ya preselecciona el plan con `?plan=`. En inglés, los botones llevan `hreflang="es"` y un aviso indica que la página de planes y el formulario solo están en español.

La portada, la página de planes, el pie y el formulario **no enlazan todavía** a la landing. Los enlaces internos se evaluarán más adelante; una prueba lo comprueba.

## Barra fija (celular, menos de 700 px)

- Oculta al cargar.
- Aparece cuando los botones de la portada salen de la pantalla.
- Se oculta en el precio, el cierre y el pie (`[data-sin-barra]`).
- Mientras se ve, `body.con-barra` reserva su altura para no tapar contenido.
- Oculta: `aria-hidden` y fuera del orden de tabulación.
- Respeta la zona segura del iPhone y «reducir movimiento».

## SEO y campañas

- Canonical propio en cada idioma; `hreflang` es / en / x-default (x-default = español).
- Open Graph y Twitter (`summary_large_image`) con la imagen de cada idioma.
- JSON-LD `Service` con `Offer` de 24.99 CAD al mes, sin valoraciones.
- Las dos URL están en `sitemap.xml`.
- **UTM:** `js/analytics.js` guarda `utm_source`, `utm_medium`, `utm_campaign` y `utm_content` en `sessionStorage` (`pdm_utm`). La canónica no lleva parámetros, así que los enlaces de campaña no crean URL nuevas en los buscadores. Ejemplo: `/miniweb?utm_source=instagram&utm_medium=social&utm_campaign=miniweb-premium`.
- **Eventos:** cada botón lleva `data-track`:

  | Evento | `data-track-target` |
  |---|---|
  | `miniweb_cta_premium` | `portada`, `precio`, `cierre` o `barra` |
  | `miniweb_cta_gratis` | `portada`, `precio` o `cierre` |
  | `miniweb_planes` | — |

  Los eventos se emiten en `dataLayer` y en `pdm:analytics`.

  **Hoy no se envían a `/api/events`** (`window.PDM_ANALYTICS = { endpoint: "" }`): el Worker de analítica solo acepta eventos de los perfiles (`ALLOWED_EVENTS` en `analytics-worker/src/worker.js`) y los rechazaría. Para registrarlos hay que añadir esos tres eventos al Worker y desplegarlo, lo que requiere autorización de Dirección. Después se quita esa línea de las dos páginas.

## Contenido ilustrativo

- Los ejemplos («Tu Panadería», «Tu Empresa de Remodelaciones», «Tu Estudio Profesional», «Tu Empresa de Limpieza» y sus equivalentes en inglés) llevan la nota de negocios ficticios.
- El gráfico «Estadísticas de tu perfil» lleva «Ejemplo ilustrativo».
- La tarjeta con códigos QR dice que son un ejemplo y que no son funcionales.
- No se usan perfiles reales mientras sus titulares no lo autoricen.
- No se menciona la tarjeta física PVC/NFC ni la demostración interactiva («Miniweb Live Demo»).

## Pruebas

```bash
node --no-warnings --test tests/miniweb.test.mjs
node scripts/build-public.mjs --out=/tmp/dist
npx wrangler pages dev /tmp/dist --port 8890
BASE=http://127.0.0.1:8890 node tests/e2e-miniweb.cjs
```

`e2e-miniweb.cjs` comprueba lo siguiente, sin enviar el formulario ni hacer pagos:

- 320, 375, 390, 768, 1024 y 1440 px: sin desbordamiento, imágenes cargadas y portada sin solapes;
- primera pantalla del celular;
- barra fija;
- cada botón abre el formulario con el plan marcado;
- idioma y preguntas frecuentes con teclado;
- UTM y eventos, sin envíos a `/api/events`;
- imagen Open Graph.
