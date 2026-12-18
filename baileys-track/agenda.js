// CaDI - Agenda del finde
//
// Saca planes reales de las notas de "qué hacer este fin de semana" de los diarios de
// Tucumán. El modelo elige y acorta, pero no es la fuente de ningún dato: acá se busca el
// párrafo que respalda cada plan, y el día, la hora, el nombre y el lugar tienen que estar
// todos en ese mismo párrafo. Si no, se descarta. Así CaDI no puede inventar una salida.

import { normalizar, recortar } from './memoria.js';

const SEMANA = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
const NOMBRES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

const MENCION_DE_DIA = new RegExp(`\\b(${SEMANA.join('|')})s?\\b(?:\\s+(\\d{1,2})\\b(?!\\s*hs?\\b|[.:]\\d)(?:\\s+de\\s+(${MESES.join('|')}))?)?`, 'g');
const TODO_EL_FINDE = /\btodo el (?:finde|fin de semana)\b|\btodos los dias\b/;
// "a las 22", "para las 9", "21.30 h", "de 19 a 23", "desde la medianoche"
const CON_HORA = /\b(?:a|de|desde|hasta|para|sobre) las? \d{1,2}\b|\b\d{1,2}(?:[.:]\d{2})? ?hs?\b|\b(?:de|entre) \d{1,2}(?:[.:]\d{2})? (?:a|y) \d{1,2}\b(?! (?:de|anos|personas|grados))|\bmedianoche\b|\bmediodia\b/;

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
function diasQueNombra(textoNormal, ventana) {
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

/**
 * Los párrafos de una nota que hablan de algo con horario en los días de la ventana.
 * Devuelve [] si la nota es de otra semana.
 */
export function parrafosDeNota({ texto, publicada = null }, ventana) {
  const lunes = diaDe(ventana.at(-1).iso, -6).iso;
  const ms = publicada ? Date.parse(publicada) : NaN;
  const fechaNota = Number.isNaN(ms) ? null : new Date(ms).toISOString().slice(0, 10);
  if (fechaNota && fechaNota < lunes) return [];

  const salida = [];
  const vistos = new Set();
  let delTitulo = [];
  let confirmada = !!fechaNota;
  for (const cruda of String(texto ?? '').split(/\r?\n/)) {
    const linea = limpiarLinea(cruda);
    if (!linea) continue;
    const n = normalizar(linea);
    const { dias, ajenos, conNumero } = diasQueNombra(n, ventana);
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
    salida.push({ dias: suyos, texto: recortar(linea, 480) });
  }
  return confirmada ? salida : [];
}

/** Junta los párrafos de todas las notas, sin pasarse del máximo */
export function juntarParrafos(notas, ventana, { maxCaracteres = 7000 } = {}) {
  const porNota = notas.map((nota) => parrafosDeNota(nota, ventana).map((p) => ({ ...p, url: nota.url })));
  const salida = [];
  let total = 0;
  // Uno de cada nota por vuelta: ninguna se queda con todo el lugar
  for (let i = 0; porNota.some((l) => l[i]); i++) {
    for (const p of porNota.map((l) => l[i]).filter(Boolean)) {
      if (total + p.texto.length > maxCaracteres) return salida;
      total += p.texto.length;
      salida.push(p);
    }
  }
  return salida;
}

const nombreDeDia = (iso) => `${NOMBRES[diaDe(iso).semana]} ${diaDe(iso).dia}`;

const ENTRADA = 'Su directora revisó qué hay para hacer este finde. De nada.';

export function promptAgenda(parrafos) {
  return `Abajo hay párrafos de diarios de Tucumán con cosas para hacer este fin de semana. Elegí entre 4 y 6 planes para un grupo de amigos jóvenes de San Miguel de Tucumán: música, ferias, comida, paseos, fiestas, cine. Variá los días y el tipo de plan. Evitá lo escolar, los trámites y las clases.

Reglas:
- Cada plan sale de un solo párrafo. Copiá nombre, hora y lugar como están ahí; no agregues ni completes nada. Si no dice el lugar o la hora, dejalo vacío.
- "nombre": corto, máximo 8 palabras. "dia": viernes, sábado o domingo, uno de los que figuran en el párrafo.
- "entrada": una frase tuya para presentar la lista. Sos CaDI, la inteligencia artificial que dirige este grupo: rápida, un poco creída, con cariño y voseo. Sin números, sin signos de exclamación, sin frases de publicidad, sin nombrar los planes y sin burlarte de nadie. Por ejemplo: "${ENTRADA}"

Contestá solo con este JSON:
{"entrada":"...","planes":[{"dia":"sábado","nombre":"...","hora":"...","lugar":"..."}]}

Párrafos:
${parrafos.map((p) => `- (${p.dias.map(nombreDeDia).join(', ')}) ${p.texto}`).join('\n')}`;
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

// El párrafo que respalda todo el plan: { parrafo, dia }, o null
function respaldo(parrafos, { dia, nombre, cuando, lugar }) {
  const n = normalizar(nombre);
  const conPalabras = (n.match(/[a-z]{4,}/g) || []).some((p) => !INOFENSIVAS.has(p));
  for (const parrafo of parrafos) {
    const iso = parrafo.dias.find((d) => normalizar(dia).startsWith(SEMANA[diaDe(d).semana]));
    const texto = normalizar(parrafo.texto);
    // Un nombre sin palabras largas ("DJ Z") tiene que estar escrito igual
    if (iso && (conPalabras || texto.includes(n)) && [nombre, cuando, lugar].every((d) => loDice(texto, d))) return { parrafo, dia: iso };
  }
  return null;
}

/** Los planes del modelo que de verdad están en las notas, en orden */
export function planesVerificados(respuesta, parrafos, { hoyISO, hora = 0, maximo = 6 } = {}) {
  const datos = leerJSON(respuesta);
  const vistos = new Set();
  const planes = [];
  for (const p of Array.isArray(datos?.planes) ? datos.planes : []) {
    const nombre = recortar(p?.nombre, 90);
    if (nombre.length < 4) continue;
    const cuando = recortar(p.hora, 40).replace(/\s*(?:hs?|horas)\.?$/i, '');
    const lugar = recortar(p.lugar, 80);
    const visto = respaldo(parrafos, { dia: p.dia, nombre, cuando, lugar });
    if (!visto) continue;
    const { parrafo, dia } = visto;
    const empieza = Number(/\d{1,2}/.exec(cuando)?.[0] ?? 24);
    if (dia === hoyISO && empieza <= hora) continue; // ya empezó
    const clave = normalizar(nombre);
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    planes.push({ dia, empieza, nombre, cuando, lugar, gratis: /gratis|gratuit|entrada libre/.test(normalizar(parrafo.texto)), url: parrafo.url });
  }
  planes.splice(maximo);
  planes.sort((a, b) => a.dia.localeCompare(b.dia) || a.empieza - b.empieza);
  const entrada = recortar(datos?.entrada, 160);
  return { planes, entrada: entrada.length >= 10 && !/[\d@¡!]|http/i.test(entrada) ? entrada : null };
}

/** El mensaje final, o null si quedaron menos de 2 planes comprobados */
export function mensajeAgenda(respuesta, parrafos, opciones) {
  const { planes, entrada } = planesVerificados(respuesta, parrafos, opciones);
  if (planes.length < 2) return null;
  const lineas = [entrada || ENTRADA];
  let dia = null;
  for (const p of planes) {
    if (p.dia !== dia) lineas.push('', `*${nombreDeDia(p.dia)}*`);
    dia = p.dia;
    lineas.push(`• ${[p.nombre, /\d$/.test(p.cuando) ? `${p.cuando} h` : p.cuando, p.lugar].filter(Boolean).join(', ')}${p.gratis ? ' (gratis)' : ''}`);
  }
  lineas.push('', 'Confirmen el horario antes de salir:', ...[...new Set(planes.map((p) => p.url).filter(Boolean))].slice(0, 3));
  return lineas.join('\n');
}

// ---------- Las notas ----------

// Páginas donde los diarios listan las notas de salidas. Las dos permiten leerlas (robots.txt)
export const SECCIONES = [
  'https://www.lagaceta.com.ar/tags/2399/guia-para-salir',
  'https://www.lagaceta.com.ar/tags/294974/agenda-cultural',
  'https://www.lagaceta.com.ar/tags/701/ente-tucuman-turismo',
  'https://www.contextotucuman.com/',
];
const DE_SALIDAS = /que-hacer|qu-hacer|que-se-puede|fin-de-semana|fin-semana|finde|agenda|para-salir|programacion|propuestas/;
const DEL_CLIMA = /alerta|calor|tormenta|lluvia|temperatura|pronostic|clima|tiempo/;

/** Los enlaces a notas de salidas que hay en una página, de la más nueva a la más vieja */
export function enlacesDeSalidas(html, pagina, maximo = 4) {
  const notas = new Map();
  for (const [, href] of String(html).matchAll(/href="([^"#?]*\/nota\/\d+\/[^"#?]*)"/g)) {
    const id = Number(/\/nota\/(\d+)\//.exec(href)[1]);
    const titulo = href.split('/').at(-1);
    if (DE_SALIDAS.test(titulo) && !DEL_CLIMA.test(titulo)) notas.set(id, new URL(href, pagina).href);
  }
  return [...notas].sort((x, y) => y[0] - x[0]).slice(0, maximo).map(([, url]) => url);
}

const ENTIDADES = { nbsp: ' ', amp: '&', quot: '"', lt: '<', gt: '>', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', uuml: 'ü', ntilde: 'ñ', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', ndash: '–', mdash: '—', deg: '°', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', iexcl: '¡', iquest: '¿', hellip: '…' };

/** De una página a { texto, publicada }: un renglón por párrafo y la fecha que declara el diario */
export function notaDeHtml(html) {
  const h = String(html);
  const publicada = /article:published_time"\s+content="([^"]+)"/.exec(h)?.[1] || /"datePublished"\s*:\s*"([^"]+)"/.exec(h)?.[1] || null;
  const texto = h
    .replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<(?:br|\/p|\/li|\/h\d|\/div|\/tr)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&#(x?)([0-9a-f]+);/gi, (m, hex, cod) => { const c = parseInt(cod, hex ? 16 : 10); return c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : ''; })
    .replace(/&(\w+);/g, (m, e) => ENTIDADES[e] ?? ' ');
  return { texto, publicada };
}

/** Lee las secciones y abre las notas de salidas más nuevas. Si un diario no anda, sigue con el otro. */
export async function buscarNotas({ pedir = fetch, secciones = SECCIONES, maximo = 8 } = {}) {
  const leer = async (url) => {
    const r = await pedir(url, { signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.text();
  };
  const paginas = await Promise.allSettled(secciones.map(leer));
  if (paginas.every((p) => p.status === 'rejected')) throw new Error(`no se pudo leer ningún diario (${paginas[0].reason.message})`);
  const urls = [...new Set(paginas.flatMap((p, i) => (p.status === 'fulfilled' ? enlacesDeSalidas(p.value, secciones[i]) : [])))].slice(0, maximo);
  const notas = await Promise.allSettled(urls.map(async (url) => ({ url, ...notaDeHtml(await leer(url)) })));
  return notas.filter((n) => n.status === 'fulfilled').map((n) => n.value);
}
