/*
  demo-premium-core.js — Reglas ÚNICAS de Miniweb Live Demo (OT-004, Fase 2)
  ======================================================================
  Módulo ES compartido por:
    - la demostración pública  /demo-premium y /en/demo-premium
      (js/demo-premium.js), que ve el empresario en su celular;
    - la herramienta privada del panel  admin.podcastdelmigrante.com/
      herramientas/demo  (copia idéntica en admin-worker/public/js/; una
      prueba verifica que ambos archivos sean iguales byte a byte).

  ENLACE DE DEMOSTRACIÓN (formato v=1)
    https://podcastdelmigrante.com[/en]/demo-premium#v=1&t=…&n=…&a=…&c=…&p=…&s=…&sv=…&x=…
    Los datos van DESPUÉS de «#» (fragmento): el navegador nunca los envía
    al servidor, a Cloudflare ni en la cabecera Referer.
      v   versión del formato                 "1"
      t   plantilla                           TPL[].id
      n   nombre comercial (con consentimiento del empresario)
      a   actividad: categoría predefinida    TPL[].cat[].id
      c   ciudad: lista cerrada               CITIES[].id
      p,s colores corporativos                6 dígitos hexadecimales
      sv  servicios predefinidos              índices de TPL[].es.svc (1–4)
      x   caducidad orientativa               fecha Unix (segundos)
    El idioma lo da la ruta (/demo-premium o /en/demo-premium).
    NUNCA viajan: fotografías, logos, nombres personales, teléfonos,
    correos, direcciones, redes sociales ni enlaces. El validador rechaza
    cualquier clave desconocida o valor fuera de las listas.

  CADUCIDAD: se comprueba solo en el navegador. NO es un control de
  seguridad: la fecha va dentro del enlace (se puede editar), depende del
  reloj del dispositivo y no borra el enlace del historial ni de los
  mensajes reenviados. Ver docs/demo-premium.md.

  Sin dependencias, sin claves, sin almacenamiento, sin red.
========================================================================= */

export const SITE = "https://podcastdelmigrante.com";
export const FORMAT_VERSION = "1";
export const EXPIRY_DAYS = 7;
/* Margen para relojes desajustados: una caducidad a más de 8 días se rechaza */
export const MAX_FUTURE_DAYS = 8;
export const MAX_FRAGMENT = 400;
const DAY = 86400000;

/* Convención UTM aprobada por Dirección (OT-004). Sin identificación de
   representantes. utm_content = versión de la herramienta. */
export const UTM = Object.freeze({ source: "demo_comercial", campaign: "premium_sales_center", content: "v3" });
export const UTM_MEDIA = Object.freeze(["qr", "enlace", "qr_segundo_dispositivo"]);

