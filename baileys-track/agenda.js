// CaDI - Agenda del finde y avisos de entre semana
//
// Saca planes reales de los diarios y las agendas de Tucumán (los lee fuentes.js). El modelo elige y acorta, pero no es la fuente de ningún dato: acá se busca el
// párrafo que respalda cada plan, y el día, la hora, el nombre y el lugar tienen que estar
// todos en ese mismo párrafo. Si no, se descarta. Así CaDI no puede inventar una salida.

import { normalizar, recortar } from './memoria.js';

export const SEMANA = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
export const NOMBRES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

const MENCION_DE_DIA = new RegExp(`\\b(${SEMANA.join('|')})s?\\b(?:\\s+(\\d{1,2})\\b(?!\\s*hs?\\b|[.:]\\d)(?:\\s+de\\s+(${MESES.join('|')}))?)?`, 'g');
const HOY = /\b(?:hoy|esta noche|esta tarde|este mediodia)\b/;
const MAÑANA = /(?<!\b(?:la|una|esta|por|pasado|cada|de) )\bmanana\b/;
const TODO_EL_FINDE = /\btodo el (?:finde|fin de semana)\b|\btodos los dias\b/;
// "a las 22", "para las 9", "21.30 h", "de 19 a 23", "desde la medianoche"
const CON_HORA = /\b(?:a|de|desde|hasta|para|sobre) las? \d{1,2}\b|\b\d{1,2}(?:[.:]\d{2})? ?hs?\b|\b(?:de|entre) \d{1,2}(?:[.:]\d{2})? (?:a|y) \d{1,2}\b(?! (?:de|anos|personas|grados))|\bmedianoche\b|\bmediodia\b/;

// Los lugares a los que va el grupo: nombre, cómo lo escriben los diarios y cómo lo dicen en
// el chat. Lo que los nombre va primero en la lista para el modelo.
export const LUGARES = [
  ['José Cuervo', /\bjose cuervo\b/, /\bcuervo\b/],
  ['Boris', /\bresto boris\b|\ben boris\b|\bboris \(/, /\bboris\b/],
  ['Bailunga', /\bbailunga\b/, /\bbailunga\b/],
  ['Zap Cine', /\bzap ?cine\b/, /\bzap ?cine\b/],
  ['La Taberna de Saturno', /\btaberna de saturno\b/, /\btaberna\b/],
  ['Bar Irlanda', /\bbar irlanda\b/, /\birlanda\b/],
];
const GUSTOS = [/\bferias?\b/, /\bteatros?\b/];
const DE_TELE = /\bse emit(?:e|ira)\b|\bel trece\b|\btelefe\b|\bcanal \d|\btelevision\b|\bstreaming\b/;

/** Día { iso, semana, dia, mes } de una fecha "2026-12-18" más n días */
export function diaDe(iso, n = 0) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return { iso: d.toISOString().slice(0, 10), semana: d.getUTCDay(), dia: d.getUTCDate(), mes: d.getUTCMonth() + 1 };
}

/** Los días que cubre la agenda: de hoy (o del viernes, si todavía no llegó) al domingo */
export function ventanaDelFinde(hoyISO) {
  const hoy = diaDe(hoyISO);
  const alDomingo = (7 - hoy.semana) % 7;
  const dias = [];
  for (let n = Math.max(0, alDomingo - 2); n <= alDomingo; n++) dias.push(diaDe(hoyISO, n));
  return dias;
}

