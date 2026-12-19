/*
  herramientas-demo.js — Miniweb Live Demo (OT-004, Fase 2)
  Herramienta PRIVADA del panel: admin.podcastdelmigrante.com/herramientas/demo
  (Cloudflare Access + verificación del JWT en src/index.js, como todo el panel).

  Traslado de la maqueta aprobada Miniweb Live Demo V2 (siete pasos, diez
  plantillas, galería, video, dispositivos, ES/EN, cronómetro), más:
    - QR del segundo dispositivo: abre /demo-premium con datos mínimos en el
      fragmento (#), con consentimiento del empresario;
    - QR de la landing con la convención UTM aprobada (utm_source=demo_comercial);
    - descarga local de la vCard FICTICIA de la plantilla (.vcf);
    - cierre conectado a la landing oficial.
  Todo ocurre en este navegador: nada se envía al servidor ni se guarda
  (sin fetch, sin cookies, sin almacenamiento). Las fotos y el video cargados
  viven como URL blob: en memoria y se liberan al reiniciar.

  Plantillas, validación del enlace, ilustraciones y vCard:
  /js/demo-premium-core.js (copia idéntica de js/demo-premium-core.js del sitio).
*/
import * as PD from "/js/demo-premium-core.js";
import { openGenerator, imageToBlob } from "/js/propuesta-puente.js";
{
const LOGO="/img/logo.png";
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=(s,o)=>s.replace(/\{(\w)\}/g,(_,k)=>o[k]??'');

/* =================== textos de interfaz =================== */
const T={
es:{stepsAl:"Recorrido",reset:"Reiniciar",prep:"Preparación",ready:"Lista en",
steps:["Actividad","Personalizar","Presentar","Tecnología","Beneficios","Inversión","Cierre"],
stepOf:"Paso {n} de 7 · {s}",prev:"Anterior",nextP:"Siguiente",navAl:"Navegación del recorrido",viewAl:"Vista",vEdit:"Editar",vPrev:"Ver miniweb",
s1k:"Paso 1 · Actividad comercial",s1t:"¿A qué se dedica el negocio?",s1l:"Elige la plantilla más cercana. Todo se puede cambiar después: textos, fotos, colores y contacto.",s1n:"Negocios ficticios e ilustraciones originales creadas para esta demostración.",
pTitle:"Personaliza la miniweb",pLead:"Cada cambio se ve al instante en la vista previa.",
privacy:"Los datos, fotos y videos se quedan solo en este navegador mientras dure la demostración. Nada se envía ni se guarda. Solo el QR «Tu miniweb en tu celular» lleva, con autorización, el nombre comercial y las opciones de diseño. Usa «Reiniciar» antes del siguiente cliente.",
curT:"Plantilla",change:"Cambiar",
gBiz:"Negocio",fBiz:"Nombre comercial",fAct:"Actividad comercial",fCity:"Ciudad",fCountry:"País",fDesc:"Descripción empresarial",fSvc:"Servicios",fSvcH:"Uno por línea (hasta 9).",
gPer:"Propietario o profesional",fOwner:"Nombre",fRole:"Cargo",gImg:"Logo y fotografías",
gGal:"Galería",gAdd:"Añadir fotos",gRestore:"Restaurar fotos de la plantilla",gHint:"Hasta 12 fotos. Reordénalas con las flechas. No salen de este dispositivo.",gUp:"Subir",gDown:"Bajar",gDel:"Eliminar",gIll:"Ilustración de la plantilla",gYours:"Foto cargada",gFull:"La galería admite hasta 12 fotos.",
gVid:"Video de presentación",vOn:"Mostrar la sección de video",vUp:"Cargar video local",vDel:"Usar video de ejemplo",vHint:"En la miniweb real, el video del cliente se publica desde su canal de YouTube. Aquí se muestra un video ilustrativo o un archivo local que no se sube a ningún servidor.",
vDemo:"Ahora: video ilustrativo generado con las fotos de la galería.",vFile:"Ahora: video local «{n}» (solo en memoria).",vBad:"Este navegador no puede reproducir ese video. Prueba con MP4 o WebM.",
gCol:"Colores corporativos",presetsAl:"Combinaciones sugeridas",fCP:"Color principal",fCA:"Color de acento",
gCon:"Contacto",fPhone:"Teléfono",fEmail:"Correo electrónico",gSoc:"Redes sociales",socH:"Deja vacía una red para ocultarla.",
prevAl:"Vista previa",kindAl:"Modalidad",kWeb:"Miniweb empresarial",kCard:"Tarjeta digital",devAl:"Dispositivo",dPhone:"Celular",dTab:"Tableta",dDesk:"Computador",
tag:"Vista previa ilustrativa con datos ficticios · los botones no llaman, no envían mensajes ni guardan contactos",
iLogo:"Logo del negocio",iCover:"Fotografía de portada",iPhoto:"Fotografía personal",iUp:"Cargar",iDel:"Quitar",iHint:"JPG, PNG o WebP. La imagen no sale de este dispositivo.",iBad:"Ese archivo no es una imagen compatible.",iBig:"El archivo es demasiado grande.",
dirLbl:"Directorio Empresarial",premium:"Perfil Premium",wa:"WhatsApp",call:"Llamar",mail:"Correo",save:"Guardar contacto",about:"Sobre nosotros",svc:"Servicios",gal:"Galería",galAl:"Galería",
vidT:"Video de presentación",vidCap:"Video ilustrativo · toca para reproducir",vidTag:"Video ilustrativo",play:"Reproducir",pause:"Pausar",
meet:"Conoce a {n}",connect:"Conecta con {b}",qr1:"Visita mi miniweb",qr1c:"Escanea y conoce mis servicios",qr2:"Guarda mi contacto",qr2c:"Escanea y guarda mi contacto",
qrIll:"Códigos QR ilustrativos en la vista previa · prueba los QR reales en el paso Tecnología",galIll:"Imágenes ilustrativas",contact:"Contacto",ft:"Miniweb Premium publicada en el <b>Directorio Empresarial</b> de El Podcast del Migrante",
seeWeb:"Ver la miniweb de {b}",demoAct:"Demostración: este botón abriría {x}. No se realiza ninguna acción real.",xWa:"una conversación de WhatsApp",xCall:"una llamada",xMail:"un correo",xSoc:"la red social {s}",
s4k:"Pruébalo en tu celular",s4t:"Escanea y comprueba cómo funciona",s4l:"Estos tres códigos QR son reales. Los dos primeros usan un contacto ficticio y la página oficial. El tercero abre esta demostración en el celular del empresario, solo con los datos que autorice.",
q1t:"Guarda un contacto en un segundo",q1p:"Así guardarán tus clientes tu tarjeta digital.",q1s:["Abre la cámara del celular.","Apunta al código.","Toca «Añadir contacto» o «Crear contacto»."],q1v:"Ver contenido de la vCard",fic:"Contacto ficticio de demostración",
q2t:"Abre una página desde el QR",q2p:"Así llegarán tus clientes a tu miniweb desde un volante, el mostrador o tu vehículo.",q2s:["Escanea con la cámara.","Toca el enlace que aparece.","Se abre la página oficial de Miniweb Premium."],q2n:"Página oficial identificada como demostración comercial. No envía datos de este negocio.",q2u:"podcastdelmigrante.com/miniweb",q1dl:"Descargar vCard ficticia (.vcf)",q1done:"Se descargó la vCard ficticia de demostración.",q3t:"Tu miniweb en tu celular",q3p:"El empresario escanea y ve esta demostración en su propio teléfono, con su nombre comercial.",q3s:["Escanea con la cámara.","Toca el enlace que aparece.","Se abre la demostración, marcada como tal."],q3inc:"Se incluirá en el enlace",q3svc:"Servicios (hasta 4)",q3days:"caduca en {d} días",q3no:"No se incluyen fotografías, logo, nombres personales, teléfonos, correos, direcciones ni redes sociales.",q3hist:"El enlace puede quedar en el historial del celular y puede reenviarse: quien lo reciba verá la misma demostración.",q3consent:"El empresario autoriza mostrar su nombre comercial en la demostración y sabe que el enlace puede quedar en el historial o reenviarse.",q3gen:"Generar QR",q3ok:"Generado con autorización del empresario",q3until:"disponible hasta el {d}",q3copy:"Copiar enlace",q3edit:"Cambiar datos",q3copied:"Enlace copiado.",q3nocopy:"No se pudo copiar el enlace.",q3bad:"Este nombre comercial no se puede incluir: usa de 2 a 60 caracteres (letras, números y signos básicos), sin teléfonos, correos ni enlaces.",q3ph:"El QR aparece al confirmar la autorización",
tTitle:"Lo que funciona detrás de la miniweb",tLead:"Componentes incluidos en el Perfil Empresarial Premium, mostrados con datos de ejemplo.",
tcCard:"Tarjeta digital y vCard",tcCardP:"El contacto completo en un archivo que el cliente guarda en su teléfono con un toque.",seeV:"Ver vCard de la miniweb",
tcBtn:"Botones de comunicación",tcBtnP:"WhatsApp, llamada, correo y redes, siempre a un toque. En la demo solo muestran un aviso.",
tcSt:"Estadísticas del perfil",tcStP:"Visitas y clics del perfil en el panel del cliente.",sim:"Datos simulados",ill:"Ilustrativo",
stV:"visitas en los últimos 30 días",stRows:["WhatsApp","Llamadas","Correo","vCard guardada","Escaneos QR"],
tcSeo:"Preparación para buscadores e IA",tcSeoP:"Títulos, descripciones y datos estructurados (Schema.org) para que buscadores y herramientas de IA interpreten mejor el perfil.",
seoDisc:"Preparación técnica. No garantiza posicionamiento, indexación ni recomendaciones de plataformas de inteligencia artificial.",
vTitle:"Contenido de la vCard",vNote:"Vista previa del archivo de contacto. En la demostración no se descarga ni se guarda nada.",vNoteF:"Contenido exacto del QR de demostración. Todos los datos son ficticios.",ok:"Entendido",close:"Cerrar",
s5k:"Propuesta para {b}",s5t:"Que te guarden, que te conozcan y que te encuentren",s5l:"Tres soluciones complementarias en una sola suscripción mensual.",
p1:"Que te guarden",p1s:"Identidad digital",p1l:["Tarjeta digital profesional","vCard para guardar tu contacto","Dos códigos QR: miniweb y contacto"],
p2:"Que te conozcan",p2s:"Presencia empresarial",p2l:["Miniweb profesional personalizada","Fotografías, galería y video de presentación","Botones directos a WhatsApp, llamada y correo"],
p3:"Que te encuentren",p3s:"Visibilidad digital",p3l:["Optimización SEO del perfil","Preparación para buscadores con IA","Estadísticas de tu perfil"],
s6t:"Tu inversión mensual",perMonth:"CAD / mes",t1:"Sin permanencia mínima",t2:"Mes 13 gratis después de completar 12 pagos elegibles",t3:"Miniweb empresarial y tarjeta digital en la misma suscripción",
incT:"Todo lo que incluye",inc:["Miniweb personalizada para tu negocio","Fotografías de tu negocio, según la plantilla","Tu video de presentación, si nos lo proporcionas","Botón directo a WhatsApp, además de llamada y correo","Enlaces a tus redes sociales oficiales","Dos códigos QR: tu miniweb y tu contacto","Tarjeta digital vCard para guardar tu contacto","Estadísticas de las visitas y los clics de tu perfil"],
s7k:"Cierre comercial",s7t:"{b}, lista para que la encuentren",s7l:"La miniweb y la tarjeta digital que acabas de ver, publicadas en el Directorio Empresarial de El Podcast del Migrante.",
propBtn:"Generar propuesta",propNote:"Abre el Generador de propuestas en otra pestaña con los datos de esta demostración, sin volver a escribirlos. No se guarda nada.",propBlocked:"El navegador bloqueó la pestaña nueva. Permita las ventanas emergentes para este panel e inténtelo de nuevo.",hire:"Quiero mi Miniweb Premium",hireNote:"Abre la página oficial de Miniweb Premium en una pestaña nueva. No envía datos de este negocio.",nextClient:"Terminar y atender al siguiente cliente",
cNote1:"Las estadísticas mostradas son simuladas. Los QR de la miniweb de ejemplo son ilustrativos; los del paso de tecnología usan datos ficticios.",cNote2:"El servicio facilita la presencia digital, pero no garantiza clientes, visitas, posicionamiento ni recomendaciones de plataformas de inteligencia artificial.",
hTitle:"Representación del botón de contratación",hBody:"En el producto real, este botón lleva al formulario de registro con el plan Premium seleccionado.",hBody2:"En esta fase de diseño no se envía ninguna solicitud, no se crea ninguna cuenta y no se procesa ningún pago.",
rTitle:"¿Reiniciar la demostración?",rBody:"Se borrarán los datos escritos, las fotos, el video cargado y los colores. La demostración vuelve al paso 1.",rYes:"Sí, reiniciar",rNo:"Cancelar",rDone:"Demostración reiniciada. Lista para el siguiente cliente.",
cTitle:"¿Cambiar de plantilla?",cBody:"Los textos, colores y fotos de la galería se reemplazarán por los de la nueva plantilla. El logo, la portada y la foto personal que hayas cargado se conservan.",cYes:"Cambiar plantilla",
nextTo:"{s}",lightOf:"{i} de {n}"},
en:{stepsAl:"Journey",reset:"Reset",prep:"Prep time",ready:"Ready in",
steps:["Business type","Customise","Present","Technology","Benefits","Investment","Close"],
stepOf:"Step {n} of 7 · {s}",prev:"Back",nextP:"Next",navAl:"Journey navigation",viewAl:"View",vEdit:"Edit",vPrev:"View site",
s1k:"Step 1 · Line of business",s1t:"What does the business do?",s1l:"Pick the closest template. Everything can be changed afterwards: text, photos, colours and contact details.",s1n:"Fictional businesses and original illustrations created for this demo.",
pTitle:"Customise the mini website",pLead:"Every change shows instantly in the preview.",
privacy:"Data, photos and videos stay only in this browser for the length of the demo. Nothing is sent or saved. Only the “Your mini website on your phone” QR code carries, with consent, the business name and design choices. Use “Reset” before the next client.",
curT:"Template",change:"Change",
gBiz:"Business",fBiz:"Business name",fAct:"Line of business",fCity:"City",fCountry:"Country",fDesc:"Business description",fSvc:"Services",fSvcH:"One per line (up to 9).",
gPer:"Owner or professional",fOwner:"Name",fRole:"Title",gImg:"Logo and photos",
gGal:"Gallery",gAdd:"Add photos",gRestore:"Restore template photos",gHint:"Up to 12 photos. Reorder them with the arrows. They never leave this device.",gUp:"Move up",gDown:"Move down",gDel:"Delete",gIll:"Template illustration",gYours:"Uploaded photo",gFull:"The gallery holds up to 12 photos.",
gVid:"Presentation video",vOn:"Show the video section",vUp:"Load local video",vDel:"Use sample video",vHint:"On the real mini website, the client's video is published from their YouTube channel. Here you see an illustrative video or a local file that is never uploaded.",
vDemo:"Now: illustrative video made from the gallery photos.",vFile:"Now: local video “{n}” (in memory only).",vBad:"This browser cannot play that video. Try MP4 or WebM.",
gCol:"Brand colours",presetsAl:"Suggested combinations",fCP:"Main colour",fCA:"Accent colour",
gCon:"Contact",fPhone:"Phone",fEmail:"Email",gSoc:"Social media",socH:"Leave a network empty to hide it.",
prevAl:"Preview",kindAl:"Format",kWeb:"Business mini website",kCard:"Digital card",devAl:"Device",dPhone:"Phone",dTab:"Tablet",dDesk:"Computer",
tag:"Illustrative preview with fictional data · buttons do not call, send messages or save contacts",
iLogo:"Business logo",iCover:"Cover photo",iPhoto:"Personal photo",iUp:"Upload",iDel:"Remove",iHint:"JPG, PNG or WebP. The image never leaves this device.",iBad:"That file is not a supported image.",iBig:"The file is too large.",
dirLbl:"Business Directory",premium:"Premium Profile",wa:"WhatsApp",call:"Call",mail:"Email",save:"Save contact",about:"About us",svc:"Services",gal:"Gallery",galAl:"Gallery",
vidT:"Presentation video",vidCap:"Illustrative video · tap to play",vidTag:"Illustrative video",play:"Play",pause:"Pause",
meet:"Meet {n}",connect:"Connect with {b}",qr1:"Visit my mini website",qr1c:"Scan to see my services",qr2:"Save my contact",qr2c:"Scan to save my contact",
qrIll:"Illustrative QR codes in the preview · try the real QR codes in the Technology step",galIll:"Illustrative images",contact:"Contact",ft:"Premium Mini Website published in the El Podcast del Migrante <b>Business Directory</b>",
seeWeb:"See the {b} mini website",demoAct:"Demo: this button would open {x}. No real action is taken.",xWa:"a WhatsApp chat",xCall:"a phone call",xMail:"an email",xSoc:"the {s} profile",
s4k:"Try it on your phone",s4t:"Scan and see how it works",s4l:"These three QR codes are real. The first two use a fictional contact and the official page. The third opens this demo on the business owner's phone, with only the data they authorise.",
q1t:"Save a contact in one second",q1p:"This is how your clients will save your digital card.",q1s:["Open your phone camera.","Point it at the code.","Tap “Add contact” or “Create contact”."],q1v:"View vCard content",fic:"Fictional demo contact",
q2t:"Open a page from the QR",q2p:"This is how clients will reach your mini website from a flyer, the counter or your vehicle.",q2s:["Scan with the camera.","Tap the link that appears.","The official Premium Mini Website page opens."],q2n:"Official page, tagged as a sales demo. It sends no data about this business.",q2u:"podcastdelmigrante.com/en/miniweb",q1dl:"Download fictional vCard (.vcf)",q1done:"The fictional demo vCard was downloaded.",q3t:"Your mini website on your phone",q3p:"The business owner scans and sees this demo on their own phone, with their business name.",q3s:["Scan with the camera.","Tap the link that appears.","The demo opens, clearly marked as a demo."],q3inc:"The link will include",q3svc:"Services (up to 4)",q3days:"expires in {d} days",q3no:"No photos, logo, personal names, phone numbers, emails, addresses or social media are included.",q3hist:"The link may stay in the phone's history and can be forwarded: anyone who receives it will see the same demo.",q3consent:"The business owner agrees to show their business name in the demo and knows the link may stay in the history or be forwarded.",q3gen:"Create QR code",q3ok:"Created with the business owner's consent",q3until:"available until {d}",q3copy:"Copy link",q3edit:"Change details",q3copied:"Link copied.",q3nocopy:"The link could not be copied.",q3bad:"This business name cannot be included: use 2 to 60 characters (letters, numbers and basic punctuation), with no phone numbers, emails or links.",q3ph:"The QR code appears once consent is confirmed",
tTitle:"What works behind the mini website",tLead:"Components included in the Premium Business Profile, shown with sample data.",
tcCard:"Digital card and vCard",tcCardP:"The full contact in one file that clients save to their phone with a tap.",seeV:"View the mini website vCard",
tcBtn:"Communication buttons",tcBtnP:"WhatsApp, call, email and social media, always one tap away. In the demo they only show a notice.",
tcSt:"Profile statistics",tcStP:"Profile visits and clicks in the client dashboard.",sim:"Simulated data",ill:"Illustrative",
stV:"visits in the last 30 days",stRows:["WhatsApp","Calls","Email","vCard saved","QR scans"],
tcSeo:"Ready for search engines and AI",tcSeoP:"Titles, descriptions and structured data (Schema.org) so search engines and AI tools can better understand the profile.",
seoDisc:"Technical preparation. It does not guarantee rankings, indexing or recommendations from AI platforms.",
vTitle:"vCard content",vNote:"Preview of the contact file. Nothing is downloaded or saved in the demo.",vNoteF:"Exact content of the demo QR code. All data is fictional.",ok:"Got it",close:"Close",
s5k:"Proposal for {b}",s5t:"Get saved, get known and get found",s5l:"Three complementary solutions in one monthly subscription.",
p1:"Get saved",p1s:"Digital identity",p1l:["Professional digital card","vCard to save your contact","Two QR codes: mini website and contact"],
p2:"Get known",p2s:"Business presence",p2l:["Customised professional mini website","Photos, gallery and presentation video","Direct WhatsApp, call and email buttons"],
p3:"Get found",p3s:"Digital visibility",p3l:["Profile SEO optimisation","Ready for AI-powered search","Your profile statistics"],
s6t:"Your monthly investment",perMonth:"CAD / month",t1:"No minimum commitment",t2:"Month 13 free after completing 12 eligible payments",t3:"Business mini website and digital card in the same subscription",
incT:"Everything included",inc:["Mini website customised for your business","Photos of your business, per the template","Your presentation video, if you provide it","Direct WhatsApp button, plus call and email","Links to your official social media","Two QR codes: your mini website and your contact","vCard digital card to save your contact","Statistics on your profile visits and clicks"],
s7k:"Closing",s7t:"{b}, ready to be found",s7l:"The mini website and digital card you just saw, published in the El Podcast del Migrante Business Directory.",
propBtn:"Generate proposal",propNote:"Opens the Proposal Generator in another tab with this demo’s details, so nothing has to be typed again. Nothing is saved.",propBlocked:"The browser blocked the new tab. Allow pop-ups for this panel and try again.",hire:"I want my Premium mini website",hireNote:"Opens the official Premium Mini Website page in a new tab. It sends no data about this business.",nextClient:"Finish and serve the next client",
cNote1:"Statistics shown are simulated. QR codes inside the sample mini website are illustrative; those in the Technology step use fictional data.",cNote2:"The service supports your digital presence but does not guarantee customers, visits, rankings or recommendations from AI platforms.",
hTitle:"Sign-up button preview",hBody:"In the real product, this button opens the sign-up form with the Premium plan selected.",hBody2:"At this design stage no request is sent, no account is created and no payment is processed.",
rTitle:"Reset the demo?",rBody:"Typed data, photos, the loaded video and colours will be cleared. The demo returns to step 1.",rYes:"Yes, reset",rNo:"Cancel",rDone:"Demo reset. Ready for the next client.",
cTitle:"Change template?",cBody:"Text, colours and gallery photos will be replaced by the new template's. Any logo, cover or personal photo you uploaded is kept.",cYes:"Change template",
nextTo:"{s}",lightOf:"{i} of {n}"}};

/* =================== plantillas (negocios ficticios) =================== */
const TPL=PD.TPL;
const TP=id=>TPL.find(x=>x.id===id);
const country=l=>l==='es'?'Canadá':'Canada';
const tplFields=(t,l)=>({bizName:t.biz,activity:t[l].act,city:t.city,country:country(l),desc:t[l].desc,services:t[l].svc.join('\n'),owner:t.owner,role:t[l].role,phone:t.phone,wa:t.phone,email:t.email,instagram:t.ig,facebook:t.fb,tiktok:t.tk,linkedin:t.li});
const FIELDS=Object.keys(tplFields(TPL[0],'es'));
const PRESETS=[["#0f5e5a","#f2b134"],["#1d3557","#e76f51"],["#5a2a1b","#e8b04a"],["#111111","#8fc408"],["#5b2a6e","#f4c430"],["#1f4e8c","#4fd1a5"]];

/* =================== estado (solo en memoria) =================== */
let S;
const galFromTpl=()=>[0,1,2,3].map(i=>({id:'t'+i+Math.random().toString(36).slice(2,6),ill:i}));
function fresh(lang){const t=TPL[0];return {lang,step:1,dev:'phone',kind:'web',tpl:t.id,chosen:false,f:tplFields(t,lang),touched:new Set(),img:{logo:null,cover:null,photo:null},c:{p:t.c[0],a:t.c[1]},gal:galFromTpl(),vid:{on:true,url:null,name:''},t0:null,tReady:null,share:null}}
S=fresh('es');
const t=k=>T[S.lang][k];

/* =================== color =================== */
const {lum,onC,mix,safe}=PD;
const vars=()=>`--p:${S.c.p};--a:${S.c.a};--pt:${onC(S.c.p)};--at:${onC(S.c.a)};--pd:${safe(S.c.p)}`;
const initials=s=>(s||'').trim().split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0].toUpperCase()).join('')||'PDM';