/* =================== plantillas (negocios y contactos FICTICIOS) =================== */
export const TPL=[
{id:'rest',ic:'rest',c:['#7a1f1f','#f2b134'],m:['plate','burger','bowl','wine'],biz:'Sabores de Mi Tierra',owner:'Camila Restrepo',city:'Calgary',phone:'+1 403 555 0101',email:'hola@saboresdemitierra.example',ig:'@saboresdemitierra',fb:'saboresdemitierra',tk:'@saboresdemitierra',li:'',
 es:{n:'Restaurantes y gastronomía',role:'Chef y propietaria',act:'Restaurante de cocina latinoamericana',desc:'Cocina casera latinoamericana preparada con ingredientes frescos. Almuerzos, cenas, catering para eventos y pedidos para llevar.',svc:['Almuerzos del día','Catering para eventos','Pedidos para llevar','Menú para empresas'],cap:['Plato de la casa','Hamburguesa artesanal','Sopa del día','Bebidas de la casa']},
 en:{n:'Restaurants and food',role:'Chef and owner',act:'Latin American restaurant',desc:'Home-style Latin American cooking made with fresh ingredients. Lunch, dinner, event catering and takeout orders.',svc:['Daily lunch specials','Event catering','Takeout orders','Corporate menus'],cap:['House special','Handmade burger','Soup of the day','House drinks']}},
{id:'build',ic:'build',c:['#1f3a5f','#f2a900'],m:['frame','helmet','crane','bricks'],biz:'Construcciones Roble',owner:'Andrés Salazar',city:'Edmonton',phone:'+1 780 555 0102',email:'hola@construccionesroble.example',ig:'@construccionesroble',fb:'construccionesroble',tk:'',li:'construcciones-roble',
 es:{n:'Construcción y remodelación',role:'Contratista general',act:'Construcción y remodelación de viviendas',desc:'Remodelamos cocinas, baños y sótanos, y construimos ampliaciones con planificación clara, presupuesto por escrito y acabados cuidados.',svc:['Remodelación de cocinas','Baños y sótanos','Ampliaciones','Pisos y acabados'],cap:['Estructura en obra','Seguridad en cada proyecto','Obra en altura','Muros y acabados']},
 en:{n:'Construction and renovation',role:'General contractor',act:'Home building and renovation',desc:'We renovate kitchens, bathrooms and basements, and build additions with clear planning, written quotes and careful finishes.',svc:['Kitchen renovations','Bathrooms and basements','Home additions','Flooring and finishes'],cap:['Framing on site','Safety on every project','Work at height','Walls and finishes']}},
{id:'realty',ic:'house',c:['#14532d','#e9c46a'],m:['house','key','tower','sofa'],biz:'Hogar Norte Bienes Raíces',owner:'Valentina Ortiz',city:'Toronto',phone:'+1 416 555 0103',email:'hola@hogarnorte.example',ig:'@hogarnorte',fb:'hogarnorte',tk:'',li:'hogar-norte',
 es:{n:'Bienes raíces',role:'Agente inmobiliaria',act:'Compra, venta y alquiler de propiedades',desc:'Acompañamos a familias en la compra, venta y alquiler de vivienda, con atención en español y explicación clara de cada paso.',svc:['Compra de vivienda','Venta de propiedades','Alquileres','Valoración de propiedades'],cap:['Casa en venta','Entrega de llaves','Apartamentos en la ciudad','Interiores listos para vivir']},
 en:{n:'Real estate',role:'Real estate agent',act:'Buying, selling and renting homes',desc:'We guide families through buying, selling and renting a home, with service in Spanish and a clear explanation of every step.',svc:['Buying a home','Selling your property','Rentals','Property valuation'],cap:['Home for sale','Key handover','City apartments','Move-in-ready interiors']}},
{id:'ins',ic:'shield',c:['#0b3c5d','#2ec4b6'],m:['shield','umbrella','chart','doc'],biz:'Escudo Seguros y Finanzas',owner:'Ricardo Gómez',city:'Vancouver',phone:'+1 604 555 0104',email:'hola@escudoseguros.example',ig:'@escudoseguros',fb:'escudoseguros',tk:'',li:'escudo-seguros',
 es:{n:'Seguros y servicios financieros',role:'Asesor de seguros',act:'Seguros y orientación financiera',desc:'Te explicamos en español las opciones de seguros de vida, hogar y auto, y te orientamos para planificar el ahorro de tu familia.',svc:['Seguros de vida','Seguros de hogar y auto','Planificación del ahorro','Revisión de pólizas'],cap:['Protección para tu familia','Tu hogar protegido','Planificación financiera','Revisión de documentos']},
 en:{n:'Insurance and financial services',role:'Insurance advisor',act:'Insurance and financial guidance',desc:'We explain life, home and auto insurance options in Spanish and help you plan your family savings.',svc:['Life insurance','Home and auto insurance','Savings planning','Policy reviews'],cap:['Protection for your family','Your home protected','Financial planning','Document review']}},
{id:'beauty',ic:'spark',c:['#7b2d5b','#f4a7b9'],m:['mirror','bottles','polish','spa'],biz:'Estudio Bella Luna',owner:'Daniela Rojas',city:'Montreal',phone:'+1 514 555 0105',email:'hola@bellaluna.example',ig:'@estudiobellaluna',fb:'estudiobellaluna',tk:'@estudiobellaluna',li:'',
 es:{n:'Belleza y bienestar',role:'Estilista y fundadora',act:'Salón de belleza y bienestar',desc:'Cortes, color, manicura y tratamientos faciales en un espacio tranquilo. Atención con cita previa.',svc:['Corte y color','Manicura y pedicura','Tratamientos faciales','Maquillaje para eventos'],cap:['Nuestro espacio','Productos profesionales','Manicura','Momentos de bienestar']},
 en:{n:'Beauty and wellness',role:'Stylist and founder',act:'Beauty and wellness studio',desc:'Haircuts, colour, manicures and facials in a calm space. By appointment.',svc:['Cut and colour','Manicure and pedicure','Facial treatments','Event make-up'],cap:['Our space','Professional products','Manicure','Wellness moments']}},
{id:'trans',ic:'truck',c:['#1b1b3a','#ff7b00'],m:['truck','boxes','van','route'],biz:'Rutas Express Logística',owner:'Jorge Castillo',city:'Winnipeg',phone:'+1 204 555 0106',email:'hola@rutasexpress.example',ig:'@rutasexpress',fb:'rutasexpress',tk:'',li:'rutas-express',
 es:{n:'Transporte y logística',role:'Director de operaciones',act:'Transporte, mudanzas y logística',desc:'Mudanzas locales, entregas comerciales y transporte de carga con seguimiento y horarios acordados.',svc:['Mudanzas locales','Entregas para negocios','Transporte de carga','Almacenamiento temporal'],cap:['Nuestra flota','Embalaje seguro','Entregas en la ciudad','Rutas planificadas']},
 en:{n:'Transport and logistics',role:'Operations manager',act:'Transport, moving and logistics',desc:'Local moves, business deliveries and freight transport with tracking and agreed schedules.',svc:['Local moves','Business deliveries','Freight transport','Short-term storage'],cap:['Our fleet','Safe packing','City deliveries','Planned routes']}},
{id:'clean',ic:'drop',c:['#0a5c8a','#7fd8ec'],m:['spray','bucket','window','bubbles'],biz:'Brillo Total Limpieza',owner:'Mariana Torres',city:'Ottawa',phone:'+1 613 555 0107',email:'hola@brillototal.example',ig:'@brillototal',fb:'brillototal',tk:'@brillototal',li:'',
 es:{n:'Servicios de limpieza',role:'Propietaria',act:'Limpieza residencial y comercial',desc:'Limpieza de casas, oficinas y locales, limpieza profunda y de fin de obra. Equipo puntual y productos de calidad.',svc:['Limpieza de casas','Oficinas y locales','Limpieza profunda','Limpieza de fin de obra'],cap:['Productos de calidad','Equipo completo','Ventanas impecables','Resultados que brillan']},
 en:{n:'Cleaning services',role:'Owner',act:'Residential and commercial cleaning',desc:'Cleaning for homes, offices and stores, deep cleaning and post-construction cleaning. Punctual team and quality products.',svc:['Home cleaning','Offices and stores','Deep cleaning','Post-construction cleaning'],cap:['Quality products','Full equipment','Spotless windows','Sparkling results']}},
{id:'shop',ic:'bag',c:['#3d2c8d','#f7b801'],m:['dress','bags','handbag','store'],biz:'Boutique Alma Latina',owner:'Lucía Fernández',city:'Calgary',phone:'+1 403 555 0108',email:'hola@almalatina.example',ig:'@boutiquealmalatina',fb:'boutiquealmalatina',tk:'@almalatina',li:'',
 es:{n:'Comercio y boutiques',role:'Diseñadora y propietaria',act:'Moda y accesorios',desc:'Ropa, calzado y accesorios seleccionados con estilo latino. Nuevas colecciones cada temporada y asesoría de imagen.',svc:['Ropa de temporada','Accesorios y bolsos','Asesoría de imagen','Pedidos especiales'],cap:['Nueva colección','Compras del día','Accesorios','Nuestra tienda']},
 en:{n:'Retail and boutiques',role:'Designer and owner',act:'Fashion and accessories',desc:'Clothing, footwear and accessories selected with Latin style. New collections every season and personal styling.',svc:['Seasonal clothing','Accessories and bags','Personal styling','Special orders'],cap:['New collection','Today’s shopping','Accessories','Our store']}},
{id:'pro',ic:'case',c:['#2d3436','#00b894'],m:['laptop','briefcase','clipboard','calendar'],biz:'Vega Consultores',owner:'Sofía Vega',city:'Toronto',phone:'+1 416 555 0109',email:'hola@vegaconsultores.example',ig:'',fb:'vegaconsultores',tk:'',li:'vega-consultores',
 es:{n:'Servicios profesionales',role:'Consultora empresarial',act:'Contabilidad y consultoría para negocios',desc:'Ayudamos a pequeños negocios con contabilidad, declaraciones y organización administrativa, con atención en español.',svc:['Contabilidad para negocios','Declaraciones de impuestos','Nómina','Consultoría administrativa'],cap:['Reportes claros','Atención profesional','Procesos ordenados','Agenda tu cita']},
 en:{n:'Professional services',role:'Business consultant',act:'Bookkeeping and business consulting',desc:'We help small businesses with bookkeeping, tax returns and admin organisation, with service in Spanish.',svc:['Business bookkeeping','Tax returns','Payroll','Admin consulting'],cap:['Clear reports','Professional service','Organised processes','Book an appointment']}},
{id:'custom',ic:'pen',c:['#111111','#8fc408'],m:['store','badge','chat','pin'],biz:'Tu Negocio',owner:'Tu Nombre',city:'Calgary',phone:'+1 403 555 0110',email:'hola@tunegocio.example',ig:'@tunegocio',fb:'tunegocio',tk:'',li:'',
 es:{n:'Plantilla personalizada',role:'Propietario',act:'Productos y servicios',desc:'Escribe aquí en pocas palabras qué hace tu negocio, a quién atiende y por qué elegirlo.',svc:['Servicio principal','Segundo servicio','Tercer servicio'],cap:['Tu local','Lo que te distingue','Atención cercana','Dónde encontrarte']},
 en:{n:'Custom template',role:'Owner',act:'Products and services',desc:'Write here in a few words what your business does, who it serves and why to choose it.',svc:['Main service','Second service','Third service'],cap:['Your place','What makes you different','Personal service','Where to find you']}}];

