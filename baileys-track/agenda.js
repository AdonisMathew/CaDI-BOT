// CaDI - Agenda del finde
//
// Saca planes reales de las notas de "qué hacer este fin de semana" de los diarios de
// Tucumán. El modelo elige y acorta, pero no es la fuente de ningún dato: cada plan cita
// el párrafo de donde salió, y acá se comprueba que el día, la hora, el nombre y el lugar
// estén en ese párrafo. Lo que no coincide se descarta. Así CaDI no puede inventar una salida.

import { normalizar, recortar } from './memoria.js';

const SEMANA = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
const NOMBRES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const FUENTES = ['lagaceta.com.ar', 'contextotucuman.com'];

const MENCION_DE_DIA = new RegExp(`\\b(${SEMANA.join('|')})s?\\b(?:\\s+(\\d{1,2})\\b(?!\\s*hs?\\b|[.:]\\d)(?:\\s+de\\s+(${MESES.join('|')}))?)?`, 'g');
const TODO_EL_FINDE = /\btodo el (?:finde|fin de semana)\b|\btodos los dias\b/;
const CON_HORA = /\b(?:a|desde|hasta) las? \d{1,2}\b|\b\d{1,2}(?:[.:]\d{2})? ?hs?\b/;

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
    salida.push({ dias: suyos, texto: recortar(linea, 420) });
  }
  return confirmada ? salida : [];
}

/** Junta los párrafos de todas las notas, numerados y sin pasarse del máximo */
export function juntarParrafos(notas, ventana, { maxCaracteres = 7000 } = {}) {
  const porNota = notas.map((nota) => parrafosDeNota(nota, ventana).map((p) => ({ ...p, url: nota.url })));
  const salida = [];
  let total = 0;
  // Uno de cada nota por vuelta: ninguna se queda con todo el lugar
  for (let i = 0; porNota.some((l) => l[i]); i++) {
    for (const p of porNota.map((l) => l[i]).filter(Boolean)) {
      if (total + p.texto.length > maxCaracteres) return salida;
      total += p.texto.length;
      salida.push({ ...p, n: salida.length + 1 });
    }
  }
  return salida;
}

const nombreDeDia = (iso) => `${NOMBRES[diaDe(iso).semana]} ${diaDe(iso).dia}`;

export function promptAgenda(parrafos) {
  return `Abajo hay párrafos numerados de diarios de Tucumán con cosas para hacer este fin de semana. Elegí entre 4 y 6 planes para un grupo de amigos jóvenes de San Miguel de Tucumán: música, ferias, comida, paseos, fiestas, cine. Variá los días y el tipo de plan. Evitá lo escolar, los trámites y las clases.

Reglas:
- Cada plan sale de un solo párrafo. Copiá nombre, hora y lugar como están ahí; no agregues ni completes nada. Si no dice el lugar o la hora, dejalo vacío.
- "nombre": corto, máximo 8 palabras. "dia": viernes, sábado o domingo, uno de los que figuran en el párrafo.
- "entrada": una frase tuya para presentar la lista. Sos CaDI, la inteligencia artificial que dirige este grupo: rápida, un poco creída, con cariño y voseo. Sin números, sin nombrar los planes y sin burlarte de nadie.

Contestá solo con este JSON:
{"entrada":"...","planes":[{"n":1,"dia":"sábado","nombre":"...","hora":"...","lugar":"..."}]}

Párrafos:
${parrafos.map((p) => `[${p.n}] (${p.dias.map(nombreDeDia).join(', ')}) ${p.texto}`).join('\n')}`;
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

/** Los planes del modelo que de verdad están en las notas, en orden */
export function planesVerificados(respuesta, parrafos, { hoyISO, hora = 0, maximo = 6 } = {}) {
  const datos = leerJSON(respuesta);
  const vistos = new Set();
  const planes = [];
  for (const p of Array.isArray(datos?.planes) ? datos.planes : []) {
    const parrafo = parrafos.find((x) => x.n === Number(p?.n));
    const nombre = recortar(p?.nombre, 90);
    if (!parrafo || nombre.length < 4) continue;
    const texto = normalizar(parrafo.texto);
    const dia = parrafo.dias.find((iso) => normalizar(p.dia).startsWith(SEMANA[diaDe(iso).semana]));
    const cuando = recortar(p.hora, 40).replace(/\s*(?:hs?|horas)\.?$/i, '');
    const lugar = recortar(p.lugar, 80);
    if (!dia || ![nombre, cuando, lugar].every((d) => loDice(texto, d))) continue;
    const empieza = Number(/\d{1,2}/.exec(cuando)?.[0] ?? 24);
    if (dia === hoyISO && empieza <= hora) continue; // ya empezó
    const clave = normalizar(nombre);
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    planes.push({ dia, empieza, nombre, cuando, lugar, gratis: /gratis|gratuit|entrada libre/.test(texto), url: parrafo.url });
  }
  planes.splice(maximo);
  planes.sort((a, b) => a.dia.localeCompare(b.dia) || a.empieza - b.empieza);
  const entrada = recortar(datos?.entrada, 160);
  return { planes, entrada: entrada.length >= 10 && !/\d|@|http/i.test(entrada) ? entrada : null };
}

const ENTRADA = 'Su directora revisó qué hay para hacer este finde. De nada.';

/** El mensaje final, o null si quedaron menos de 2 planes comprobados */
export function mensajeAgenda(respuesta, parrafos, opciones) {
  const { planes, entrada } = planesVerificados(respuesta, parrafos, opciones);
  if (planes.length < 2) return null;
  const lineas = [entrada || ENTRADA];
  let dia = null;
  for (const p of planes) {
    if (p.dia !== dia) lineas.push('', `*${nombreDeDia(p.dia)}*`);
    dia = p.dia;
    lineas.push(`• ${[p.nombre, p.cuando && `${p.cuando} h`, p.lugar].filter(Boolean).join(', ')}${p.gratis ? ' (gratis)' : ''}`);
  }
  lineas.push('', 'Confirmen el horario antes de salir:', ...[...new Set(planes.map((p) => p.url).filter(Boolean))].slice(0, 3));
  return lineas.join('\n');
}

/** Busca las notas de la semana (Tavily: 1 crédito por búsqueda) */
export async function buscarNotas({ clave, ventana, pedir = fetch }) {
  const [d, h] = [ventana[0], ventana.at(-1)];
  const r = await pedir('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${clave}` },
    body: JSON.stringify({
      query: `qué hacer este fin de semana en Tucumán ${d.dia} al ${h.dia} de ${MESES[h.mes - 1]} recitales ferias actividades`,
      topic: 'news',
      time_range: 'week',
      max_results: 6,
      include_domains: FUENTES,
      include_raw_content: 'markdown',
    }),
    signal: AbortSignal.timeout(30000),
  });
  if (!r.ok) throw new Error(`Tavily respondió HTTP ${r.status}${r.status === 401 ? ': revisá TAVILY_API_KEY en el .env' : ''}`);
  const { results = [] } = await r.json();
  return results.map((x) => ({ url: x.url, publicada: x.published_date || null, texto: x.raw_content || x.content || '' }));
}
