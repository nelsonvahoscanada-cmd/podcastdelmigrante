# `pdm_lang`: preferencia de idioma — verificación técnica y texto aprobado

**Estado:** **aprobado por la dirección el 03-12-2026**, con la aclaración final sobre cómo eliminar la preferencia (PR #147). Documento interno (`docs/` no se publica).

## Verificación técnica (03-12-2026, PR #147)

| Aspecto | Resultado |
|---|---|
| Tecnología | Almacenamiento local del navegador (`localStorage`), clave `pdm_lang`. **No es una cookie.** |
| Qué guarda | Solo el texto `es` o `en`. Ningún dato personal, identificador, fecha ni historial |
| Cuándo se crea | Únicamente cuando el visitante usa el selector ES \| EN, elige una opción en la franja de sugerencia o en el aviso de página sin traducción. Abrir el sitio no lo crea |
| Para qué se usa | Mostrar, en visitas posteriores, la sugerencia de leer la página en el idioma elegido. **Nunca redirige automáticamente** |
| Duración | Sin caducidad. Persiste hasta que el visitante borra los datos del sitio en su navegador, o elige el otro idioma, lo que sobrescribe el valor |
| Transmisión | **Ninguna.** Las cookies viajan con cada petición; el almacenamiento local no. Prueba en navegador con el selector usado en tres páginas: 66 peticiones registradas, 0 contenían `pdm_lang` (dirección, cuerpo ni cabeceras); 0 dominios externos; 0 envíos de datos; 0 cookies |
| Quién lo lee | Solo `js/nav.js` (funciones `readPref` y `savePref`). Ningún otro script del sitio, función del servidor, Worker de estadísticas ni panel lo usa |
| Terceros | Ninguno. No se usa para medición, publicidad ni perfiles |
| Consentimiento | Es una preferencia funcional que el propio visitante elige con una acción explícita. Su calificación jurídica (por ejemplo, frente a la Ley 25 de Quebec y la PIPEDA) corresponde a la revisión legal |

## Texto aprobado para la política de cookies

**Español** (publicado en la tabla de `/cookies`):

> **`pdm_lang`** (almacenamiento local del navegador) — **Quién la usa:** El Podcast del Migrante. — **Para qué:** recordar el idioma que elegiste en el selector ES | EN. Guarda solo «es» o «en». No te identifica, no se envía a nuestros servidores ni a terceros y no se usa para medición ni publicidad. — **Dónde y cuánto dura:** en todo el sitio. Se crea solo si usas el selector o la sugerencia de idioma, y se conserva en tu navegador hasta que borres los datos del sitio. Puedes eliminar esta preferencia en cualquier momento borrando los datos del sitio desde la configuración de tu navegador.

**English** (aprobado; se conserva para la futura versión inglesa de la política de cookies, fase 3; todavía no publicado):

> **`pdm_lang`** (browser local storage) — **Used by:** El Podcast del Migrante. — **Purpose:** to remember the language you chose with the ES | EN selector. It stores only "es" or "en". It does not identify you, is not sent to our servers or to third parties, and is not used for analytics or advertising. — **Where and for how long:** across the whole site. It is created only if you use the language selector or the language suggestion, and it stays in your browser until you clear the site's data. You can remove this preference at any time by clearing the site’s data in your browser settings.
