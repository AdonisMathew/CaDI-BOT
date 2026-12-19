// CaDI - De dónde sale la agenda del finde
//
// Lee páginas públicas de Tucumán: las notas de salidas de los diarios, los listados de
// eventos (El Tucumano, la boletería del Ente Cultural, Elevenflow) y las carteleras de
// Cinemacenter y Sunstar. Todas permiten leerlas (robots.txt) y ninguna pide clave. Los listados se
// pasan a renglones como "Sábado 19 de diciembre: Nombre, a las 21:00, en Lugar", para que
// agenda.js los compruebe igual que a un párrafo de diario.

import zlib from 'node:zlib';
import { normalizar, recortar } from './memoria.js';
import { diaDe, MESES, NOMBRES, SEMANA } from './agenda.js';

// "todas": en la guía para salir sirven también las notas cortas, que son las que dicen
// qué banda toca hoy en cada bar
export const SECCIONES = [
  { url: 'https://www.lagaceta.com.ar/tags/2399/guia-para-salir', todas: true, maximo: 24 },
  { url: 'https://www.lagaceta.com.ar/tags/294974/agenda-cultural', maximo: 4 },
  { url: 'https://www.lagaceta.com.ar/tags/701/ente-tucuman-turismo', maximo: 4 },
  { url: 'https://www.contextotucuman.com/', maximo: 4 },
];
const DE_SALIDAS = /que-hacer|qu-hacer|que-se-puede|fin-de-semana|fin-semana|finde|agenda|para-salir|programacion|propuestas/;
const DEL_CLIMA = /alerta|calor|tormenta|lluvia|temperatura|pronostic|clima|tiempo/;