// Qué días de la ventana nombra un texto. "viernes 18" tiene que coincidir con el
// calendario: así se descubren las notas viejas (el 18 de otro mes cae en otro día).
function diasQueNombra(textoNormal, ventana, fechaNota) {
  const dias = new Set();
  let ajenos = 0;
  let conNumero = 0;
  for (const [, nombre, numero, mes] of textoNormal.matchAll(MENCION_DE_DIA)) {
    const d = ventana.find((v) => SEMANA[v.semana] === nombre);
    const coincide = d && (!numero || +numero === d.dia) && (!mes || MESES.indexOf(mes) + 1 === d.mes);
    if (!coincide) ajenos++;
    else {
      dias.add(d.iso);
      if (numero) conNumero++;
    }
  }
  // Si no nombra ningún día, "hoy" y "mañana" se cuentan desde el día en que salió la nota
  const sinDia = !dias.size && !ajenos;
  for (const [re, n] of [[HOY, 0], [MAÑANA, 1]]) {
    if (!sinDia || !fechaNota || !re.test(textoNormal)) continue;
    const { iso } = diaDe(fechaNota, n);
    if (ventana.some((v) => v.iso === iso)) dias.add(iso);
    else ajenos++;
  }
  if (!dias.size && !ajenos && TODO_EL_FINDE.test(textoNormal)) ventana.forEach((d) => dias.add(d.iso));
  return { dias: [...dias], ajenos, conNumero };
}