/* =================== ilustraciones originales (SVG) =================== */
/* Ilustraciones originales: js/demo-premium-core.js (compartido con la demostración pública) */
const ICON={rest:'<path d="M7 2v9M4 2v5a3 3 0 0 0 6 0V2M7 11v11M17 2c-2 0-3 3-3 7s1 5 3 5v8"/>',build:'<path d="M2 20h20M5 20V9l7-5 7 5v11M9 20v-6h6v6"/>',house:'<path d="M3 11l9-7 9 7M5 10v10h14V10"/><circle cx="12" cy="14" r="2"/>',shield:'<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',spark:'<path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/>',truck:'<path d="M2 6h12v10H2zM14 10h4l3 3v3h-7"/><circle cx="6" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',drop:'<path d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z"/>',bag:'<path d="M5 8h14l-1 13H6zM9 8V6a3 3 0 0 1 6 0v2"/>',case:'<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5h6v2M3 13h18"/>',pen:'<path d="M4 20l4-1 11-11-3-3L5 16zM14 6l3 3"/>'};
const IC=k=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`;
const {svgURI,cover,photo}=PD;
const defLogo=()=>{const {p,a}=S.c;return svgURI(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="${p}"/><circle cx="100" cy="100" r="78" fill="none" stroke="${a}" stroke-width="6"/><text x="100" y="122" font-family="Georgia,serif" font-size="66" font-weight="700" text-anchor="middle" fill="${onC(p)}">${esc(initials(S.f.bizName))}</text></svg>`)};
const defPhoto=()=>{const {p,a}=S.c;return svgURI(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="${mix(a,'#ffffff',.35)}"/><circle cx="100" cy="82" r="38" fill="${mix(p,'#ffffff',.15)}"/><path d="M28 200c6-46 36-70 72-70s66 24 72 70z" fill="${p}"/></svg>`)};
const cur=()=>TP(S.tpl);
const img=k=>S.img[k]||(k==='logo'?defLogo():k==='photo'?defPhoto():cover(cur(),S.c.p,S.c.a));
const galSrc=g=>g.src||photo(cur(),g.ill,S.c.p,S.c.a);
const galCap=g=>g.ill!=null?cur()[S.lang].cap[g.ill]:'';

/* =================== QR =================== */
const hash=s=>{let h=2166136261;for(const ch of s){h^=ch.charCodeAt(0);h=Math.imul(h,16777619)}return h>>>0};
const fakeQR=(seed)=>{const N=25;let x=hash(seed)||1;const rnd=()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return (x>>>0)/4294967296};
 const zone=(i,j)=>(i<8&&j<8)||(i<8&&j>=N-8)||(i>=N-8&&j<8);let r='';for(let i=0;i<N;i++)for(let j=0;j<N;j++){if(!zone(i,j)&&rnd()<.48)r+=`M${j} ${i}h1v1h-1z`}
 const f=(a,b)=>`<path d="M${b} ${a}h7v7h-7zM${b+1} ${a+1}v5h5v-5z" fill-rule="evenodd"/><rect x="${b+2}" y="${a+2}" width="3" height="3"/>`;
 return `<svg viewBox="-2 -2 ${N+4} ${N+4}" role="img" aria-label="QR · ${esc(t('ill'))}"><rect x="-2" y="-2" width="${N+4}" height="${N+4}" fill="#fff"/><g fill="#111">${f(0,0)}${f(0,N-7)}${f(N-7,0)}<path d="${r}"/></g></svg>`};
qrcode.stringToBytes=qrcode.stringToBytesFuncs['UTF-8'];
function realQR(text,label,ecl){const q=qrcode(0,ecl||'M');q.addData(text,'Byte');q.make();const n=q.getModuleCount();let d='';
 for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(q.isDark(r,c))d+=`M${c} ${r}h1v1h-1z`;
 return `<svg viewBox="-4 -4 ${n+8} ${n+8}" role="img" aria-label="${esc(label)}" shape-rendering="crispEdges"><rect x="-4" y="-4" width="${n+8}" height="${n+8}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`}

/* =================== iconos =================== */
const I={
pin:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 21s-7-6.1-7-11.5a7 7 0 0 1 14 0C19 14.9 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
wa:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2c-1.6 0-3.1-.4-4.4-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.3-.4.8-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.4.1-.7.3-.2.3-.9.9-.9 2.2s.9 2.5 1 2.7c.1.2 1.8 2.8 4.4 3.9 1.6.7 2.3.8 3.1.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3z"/></svg>',
call:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/></svg>',
mail:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M22 6l-10 7L2 6"/></svg>',
save:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/></svg>',
instagram:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r=".8" fill="currentColor"/></svg>',
facebook:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M14 8V6.5c0-.8.2-1.3 1.4-1.3H17V2.2c-.3 0-1.3-.2-2.5-.2C12 2 10.6 3.5 10.6 6.1V8H8v3.2h2.6V22H14V11.2h2.7l.4-3.2z"/></svg>',
tiktok:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M16.6 2h-3.3v13.3a2.9 2.9 0 1 1-2.9-2.9c.3 0 .6 0 .8.1V9.1a6.3 6.3 0 1 0 5.4 6.2V8.6a7.7 7.7 0 0 0 4.4 1.4V6.7A4.4 4.4 0 0 1 16.6 2z"/></svg>',
linkedin:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M4.98 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM3 9.5h4V21H3zM9.5 9.5h3.8v1.6h.1c.5-1 1.8-2 3.8-2 4 0 4.8 2.6 4.8 6V21h-4v-5.3c0-1.3 0-2.9-1.8-2.9s-2 1.4-2 2.8V21h-4z"/></svg>',
id:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="5" width="20" height="14" rx="2"/><circle cx="8" cy="11" r="2"/><path d="M5 16c.5-1.5 1.7-2.2 3-2.2s2.5.7 3 2.2M14 10h5M14 14h4"/></svg>',
chat:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
chart:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/></svg>',
search:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>',
store:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9l1.5-5h15L21 9M3 9v1a3 3 0 0 0 6 0V9m0 1a3 3 0 0 0 6 0V9m0 1a3 3 0 0 0 6 0V9M5 13v8h14v-8"/></svg>',
play:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4l13 8-13 8z"/></svg>',
pause:'<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>',
up:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M18 15l-6-6-6 6"/></svg>',
down:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M6 9l6 6 6-6"/></svg>',
x:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M6 6l12 12M18 6L6 18"/></svg>'};

/* =================== derivados =================== */
const F=()=>{const f=S.f;return {...f,svcs:f.services.split('\n').map(s=>s.trim()).filter(Boolean).slice(0,9),place:[f.city,f.country].map(s=>s.trim()).filter(Boolean).join(', ')}};
const slug=s=>(s||'negocio').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'negocio';
const socs=f=>['instagram','facebook','tiktok','linkedin'].filter(k=>(f[k]||'').trim());
const first=n=>(n||'').trim().split(/\s+/)[0]||'';
const cap1=s=>({linkedin:'LinkedIn',tiktok:'TikTok'})[s]||(s?s[0].toUpperCase()+s.slice(1):'');
const socBtns=f=>{const s=socs(f);return s.length?`<ul class="soc">${s.map(k=>`<li><button type="button" data-act="soc" data-s="${k}" aria-label="${cap1(k)}">${I[k]}</button></li>`).join('')}</ul>`:''};

/* =================== vista previa =================== */
function videoHTML(){if(!S.vid.on)return '';const f=F();
 const body=S.vid.url?`<video controls playsinline preload="metadata" src="${S.vid.url}"></video>`:
  `<button type="button" class="vfac" data-act="vplay"><img src="${img('cover')}" alt=""><span class="pl">${I.play}</span><span class="vc">${esc(t('vidCap'))}</span></button>`;
 return `<div class="sec"><h2>${esc(t('vidT'))}</h2><div class="vid" id="vidBox">${body}</div></div>`}
function slidesHTML(){const f=F();const src=S.gal.length?S.gal.map(galSrc):[img('cover')];const imgs=[0,1,2,3].map(i=>src[i%src.length]);const dur=12;
 return `<div class="sl" style="--dur:${dur}s">${imgs.map((s,i)=>`<img src="${s}" alt="" style="animation-delay:${i*3}s">`).join('')}
 <span class="tg">${esc(t('vidTag'))}</span><button type="button" class="pp" data-act="vpause" aria-label="${esc(t('pause'))}">${I.pause}</button>
 <div class="cap"><b>${esc(f.bizName)}</b><span>${esc(f.activity)}</span></div><i class="bar"></i></div>`}
function webHTML(){const f=F();
 return `<div class="mw" style="${vars()}">
 <div class="site"><img src="${LOGO}" alt="">El Podcast del Migrante<span>${esc(t('dirLbl'))}</span></div>
 <div class="cov"><img src="${img('cover')}" alt=""></div>
 <div class="in">
  <div class="id"><img class="logo" src="${img('logo')}" alt="${esc(f.bizName)}"><div>
   <span class="lbl">${esc(t('premium'))}</span><h1>${esc(f.bizName)}</h1>
   ${f.activity?`<p class="act">${esc(f.activity)}</p>`:''}${f.place?`<p class="plc">${I.pin}${esc(f.place)}</p>`:''}
   ${f.owner?`<p class="own">${esc(f.owner)}${f.role?' · '+esc(f.role):''}</p>`:''}${socBtns(f)}
  </div></div>
  <div class="acts">
   ${f.wa?`<button type="button" class="b p" data-act="wa">${I.wa}${esc(t('wa'))}</button>`:''}
   ${f.phone?`<button type="button" class="b" data-act="call">${I.call}${esc(t('call'))}</button>`:''}
   ${f.email?`<button type="button" class="b" data-act="mail">${I.mail}${esc(t('mail'))}</button>`:''}
   <button type="button" class="b a" data-act="vcard">${I.save}${esc(t('save'))}</button>
  </div>
  ${f.desc?`<div class="sec"><h2>${esc(t('about'))}</h2><p>${esc(f.desc)}</p></div>`:''}
  ${videoHTML()}
  ${f.svcs.length?`<div class="sec"><h2>${esc(t('svc'))}</h2><ul class="svc">${f.svcs.map(s=>`<li><i>✓</i>${esc(s)}</li>`).join('')}</ul></div>`:''}
  ${S.gal.length?`<div class="sec"><h2>${esc(t('gal'))}</h2><div class="gal">${S.gal.map((g,i)=>`<button type="button" data-act="lb" data-i="${i}" aria-label="${esc(galCap(g)||t('gYours'))} · ${i+1}/${S.gal.length}"><img src="${galSrc(g)}" alt="" loading="lazy"></button>`).join('')}</div>${S.gal.some(g=>g.ill!=null)?`<p class="ill">${esc(t('galIll'))}</p>`:''}</div>`:''}
  <div class="cols">
   ${f.owner?`<div class="sec"><h2>${esc(fmt(t('meet'),{n:first(f.owner)}))}</h2><div class="meet"><img src="${img('photo')}" alt="${esc(f.owner)}"><div><b>${esc(f.owner)}</b><span>${esc(f.role)}</span></div></div></div>`:''}
   <div class="sec"><h2>${esc(t('contact'))}</h2><ul class="ct">${f.phone?`<li>${I.call}${esc(f.phone)}</li>`:''}${f.wa?`<li>${I.wa}${esc(f.wa)}</li>`:''}${f.email?`<li>${I.mail}${esc(f.email)}</li>`:''}${f.place?`<li>${I.pin}${esc(f.place)}</li>`:''}</ul></div>
  </div>
  <div class="sec"><h2>${esc(fmt(t('connect'),{b:f.bizName}))}</h2>
   <div class="qrs"><div class="qr"><small>${esc(t('qr1'))}</small>${fakeQR('web'+f.bizName)}<em>${esc(t('qr1c'))}</em></div><div class="qr"><small>${esc(t('qr2'))}</small>${fakeQR('vcf'+f.owner+f.phone)}<em>${esc(t('qr2c'))}</em></div></div>
   <p class="ill">${esc(t('qrIll'))}</p></div>
 </div>
 <div class="ft"><img src="${LOGO}" alt=""><span>${t('ft')}</span></div></div>`}
function cardHTML(){const f=F();
 return `<div class="mw card" style="${vars()}"><div class="cd">
  <div class="band"><img src="${img('logo')}" alt=""></div><img class="ph" src="${img('photo')}" alt="${esc(f.owner)}">
  <div class="who"><h1>${esc(f.owner||f.bizName)}</h1>${f.role?`<p class="rl">${esc(f.role)}</p>`:''}<p class="bz">${esc(f.bizName)}</p>${f.place?`<p class="plc">${I.pin}${esc(f.place)}</p>`:''}${socBtns(f)}</div>
  <div class="acts">
   ${f.phone?`<button type="button" class="b" data-act="call">${I.call}${esc(t('call'))}</button>`:''}
   ${f.wa?`<button type="button" class="b p" data-act="wa">${I.wa}${esc(t('wa'))}</button>`:''}
   ${f.email?`<button type="button" class="b wide" data-act="mail">${I.mail}${esc(f.email)}</button>`:''}
   <button type="button" class="b a wide" data-act="vcard">${I.save}${esc(t('save'))}</button>
  </div>
  <div class="sec" style="text-align:center"><div class="qr one"><small>${esc(t('qr2'))}</small>${fakeQR('vcf'+f.owner+f.phone)}<em>${esc(t('qr2c'))}</em></div><p class="ill">${esc(t('qrIll'))}</p>
   <button type="button" class="link" data-act="toweb">${esc(fmt(t('seeWeb'),{b:f.bizName}))}</button></div>
 </div><div class="ft" style="max-width:440px;margin:18px auto 0;border-radius:16px"><img src="${LOGO}" alt=""><span>${t('ft')}</span></div></div>`}

/* =================== dispositivo =================== */
const DEV={phone:{w:390,h:844,b:14},tablet:{w:820,h:1100,b:22},desk:{w:1280,h:760,b:12}};
function layout(){if(S.step!==2&&S.step!==3)return;const d=DEV[S.dev],fr=$('#frame'),scr=$('#scr'),stage=$('#stage');
 fr.className='frame '+S.dev;const top=S.dev==='desk'?30:0;
 scr.style.width=d.w+'px';scr.style.height=d.h+'px';
 const W=d.w+d.b*2,H=d.h+d.b*2+top,avail=stage.clientWidth;if(!avail)return;
 const maxH=Math.max(420,window.innerHeight-(S.step===3?210:240));
 const s=Math.min(1,avail/W,maxH/H);fr.style.transform=`scale(${s})`;
 const dv=$('#dev');dv.style.width=W*s+'px';dv.style.height=H*s+'px';
 let n=fr.querySelector('.notch');if(S.dev==='phone'&&!n){n=document.createElement('div');n.className='notch';fr.prepend(n)}if(S.dev!=='phone'&&n)n.remove();
 let u=fr.querySelector('.url');if(S.dev==='desk'){if(!u){u=document.createElement('div');u.className='url';fr.prepend(u)}u.textContent='podcastdelmigrante.com/perfil-'+slug(S.f.bizName)}else if(u)u.remove()}
const ro=new ResizeObserver(()=>layout());ro.observe($('#stage'));

/* =================== paso 1 =================== */
function renderTpls(){$('#tpls').innerHTML=TPL.map(x=>`<button type="button" class="tpl" data-tpl="${x.id}" aria-pressed="${S.chosen&&S.tpl===x.id}"><img src="${cover(x,x.c[0],x.c[1])}" alt=""><span class="tx">${IC(x.ic)}<span><b>${esc(x[S.lang].n)}</b><small>${esc(x.biz)}</small></span></span></button>`).join('')}

/* =================== paso 4 =================== */
const demoVcard=()=>PD.vcardText(cur(),S.lang);
const demoURL=()=>PD.landingURL(S.lang,'qr');
function renderTech(){const x=cur();const f=F();
 renderQRs();
 const seed=hash(f.bizName+f.owner),vis=180+seed%420;
 const rows=t('stRows').map((l,i)=>[l,Math.round(vis*[.19,.09,.05,.12,.08][i]*(0.8+((seed>>i)&7)/20))]);const mx=Math.max(...rows.map(r=>r[1]));
 const title=`${f.bizName}${f.activity?' · '+f.activity:''}${f.city?(S.lang==='es'?' en ':' in ')+f.city:''}`;
 const ld=JSON.stringify({"@context":"https://schema.org","@type":"LocalBusiness",name:f.bizName,description:f.activity||undefined,address:{"@type":"PostalAddress",addressLocality:f.city||undefined,addressCountry:f.country||undefined},telephone:f.phone||undefined,email:f.email||undefined,url:"https://podcastdelmigrante.com/perfil-"+slug(f.bizName),founder:f.owner?{"@type":"Person",name:f.owner,jobTitle:f.role||undefined}:undefined},null,1);
 $('#tgrid').innerHTML=`
 <article class="tc"><h4>${I.id}${esc(t('tcCard'))}</h4><p>${esc(t('tcCardP'))}</p><button type="button" class="btn sm" data-act="vcard">${I.save}<span>${esc(t('seeV'))}</span></button></article>
 <article class="tc"><h4>${I.chat}${esc(t('tcBtn'))}</h4><p>${esc(t('tcBtnP'))}</p><div class="cbtns">${f.wa?`<button type="button" class="btn sm" data-act="wa">${I.wa}WhatsApp</button>`:''}${f.phone?`<button type="button" class="btn sm" data-act="call">${I.call}${esc(t('call'))}</button>`:''}${f.email?`<button type="button" class="btn sm" data-act="mail">${I.mail}${esc(t('mail'))}</button>`:''}${socs(f).map(k=>`<button type="button" class="btn sm" data-act="soc" data-s="${k}">${I[k]}${cap1(k)}</button>`).join('')}</div></article>
 <article class="tc"><h4>${I.chart}${esc(t('tcSt'))}</h4><p>${esc(t('tcStP'))}</p><div class="kpi"><b>${vis}</b><span>${esc(t('stV'))}</span></div><div class="bars">${rows.map(([l,v])=>`<div class="bar"><span>${esc(l)}</span><div><i style="width:${Math.round(v/mx*100)}%"></i></div><b>${v}</b></div>`).join('')}</div><span class="chip">${esc(t('sim'))}</span></article>
 <article class="tc" style="grid-column:1/-1"><h4>${I.search}${esc(t('tcSeo'))}</h4><p>${esc(t('tcSeoP'))}</p>
  <div class="serp"><small>podcastdelmigrante.com › perfil-${esc(slug(f.bizName))}</small><a>${esc(title)} | El Podcast del Migrante</a><p>${esc((f.desc||'').slice(0,155))}${(f.desc||'').length>155?'…':''}</p></div>
  <pre class="ld" tabindex="0" aria-label="JSON-LD">${esc(ld)}</pre><span class="chip">${esc(t('ill'))}</span><p class="disc">${esc(t('seoDisc'))}</p></article>`}
const defPhotoFor=x=>svgURI(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="${mix(x.c[1],'#ffffff',.35)}"/><circle cx="100" cy="82" r="38" fill="${mix(x.c[0],'#ffffff',.15)}"/><path d="M28 200c6-46 36-70 72-70s66 24 72 70z" fill="${x.c[0]}"/></svg>`);


/* =================== OT-004 Fase 2: QR reales del paso 4 =================== */
/* Datos que viajarán en el enlace del segundo dispositivo: SOLO los aprobados
   (plantilla, nombre comercial con consentimiento, actividad y servicios
   predefinidos, ciudad de la lista, colores, idioma y caducidad de 7 días). */
const shareSig=()=>JSON.stringify([S.tpl,S.lang,S.f.bizName,S.c.p,S.c.a]);
function shareState(){const x=cur();
 if(!S.share||S.share.tpl!==x.id){const act=(S.f.activity||'').trim().toLowerCase();
  const cat=(x.cat.find(c=>c.es.toLowerCase()===act||c.en.toLowerCase()===act)||x.cat[0]).id;
  S.share={tpl:x.id,cat,city:PD.cityIdFor(S.f.city)||PD.cityIdFor(x.city)||'ca',sv:x.es.svc.map((_,i)=>i).slice(0,4),consent:false,url:null,exp:null,sig:null}}
 if(S.share.url&&S.share.sig!==shareSig()){S.share.url=null;S.share.consent=false}
 return S.share}
const fmtDate=ms=>new Intl.DateTimeFormat(S.lang==='es'?'es-CA':'en-CA',{dateStyle:'long'}).format(new Date(ms));
function shareCard(){const x=cur(),sh=shareState(),name=PD.checkName(S.f.bizName||'');
 if(sh.url)return `<article class="qc" id="shCard"><div class="q">${realQR(sh.url,t('q3t'))}</div><div><span class="fic ok">${esc(t('q3ok'))}</span><h3>${esc(t('q3t'))}</h3><p>${esc(t('q3p'))}</p>
  <ol>${t('q3s').map(s=>`<li>${esc(s)}</li>`).join('')}</ol>
  <p class="shu">${esc(sh.url.split('#')[0].replace('https://',''))} · ${esc(fmt(t('q3until'),{d:fmtDate(sh.exp)}))}</p>
  <p class="shw">${esc(t('q3hist'))}</p>
  <div class="shb"><button type="button" class="btn sm" data-act="shCopy">${esc(t('q3copy'))}</button><button type="button" class="btn sm" data-act="shEdit">${esc(t('q3edit'))}</button></div></div></article>`;
 const ok=!!name&&sh.consent&&sh.sv.length>0;
 return `<article class="qc sh" id="shCard"><div class="q qph" aria-hidden="true"><span>${esc(t('q3ph'))}</span></div><div><h3>${esc(t('q3t'))}</h3><p>${esc(t('q3p'))}</p>
  <fieldset class="shf"><legend>${esc(t('q3inc'))}</legend>
   <div class="shn"><span class="fl">${esc(t('fBiz'))}</span>${name?`<b>${esc(name)}</b>`:`<p class="sherr" role="alert">${esc(t('q3bad'))}</p>`}</div>
   <div><label class="fl" for="shA">${esc(t('fAct'))}</label><select id="shA">${x.cat.map(c=>`<option value="${c.id}"${c.id===sh.cat?' selected':''}>${esc(c[S.lang])}</option>`).join('')}</select></div>
   <div><label class="fl" for="shC">${esc(t('fCity'))}</label><select id="shC">${PD.CITIES.map(c=>`<option value="${c.id}"${c.id===sh.city?' selected':''}>${esc(c[S.lang])}</option>`).join('')}</select></div>
   <div role="group" aria-labelledby="shSl"><span class="fl" id="shSl">${esc(t('q3svc'))}</span>${x[S.lang].svc.map((s,i)=>`<label class="chk sm"><input type="checkbox" data-sv="${i}"${sh.sv.includes(i)?' checked':''}${!sh.sv.includes(i)&&sh.sv.length>=4?' disabled':''}> ${esc(s)}</label>`).join('')}</div>
   <div class="shcol"><span class="fl">${esc(t('gCol'))}</span><span class="sw2"><i style="background:${S.c.p}"></i><i style="background:${S.c.a}"></i></span><span>${esc(S.lang==='es'?'Español':'English')} · ${esc(fmt(t('q3days'),{d:PD.EXPIRY_DAYS}))}</span></div>
  </fieldset>
  <p class="shno">${esc(t('q3no'))}</p>
  <p class="shw">${esc(t('q3hist'))}</p>
  <label class="chk shok"><input type="checkbox" id="shOk"${sh.consent?' checked':''}> ${esc(t('q3consent'))}</label>
  <button type="button" class="btn pri" data-act="shGen"${ok?'':' disabled'}>${esc(t('q3gen'))}</button></div></article>`}
function renderQRs(){const x=cur();
 $('#qrf').innerHTML=`
 <article class="qc"><div class="q">${realQR(demoVcard(),t('q1t'),'L')}</div><div><span class="fic">${esc(t('fic'))}</span><h3>${esc(t('q1t'))}</h3><p>${esc(t('q1p'))}</p>
  <div class="who"><img src="${defPhotoFor(x)}" alt=""><span><b>${esc(x.owner)}</b><br>${esc(x.biz)}</span></div>
  <ol>${t('q1s').map(s=>`<li>${esc(s)}</li>`).join('')}</ol><div class="shb"><button type="button" class="btn sm" data-act="vcardDemo">${esc(t('q1v'))}</button><button type="button" class="btn sm" data-act="vcfDl">${esc(t('q1dl'))}</button></div></div></article>
 <article class="qc"><div class="q">${realQR(demoURL(),t('q2t'))}</div><div><h3>${esc(t('q2t'))}</h3><p>${esc(t('q2p'))}</p><ol>${t('q2s').map(s=>`<li>${esc(s)}</li>`).join('')}</ol><p class="shu">${esc(t('q2u'))} · ${esc(t('q2n'))}</p></div></article>
 ${shareCard()}`}
function genShare(){const sh=shareState(),exp=PD.expiryFrom();
 try{const frag=PD.encodeDemo({tpl:S.tpl,name:S.f.bizName,cat:sh.cat,city:sh.city,p:S.c.p,s:S.c.a,services:[...sh.sv].sort((a,b)=>a-b),expires:exp});
  sh.url=PD.demoURL(S.lang,frag);sh.exp=Math.floor(exp/1000)*1000;sh.sig=shareSig()}catch(_){toast(t('q3bad'));return}
 renderQRs();const c=$('#shCard .q');c&&c.scrollIntoView({block:'nearest'})}
function downloadVcf(){const x=cur();const blob=new Blob([PD.vcardText(x,S.lang)],{type:'text/vcard;charset=utf-8'});const u=URL.createObjectURL(blob);
 const a=document.createElement('a');a.href=u;a.download=PD.vcardFileName(x);a.hidden=true;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),4000);toast(t('q1done'))}
$('#qrf').addEventListener('change',e=>{const el=e.target,sh=shareState();
 if(el.id==='shA')sh.cat=el.value;else if(el.id==='shC')sh.city=el.value;else if(el.id==='shOk')sh.consent=el.checked;
 else if(el.dataset.sv!=null){const i=+el.dataset.sv;sh.sv=el.checked?[...new Set([...sh.sv,i])].slice(0,4):sh.sv.filter(v=>v!==i)}else return;
 const id=el.id||null,sv=el.dataset.sv;renderQRs();const back=id?$('#'+id):$(`[data-sv="${sv}"]`);back&&back.focus()});

/* =================== pasos 5–7 =================== */
function renderBen(){$('#s5k').textContent=fmt(t('s5k'),{b:S.f.bizName});
 $('#pil').innerHTML=[['p1',I.save],['p2',I.store],['p3',I.search]].map(([k,ic])=>`<article class="pc"><div class="ic">${ic}</div><h3>${esc(t(k))}</h3><p class="s">${esc(t(k+'s'))}</p><ul>${t(k+'l').map(x=>`<li>${esc(x)}</li>`).join('')}</ul></article>`).join('')}
function renderInv(){$('#incL').innerHTML=t('inc').map(x=>`<li>${esc(x)}</li>`).join('')}
function renderClose(){const f=F();$('#s7t').textContent=fmt(t('s7t'),{b:f.bizName});
 $('#prop').innerHTML=`<div class="pcv" style="background-image:url(&quot;${img('cover')}&quot;)"></div><div class="pb"><img src="${img('logo')}" alt=""><p class="pn">${esc(f.bizName)}</p><p>${esc([f.activity,f.place].filter(Boolean).join(' · '))}</p><ul>${[t('kWeb'),t('kCard'),t('tcSt'),'QR + vCard'].map(x=>`<li>${esc(x)}</li>`).join('')}</ul></div>`}

/* =================== panel =================== */
function imgsHTML(){return [['logo','iLogo',1],['cover','iCover',0],['photo','iPhoto',1]].map(([k,l,r])=>`
 <div><span class="fl" id="lb-${k}">${esc(t(l))}</span><div class="up"><div class="th${r?' round':''}" id="th-${k}"></div><div class="ub">
  <label class="btn sm"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 16V4M7 9l5-5 5 5M4 20h16"/></svg>${esc(t('iUp'))}<input type="file" accept="image/*" id="in-${k}" data-k="${k}" aria-labelledby="lb-${k}"></label>
  ${S.img[k]?`<button type="button" class="btn sm" data-del="${k}">${esc(t('iDel'))}</button>`:''}</div></div></div>`).join('')+`<div class="hint">${esc(t('iHint'))}</div>`}
function thumbs(){for(const k of ['logo','cover','photo']){const e=$('#th-'+k);if(e)e.style.backgroundImage=`url("${img(k)}")`}}
function renderGalList(){const n=S.gal.length;$('#galList').innerHTML=S.gal.map((g,i)=>`<li><div class="th" style="background-image:url(&quot;${galSrc(g)}&quot;)"></div><span>${esc(galCap(g)||t('gYours'))}<small>${esc(g.ill!=null?t('gIll'):t('gYours'))} · ${i+1}/${n}</small></span><div class="ga">
 <button type="button" class="btn sm ic" data-gm="${i}" data-d="-1" aria-label="${esc(t('gUp'))} ${i+1}" ${i===0?'disabled':''}>${I.up}</button>
 <button type="button" class="btn sm ic" data-gm="${i}" data-d="1" aria-label="${esc(t('gDown'))} ${i+1}" ${i===n-1?'disabled':''}>${I.down}</button>
 <button type="button" class="btn sm ic" data-gx="${i}" aria-label="${esc(t('gDel'))} ${i+1}">${I.x}</button></div></li>`).join('')}
function renderVidState(){$('#vidState').textContent=S.vid.url?fmt(t('vFile'),{n:S.vid.name}):t('vDemo');$('#vidDel').hidden=!S.vid.url;$('#vidOn').checked=S.vid.on}

/* =================== render =================== */
function renderPreview(){const scr=$('#scr');const st=scr.scrollTop;scr.innerHTML=S.kind==='web'?webHTML():cardHTML();scr.scrollTop=st;thumbs();layout()}
function renderStep(){const n=S.step;document.body.dataset.step=n;
 $('#steps').innerHTML=t('steps').map((s,i)=>`<li><button type="button" data-go="${i+1}" class="${i+1<n?'done':''}" ${i+1===n?'aria-current="step"':''}><i>${i+1}</i><span>${esc(s)}</span></button></li>`).join('');
 $('#navT').textContent=fmt(t('stepOf'),{n,s:t('steps')[n-1]});$('#progI').style.width=(n/7*100)+'%';
 $('#prev').disabled=n===1;$('#next').hidden=n===7;$('#nextL').textContent=n<7?t('steps')[n]:'';
 if(n<7)$('#next').setAttribute('aria-label',t('nextP')+': '+t('steps')[n]);
 if(n===1)renderTpls();if(n===2||n===3)renderPreview();if(n===4)renderTech();if(n===5)renderBen();if(n===6)renderInv();if(n===7)renderClose();tick()}
function renderAll(){document.documentElement.lang=S.lang;$('#toast').classList.remove('on');
 $$('[data-i]').forEach(e=>{const v=t(e.dataset.i);if(typeof v==='string')e.textContent=v});
 $$('[data-i-al]').forEach(e=>e.setAttribute('aria-label',t(e.dataset.iAl)));
 $$('[data-lang]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.lang===S.lang));
 $$('[data-kind]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.kind===S.kind));
 $$('[data-dev]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.dev===S.dev));
 FIELDS.forEach(k=>{const e=$('#'+k);if(e&&e.value!==S.f[k])e.value=S.f[k]});
 $('#cP').value=S.c.p;$('#cA').value=S.c.a;$('#cPv').textContent=S.c.p.toUpperCase();$('#cAv').textContent=S.c.a.toUpperCase();
 const pres=[[cur().c[0],cur().c[1]],...PRESETS.filter(([p])=>p!==cur().c[0])].slice(0,6);
 $('#sw').innerHTML=pres.map(([p,a])=>`<button type="button" data-pre="${p}|${a}" aria-pressed="${p===S.c.p&&a===S.c.a}" aria-label="${p} / ${a}"><span style="background:${p}"></span><span style="background:${a}"></span></button>`).join('');
 $('#curName').textContent=cur()[S.lang].n;
 $('#imgs').innerHTML=imgsHTML();renderGalList();renderVidState();renderStep()}

/* =================== cronómetro de preparación =================== */
const mmss=ms=>{const s=Math.floor(ms/1000);return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')};
function tick(){const tv=$('#timerV'),tl=$('#timerL');
 if(S.tReady){tl.textContent=t('ready');tv.textContent=mmss(S.tReady-S.t0)}else{tl.textContent=t('prep');tv.textContent=mmss(S.t0?Date.now()-S.t0:0)}}
setInterval(()=>{if(S.step<=2&&S.t0&&!S.tReady)tick()},1000);

/* =================== navegación =================== */
function go(n){n=Math.max(1,Math.min(7,n));if(n>=3&&S.t0&&!S.tReady)S.tReady=Date.now();if(n===2&&!S.t0)S.t0=Date.now();
 S.step=n;stopVideo();renderStep();window.scrollTo(0,0);if(n===2)setView('vEdit')}
function setView(v){document.body.classList.remove('vEdit','vPrev');document.body.classList.add(v);$$('[data-v]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.v===v));layout()}
function applyTpl(id){const x=TP(id);S.tpl=id;S.chosen=true;S.f=tplFields(x,S.lang);S.touched=new Set();S.c={p:x.c[0],a:x.c[1]};
 S.gal.forEach(g=>g.src&&URL.revokeObjectURL(g.src));S.gal=galFromTpl();S.share=null;if(!S.t0)S.t0=Date.now();}
function pickTpl(id){const doIt=()=>{applyTpl(id);renderAll();go(2)};
 if(S.chosen&&(S.touched.size||S.gal.some(g=>g.src))&&id!==S.tpl)dialog(t('cTitle'),`<p>${esc(t('cBody'))}</p>`,[{label:t('rNo')},{label:t('cYes'),cls:'dark',fn:doIt}]);
 else if(id===S.tpl&&S.chosen)go(2);else doIt()}

/* =================== avisos y diálogos =================== */
let tt;function toast(m){$('#toastT').textContent=m;const e=$('#toast');e.classList.add('on');clearTimeout(tt);tt=setTimeout(()=>e.classList.remove('on'),3200)}
function dialog(title,bodyHTML,btns){const d=$('#dlg');$('#dT').textContent=title;$('#dB').innerHTML=bodyHTML;
 $('#dF').innerHTML=btns.map((b,i)=>`<button type="button" class="btn ${b.cls||''}" data-b="${i}">${esc(b.label)}</button>`).join('');
 $('#dF').onclick=e=>{const b=e.target.closest('[data-b]');if(!b)return;d.close();const fn=btns[+b.dataset.b].fn;fn&&fn()};
 try{d.showModal()}catch(_){d.setAttribute('open','')}const last=$('#dF').lastElementChild;last&&last.focus()}
function vcardOf(){const f=F();const parts=(f.owner||'').trim().split(/\s+/);
 return ['BEGIN:VCARD','VERSION:3.0',`N:${parts.slice(1).join(' ')};${parts[0]||''};;;`,`FN:${f.owner||f.bizName}`,`ORG:${f.bizName}`,f.role&&`TITLE:${f.role}`,f.phone&&`TEL;TYPE=WORK,VOICE:${f.phone}`,f.wa&&`TEL;TYPE=CELL:${f.wa}`,f.email&&`EMAIL;TYPE=WORK:${f.email}`,(f.city||f.country)&&`ADR;TYPE=WORK:;;;${f.city};;;${f.country}`,`URL:https://podcastdelmigrante.com/perfil-${slug(f.bizName)}`,'END:VCARD'].filter(Boolean).join('\n')}

/* =================== visor de galería =================== */
let lbI=0;
function openLB(i){const s=$('#lbS');s.innerHTML=S.gal.map((g,j)=>`<figure><img src="${galSrc(g)}" alt="${esc(galCap(g)||t('gYours'))}"><figcaption>${esc(galCap(g))}${g.ill!=null?' · '+esc(t('ill')):''}</figcaption></figure>`).join('');
 const d=$('#lb');try{d.showModal()}catch(_){d.setAttribute('open','')}lbI=i;requestAnimationFrame(()=>{s.scrollTo({left:s.clientWidth*i,behavior:'instant'});lbCount()});$('#lbX').focus()}
function lbCount(){const s=$('#lbS');lbI=Math.round(s.scrollLeft/Math.max(1,s.clientWidth));$('#lbC').textContent=fmt(t('lightOf'),{i:lbI+1,n:S.gal.length});$('#lbP').disabled=lbI===0;$('#lbN').disabled=lbI>=S.gal.length-1}
const lbGo=d=>{const s=$('#lbS'),n=Math.max(0,Math.min(S.gal.length-1,lbI+d));s.scrollTo({left:s.clientWidth*n,behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'})};
$('#lbS').addEventListener('scroll',()=>lbCount(),{passive:true});
$('#lbP').addEventListener('click',()=>lbGo(-1));$('#lbN').addEventListener('click',()=>lbGo(1));$('#lbX').addEventListener('click',()=>$('#lb').close());
$('#lb').addEventListener('keydown',e=>{if(e.key==='ArrowLeft'){e.preventDefault();lbGo(-1)}if(e.key==='ArrowRight'){e.preventDefault();lbGo(1)}});

/* =================== video =================== */
function stopVideo(){const v=document.querySelector('#vidBox video');if(v)v.pause()}
function act(a,s,el){
 if(a==='vcard')return dialog(t('vTitle'),`<pre>${esc(vcardOf())}</pre><p>${esc(t('vNote'))}</p>`,[{label:t('ok'),cls:'pri'}]);
 if(a==='vcfDl')return downloadVcf();
 if(a==='shGen')return genShare();
 if(a==='shEdit'){S.share.url=null;S.share.consent=false;renderQRs();const o=$('#shOk');o&&o.focus();return}
 if(a==='shCopy'){navigator.clipboard&&navigator.clipboard.writeText(S.share.url).then(()=>toast(t('q3copied')),()=>toast(t('q3nocopy')));return}
 if(a==='vcardDemo')return dialog(t('vTitle'),`<pre>${esc(demoVcard())}</pre><p>${esc(t('vNoteF'))}</p>`,[{label:t('ok'),cls:'pri'}]);
 if(a==='toweb'){S.kind='web';renderAll();$('#scr').scrollTop=0;return}
 if(a==='lb')return openLB(+el.dataset.i);
 if(a==='vplay'){$('#vidBox').innerHTML=slidesHTML();return}
 if(a==='vpause'){const sl=el.closest('.sl');const p=sl.classList.toggle('paused');el.innerHTML=p?I.play:I.pause;el.setAttribute('aria-label',p?t('play'):t('pause'));return}
 const x={wa:t('xWa'),call:t('xCall'),mail:t('xMail'),soc:fmt(t('xSoc'),{s:cap1(s)})}[a];if(x)toast(fmt(t('demoAct'),{x}))}

/* =================== eventos =================== */
const MAXIMG=25*1024*1024,MAXVID=500*1024*1024;
function loadImage(file){return new Promise((res,rej)=>{if(!file||(!/^image\//.test(file.type)&&!/\.(jpe?g|png|webp|gif|heic|heif|avif)$/i.test(file.name)))return rej('bad');if(file.size>MAXIMG)return rej('big');
 const u=URL.createObjectURL(file),p=new Image();p.onload=()=>res(u);p.onerror=()=>{URL.revokeObjectURL(u);rej('bad')};p.src=u})}
$('#f').addEventListener('submit',e=>e.preventDefault());
$('#f').addEventListener('input',e=>{const k=e.target.id;
 if(FIELDS.includes(k)){S.f[k]=e.target.value;S.touched.add(k);renderPreview();return}
 if(k==='cP'||k==='cA'){S.c[k==='cP'?'p':'a']=e.target.value;$('#'+k+'v').textContent=e.target.value.toUpperCase();$$('#sw button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.pre===S.c.p+'|'+S.c.a));renderPreview();renderGalList()}});
$('#f').addEventListener('change',async e=>{const inp=e.target;
 if(inp.id==='vidOn'){S.vid.on=inp.checked;renderPreview();return}
 if(inp.type!=='file')return;const files=[...(inp.files||[])];inp.value='';if(!files.length)return;
 if(inp.id==='vidIn'){const file=files[0];if(!/^video\//.test(file.type)&&!/\.(mp4|webm|mov|m4v)$/i.test(file.name)){toast(t('vBad'));return}if(file.size>MAXVID){toast(t('iBig'));return}
  const u=URL.createObjectURL(file),v=document.createElement('video');v.muted=true;v.preload='metadata';
  v.onloadedmetadata=()=>{if(S.vid.url)URL.revokeObjectURL(S.vid.url);S.vid.url=u;S.vid.name=file.name;S.vid.on=true;renderVidState();renderPreview()};
  v.onerror=()=>{URL.revokeObjectURL(u);toast(t('vBad'))};v.src=u;return}
 if(inp.id==='galIn'){for(const file of files){if(S.gal.length>=12){toast(t('gFull'));break}try{const u=await loadImage(file);S.gal.push({id:'u'+Math.random().toString(36).slice(2,8),src:u})}catch(r){toast(t(r==='big'?'iBig':'iBad'))}}renderGalList();renderPreview();return}
 const k=inp.dataset.k;try{const u=await loadImage(files[0]);if(S.img[k])URL.revokeObjectURL(S.img[k]);S.img[k]=u;$('#imgs').innerHTML=imgsHTML();renderPreview()}catch(r){toast(t(r==='big'?'iBig':'iBad'))}});
$('#f').addEventListener('click',e=>{const d=e.target.closest('[data-del]'),p=e.target.closest('[data-pre]'),gm=e.target.closest('[data-gm]'),gx=e.target.closest('[data-gx]');
 if(d){const k=d.dataset.del;URL.revokeObjectURL(S.img[k]);S.img[k]=null;$('#imgs').innerHTML=imgsHTML();renderPreview()}
 if(p){const [a,b]=p.dataset.pre.split('|');S.c={p:a,a:b};renderAll()}
 if(gm){const i=+gm.dataset.gm,j=i+ +gm.dataset.d;[S.gal[i],S.gal[j]]=[S.gal[j],S.gal[i]];renderGalList();renderPreview();const nb=$(`[data-gm="${j}"][data-d="${gm.dataset.d}"]`)||$(`[data-gm="${j}"]`);nb&&nb.focus()}
 if(gx){const i=+gx.dataset.gx;const g=S.gal.splice(i,1)[0];if(g.src)URL.revokeObjectURL(g.src);renderGalList();renderPreview();const nb=$(`[data-gx="${Math.min(i,S.gal.length-1)}"]`);nb&&nb.focus()}});
$('#galRestore').addEventListener('click',()=>{S.gal.forEach(g=>g.src&&URL.revokeObjectURL(g.src));S.gal=galFromTpl();renderGalList();renderPreview()});
$('#vidDel').addEventListener('click',()=>{if(S.vid.url)URL.revokeObjectURL(S.vid.url);S.vid.url=null;S.vid.name='';renderVidState();renderPreview()});
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-act]');if(b){e.preventDefault();act(b.dataset.act,b.dataset.s,b);return}
 const tp=e.target.closest('[data-tpl]');if(tp){pickTpl(tp.dataset.tpl);return}
 const g=e.target.closest('[data-go]');if(g){go(+g.dataset.go);return}
 const l=e.target.closest('[data-lang]');if(l&&l.dataset.lang!==S.lang){const nl=l.dataset.lang,x=cur(),nf=tplFields(x,nl);FIELDS.forEach(k=>{if(!S.touched.has(k))S.f[k]=nf[k]});S.lang=nl;renderAll();return}
 const k=e.target.closest('[data-kind]');if(k){S.kind=k.dataset.kind;renderAll();$('#scr').scrollTop=0;return}
 const dv=e.target.closest('[data-dev]');if(dv){S.dev=dv.dataset.dev;renderAll();$('#scr').scrollTop=0;return}
 const v=e.target.closest('[data-v]');if(v){setView(v.dataset.v);window.scrollTo(0,0);return}});
$('#prev').addEventListener('click',()=>go(S.step-1));
$('#next').addEventListener('click',()=>{if(S.step===1&&!S.chosen)applyTpl(S.tpl),renderAll();go(S.step+1)});
/* =================== OT-005 C1: Generar propuesta (decisión D1-C) =================== */
/* Solo se envían los datos que usa la propuesta. NO viajan la persona de
   contacto, teléfonos, correos ni redes. Las imágenes propias se vuelven a
   codificar (sin metadatos) y viajan como Blob por postMessage, nunca en la
   URL. Ver /js/propuesta-puente.js. */
function propPayload(){const f=F(),sh=S.share;
 const blob=(u,type)=>u&&u.startsWith('blob:')?imageToBlob(u,{type}):Promise.resolve(null);
 return Promise.all([blob(S.img.logo,'image/png'),blob(S.img.cover,'image/jpeg'),...S.gal.slice(0,3).map(g=>blob(g.src,'image/jpeg'))])
  .then(([logo,cover,...gallery])=>({data:{lang:S.lang,tpl:S.tpl,name:f.bizName,activity:f.activity,city:f.city,desc:f.desc,services:f.svcs.slice(0,4),p:S.c.p,a:S.c.a,
   share:sh?{cat:sh.cat,city:sh.city,sv:[...sh.sv]}:null,demoConsent:!!(sh&&sh.consent&&sh.url)},images:{logo,cover,gallery}}))}
$('#btnProp').addEventListener('click',()=>openGenerator(propPayload,{onBlocked:()=>toast(t('propBlocked'))}));
$('#btnHire').addEventListener('click',()=>window.open(PD.landingURL(S.lang,'enlace'),'_blank','noopener,noreferrer'));
const askReset=()=>dialog(t('rTitle'),`<p>${esc(t('rBody'))}</p>`,[{label:t('rNo')},{label:t('rYes'),cls:'dark',fn:resetAll}]);
$('#btnReset').addEventListener('click',askReset);$('#btnNext').addEventListener('click',askReset);
function resetAll(){Object.values(S.img).forEach(u=>u&&URL.revokeObjectURL(u));S.gal.forEach(g=>g.src&&URL.revokeObjectURL(g.src));if(S.vid.url)URL.revokeObjectURL(S.vid.url);
 const lang=S.lang;S=fresh(lang);['#scr','#lbS','#prop','#qrf','#tgrid'].forEach(q=>$(q).innerHTML='');$('#f').reset();$$('#f details.grp').forEach((d,i)=>d.open=i<2);setView('vEdit');renderAll();window.scrollTo(0,0);toast(t('rDone'))}
window.addEventListener('resize',layout);
renderAll();
}