/** Los enlaces a notas de salidas que hay en una página, de la más nueva a la más vieja */
export function enlacesDeSalidas(html, pagina, { maximo = 4, todas = false } = {}) {
  const notas = new Map();
  for (const [, href] of String(html).matchAll(/href="([^"#?]*\/nota\/\d+\/[^"#?]*)"/g)) {
    const id = Number(/\/nota\/(\d+)\//.exec(href)[1]);
    const titulo = href.split('/').at(-1);
    const sirve = todas ? /\/(?:espectaculos|guia-para-salir)\//.test(href) : DE_SALIDAS.test(titulo) && !DEL_CLIMA.test(titulo);
    if (sirve) notas.set(id, new URL(href, pagina).href);
  }
  // La Gaceta encuentra la nota por el número: así el enlace entra en un renglón de WhatsApp
  const corto = (url, id) => (/^https:\/\/www\.lagaceta\.com\.ar\//.test(url) ? `https://www.lagaceta.com.ar/nota/${id}/nota.html` : url);
  return [...notas].sort((x, y) => y[0] - x[0]).slice(0, maximo).map(([id, url]) => corto(url, id));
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

// ---------- Listados de eventos ----------

const limpio = (html) => notaDeHtml(html).texto.replace(/\s+/g, ' ').trim();
// Cada evento: { texto, url }, con el enlace a su página si tiene una
const renglon = ({ semana, dia, mes, nombre, hora, lugar, url = null }) => ({ texto: `${semana} ${dia} de ${mes}: ${nombre}, a las ${hora}${lugar ? `, en ${lugar}` : ''}`.replace(/\s+/g, ' '), url });

/** Agenda de El Tucumano: fecha, nombre, hora y lugar de cada evento */
export function eventosElTucumano(html) {
  return String(html)
    .split('class="fecha-mes">')
    .slice(1)
    .map((b) => {
      const dato = (clase) => limpio(new RegExp(`class="[^"]*${clase}[^"]*"[^>]*>([\\s\\S]*?)</`).exec(b)?.[1] ?? '');
      const mes = MESES.find((m) => m.startsWith(normalizar(b.slice(0, 3))));
      return { mes, dia: dato('fecha-numero'), semana: dato('fecha-dia'), nombre: dato('entry-title'), hora: dato('caja-hora'), lugar: dato('caja-lugar'), url: /href="(https:\/\/[^"]*\/evento\/[^"]+)"/.exec(b)?.[1] };
    })
    .filter((e) => e.mes && e.dia && e.nombre && /^\d{1,2}:\d{2}$/.test(e.hora))
    .map(renglon);
}

/** Boletería del Ente Cultural (teatros San Martín y Caviglia): el título y, abajo, la fecha */
export function eventosDeTeatro(html) {
  const enlaces = new Map([...String(html).matchAll(/<a href="([^"]+)" rel="bookmark">([\s\S]*?)<\/a>/g)].map(([, url, t]) => [limpio(t), url]));
  const lineas = notaDeHtml(html).texto.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const FECHA = new RegExp(`^(\\S+) (\\d{1,2}) de (${MESES.join('|')}) de \\d{4} (\\d{1,2}:\\d{2}) (.+)$`, 'i');
  return lineas.flatMap((l, i) => {
    const m = FECHA.exec(l);
    if (!m || !i) return [];
    const nombre = titulo(lineas[i - 1].replace(/\s*[–-]\s*\d{1,2}\/\d{1,2}\/\d{2,4}.*$/, '')); // viene en mayúsculas: "… – 18/12/2026 – 21.00hs – TSM"
    return [renglon({ semana: m[1][0].toUpperCase() + m[1].slice(1), dia: m[2], mes: m[3], nombre, hora: m[4], lugar: m[5].replace(/ - TUCUMAN$/i, '').replace(' - ', ', '), url: enlaces.get(lineas[i - 1]) })];
  });
}

/** Recitales de Elevenflow, de los datos estructurados (JSON-LD) de la página */
export function eventosElevenflow(html) {
  const eventos = [];
  for (const [, json] of String(html).matchAll(/<script[^>]*ld\+json[^>]*>([\s\S]*?)<\/script>/g)) {
    let datos;
    try {
      datos = JSON.parse(json);
    } catch {
      continue;
    }
    const sueltos = (datos['@graph'] || [datos]).flatMap((x) => (x.itemListElement ? x.itemListElement.map((i) => i.item || i) : [x]));
    for (const e of sueltos) {
      const [, iso, hora] = /^(\d{4}-\d\d-\d\d)T(\d\d:\d\d)/.exec(e?.startDate) || [];
      if (!iso || !/Event/.test(e['@type']) || !e.name) continue; // sin hora no sirve
      const d = diaDe(iso);
      eventos.push(renglon({ semana: NOMBRES[d.semana], dia: d.dia, mes: MESES[d.mes - 1], nombre: e.name, hora, lugar: e.location?.name, url: e.url }));
    }
  }
  return eventos;
}

export const LISTADOS = [
  { url: 'https://agenda.eltucumano.com/finde', eventos: eventosElTucumano },
  { url: 'https://culturadetucuman.entradanet.com/tc-events/', eventos: eventosDeTeatro },
  { url: 'https://elevenflow.app/recitales-en-tucuman-este-fin-de-semana', eventos: eventosElevenflow },
];

// Para el aviso de entre semana alcanza con lo de hoy
export const PARA_HOY = {
  secciones: [{ ...SECCIONES[0], maximo: 12 }],
  listados: [
    { url: 'https://agenda.eltucumano.com/hoy', eventos: eventosElTucumano },
    { url: 'https://elevenflow.app/recitales-en-tucuman', eventos: eventosElevenflow },
  ],
};

// Para cuando preguntan en el chat: cualquier día de los próximos
export const PARA_PREGUNTAS = {
  secciones: [{ ...SECCIONES[0], maximo: 14 }, ...SECCIONES.slice(1)],
  listados: [{ url: 'https://agenda.eltucumano.com/', eventos: eventosElTucumano }, LISTADOS[1], PARA_HOY.listados[1]],
};

// ---------- Leer todo ----------

const abrir = async (pedir, url) => {
  const r = await pedir(url, { signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r;
};
const logrados = (r) => r.filter((x) => x.status === 'fulfilled').map((x) => x.value);

/** Las notas de salidas y los listados, como [{ url, texto, publicada }]. Si una página no anda, sigue con las demás. */
export async function buscarNotas({ pedir = fetch, secciones = SECCIONES, listados = LISTADOS } = {}) {
  const leer = async (url) => (await abrir(pedir, url)).text();
  const deListados = Promise.allSettled(
    listados.map(async ({ url, eventos }) => {
      const lista = eventos(await leer(url));
      return { url, publicada: null, texto: lista.map((e) => e.texto).join('\n'), enlaces: Object.fromEntries(lista.filter((e) => e.url).map((e) => [e.texto, e.url])) };
    }),
  );
  const paginas = await Promise.allSettled(secciones.map((s) => leer(s.url)));
  const urls = new Set(paginas.flatMap((p, i) => (p.status === 'fulfilled' ? enlacesDeSalidas(p.value, secciones[i].url, secciones[i]) : [])));
  const notas = await Promise.allSettled([...urls].map(async (url) => ({ url, ...notaDeHtml(await leer(url)) })));
  const todo = [...logrados(await deListados).filter((l) => l.texto), ...logrados(notas)];
  if (!todo.length) throw new Error('no se pudo leer ninguna página de salidas');
  return todo;
}

// ---------- Cine ----------

export const CINE = {
  cinemacenter: 'https://www.cinemacenter.com.ar/pdf/horariospdf.php?cityId=13', // Tucumán
  sunstar: 'https://boleteria.cinesunstar.com/GetShowsByCinema.php?CinemaId=8002', // Portal Tucumán
  notas: 'https://www.lagaceta.com.ar/tags/2334/tv-cine-series',
};

const MENORES = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'en', 'y', 'a', 'al', 'un', 'una', 'con', 'por']);
// "DUNA: PARTE TRES" → "Duna: Parte Tres"
const titulo = (t) =>
  t
    .toLowerCase()
    .split(/\s+/)
    .map((p, i, l) => (i && MENORES.has(p) && !l[i - 1].endsWith(':') ? p : p.replace(/[a-zñáéíóúü]/, (c) => c.toUpperCase())))
    .join(' ');
const plano = (t) => ` ${normalizar(t).replace(/[^a-z0-9]+/g, ' ').trim()} `;

/** Las películas del PDF de horarios: { desde, hasta, peliculas } o null si no se entiende */
export function peliculasDelPDF(buffer) {
  const crudo = buffer.toString('latin1');
  const textos = [];
  for (const m of crudo.matchAll(/stream\r?\n/g)) {
    const inicio = m.index + m[0].length;
    try {
      const pagina = zlib.inflateSync(buffer.subarray(inicio, crudo.indexOf('endstream', inicio))).toString('latin1');
      for (const [, t] of pagina.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)) textos.push(t.replace(/\\(.)/g, '$1').trim());
    } catch {
      // una imagen o una tipografía: no tiene texto
    }
  }
  const fechas = textos.map((t) => /DESDE (\d\d)\/(\d\d)\/(\d{4}) AL (\d\d)\/(\d\d)\/(\d{4})/.exec(t)).find(Boolean);
  const peliculas = [...new Set(textos.map((t) => /^(.{2,90}?) - [234]D\b/.exec(t)?.[1]).filter(Boolean).map(titulo))];
  if (!fechas || !peliculas.length) return null;
  return { desde: `${fechas[3]}-${fechas[2]}-${fechas[1]}`, hasta: `${fechas[6]}-${fechas[5]}-${fechas[4]}`, peliculas };
}

/** Las películas con funciones en la boletería de Sunstar: "3D Avengers: doomsday Castellano" */
export function peliculasDeSunstar(html) {
  const titulos = [...String(html).matchAll(/<h4>([\s\S]*?)<\/h4>/g)].map(([, t]) => limpio(t));
  const FORMATO = /\b[234]D\b|\b(?:castellano|subtitulad[ao])\b/gi;
  return [...new Set(titulos.filter((t) => /\b[234]D\b/i.test(t)).map((t) => titulo(t.replace(FORMATO, ' ').replace(/\s+/g, ' ').trim())))];
}

const NUMEROS = { uno: '1', dos: '2', tres: '3', cuatro: '4', cinco: '5', seis: '6' };
const claveDe = (t) => plano(t).replace(/[a-z]+/g, (p) => NUMEROS[p] ?? p); // "Parte Tres" = "parte 3"

// ¿Una nota de esta semana habla del estreno de esta película? El título y "estreno" o
// "llega", en el mismo párrafo. Los diarios acortan "Duna: Parte Tres" a "Duna".
const seEstreno = (pelicula, notas) => {
  const corto = pelicula.split(':')[0];
  const buscado = plano(corto.length >= 4 ? corto : pelicula);
  return notas.some((n) => n.texto.split('\n').some((l) => /estren|\blleg(?:a|o|an|aron)\b/.test(normalizar(l)) && plano(l).includes(buscado)));
};

/**
 * Los cines de Tucumán esta semana: { estrenos: ["Duna: Parte Tres"], enCartel: [...] }. Las películas
 * salen de las carteleras de Cinemacenter y Sunstar; que sean estreno, de las notas de La
 * Gaceta, que cubren también Atlas y Solar (no tienen una cartelera que se pueda leer).
 */
export async function buscarCine({ hoyISO, pedir = fetch } = {}) {
  const bytes = async (url) => Buffer.from(await (await abrir(pedir, url)).arrayBuffer());
  const texto = async (url) => (await bytes(url)).toString('utf8');
  const jueves = diaDe(hoyISO, -((diaDe(hoyISO).semana + 3) % 7)).iso; // la semana del cine empieza el jueves
  const deLaGaceta = async () => {
    const urls = enlacesDeSalidas(await texto(CINE.notas), CINE.notas, { todas: true, maximo: 12 });
    const notas = logrados(await Promise.allSettled(urls.map(async (u) => notaDeHtml(await texto(u)))));
    return notas.filter((n) => n.publicada && n.publicada.slice(0, 10) >= diaDe(jueves, -3).iso);
  };
  const deCinemacenter = async () => {
    const cartel = peliculasDelPDF(await bytes(CINE.cinemacenter));
    return cartel && cartel.hasta >= hoyISO && cartel.desde <= diaDe(hoyISO, 2).iso ? cartel.peliculas : [];
  };
  const [notas, ...carteleras] = await Promise.allSettled([deLaGaceta(), deCinemacenter(), texto(CINE.sunstar).then(peliculasDeSunstar)]);
  const porTitulo = new Map();
  for (const p of logrados(carteleras).flat()) {
    // La misma película, escrita distinto en cada cine: queda la que tiene los dos puntos
    const anterior = porTitulo.get(claveDe(p));
    if (!anterior || (!anterior.includes(':') && p.includes(':'))) porTitulo.set(claveDe(p), p);
  }
  const todas = [...porTitulo.values()];
  const estrenos = notas.status === 'fulfilled' ? todas.filter((p) => seEstreno(p, notas.value)) : [];
  return { estrenos, enCartel: todas.filter((p) => !estrenos.includes(p)) };
}

export const buscarEstrenos = async (opciones) => (await buscarCine(opciones)).estrenos;