const limpiarLinea = (l) =>
  l
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1') // enlaces e imágenes de Markdown
    .replace(/[*_#>`]+/g, ' ')
    .replace(/^\s*[-–•]\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();

// Un párrafo largo, en partes de oraciones enteras: las notas de bares juntan seis en uno
const oraciones = (t) => t.split(/(?<=[.!?”"])\s+(?=[A-ZÁÉÍÓÚÑ¿¡“"])/);
function enPartes(linea, maximo) {
  const partes = [''];
  for (const oracion of oraciones(linea)) {
    if (partes.at(-1) && partes.at(-1).length + oracion.length >= maximo) partes.push('');
    partes.push(`${partes.pop()} ${oracion}`.trim());
  }
  return partes.map((p) => recortar(p, maximo));
}

// Desde qué fecha una nota puede hablar de ese día. "El viernes" en una nota del sábado es el
// que ya pasó: para el finde vale desde el lunes de esa semana, y de lunes a jueves, desde el
// viernes anterior.
const valeDesde = (dia) => diaDe(dia.iso, -((dia.semana + 6) % 7) - (dia.semana >= 1 && dia.semana <= 4 ? 3 : 0)).iso;
// Las notas largas se ordenan por ciudad: "Actividades en Graneros"
const TITULO_CIUDAD = /^(?:actividades|propuestas|eventos|agenda) en (.{3,40})$/i;
const CERCA = /san miguel|capital|yerba buena|tafi viejo|banda del rio/;

/**
 * Los párrafos de una nota que hablan de algo con horario en los días de la ventana.
 * Devuelve [] si la nota es de otra semana.
 */
export function parrafosDeNota({ texto, publicada = null }, dias, { maximo = 480 } = {}) {
  const ms = publicada ? Date.parse(publicada) : NaN;
  const fechaNota = Number.isNaN(ms) ? null : new Date(ms - 3 * 3600e3).toISOString().slice(0, 10); // hora argentina
  const ventana = fechaNota ? dias.filter((d) => fechaNota >= valeDesde(d)) : dias;
  if (!ventana.length) return [];

  const salida = [];
  const vistos = new Set();
  const lineas = String(texto ?? '').split(/\r?\n/).map(limpiarLinea).filter(Boolean);
  // Las notas cortas del día ("actuará a las 22 en...") no aclaran la fecha: es la de la
  // nota, salvo que en algún renglón nombre otro día
  let delTitulo = [];
  if (fechaNota && ventana.some((v) => v.iso === fechaNota)) {
    const nombrados = lineas.filter((l) => CON_HORA.test(normalizar(l))).map((l) => diasQueNombra(normalizar(l), ventana, fechaNota));
    if (nombrados.every((x) => !x.ajenos && x.dias.every((d) => d === fechaNota))) delTitulo = [fechaNota];
  }
  let confirmada = !!fechaNota;
  let ciudad = null;
  for (const linea of lineas) {
    const n = normalizar(linea);
    const titulo = TITULO_CIUDAD.exec(linea);
    if (titulo && !CON_HORA.test(n)) {
      ciudad = titulo[1].replace(/[.:]$/, '');
      continue;
    }
    const { dias, ajenos, conNumero } = diasQueNombra(n, ventana, fechaNota);
    if (conNumero) confirmada = true;
    const empiezaConDia = new RegExp(`^\\W*(?:${SEMANA.join('|')}|todo el fin)`).test(n);
    if (linea.length <= 90 && empiezaConDia && !CON_HORA.test(n)) {
      delTitulo = dias; // "Viernes 18: rock y bandas"; de otra semana, queda vacío y se saltea lo que sigue
      continue;
    }
    if (linea.length < 20 || !CON_HORA.test(n)) continue;
    const suyos = dias.length ? dias : ajenos ? [] : delTitulo;
    if (!suyos.length || vistos.has(n)) continue;
    vistos.add(n);
    for (const parte of enPartes(linea, maximo)) {
      const p = normalizar(parte);
      if (!CON_HORA.test(p) || DE_TELE.test(p)) continue;
      const propios = diasQueNombra(p, ventana, fechaNota).dias;
      salida.push({ dias: propios.length ? propios : suyos, texto: ciudad ? `En ${ciudad}: ${parte}` : parte, ...(ciudad && !CERCA.test(normalizar(ciudad)) ? { lejos: true } : {}) });
    }
  }
  return confirmada ? salida : [];
}

// Marca los párrafos que nombran un lugar del grupo y les deja solo la parte que habla de
// él: con la oración entera, el modelo le ponía a un bar la banda del de al lado. Si el
// lugar está junto a otro, lo demás sigue como un párrafo aparte.
function separarLugares(p) {
  const [favorito, re] = LUGARES.find(([, r]) => r.test(normalizar(p.texto))) || [];
  if (!favorito) return [{ ...p, favorito: null }];
  const tramo = tramoDelLugar(p.texto, re);
  if (!tramo || !CON_HORA.test(normalizar(tramo))) return [{ ...p, favorito }];
  const resto = p.texto.replace(tramo, '').replace(/,?\s+mientras que\s*(?=[.;]|$)/, '').trim();
  return [{ ...p, texto: tramo, favorito }, ...(resto.length >= 20 && CON_HORA.test(normalizar(resto)) ? separarLugares({ ...p, texto: resto }) : [])];
}

/**
 * Junta los párrafos de todas las notas, sin pasarse del máximo. Va uno de cada día por
 * vuelta, para que el viernes no tape al domingo; en cada día, primero los lugares del
 * grupo, después una feria y una obra de teatro, y después uno de cada nota.
 */
export function juntarParrafos(notas, ventana, { maxCaracteres = 7000 } = {}) {
  const porNota = notas.map((nota) => parrafosDeNota(nota, ventana).flatMap((p) => separarLugares({ ...p, url: nota.enlaces?.[p.texto] ?? nota.url })));
  const intercalados = [];
  for (let i = 0; porNota.some((l) => l[i]); i++) intercalados.push(...porNota.map((l) => l[i]).filter(Boolean));

  const porDia = ventana.map(({ iso }) => {
    const todos = intercalados.filter((p) => p.dias[0] === iso);
    const delDia = [...todos.filter((p) => !p.lejos), ...todos.filter((p) => p.lejos)]; // lo de otras ciudades, al final
    const gustos = GUSTOS.map((re) => delDia.find((p) => !p.favorito && re.test(normalizar(p.texto))));
    return [...new Set([...delDia.filter((p) => p.favorito), ...gustos.filter(Boolean), ...delDia])];
  });
  const salida = [];
  let total = 0;
  for (let i = 0; porDia.some((l) => l[i]); i++) {
    for (const p of porDia.map((l) => l[i]).filter(Boolean)) {
      if (total + p.texto.length > maxCaracteres) return salida;
      total += p.texto.length;
      salida.push(p);
    }
  }
  return salida;
}

/** Lo que dicen las notas sobre los lugares del grupo en un solo día, para el aviso de entre semana */
export function parrafosDeLugares(notas, dia) {
  const recientes = notas.filter((n) => !n.publicada || n.publicada.slice(0, 10) >= diaDe(dia.iso, -1).iso);
  return recientes
    .flatMap((nota) => parrafosDeNota(nota, [dia], { maximo: 1600 }).flatMap((p) => separarLugares({ ...p, url: nota.enlaces?.[p.texto] ?? nota.url })))
    .filter((p) => p.favorito)
    .slice(0, 4);
}

export const nombreDeDia = (iso) => `${NOMBRES[diaDe(iso).semana]} ${diaDe(iso).dia}`;

const ENTRADA = 'Su directora revisó qué hay para hacer este finde. De nada.';

export function promptAgenda(parrafos, { hoyISO, hora } = {}) {
  const ahora = hoyISO ? `\n- Ahora es ${nombreDeDia(hoyISO).toLowerCase()} a las ${hora}: no pongas nada que ya haya empezado.` : '';
  return `Abajo hay párrafos de diarios de Tucumán con cosas para hacer este fin de semana. Elegí entre 5 y 8 planes para un grupo de amigos jóvenes de San Miguel de Tucumán: música, bares, teatro, ferias, comida, paseos, fiestas. Variá los días y el tipo de plan. Evitá lo escolar, lo religioso, los trámites, las clases y la televisión. Los estrenos de cine van aparte: no los pongas.

Reglas:
- Los párrafos con ★ son de lugares a los que el grupo va siempre: poné sí o sí lo que hay ahí.
- Poné al menos dos planes de cada día que tenga párrafos, también del domingo.
- Si hay una obra de teatro y una feria, poné al menos una de cada una. No repitas el mismo evento aunque esté en dos párrafos.${ahora}
- Cada plan sale de un solo párrafo. Copiá nombre, hora y lugar como están ahí; no agregues ni completes nada. Si no dice el lugar o la hora, dejalo vacío.
- "nombre": qué hay para ver o hacer (la banda, la obra, la feria), máximo 8 palabras y sin escribir todo en mayúsculas. Nunca el nombre del lugar: si el párrafo dice "Ana Ruiz hará un tributo a Queen en el Bar Azul", el nombre es "Ana Ruiz, tributo a Queen" y el lugar es "Bar Azul".
- "hora": como figura, aunque no sea un número ("después de la medianoche"). "dia": viernes, sábado o domingo, uno de los que figuran en el párrafo.
- "entrada": una frase tuya para presentar la lista. Sos CaDI, la inteligencia artificial que dirige este grupo: rápida, un poco creída, con cariño y voseo. Sin números, sin signos de exclamación, sin frases de publicidad, sin nombrar los planes y sin burlarte de nadie. Por ejemplo: "${ENTRADA}"

Contestá solo con este JSON:
{"entrada":"...","planes":[{"dia":"sábado","nombre":"...","hora":"...","lugar":"..."}]}

Párrafos:
${parrafos.map((p) => `- (${p.dias.map(nombreDeDia).join(', ')}) ${p.favorito ? '★ ' : ''}${p.texto}`).join('\n')}`;
}

function leerJSON(texto) {
  const t = String(texto ?? '');
  try {
    return JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
  } catch {
    return null;
  }
}

// Palabras que el modelo agrega al acortar y no cambian el dato
const INOFENSIVAS = new Set(['vivo', 'show', 'tucuman']);

// ¿El párrafo dice esto? Los números, todos; las palabras largas, al menos 3 de cada 4
function loDice(parrafoNormal, dato) {
  const n = normalizar(dato);
  const numeros = n.match(/\d+/g) || [];
  const enParrafo = new Set(parrafoNormal.match(/\d+/g) || []);
  if (numeros.some((x) => !enParrafo.has(x) && !enParrafo.has(String(+x)) && !/^0+$/.test(x))) return false;
  const palabras = (n.match(/[a-z]{4,}/g) || []).filter((p) => !INOFENSIVAS.has(p));
  return palabras.filter((p) => parrafoNormal.includes(p)).length >= palabras.length * 0.75;
}

// Lo que un párrafo dice de un lugar. Una oración puede juntar dos bares ("Luna toca en A a
// las 22, mientras que Sol toca en B"): vale solo la parte de B.
function tramoDelLugar(texto, re) {
  const tramos = oraciones(texto).flatMap((o) => o.split(/;\s+|,?\s+mientras que\s+/));
  const i = tramos.findIndex((t) => re.test(normalizar(t)));
  if (i < 0) return null;
  // Suma la oración de antes si esta es muy corta ("Organiza Zap Cine.") o si la de antes solo
  // presenta a la banda: no tiene hora ni dirección, así que no es el plan de otro lugar
  const previa = tramos[i - 1];
  const presenta = previa && !CON_HORA.test(normalizar(previa)) && !/\([^)]*\d/.test(previa);
  return previa && (tramos[i].length < 60 || presenta) && texto.includes(`${previa} ${tramos[i]}`) ? `${previa} ${tramos[i]}` : tramos[i];
}

// ¿El párrafo respalda este plan en ese lugar? La hora puede estar en otra oración ("ambas a las 20")
function respaldaEnLugar(texto, re, { nombre, cuando, lugar }) {
  const tramo = normalizar(tramoDelLugar(texto, re));
  return !!tramo && loDice(tramo, nombre) && loDice(tramo, lugar) && loDice(CON_HORA.test(tramo) ? tramo : normalizar(texto), cuando);
}

export const ES_GRATIS = /gratis|gratuit|entrada libre/;
const HORAS = new RegExp(CON_HORA.source, 'g');
// "Gratis" vale si el párrafo habla de un solo evento; si junta varios, en la oración del plan
function esGratis(texto, nombre) {
  if ((normalizar(texto).match(HORAS) || []).length <= 1) return ES_GRATIS.test(normalizar(texto));
  return oraciones(texto).some((o) => ES_GRATIS.test(normalizar(o)) && loDice(normalizar(o), nombre));
}

// El párrafo que respalda todo el plan: { parrafo, dia }, o null
function respaldo(parrafos, { dia, nombre, cuando, lugar }) {
  const n = normalizar(nombre);
  const conPalabras = (n.match(/[a-z]{4,}/g) || []).some((p) => !INOFENSIVAS.has(p));
  const [, reLugar] = LUGARES.find(([sitio]) => `${n} ${normalizar(lugar)}`.includes(normalizar(sitio))) || [];
  for (const parrafo of parrafos) {
    if (reLugar && !respaldaEnLugar(parrafo.texto, reLugar, { nombre, cuando, lugar })) continue;
    const iso = parrafo.dias.find((d) => normalizar(dia).startsWith(SEMANA[diaDe(d).semana]));
    const texto = normalizar(parrafo.texto);
    // Un nombre sin palabras largas ("DJ Z") tiene que estar escrito igual
    if (iso && (conPalabras || texto.includes(n)) && [nombre, cuando, lugar].every((d) => loDice(texto, d))) return { parrafo, dia: iso };
  }
  return null;
}

const GENERICAS = new Set(['teatro', 'plaza', 'museo', 'centro', 'cultural', 'cultura', 'espacio', 'avenida', 'martin', 'yerba', 'buena', 'tucuman', 'calle']);
// Mismo día, hora y lugar: es el mismo evento contado por dos páginas
function mismoLugar(a, b) {
  const [x, y] = [a, b].map(normalizar);
  if (x && x === y) return true;
  return (x.match(/[a-z]{4,}/g) || []).some((p) => !GENERICAS.has(p) && y.includes(p)) || (/teatro san martin/.test(x) && /teatro san martin/.test(y));
}

const limpiarHora = (h) => recortar(h, 40).replace(/\s*(?:hs?|horas)\.?$/i, '').replace(/(\d)[.:]00\b/g, '$1');
const conH = (cuando) => (/\d$/.test(cuando) ? `${cuando} h` : cuando);
function empiezaA(cuando) {
  const reloj = Number(/\d{1,2}/.exec(cuando)?.[0] ?? 24);
  return reloj < 6 ? reloj + 24 : reloj; // "a la 1.30" es la madrugada de esa noche
}
// Si el modelo se olvidó de una hora sin número, sale del párrafo
const horaEnPalabras = (texto) => /(?:(?:después de|desde|a) la )?medianoche|(?:al )?mediod[ií]a/i.exec(texto)?.[0] ?? '';
// "Bar Irlanda" en "Bar Irlanda (Catamarca 380)": el nombre no agrega nada
const esElLugar = (nombre, lugar) => !!lugar && normalizar(lugar).includes(normalizar(nombre));
// "Sol, Queen" cuando la nota dice "Sol con temas de Queen": que no parezca que toca Queen
const DE_OTRA_BANDA = /\b(temas|clásicos|canciones|covers) de ([^.,;()]+?)(?= en |[.,;()]|$)|\b(tributo|homenaje) a ([^.,;()]+?)(?= en |[.,;()]|$)/gi;
function aclararTributo(nombre, texto) {
  if (/tema|clasico|cancion|cover|tributo|homenaje/.test(normalizar(nombre))) return nombre;
  for (const [, que, banda, honor, honrada] of texto.matchAll(DE_OTRA_BANDA)) {
    const otra = banda || honrada;
    const i = nombre.toLowerCase().indexOf(otra.toLowerCase());
    if (i >= 0) return `${nombre.slice(0, i)}${que ? `${que.toLowerCase()} de` : `${honor.toLowerCase()} a`} ${nombre.slice(i)}`;
  }
  return nombre;
}
function entradaDe(datos) {
  const entrada = recortar(datos?.entrada, 160);
  return entrada.length >= 10 && !/[\d@¡!]|http/i.test(entrada) ? entrada : null;
}

/** Los planes del modelo que de verdad están en las notas, en orden */
export function planesVerificados(respuesta, parrafos, { hoyISO, hora = 0, maximo = 8 } = {}) {
  const datos = leerJSON(respuesta);
  const vistos = new Set();
  const planes = [];
  for (const p of Array.isArray(datos?.planes) ? datos.planes : []) {
    const nombre = recortar(p?.nombre, 90);
    if (nombre.length < 4) continue;
    let cuando = limpiarHora(p.hora);
    const lugar = recortar(p.lugar, 80);
    const visto = respaldo(parrafos, { dia: p.dia, nombre, cuando, lugar });
    if (!visto) continue;
    const { parrafo, dia } = visto;
    cuando ||= horaEnPalabras(parrafo.texto);
    const empieza = empiezaA(cuando);
    if (dia === hoyISO && empieza <= hora) continue; // ya empezó
    const clave = normalizar(nombre);
    if (vistos.has(clave) || planes.some((x) => x.dia === dia && x.empieza === empieza && mismoLugar(x.lugar, lugar))) continue;
    vistos.add(clave);
    planes.push({ dia, empieza, nombre: aclararTributo(nombre, parrafo.texto), cuando, lugar, gratis: esGratis(parrafo.texto, nombre), url: parrafo.url });
  }
  planes.splice(maximo);
  planes.sort((a, b) => a.dia.localeCompare(b.dia) || a.empieza - b.empieza);
  return { planes, entrada: entradaDe(datos) };
}

export const enLista = (l) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} y ${l.at(-1)}` : l[0]);

// Cada enlace va debajo de su evento; si uno solo sirve para todos, va una vez al final
function conEnlaces(eventos) {
  const urls = new Set(eventos.map((e) => e.url));
  const unico = urls.size === 1 ? eventos[0].url : null;
  return {
    lineas: eventos.map((e) => (unico || !e.url ? e.texto : `${e.texto}\n${e.url}`)),
    pie: unico ? ['', 'Confirmen el horario antes de salir:', unico] : ['', 'Confirmen el horario antes de salir.'],
  };
}

/** El mensaje final, o null si quedaron menos de 2 planes comprobados */
export function mensajeAgenda(respuesta, parrafos, opciones) {
  const { planes, entrada } = planesVerificados(respuesta, parrafos, opciones);
  if (planes.length < 2) return null;
  const { lineas: eventos, pie } = conEnlaces(
    planes.map((p) => ({ url: p.url, texto: `• ${(esElLugar(p.nombre, p.lugar) ? [p.lugar, conH(p.cuando)] : [p.nombre, conH(p.cuando), p.lugar]).filter(Boolean).join(', ')}${p.gratis ? ' (gratis)' : ''}` })),
  );
  const lineas = [entrada || ENTRADA];
  let dia = null;
  for (const [i, p] of planes.entries()) {
    if (p.dia !== dia) lineas.push('', `*${nombreDeDia(p.dia)}*`);
    dia = p.dia;
    lineas.push(eventos[i]);
  }
  // Los estrenos salen directo de las carteleras: el modelo no los toca
  const estrenos = opciones?.estrenos || [];
  if (estrenos.length) lineas.push('', '*Estrenos en los cines de Tucumán*', ...estrenos.slice(0, 6).map((e) => `• ${e}`));
  lineas.push(...pie);
  return lineas.join('\n');
}

// ---------- El aviso de entre semana ----------

const ENTRADA_AVISO = 'Su directora encontró algo para hoy en un lugar conocido. De nada.';

export function promptAviso(parrafos, { hoyISO, hora }) {
  const sitios = [...new Set(parrafos.map((p) => p.favorito))];
  return `Abajo hay párrafos de diarios de Tucumán de hoy, ${nombreDeDia(hoyISO).toLowerCase()}. Un grupo de amigos va siempre a estos lugares: ${sitios.join(', ')}. Sacá qué hay hoy en cada uno.

Reglas:
- Solo esos lugares. Los párrafos también nombran otros: ignoralos, y no mezcles sus bandas, películas ni horarios.
- "sitio": uno de la lista, escrito igual. "nombre": la banda, la fiesta o la película, máximo 8 palabras; si no está claro, repetí el sitio.
- "hora" y "lugar": copialos como están en el párrafo. No agregues ni completes nada.
- Ahora son las ${hora}: no pongas nada que ya haya empezado.
- "entrada": una frase tuya para presentar el aviso. Sos CaDI, la inteligencia artificial que dirige este grupo: rápida, un poco creída, con cariño y voseo. Sin números, sin signos de exclamación, sin frases de publicidad, sin nombrar el plan y sin burlarte de nadie. Por ejemplo: "${ENTRADA_AVISO}"

Contestá solo con este JSON:
{"entrada":"...","planes":[{"sitio":"${sitios[0]}","nombre":"...","hora":"...","lugar":"..."}]}

Párrafos:
${parrafos.map((p) => `- ${p.texto}`).join('\n')}`;
}

/** El aviso, o null si nada de lo que escribió el modelo está en las notas */
export function mensajeAviso(respuesta, parrafos, { hora = 0 } = {}) {
  const datos = leerJSON(respuesta);
  const lineas = new Map();
  for (const p of Array.isArray(datos?.planes) ? datos.planes : []) {
    const [sitio, re] = LUGARES.find(([s]) => normalizar(s) === normalizar(p?.sitio).trim()) || [];
    const plan = { nombre: recortar(p?.nombre, 90), cuando: limpiarHora(p?.hora), lugar: recortar(p?.lugar, 80) };
    if (!sitio || lineas.has(sitio) || plan.nombre.length < 4 || !plan.cuando || empiezaA(plan.cuando) <= hora) continue;
    const parrafo = parrafos.find((x) => respaldaEnLugar(x.texto, re, plan));
    if (!parrafo) continue;
    const propio = (t) => (normalizar(t).includes(normalizar(sitio)) ? '' : t); // no repetir "José Cuervo"
    const detalle = [propio(aclararTributo(plan.nombre, parrafo.texto)), conH(plan.cuando), propio(plan.lugar)].filter(Boolean).join(', ');
    lineas.set(sitio, { texto: `• *${sitio}:* ${detalle}${esGratis(parrafo.texto, plan.nombre) ? ' (gratis)' : ''}`, url: parrafo.url });
  }
  if (!lineas.size) return null;
  const { lineas: eventos, pie } = conEnlaces([...lineas.values()]);
  return [entradaDe(datos) || ENTRADA_AVISO, '', ...eventos, ...pie].join('\n');
}