/* Actividad comercial: categorías predefinidas por plantilla (sin texto libre en el enlace) */
const CAT = {
  rest: [["latina", "Restaurante de cocina latinoamericana", "Latin American restaurant"], ["catering", "Catering y comida para eventos", "Catering and event food"], ["panaderia", "Panadería y repostería", "Bakery and pastries"], ["cafe", "Cafetería", "Coffee shop"]],
  build: [["remodelacion", "Construcción y remodelación de viviendas", "Home building and renovation"], ["pintura", "Pintura y acabados", "Painting and finishes"], ["techos", "Techos y exteriores", "Roofing and exteriors"], ["mantenimiento", "Mantenimiento y reparaciones", "Maintenance and repairs"]],
  realty: [["agente", "Compra, venta y alquiler de propiedades", "Buying, selling and renting homes"], ["alquileres", "Administración de alquileres", "Rental management"], ["comercial", "Locales comerciales", "Commercial properties"]],
  ins: [["seguros", "Seguros y orientación financiera", "Insurance and financial guidance"], ["vida", "Seguros de vida y salud", "Life and health insurance"], ["hipotecas", "Asesoría hipotecaria", "Mortgage advice"]],
  beauty: [["salon", "Salón de belleza y bienestar", "Beauty and wellness studio"], ["barberia", "Barbería", "Barbershop"], ["unas", "Uñas y manicura", "Nails and manicure"], ["spa", "Spa y masajes", "Spa and massage"]],
  trans: [["mudanzas", "Transporte, mudanzas y logística", "Transport, moving and logistics"], ["mensajeria", "Mensajería y entregas", "Courier and deliveries"], ["carga", "Transporte de carga", "Freight transport"]],
  clean: [["general", "Limpieza residencial y comercial", "Residential and commercial cleaning"], ["oficinas", "Limpieza de oficinas", "Office cleaning"], ["alfombras", "Lavado de alfombras y tapicería", "Carpet and upholstery cleaning"]],
  shop: [["moda", "Moda y accesorios", "Fashion and accessories"], ["latinos", "Tienda de productos latinos", "Latin grocery store"], ["regalos", "Regalos y detalles", "Gifts and keepsakes"]],
  pro: [["contabilidad", "Contabilidad y consultoría para negocios", "Bookkeeping and business consulting"], ["traducciones", "Traducciones", "Translation services"], ["marketing", "Marketing y diseño", "Marketing and design"], ["tecnologia", "Soporte tecnológico", "Tech support"]],
  custom: [["productos", "Productos y servicios", "Products and services"], ["hogar", "Servicios para el hogar", "Home services"], ["profesional", "Servicios profesionales", "Professional services"], ["comercio", "Comercio local", "Local retail"]],
};
for (const t of TPL) t.cat = CAT[t.id].map(([id, es, en]) => ({ id: t.id + "-" + id, es, en }));

/* Ciudades: lista cerrada */
export const CITIES = [
  ["cgy", "Calgary"], ["edm", "Edmonton"], ["red", "Red Deer"], ["leth", "Lethbridge"], ["brooks", "Brooks"], ["mhat", "Medicine Hat"],
  ["yyz", "Toronto"], ["ott", "Ottawa"], ["van", "Vancouver"], ["mtl", "Montreal"], ["wpg", "Winnipeg"], ["sask", "Saskatoon"],
  ["regina", "Regina"], ["hfx", "Halifax"], ["ca", "Canadá", "Canada"],
].map(([id, es, en]) => ({ id, es, en: en || es }));

const fold = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
export const tplById = (id) => TPL.find((t) => t.id === id) || null;
export const cityById = (id) => CITIES.find((c) => c.id === id) || null;
/* Ciudad de la lista que coincide con un texto (o null) */
export const cityIdFor = (name) => (CITIES.find((c) => fold(c.es) === fold(name) || fold(c.en) === fold(name)) || {}).id || null;

/* =================== color =================== */
export const lum=h=>{const n=parseInt(h.slice(1),16),c=[n>>16,n>>8&255,n&255].map(v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4});return .2126*c[0]+.7152*c[1]+.0722*c[2]};
export const onC=h=>{const L=lum(h);return (L+.05)/.05>=1.05/(L+.05)?'#111111':'#ffffff'};
export const mix=(h,w,p)=>{const a=parseInt(h.slice(1),16),b=parseInt(w.slice(1),16);const r=(x,y)=>Math.round(x+(y-x)*p);return '#'+[r(a>>16,b>>16),r(a>>8&255,b>>8&255),r(a&255,b&255)].map(v=>v.toString(16).padStart(2,'0')).join('')};
export const safe=h=>{let c=h;for(let i=0;i<24&&1.05/(lum(c)+.05)<4.8;i++)c=mix(c,'#000000',.12);return c};

/* =================== ilustraciones originales (SVG generado en código) =================== */
const star=(x,y,r,f)=>`<path d="M${x} ${y-r}Q${x} ${y} ${x+r} ${y}Q${x} ${y} ${x} ${y+r}Q${x} ${y} ${x-r} ${y}Q${x} ${y} ${x} ${y-r}z" fill="${f}"/>`;
const SH='<ellipse cx="100" cy="178" rx="72" ry="9" fill="#000" opacity=".16"/>';
export const MOT={
plate:k=>`${SH}<rect x="12" y="120" width="6" height="52" rx="3" fill="#d8d8d8"/><rect x="182" y="114" width="7" height="58" rx="3.5" fill="#d8d8d8"/><ellipse cx="100" cy="146" rx="76" ry="30" fill="#fff"/><ellipse cx="100" cy="143" rx="56" ry="20" fill="#efede6"/><ellipse cx="114" cy="146" rx="22" ry="9" fill="#9c4f26"/><circle cx="80" cy="134" r="13" fill="#4f9a35"/><circle cx="98" cy="129" r="12" fill="#72bd49"/><circle cx="90" cy="146" r="9" fill="#e9b949"/><circle cx="122" cy="135" r="8" fill="#d94a3a"/>`,
burger:k=>`${SH}<path d="M42 106c0-36 26-58 58-58s58 22 58 58z" fill="#d99a4e"/><path d="M62 80c18-20 50-22 70 0" stroke="#efc184" stroke-width="6" fill="none" stroke-linecap="round"/>${[70,92,112,130,84,104].map((x,i)=>`<ellipse cx="${x}" cy="${i<4?70+(i%2)*8:88}" rx="3.5" ry="2" fill="#fff4d6"/>`).join('')}<path d="M38 110q10 10 21 0t21 0 21 0 21 0 21 0 21 0v8H38z" fill="#5aa83a"/><path d="M42 120h116l-12 14-12-7-14 9-12-9z" fill="#f2c230"/><rect x="44" y="124" width="112" height="22" rx="11" fill="#6b3a1f"/><path d="M46 150h108v6c0 11-8 18-19 18H65c-11 0-19-7-19-18z" fill="#d99a4e"/>`,
bowl:k=>`${SH}<path d="M78 66c-10 12 10 18 0 32M100 56c-10 12 10 18 0 32M122 66c-10 12 10 18 0 32" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round" opacity=".85"/><path d="M128 36l34 78M142 34l30 76" stroke="#8a5a2b" stroke-width="5" stroke-linecap="round"/><path d="M30 112h140c0 40-31 64-70 64s-70-24-70-64z" fill="${k.a}"/><path d="M30 112h140c0 6-1 11-3 16H33c-2-5-3-10-3-16z" fill="#000" opacity=".08"/><ellipse cx="100" cy="112" rx="70" ry="14" fill="#c8742f"/><path d="M60 110q10-8 20 0t20 0 20 0 20 0" stroke="#f3d27a" stroke-width="4" fill="none"/><circle cx="84" cy="106" r="6" fill="#4f9a35"/>`,
wine:k=>`${SH}<rect x="44" y="74" width="44" height="100" rx="12" fill="#2f4f3a"/><rect x="57" y="40" width="18" height="40" rx="5" fill="#2f4f3a"/><rect x="55" y="34" width="22" height="10" rx="3" fill="${k.a}"/><rect x="50" y="108" width="32" height="36" rx="4" fill="#f3e6c8"/><rect x="54" y="80" width="6" height="80" rx="3" fill="#fff" opacity=".2"/><path d="M118 82h52c0 30-11 46-26 46s-26-16-26-46z" fill="#fff" opacity=".9"/><path d="M121 98h46c-2 17-10 27-23 27s-21-10-23-27z" fill="#8e1b2c"/><rect x="142" y="127" width="4" height="40" fill="#fff"/><ellipse cx="144" cy="170" rx="18" ry="5" fill="#fff"/>`,
frame:k=>`${SH}<path d="M18 104l82-66 82 66" stroke="${k.d}" stroke-width="10" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M32 176V100M168 176V100M58 176V84M84 176V62M116 176V62M142 176V84M32 128h136M32 174h136" stroke="#c48a4a" stroke-width="7"/><path d="M84 62h32" stroke="#c48a4a" stroke-width="7"/>`,
helmet:k=>`${SH}<path d="M42 146a58 58 0 0 1 116 0z" fill="${k.a}"/><path d="M92 90h16v56H92z" fill="#fff" opacity=".35"/><path d="M60 146a40 40 0 0 1 20-34" stroke="#fff" stroke-width="5" fill="none" opacity=".4" stroke-linecap="round"/><rect x="26" y="142" width="148" height="16" rx="8" fill="${mix(k.a,'#000000',.25)}"/>`,
crane:k=>`${SH}<rect x="56" y="40" width="18" height="136" fill="${k.a}"/><path d="M56 60l18 20M74 60L56 80M56 92l18 20M74 92l-18 20M56 124l18 20M74 124l-18 20" stroke="${mix(k.a,'#000000',.35)}" stroke-width="3"/><rect x="28" y="32" width="156" height="10" fill="${k.a}"/><path d="M65 14v18M65 14L30 32M65 14l100 18" stroke="#444" stroke-width="2"/><rect x="74" y="42" width="24" height="18" fill="${k.d}"/><path d="M150 42v70" stroke="#333" stroke-width="2.5"/><rect x="136" y="112" width="28" height="22" rx="3" fill="${k.d}"/><rect x="40" y="168" width="50" height="10" fill="#666"/>`,
bricks:k=>`${SH}${[0,1,2,3,4].map(r=>[0,1,2,3].map(c=>`<rect x="${26+c*38+(r%2?19:0)}" y="${92+r*17}" width="34" height="13" rx="2" fill="${(r+c)%3?'#b4553a':'#c96b4b'}"/>`).join('')).join('')}<path d="M140 64l38-22 8 14-38 22z" fill="#9aa0a6"/><rect x="132" y="70" width="10" height="26" rx="3" fill="#7a4a24" transform="rotate(-30 137 83)"/>`,
house:k=>`${SH}<rect x="44" y="96" width="112" height="80" fill="#fff"/><rect x="44" y="96" width="112" height="10" fill="#000" opacity=".06"/><path d="M32 102l68-58 68 58z" fill="${k.p}"/><rect x="126" y="52" width="14" height="30" fill="${k.d}"/><rect x="88" y="130" width="26" height="46" rx="3" fill="${k.a}"/><rect x="58" y="114" width="22" height="22" rx="2" fill="#bfe3f2"/><rect x="122" y="114" width="22" height="22" rx="2" fill="#bfe3f2"/><circle cx="178" cy="150" r="18" fill="#4f9a35"/><rect x="176" y="160" width="4" height="16" fill="#6b4a2b"/>`,
key:k=>`${SH}<circle cx="68" cy="104" r="34" fill="none" stroke="${k.a}" stroke-width="15"/><circle cx="68" cy="104" r="34" fill="none" stroke="#fff" stroke-width="3" opacity=".35" stroke-dasharray="40 200"/><rect x="98" y="97" width="84" height="15" rx="5" fill="${k.a}"/><rect x="150" y="110" width="11" height="22" rx="2" fill="${k.a}"/><rect x="170" y="110" width="11" height="15" rx="2" fill="${k.a}"/>`,
tower:k=>`${SH}<rect x="56" y="28" width="88" height="148" rx="3" fill="${k.d}"/>${[0,1,2,3,4,5].map(r=>[0,1,2].map(c=>`<rect x="${66+c*26}" y="${40+r*20}" width="16" height="12" fill="${(r+c)%2?'#f6e7a6':'#bfe3f2'}"/>`).join('')).join('')}<rect x="88" y="152" width="24" height="24" fill="${k.a}"/><rect x="18" y="110" width="40" height="66" fill="${k.l}"/><rect x="142" y="94" width="42" height="82" fill="${k.l}"/>`,
sofa:k=>`${SH}<rect x="150" y="40" width="4" height="120" fill="#555"/><path d="M134 40h36l8 26h-52z" fill="${k.a}"/><rect x="26" y="88" width="120" height="44" rx="14" fill="${k.l}"/><rect x="20" y="114" width="132" height="44" rx="12" fill="${k.p}"/><rect x="12" y="102" width="26" height="58" rx="11" fill="${k.d}"/><rect x="134" y="102" width="26" height="58" rx="11" fill="${k.d}"/><rect x="30" y="160" width="6" height="14" fill="#444"/><rect x="136" y="160" width="6" height="14" fill="#444"/><rect x="48" y="96" width="30" height="26" rx="8" fill="${k.a}"/>`,
shield:k=>`${SH}<path d="M100 26l62 22v46c0 42-29 68-62 80-33-12-62-38-62-80V48z" fill="${k.p}"/><path d="M100 26l62 22v46c0 42-29 68-62 80z" fill="#000" opacity=".12"/><path d="M70 100l22 22 40-44" stroke="${k.a}" stroke-width="13" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
umbrella:k=>`${SH}<path d="M100 92v38" stroke="#333" stroke-width="4"/><path d="M22 96a78 62 0 0 1 156 0q-13-11-26 0q-13-11-26 0q-13-11-26 0q-13-11-26 0q-13-11-26 0q-13-11-26 0z" fill="${k.a}"/><path d="M100 34a40 62 0 0 0-26 62q13-11 26 0z" fill="#fff" opacity=".25"/><rect x="68" y="142" width="64" height="34" fill="#fff"/><path d="M60 146l40-26 40 26z" fill="${k.p}"/><rect x="92" y="152" width="16" height="24" fill="${k.d}"/>`,
chart:k=>`${SH}${[[30,52],[66,80],[102,104],[138,128]].map(([x,h])=>`<rect x="${x}" y="${176-h}" width="28" height="${h}" rx="3" fill="${k.p}"/>`).join('')}<path d="M28 100l40-24 34 14 56-46" stroke="${k.a}" stroke-width="8" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M146 38l16 4-4 16" stroke="${k.a}" stroke-width="8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
doc:k=>`${SH}<rect x="46" y="28" width="104" height="140" rx="6" fill="#fff" transform="rotate(-6 98 98)"/><g transform="rotate(-6 98 98)" stroke="#cfd4da" stroke-width="6" stroke-linecap="round"><path d="M64 56h66M64 76h66M64 96h50M64 116h60"/></g><path d="M66 146q10-14 18 0t18-2 16 2" stroke="${k.p}" stroke-width="4" fill="none" transform="rotate(-6 98 98)"/><rect x="140" y="60" width="12" height="90" rx="4" fill="${k.a}" transform="rotate(28 146 105)"/>`,
mirror:k=>`${SH}<ellipse cx="100" cy="84" rx="50" ry="60" fill="${k.a}"/><ellipse cx="100" cy="84" rx="40" ry="50" fill="#e4f3f6"/><path d="M76 60q16-16 30 2" stroke="#fff" stroke-width="6" fill="none" stroke-linecap="round" opacity=".9"/><rect x="94" y="142" width="12" height="26" fill="${k.a}"/><ellipse cx="100" cy="172" rx="36" ry="7" fill="${k.a}"/><path d="M150 176c0-30 8-46 20-56" stroke="#4f9a35" stroke-width="4" fill="none"/><ellipse cx="172" cy="112" rx="10" ry="16" fill="#5aa83a" transform="rotate(30 172 112)"/>`,
bottles:k=>`${SH}<rect x="30" y="82" width="42" height="94" rx="11" fill="${k.p}"/><rect x="44" y="62" width="14" height="22" fill="#ddd"/><path d="M40 60h34v-9H40z" fill="#ddd"/><rect x="36" y="110" width="30" height="30" rx="4" fill="#fff" opacity=".85"/><rect x="90" y="126" width="56" height="50" rx="9" fill="#fff"/><rect x="86" y="112" width="64" height="18" rx="7" fill="${k.a}"/><path d="M156 176l7-92h20l7 92z" fill="${k.l}"/><rect x="158" y="72" width="30" height="14" rx="4" fill="${k.d}"/>`,
polish:k=>`${SH}${[[44,k.p],[100,k.a],[156,k.d]].map(([x,c],i)=>`<rect x="${x-12}" y="${50+i*6}" width="24" height="${54-i*6}" rx="4" fill="#2b2b2b"/><rect x="${x-26}" y="${102}" width="52" height="72" rx="14" fill="${c}"/><rect x="${x-18}" y="110" width="8" height="50" rx="4" fill="#fff" opacity=".3"/>`).join('')}`,
spa:k=>`${SH}<ellipse cx="96" cy="164" rx="62" ry="14" fill="#7d8790"/><ellipse cx="96" cy="140" rx="48" ry="13" fill="#99a3ac"/><ellipse cx="96" cy="118" rx="36" ry="11" fill="#b3bcc4"/><ellipse cx="96" cy="99" rx="24" ry="9" fill="#cdd4da"/><path d="M120 92c22-40 52-48 64-46-2 26-22 50-64 46z" fill="#5aa83a"/><path d="M122 90c18-16 36-28 58-42" stroke="#3f7f27" stroke-width="3" fill="none"/><rect x="20" y="126" width="22" height="40" rx="3" fill="#fff"/><path d="M31 112c-5 6-3 11 0 13 3-2 5-7 0-13z" fill="${k.a}"/>`,
truck:k=>`${SH}<rect x="16" y="66" width="114" height="84" rx="6" fill="#fff"/><rect x="16" y="66" width="114" height="16" rx="6" fill="${k.a}"/><path d="M132 92h32l22 28v30h-54z" fill="${k.p}"/><path d="M140 99h21l15 19h-36z" fill="#bfe3f2"/>${[54,152].map(x=>`<circle cx="${x}" cy="154" r="18" fill="#222"/><circle cx="${x}" cy="154" r="7" fill="#aaa"/>`).join('')}`,
boxes:k=>`${SH}${[[30,118,64,58],[100,118,70,58],[62,62,64,56]].map(([x,y,w,h])=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="#c9965a"/><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="#000" opacity=".0"/><rect x="${x+w/2-6}" y="${y}" width="12" height="${h}" fill="${k.a}" opacity=".85"/><rect x="${x}" y="${y}" width="${w}" height="8" fill="#000" opacity=".08"/>`).join('')}`,
van:k=>`<rect x="0" y="150" width="200" height="30" fill="#3a3a3a"/><path d="M8 165h24M52 165h24M96 165h24M140 165h24M184 165h16" stroke="#f4d35e" stroke-width="4"/><path d="M30 92h96l30 26h20v30H30z" fill="${k.a}"/><path d="M130 98h18l22 20h-40z" fill="#bfe3f2"/><rect x="40" y="104" width="70" height="8" fill="#fff" opacity=".5"/>${[62,150].map(x=>`<circle cx="${x}" cy="150" r="15" fill="#222"/><circle cx="${x}" cy="150" r="6" fill="#aaa"/>`).join('')}`,
route:k=>`${SH}<path d="M40 160c20-40 70-10 90-50s40-40 30-70" stroke="${k.p}" stroke-width="6" fill="none" stroke-dasharray="12 10" stroke-linecap="round"/><circle cx="40" cy="160" r="12" fill="${k.d}"/><path d="M158 18a24 24 0 0 1 24 24c0 18-24 40-24 40s-24-22-24-40a24 24 0 0 1 24-24z" fill="${k.a}"/><circle cx="158" cy="42" r="9" fill="#fff"/>`,
spray:k=>`${SH}${[[30,40],[22,56],[36,64],[18,74],[30,84]].map(([x,y])=>`<circle cx="${x}" cy="${y}" r="3.5" fill="${k.a}"/>`).join('')}<rect x="44" y="52" width="48" height="16" rx="5" fill="${k.p}"/><path d="M84 52h40l10 28H76z" fill="${k.p}"/><path d="M92 76l-10 30" stroke="${k.d}" stroke-width="8" stroke-linecap="round"/><rect x="74" y="80" width="68" height="96" rx="16" fill="${k.a}"/><rect x="84" y="106" width="48" height="40" rx="6" fill="#fff"/>${star(108,126,10,k.p)}`,
bucket:k=>`${SH}<rect x="132" y="20" width="8" height="140" rx="4" fill="#8a5a2b" transform="rotate(12 136 90)"/><path d="M118 150h44l-8 26h-28z" fill="#ddd"/>${[0,1,2,3,4].map(i=>`<path d="M${124+i*8} 172v8" stroke="#ccc" stroke-width="5"/>`).join('')}<path d="M30 104h80l-10 72H40z" fill="${k.p}"/><path d="M36 104a34 30 0 0 1 68 0" stroke="#555" stroke-width="4" fill="none"/><ellipse cx="70" cy="104" rx="40" ry="8" fill="${k.l}"/>`,
window:k=>`${SH}<rect x="38" y="28" width="124" height="140" rx="6" fill="#fff"/><rect x="48" y="38" width="48" height="58" fill="#cdeefa"/><rect x="104" y="38" width="48" height="58" fill="#cdeefa"/><rect x="48" y="104" width="48" height="56" fill="#cdeefa"/><rect x="104" y="104" width="48" height="56" fill="#cdeefa"/><path d="M54 90l30-46M60 154l24-38M110 90l24-36" stroke="#fff" stroke-width="7" opacity=".9"/>${star(160,40,16,k.a)}${star(36,120,11,k.a)}`,
bubbles:k=>`${SH}${[[60,120,34],[118,96,26],[150,146,20],[88,58,16],[40,70,10]].map(([x,y,r])=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${k.l}" opacity=".85"/><circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="#fff" stroke-width="2"/><circle cx="${x-r*.35}" cy="${y-r*.35}" r="${r*.2}" fill="#fff"/>`).join('')}${star(160,54,14,k.a)}${star(26,150,9,k.a)}`,
dress:k=>`${SH}<path d="M100 22a10 10 0 1 1 8 16" stroke="#777" stroke-width="4" fill="none"/><path d="M100 38L46 64h108z" stroke="#777" stroke-width="4" fill="none" stroke-linejoin="round"/><path d="M78 60h44l-4 30 36 82H46l36-82z" fill="${k.a}"/><path d="M82 90h36" stroke="${k.d}" stroke-width="7"/><path d="M100 96l-30 76" stroke="#fff" stroke-width="5" opacity=".25"/>`,
bags:k=>`${SH}<path d="M56 74a20 22 0 0 1 40 0" stroke="${k.d}" stroke-width="6" fill="none"/><rect x="36" y="74" width="80" height="102" rx="6" fill="${k.p}"/><path d="M118 100a16 18 0 0 1 32 0" stroke="#444" stroke-width="5" fill="none"/><rect x="102" y="100" width="64" height="76" rx="6" fill="${k.a}"/><rect x="36" y="74" width="80" height="12" fill="#000" opacity=".12"/>`,
handbag:k=>`${SH}<path d="M68 90a32 40 0 0 1 64 0" stroke="${k.d}" stroke-width="9" fill="none"/><path d="M40 90h120l-12 86H52z" fill="${k.p}"/><path d="M40 90h120l-3 22H43z" fill="#000" opacity=".12"/><rect x="88" y="104" width="24" height="14" rx="4" fill="${k.a}"/>`,
store:k=>`${SH}<rect x="26" y="60" width="148" height="116" fill="#fff"/>${[0,1,2,3,4,5,6].map(i=>`<path d="M${18+i*24} 44h24v26a12 12 0 0 1-24 0z" fill="${i%2?'#fff':k.p}"/>`).join('')}<rect x="18" y="36" width="164" height="10" fill="${k.d}"/><rect x="40" y="94" width="62" height="56" fill="#cdeefa"/><rect x="116" y="94" width="40" height="82" fill="${k.a}"/><circle cx="148" cy="136" r="3" fill="#333"/>`,
laptop:k=>`${SH}<rect x="40" y="44" width="120" height="84" rx="6" fill="#222"/><rect x="48" y="52" width="104" height="68" fill="#f4f4f0"/>${[[58,38],[78,52],[98,30],[118,58]].map(([x,h])=>`<rect x="${x}" y="${112-h}" width="14" height="${h}" fill="${k.a}"/>`).join('')}<path d="M24 130h152l-10 16H34z" fill="#bbb"/><rect x="90" y="130" width="20" height="4" fill="#888"/>`,
briefcase:k=>`${SH}<path d="M78 70v-14h44v14" stroke="${k.d}" stroke-width="8" fill="none"/><rect x="30" y="70" width="140" height="104" rx="12" fill="${k.p}"/><rect x="30" y="108" width="140" height="10" fill="#000" opacity=".15"/><rect x="88" y="104" width="24" height="20" rx="4" fill="${k.a}"/>`,
clipboard:k=>`${SH}<rect x="46" y="34" width="108" height="142" rx="10" fill="#8a5a2b"/><rect x="56" y="48" width="88" height="120" rx="4" fill="#fff"/><rect x="78" y="26" width="44" height="20" rx="6" fill="#999"/>${[0,1,2,3].map(i=>`<path d="M66 ${72+i*24}l6 6 10-12" stroke="${k.a}" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M92 ${74+i*24}h42" stroke="#cfd4da" stroke-width="6" stroke-linecap="round"/>`).join('')}`,
calendar:k=>`${SH}<rect x="34" y="40" width="132" height="134" rx="12" fill="#fff"/><rect x="34" y="40" width="132" height="34" rx="12" fill="${k.p}"/><rect x="34" y="62" width="132" height="12" fill="${k.p}"/><rect x="62" y="28" width="8" height="24" rx="4" fill="#555"/><rect x="130" y="28" width="8" height="24" rx="4" fill="#555"/>${[0,1,2,3].map(r=>[0,1,2,3,4].map(c=>`<rect x="${46+c*23}" y="${84+r*21}" width="16" height="14" rx="3" fill="${r===2&&c===3?k.a:'#e6e8eb'}"/>`).join('')).join('')}`,
badge:k=>`${SH}<path d="M76 120l-16 54 22-10 14 18 10-52zM124 120l16 54-22-10-14 18-10-52z" fill="${k.d}"/><circle cx="100" cy="92" r="50" fill="${k.a}"/><circle cx="100" cy="92" r="38" fill="#fff" opacity=".35"/>${star(100,92,24,k.p)}`,
chat:k=>`${SH}<path d="M24 50h110a12 12 0 0 1 12 12v50a12 12 0 0 1-12 12H62l-24 20v-20H24a12 12 0 0 1-12-12V62a12 12 0 0 1 12-12z" fill="${k.p}"/><path d="M40 78h80M40 96h56" stroke="#fff" stroke-width="7" stroke-linecap="round" opacity=".8"/><path d="M120 110h58a10 10 0 0 1 10 10v34a10 10 0 0 1-10 10h-8v16l-18-16h-32a10 10 0 0 1-10-10v-34a10 10 0 0 1 10-10z" fill="${k.a}"/>`,
pin:k=>`<ellipse cx="100" cy="170" rx="50" ry="12" fill="#000" opacity=".15"/><ellipse cx="100" cy="170" rx="30" ry="7" fill="${k.d}" opacity=".5"/><path d="M100 24a50 50 0 0 1 50 50c0 38-50 94-50 94S50 112 50 74a50 50 0 0 1 50-50z" fill="${k.p}"/><circle cx="100" cy="74" r="20" fill="#fff"/><path d="M100 24a50 50 0 0 1 50 50c0 38-50 94-50 94z" fill="#000" opacity=".12"/>`};
export const svgURI=s=>'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(s);
const kOf=(p,a)=>({p,a,d:mix(p,'#000000',.35),l:mix(p,'#ffffff',.45)});
const put=(m,k,x,g,s)=>`<g transform="translate(${x-100*s} ${g-178*s}) scale(${s})">${MOT[m](k)}</g>`;
const CACHE=new Map();
export function cover(tp,p,a){const key='c'+tp.id+p+a;if(CACHE.has(key))return CACHE.get(key);const k=kOf(p,a);
 const s=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 420" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${mix(p,'#ffffff',.25)}"/><stop offset="1" stop-color="${mix(p,'#000000',.45)}"/></linearGradient><radialGradient id="r" cx=".8" cy=".05" r=".75"><stop offset="0" stop-color="${a}" stop-opacity=".6"/><stop offset="1" stop-color="${a}" stop-opacity="0"/></radialGradient></defs><rect width="1200" height="420" fill="url(#g)"/><rect width="1200" height="420" fill="url(#r)"/><circle cx="140" cy="70" r="120" fill="#fff" opacity=".06"/><circle cx="1080" cy="300" r="180" fill="#fff" opacity=".05"/><rect y="330" width="1200" height="90" fill="${mix(p,'#000000',.6)}"/><rect y="330" width="1200" height="6" fill="${a}" opacity=".9"/>${put(tp.m[0],k,240,338,1.45)}${put(tp.m[1],k,600,338,1.6)}${put(tp.m[2],k,960,338,1.45)}</svg>`;
 const u=svgURI(s);CACHE.set(key,u);return u}
export function photo(tp,i,p,a){const key='p'+tp.id+i+p+a;if(CACHE.has(key))return CACHE.get(key);const k=kOf(p,a);
 const bgs=[[mix(p,'#ffffff',.82),mix(a,'#ffffff',.6)],[mix(a,'#ffffff',.7),mix(p,'#ffffff',.75)],[mix(p,'#ffffff',.9),mix(p,'#ffffff',.65)],[mix(a,'#ffffff',.82),mix(a,'#ffffff',.55)]][i%4];
 const s=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${bgs[0]}"/><stop offset="1" stop-color="${bgs[1]}"/></linearGradient></defs><rect width="800" height="600" fill="url(#b)"/><circle cx="${[640,160,620,180][i%4]}" cy="${[120,140,150,110][i%4]}" r="110" fill="#fff" opacity=".35"/><rect y="470" width="800" height="130" fill="${mix(p,'#ffffff',.55)}"/><rect y="470" width="800" height="5" fill="#000" opacity=".06"/>${put(tp.m[i%4],k,400,488,2.25)}</svg>`;
 const u=svgURI(s);CACHE.set(key,u);return u}

/* Logo por defecto: iniciales del nombre comercial (texto escapado dentro del SVG) */
const escXml = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const initials = (s) => (s || "").trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "PDM";
export const logoURI = (name, p, a) => svgURI(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="${p}"/><circle cx="100" cy="100" r="78" fill="none" stroke="${a}" stroke-width="6"/><text x="100" y="122" font-family="Georgia,serif" font-size="66" font-weight="700" text-anchor="middle" fill="${onC(p)}">${escXml(initials(name))}</text></svg>`);
export const personURI = (p, a) => svgURI(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="${mix(a, "#ffffff", 0.35)}"/><circle cx="100" cy="82" r="38" fill="${mix(p, "#ffffff", 0.15)}"/><path d="M28 200c6-46 36-70 72-70s66 24 72 70z" fill="${p}"/></svg>`);

/* =================== nombre comercial =================== */
const NAME_CHARS = /^[\p{L}\p{M}\p{N} &.,'’·-]+$/u;
const LOOKS_LIKE_LINK = /https?|www|@|\.(?:com|ca|net|org|io|co|app|me|info|biz|shop|store|online|site|link|xyz)\b/i;
/* Devuelve el nombre normalizado si es aceptable para el enlace, o null.
   Rechaza lo que parezca un enlace, un correo, un usuario de red social o
   un teléfono (7 o más dígitos), y cualquier carácter fuera de la lista
   (control, bidireccionales, símbolos, etiquetas…). */
export function checkName(raw) {
  if (typeof raw !== "string") return null;
  const s = raw.normalize("NFC").replace(/\s+/g, " ").trim();
  if (s.length < 2 || s.length > 60) return null;
  if (!NAME_CHARS.test(s) || !/\p{L}/u.test(s)) return null;
  if ((s.match(/\p{M}/gu) || []).length > 5) return null;
  if (LOOKS_LIKE_LINK.test(s)) return null;
  if ((s.match(/\p{N}/gu) || []).length >= 7) return null;
  return s;
}

/* =================== enlace de demostración =================== */
const KEYS = ["v", "t", "n", "a", "c", "p", "s", "sv", "x"];
const HEX6 = /^[0-9a-f]{6}$/;

/* d = { tpl, name, cat, city, p, s, services:[índices], expires:ms }
   Devuelve el fragmento (sin «#») o lanza un Error si algo no es válido. */
export function encodeDemo(d) {
  const tpl = tplById(d && d.tpl);
  if (!tpl) throw new Error("plantilla");
  const name = checkName(d.name);
  if (!name) throw new Error("nombre");
  if (!tpl.cat.some((c) => c.id === d.cat)) throw new Error("actividad");
  if (!cityById(d.city)) throw new Error("ciudad");
  const p = String(d.p || "").replace(/^#/, "").toLowerCase(), s = String(d.s || "").replace(/^#/, "").toLowerCase();
  if (!HEX6.test(p) || !HEX6.test(s)) throw new Error("colores");
  const sv = Array.isArray(d.services) ? d.services : [];
  if (!sv.length || sv.length > 4 || new Set(sv).size !== sv.length || sv.some((i) => !Number.isInteger(i) || i < 0 || i >= tpl.es.svc.length)) throw new Error("servicios");
  const x = Math.floor(Number(d.expires) / 1000);
  if (!Number.isFinite(x) || x <= 0) throw new Error("caducidad");
  return `v=${FORMAT_VERSION}&t=${tpl.id}&n=${encodeURIComponent(name)}&a=${d.cat}&c=${d.city}&p=${p}&s=${s}&sv=${sv.join("")}&x=${x}`;
}

export const demoURL = (lang, fragment) => `${SITE}${lang === "en" ? "/en" : ""}/demo-premium#${fragment}`;
export const expiryFrom = (now = Date.now()) => now + EXPIRY_DAYS * DAY;

/* Lee y valida el fragmento. Nunca devuelve datos parcialmente validados.
   { status: "empty" } | { status: "invalid", reason } |
   { status: "expired", expires } | { status: "ok", data } */
export function parseDemo(hash, now = Date.now()) {
  if (typeof hash !== "string") return { status: "empty" };
  const h = hash.charAt(0) === "#" ? hash.slice(1) : hash;
  if (!h) return { status: "empty" };
  const inv = (reason) => ({ status: "invalid", reason });
  if (h.length > MAX_FRAGMENT) return inv("longitud");
  const got = new Map();
  for (const part of h.split("&")) {
    const i = part.indexOf("=");
    if (i < 1) return inv("formato");
    const k = part.slice(0, i);
    if (!KEYS.includes(k)) return inv("clave");
    if (got.has(k)) return inv("repetida");
    let v;
    try { v = decodeURIComponent(part.slice(i + 1)); } catch { return inv("codificacion"); }
    got.set(k, v);
  }
  if (got.size !== KEYS.length) return inv("incompleto");
  const g = (k) => got.get(k);
  if (g("v") !== FORMAT_VERSION) return inv("version");
  const tpl = tplById(g("t"));
  if (!tpl) return inv("plantilla");
  const name = checkName(g("n"));
  if (!name || name !== g("n")) return inv("nombre");
  const cat = tpl.cat.find((c) => c.id === g("a"));
  if (!cat) return inv("actividad");
  const city = cityById(g("c"));
  if (!city) return inv("ciudad");
  if (!HEX6.test(g("p")) || !HEX6.test(g("s"))) return inv("colores");
  if (!/^[0-9]{1,4}$/.test(g("sv"))) return inv("servicios");
  const services = [...g("sv")].map(Number);
  if (new Set(services).size !== services.length || services.some((i) => i >= tpl.es.svc.length)) return inv("servicios");
  if (!/^[0-9]{10}$/.test(g("x"))) return inv("caducidad");
  const expires = Number(g("x")) * 1000;
  if (expires > now + MAX_FUTURE_DAYS * DAY) return inv("caducidad");
  if (expires <= now) return { status: "expired", expires };
  return { status: "ok", data: { tpl, name, cat, city, p: "#" + g("p"), s: "#" + g("s"), services, expires } };
}

/* =================== landing oficial con UTM aprobados =================== */
export function landingURL(lang, medium) {
  if (!UTM_MEDIA.includes(medium)) throw new Error("medio");
  return `${SITE}${lang === "en" ? "/en" : ""}/miniweb?utm_source=${UTM.source}&utm_medium=${medium}&utm_campaign=${UTM.campaign}&utm_content=${UTM.content}`;
}

/* =================== vCard FICTICIA de la plantilla =================== */
const country = (l) => (l === "es" ? "Canadá" : "Canada");
const escV = (v) => String(v).replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/([,;])/g, "\\$1");
/* vCard 3.0 (RFC 2426, líneas CRLF) con los datos ficticios de la plantilla:
   teléfono 555 y correo .example, que no existen. */
export function vcardText(tpl, lang) {
  const l = lang === "en" ? "en" : "es";
  const [fn, ...ln] = tpl.owner.split(" ");
  return [
    "BEGIN:VCARD", "VERSION:3.0",
    `N:${escV(ln.join(" "))};${escV(fn)};;;`, `FN:${escV(tpl.owner)}`, `ORG:${escV(tpl.biz)}`, `TITLE:${escV(tpl[l].role)}`,
    `TEL;TYPE=CELL:${tpl.phone}`, `EMAIL;TYPE=INTERNET,WORK:${tpl.email}`, `ADR;TYPE=WORK:;;;${escV(tpl.city)};;;${escV(country(l))}`,
    `NOTE:${l === "es" ? "Contacto ficticio de demostración" : "Fictional demo contact"}`, "END:VCARD",
  ].join("\r\n") + "\r\n";
}
export const vcardFileName = (tpl) => `contacto-demo-${tpl.id}.vcf`;
