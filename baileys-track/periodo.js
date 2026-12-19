// CaDI - Resúmenes de un período
//
// "CaDI resumen de las últimas 4 horas" resumía solo los últimos minutos. Dos causas:
//   1. El modelo casi nunca llamaba a Buscar en el historial (0 veces en 85 respuestas, del
//      3 al 12 de diciembre de 2026): contestaba con los 15 mensajes del contexto.
//   2. Cuando la herramienta se usaba sin palabras clave, traía los últimos 150 mensajes del
//      rango recortados desde el final: de 4 horas quedaban los últimos minutos.
// Ahora el bridge reconoce el pedido y su período (detectarPedidoDeResumen) y manda en el
// contexto lo que se habló en todo ese lapso, comprimido para que entre en un pedido a Groq
// sin dejar afuera ningún tramo (comprimirPeriodo). Buscar en el historial usa lo mismo.
//
// Este módulo no importa nada: la hora local llega como un "reloj" (ver relojLocal en
// memoria.js), así memoria.js lo puede usar sin importaciones circulares.

const MINUTO = 60;
const HORA = 3600;
const DIA = 24 * HORA;
export const HORAS_POR_DEFECTO = 3; // "CaDI resumen", sin decir de cuándo
export const MAXIMO_DIAS = 7; // más atrás, lo que entra en un pedido son solo titulares
const MAXIMO_MENSAJES = 1000;

const sinTildes = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// ---------------------------------------------------------------------
// 1. ¿De qué período hablan?
// ---------------------------------------------------------------------

const NUMEROS = {
  un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9,
  diez: 10, once: 11, doce: 12, quince: 15, veinte: 20, treinta: 30, cuarenta: 40, cincuenta: 50,
  sesenta: 60, cien: 100, doscientos: 200, trescientos: 300, quinientos: 500, media: 0.5,
};
const NUM = `(\\d{1,4}|${Object.keys(NUMEROS).join('|')})`;
const UNIDAD = '(minutos?|mins?|horas?|hs|h|dias?|semanas?|mensajes?|msjs?|mjs|chats?)';
// "las últimas 4 horas", "la última hora", "los últimos 30 mensajes", "los ult 100 msj"
const ULTIMOS = new RegExp(`\\b(?:ultim[oa]s?|utlim[oa]s?|ult\\.?)\\s?(?:${NUM}\\s?)?${UNIDAD}(?![a-z])`);
// "de 3 horas", "hace 2 horas", "estas 2 horas"
const CANTIDAD = new RegExp(`\\b(?:de|hace|estas|estos) (?:las |los )?${NUM}\\s?(minutos?|mins?|horas?|hs|h|dias?|semanas?)(?![a-z])`);
// "resuman 700 msj", "+300 mensajes, exijo el resumen" ("un mensaje" no cuenta)
const NUM_MENSAJES = `(\\d{1,4}|${Object.keys(NUMEROS).filter((n) => !['un', 'una', 'uno', 'media'].includes(n)).join('|')})`;
const MENSAJES_N = new RegExp(`\\b${NUM_MENSAJES}\\s?(?:mensajes?|msjs?|mjs|msjes?)(?![a-z])`);
const DESDE_LAS = /\bdesde (?:las? )?(\d{1,2})(?:[:.](\d{2}))?(?:\s?(?:hs?|horas?)(?![a-z]))?(?![\d:])(?: (?:de la )?(manana|tarde|noche))?/;
const DESDE_ULTIMO_RESUMEN = /\bdesde (?:el |tu |su )?(?:ultimo resumen|resumen anterior)\b/;
const DESDE_CITADO = /\bdesde (?:este|ese|aca|aqui|ahi)\b/; // respondiendo a un mensaje: "resumen desde acá"
const PARTE_DEL_DIA = /\b(esta|de la|ayer(?: (?:a|en|por) la| de)?) (manana|tarde|noche)\b/;

// "el último kilo de mensajes", "los últimos 3kg de conversación": un kilo son 1.000
const KILOS = new RegExp(`\\b(?:(?:ultim[oa]s?|del|este|ese)\\s)?${NUM}?\\s?(?:kilos?|kg|k)\\b(?:\\s(?:de\\s)?(mensajes?|msjs?|mjs|conversacion|charla|chat|chisme))?`);

const numero = (t) => (t === undefined ? null : /^\d+$/.test(t) ? Number(t) : NUMEROS[t]);

// Horas de cada parte del día, [desde, hasta). La noche sigue hasta las 6 del día siguiente.
const PARTES = { manana: [6, 12], tarde: [12, 20], noche: [20, 30] };
const NOMBRE_PARTE = { manana: 'mañana', tarde: 'tarde', noche: 'noche' };

function porCantidad(cant, unidad) {
  const n = numero(cant);
  const plural = /s$/.test(unidad) && unidad !== 'hs';
  if (/^min/.test(unidad)) {
    const m = n ?? (plural ? 30 : 1);
    return { segundos: m * MINUTO, etiqueta: m === 1 ? 'el último minuto' : `los últimos ${m} minutos` };
  }
  if (/^(?:hora|hs$|h$)/.test(unidad)) {
    const h = n ?? (plural ? HORAS_POR_DEFECTO : 1);
    const etiqueta = h === 0.5 ? 'la última media hora' : h === 1 ? 'la última hora' : `las últimas ${h} horas`;
    return { segundos: h * HORA, etiqueta };
  }
  if (/^dia/.test(unidad)) {
    const d = n ?? (plural ? 3 : 1);
    return { segundos: d * DIA, etiqueta: d === 1 ? 'el último día' : `los últimos ${d} días` };
  }
  if (/^semana/.test(unidad)) {
    const s = n ?? 1;
    return { segundos: s * 7 * DIA, etiqueta: s === 1 ? 'la última semana' : `las últimas ${s} semanas` };
  }
  // mensajes, msj, chats: una cantidad de mensajes, no de tiempo
  const m = Math.min(MAXIMO_MENSAJES, Math.max(1, Math.round(n ?? (plural ? 50 : 1))));
  return { mensajes: m, etiqueta: m === 1 ? 'el último mensaje' : `los últimos ${m} mensajes` };
}

function leerKilos(t) {
  const k = KILOS.exec(t);
  // Sin "último" ni "de mensajes" puede ser un kilo de cualquier cosa
  if (!k || !(k[2] || /^(?:ultim|del|este|ese)/.test(k[0]))) return null;
  if (!k[2] && /^ de [a-z]/.test(t.slice(k.index + k[0].length))) return null; // "del kilo de pan"
  const n = Math.round((numero(k[1]) ?? 1) * 1000);
  const cantidad = Math.min(MAXIMO_MENSAJES, Math.max(1, n));
  return {
    tipo: 'ultimos',
    cantidad,
    etiqueta: `los últimos ${cantidad} mensajes`,
    ...(n > cantidad ? { aviso: `Pidieron los últimos ${n} mensajes, pero el resumen cubre solo los últimos ${cantidad}.` } : {}),
  };
}

function leerPeriodo(t, reloj) {
  const { ahora } = reloj;
  // Un rango que todavía no empezó ("esta tarde" a las 10) no sirve
  const rango = (desde, hasta, etiqueta) => (desde < Math.min(hasta, ahora) ? { tipo: 'rango', desde, hasta: Math.min(hasta, ahora), etiqueta } : null);

  const m = ULTIMOS.exec(t) || CANTIDAD.exec(t);
  if (m) {
    const c = porCantidad(m[1], m[2]);
    if (c.mensajes) return { tipo: 'ultimos', cantidad: c.mensajes, etiqueta: c.etiqueta };
    return rango(ahora - c.segundos, ahora, c.etiqueta);
  }
  const n = MENSAJES_N.exec(t);
  if (n) {
    const c = porCantidad(n[1], 'mensajes');
    return { tipo: 'ultimos', cantidad: c.mensajes, etiqueta: c.etiqueta };
  }
  const kilos = leerKilos(t);
  if (kilos) return kilos;
  if (DESDE_ULTIMO_RESUMEN.test(t)) return { tipo: 'desdeUltimoResumen', etiqueta: 'desde el último resumen' };
  if (DESDE_CITADO.test(t)) return { tipo: 'desdeCitado', etiqueta: 'desde el mensaje que citaron' };

  const d = DESDE_LAS.exec(t);
  if (d) {
    let hora = Number(d[1]);
    const min = Number(d[2] ?? 0);
    if (hora <= 23 && min <= 59) {
      if ((d[3] === 'tarde' || d[3] === 'noche') && hora < 12) hora += 12;
      let desde = reloj.aSeg(0, hora, min);
      if (desde > ahora) desde = reloj.aSeg(1, hora, min); // "desde las 23" a la 1 de la mañana: ayer
      return rango(desde, ahora, `desde las ${String(hora).padStart(2, '0')}:${String(min).padStart(2, '0')}`);
    }
  }
  if (/\bdesde ayer\b/.test(t)) return rango(reloj.aSeg(1), ahora, 'desde ayer');

  const p = PARTE_DEL_DIA.exec(t);
  if (p) {
    const [ini, fin] = PARTES[p[2]];
    let diasAtras = p[1].startsWith('ayer') ? 1 : 0;
    // Si la de hoy todavía no empezó, es la última que hubo: "la noche" a las 15 o a la 1 es la de ayer
    if (!diasAtras && reloj.aSeg(0, ini) > ahora) diasAtras = 1;
    return rango(reloj.aSeg(diasAtras, ini), reloj.aSeg(diasAtras, fin), `${diasAtras ? 'ayer a la' : 'esta'} ${NOMBRE_PARTE[p[2]]}`);
  }
  if (/\banoche\b/.test(t)) return rango(reloj.aSeg(1, 20), reloj.aSeg(0, 6), 'anoche');
  if (/\bayer\b/.test(t)) return rango(reloj.aSeg(1), reloj.aSeg(0), 'ayer');
  if (/\bhoy\b/.test(t)) return rango(reloj.aSeg(0), ahora, 'hoy');
  if (/\bsemana pasada\b/.test(t)) return rango(ahora - 14 * DIA, ahora - 7 * DIA, 'la semana pasada');
  if (/\besta semana\b/.test(t)) return rango(ahora - 7 * DIA, ahora, 'esta semana');
  if (/\bmes pasado\b/.test(t)) return rango(reloj.inicioDeMes(1), reloj.inicioDeMes(0), 'el mes pasado');
  if (/\beste mes\b/.test(t)) return rango(reloj.inicioDeMes(0), ahora, 'este mes');
  return null;
}

// ---------------------------------------------------------------------
// 2. ¿Piden un resumen de la charla?
// ---------------------------------------------------------------------

// Formas de pedirlo: "resumen", "resumime", "resuman", "me resumís", "resumí", "resumir"
const PIDE_RESUMEN = /\b(?:resumen|resumi|resumime|resumimelo|resumilo|resumila|resumilos|resuman|resumanme|resumannos|resumis|resume|resumir|resumirme|resumirnos|resumenme)\b/g;
const YA_LO_RESUMIO = /\b(?:lo|la|los|las|ya|yo) resumi\b/; // "Lo resumí" es pasado
// "Resumen: Fulana sale a bailar..." es alguien que resume, no que pide
const ESTA_RESUMIENDO = /\bresumen\s*:\s*\S+(?:\s+\S+){1,}/;
// "CaDI genera un resumen cada hora" cuenta lo que hace, y una lista con viñetas no es un pedido
const COSTUMBRE = /\b(?:resumen|resumenes|resume)\b.*\bcada (?:\d+ |una |dos |tres )?(?:horas?|dias?|semanas?|noches?|mananas?|rato|tanto|vez)\b/;
const LISTA = /(?:^|\n)\s*[-•*]\s.*\n\s*[-•*]\s/;
const EN_RESUMEN = /\ben resumen\b/; // "en resumen, sos un caso perdido"
// Resumen de otra cosa: "resumime la peli", "resumime este mensaje", "resumen del partido"
const OTRA_COSA = /\b(?:pelicula|peli|libro|serie|capitulo|texto|articulo|noticia|video|cancion|partido|biografia|novela|obra|audio|audios|link|pdf|documento|(?:este|ese) (?:mensaje|msj))\b/;
// Palabras que dicen que es de la charla del grupo
const DE_LA_CHARLA = /\b(?:lo que (?:se )?(?:hablo|hablaron|hablamos|dijeron|dijimos|paso|escribieron|charlaron)|que (?:se )?hablo|que hablaron|(?:la|esta) (?:charla|conversacion)|(?:el|este|del) (?:chat|grupo)|chisme|bardo|quilombo|mensajes|msjs|mjs|msjes)\b/;
const QUE_ME_PERDI = /\bque me perdi\b|\bme perdi (?:de )?algo\b/;
const DE_QUE_HABLAN = /\bde que (?:se )?(?:hablaron|hablaban|hablo|habla|hablan|estuvimos hablando|estan hablando|estaban hablando|estamos hablando|vienen hablando)\b/;
const QUE_PASO = /\bque (?:paso|pasaron|se dijo|se hablo)\b/;
const EN_EL_CHAT = /\b(?:en el (?:grupo|chat)|en la charla|por aca|aca)\b/;
const PREGUNTA_O_PEDIDO = /\?|\b(?:contame|conta|contanos|decime|deci|decinos|explicame)\b/;
// Palabras que no cuentan para saber si el pedido trae algo más ("CaDI, haceme un resumen porfa")
const RELLENO = new Set(
  ('cadi porfa porfi porfis pls plis please plz xfa xf favor por dale che ey eu hey hola holis un una uno el la los las lo me nos ' +
    'haceme hace hacenos hacer dame danos tirame tira pasame pasa mandame manda quiero queremos necesito necesitamos exijo ' +
    'podes podrias puedes podria rapido rapidito breve corto cortito completo general ya ahora y de del a bien mas o que q ' +
    'mi tu para pa vos capo genia genio bot con al en todo toda')
    .split(' ')
);

function esPedido(t, periodo, nombre) {
  if (DE_QUE_HABLAN.test(t) || QUE_ME_PERDI.test(t)) return true;
  const pedidos = t.match(PIDE_RESUMEN);
  if (!pedidos) {
    // "CaDI qué pasó hoy?" sí; "Creo que paso por hoy" o "qué pasó con Boca" no
    if (!QUE_PASO.test(t)) return false;
    const alPrincipio = /^(?:\W*(?:cadi|che|ey|hola)\W+)*que (?:paso|pasaron|se dijo|se hablo)\b/.test(t.replace(nombre, 'cadi'));
    return !!(periodo || EN_EL_CHAT.test(t)) && (alPrincipio || PREGUNTA_O_PEDIDO.test(t));
  }
  if (YA_LO_RESUMIO.test(t) || (ESTA_RESUMIENDO.test(t) && !periodo)) return false;
  if (EN_RESUMEN.test(t) && !periodo) return false;
  if (OTRA_COSA.test(t) && !DE_LA_CHARLA.test(t)) return false;
  if (periodo || DE_LA_CHARLA.test(t)) return true;
  // Sin período ni palabras de la charla: "CaDI resumen", "Resumen? Estaba ocupada", "me resumen?"
  const palabras = t.replace(nombre, ' ').match(/[a-z0-9]+/g) || [];
  const contenido = palabras.filter((p) => !RELLENO.has(p) && !pedidos.includes(p) && p.length > 2);
  const primera = palabras.findIndex((p) => !RELLENO.has(p));
  const pedidoSuelto = primera >= 0 && pedidos.includes(palabras[primera]) && new RegExp(`\\b${palabras[primera]}\\s*(?:$|[?.!,])`).test(t);
  return pedidoSuelto || contenido.length <= 2;
}

/**
 * Si el mensaje pide un resumen de la charla, devuelve el período:
 *   { tipo: 'rango', desde, hasta, etiqueta, aviso? }   (segundos Unix)
 *   { tipo: 'ultimos', cantidad, etiqueta }             ("los últimos 30 mensajes")
 *   { tipo: 'desdeUltimoResumen' | 'desdeCitado', etiqueta }   (los resuelve memoria.js)
 * Si no lo pide, null. Sin período, las últimas 3 horas.
 * reloj: { ahora, aSeg(diasAtras, hora, min), inicioDeMes(mesesAtras) }, ver relojLocal en memoria.js
 */
export function detectarPedidoDeResumen(texto, reloj, { nombre = 'CaDI' } = {}) {
  const t = sinTildes(texto).replace(/\s+/g, ' ').trim();
  if (!t || t.length > 300) return null; // un texto largo pegado para resumir no es la charla
  if (LISTA.test(String(texto)) || COSTUMBRE.test(t)) return null;
  const periodo = leerPeriodo(t, reloj);
  if (!esPedido(t, periodo, sinTildes(nombre))) return null;

  if (!periodo) return porDefecto(reloj);
  if (periodo.tipo === 'rango' && periodo.hasta - periodo.desde > MAXIMO_DIAS * DIA) {
    return {
      ...periodo,
      desde: periodo.hasta - MAXIMO_DIAS * DIA,
      aviso: `Pidieron ${periodo.etiqueta}, pero el resumen cubre solo los últimos ${MAXIMO_DIAS} días de ese período.`,
    };
  }
  return periodo;
}

export function porDefecto(reloj, motivo = 'no dijeron de cuándo') {
  return {
    tipo: 'rango',
    desde: reloj.ahora - HORAS_POR_DEFECTO * HORA,
    hasta: reloj.ahora,
    etiqueta: `las últimas ${HORAS_POR_DEFECTO} horas (${motivo})`,
  };
}

// ---------------------------------------------------------------------
// 3. Comprimir lo que se habló en el período
// ---------------------------------------------------------------------

const MARCA_SOLA = /^\[[^\]]*\]$/; // "[sticker]", "[multimedia]", "[audio de voz]" sin texto
const RISA = /^(?:j+a+|j+e+|j+i+|a+j+|h+a+|x+d+|j+s+|s+j+|l+o+l+|lmao|u+f+|a+h+|o+k+|j+)+$/i;

// Stickers, audios, "jajaja", "ok", "?": no aportan al resumen y ocupan lugar
export function esRuido(texto) {
  const t = String(texto ?? '').trim();
  if (!t || MARCA_SOLA.test(t)) return true;
  const letras = t.replace(/[^\p{L}\p{N}]/gu, '');
  return letras.length <= 2 || RISA.test(letras);
}

const recortar = (t, max) => {
  const s = String(t ?? '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

// Lo que ocupa una marca "… (12 mensajes más)" (un poco más, por si se muestra con hora)
const LARGO_MARCA = 26;

/**
 * Comprime los mensajes de un período (del más viejo al más nuevo) para que entren en
 * maxCaracteres sin perder ningún tramo: saca el ruido, junta los mensajes seguidos de la
 * misma persona y reparte el espacio entre ranuras de tiempo, según cuánto se habló en cada
 * una. Dentro de cada ranura se queda con los mensajes más largos, que suelen ser los que
 * tienen contenido, y los muestra en orden.
 * filas: [{ ts, autor, texto, es_bot }]
 * largoHora: caracteres de la hora en cada línea ("20:15" = 5, "12/12 20:15" = 11).
 * Devuelve { items, mensajes, conTexto }: items son { ts, autor, esBot, texto } u { omitidos, ts }.
 */
export function comprimirPeriodo(filas, { maxCaracteres = 5000, maxLinea = 160, ranuras = 8, largoHora = 5 } = {}) {
  // Lo que ocupa una línea "[20:15] Autor: texto" con su salto de línea
  const largoLinea = (l) => l.texto.length + l.autor.length + 6 + largoHora;
  const mensajes = filas.length;
  const lineas = [];
  for (const f of filas) {
    if (esRuido(f.texto)) continue;
    const autor = f.es_bot ? 'CaDI' : f.autor || 'alguien';
    const anterior = lineas[lineas.length - 1];
    if (anterior && anterior.autor === autor && f.ts - anterior.tsFin <= 5 * MINUTO) {
      anterior.texto += ` / ${f.texto}`;
      anterior.tsFin = f.ts;
      anterior.n++;
    } else {
      lineas.push({ ts: f.ts, tsFin: f.ts, autor, esBot: !!f.es_bot, texto: String(f.texto), n: 1 });
    }
  }
  // Las respuestas de CaDI van más cortas: el resumen es de lo que habló el grupo
  for (const l of lineas) l.texto = recortar(l.texto, l.esBot ? Math.min(100, maxLinea) : maxLinea);
  const conTexto = lineas.reduce((n, l) => n + l.n, 0);
  const limpio = ({ ts, autor, esBot, texto }) => ({ ts, autor, esBot, texto });

  const totalCar = lineas.reduce((n, l) => n + largoLinea(l), 0);
  if (totalCar <= maxCaracteres) return { items: lineas.map(limpio), mensajes, conTexto };

  // Reparto entre ranuras de tiempo iguales. Cada ranura recibe espacio según cuánto se habló
  // en ella, con un piso para que ningún tramo con charla quede afuera.
  const ini = lineas[0].ts;
  const ancho = Math.max(1, (lineas[lineas.length - 1].ts - ini + 1) / ranuras);
  const grupos = Array.from({ length: ranuras }, () => []);
  for (const l of lineas) grupos[Math.min(ranuras - 1, Math.floor((l.ts - ini) / ancho))].push(l);
  const carPorGrupo = grupos.map((g) => g.reduce((n, l) => n + largoLinea(l), 0));
  const activos = grupos.filter((g) => g.length).length;
  const prioridad = (l) => (l.esBot ? l.texto.length / 3 : l.texto.length);

  function seleccionar(espacio) {
    const piso = espacio / (activos * 3);
    const crudo = carPorGrupo.map((c) => (c ? Math.max(piso, (espacio * c) / totalCar) : 0));
    const suma = crudo.reduce((a, b) => a + b, 0);
    const items = [];
    grupos.forEach((g, i) => {
      if (!g.length) return;
      const cupo = (crudo[i] * espacio) / suma;
      const elegidas = new Set();
      let usado = 0;
      for (const l of [...g].sort((a, b) => prioridad(b) - prioridad(a))) {
        if (elegidas.size && usado + largoLinea(l) > cupo) continue;
        elegidas.add(l);
        usado += largoLinea(l);
      }
      for (const l of g) {
        if (elegidas.has(l)) {
          items.push(limpio(l));
          continue;
        }
        // Mensajes salteados seguidos (aunque crucen de ranura) van en una sola marca
        const prev = items[items.length - 1];
        if (prev?.omitidos) prev.omitidos += l.n;
        else items.push({ omitidos: l.n, ts: l.ts });
      }
    });
    return items;
  }

  // Las marcas de "… más" también ocupan lugar: si se pasa, se achica el espacio y se repite
  let espacio = maxCaracteres;
  let items = [];
  for (let intento = 0; intento < 6; intento++) {
    items = seleccionar(espacio);
    const usado = items.reduce((n, it) => n + (it.omitidos ? LARGO_MARCA : largoLinea(it)), 0);
    if (usado <= maxCaracteres) break;
    espacio -= usado - maxCaracteres + 100;
  }
  return { items, mensajes, conTexto };
}

// Los items como texto: "[20:15] Juan: hola" y "… (12 mensajes más)"
export function periodoATexto(items, formatoHora) {
  return items
    .map((it) => (it.omitidos ? `… (${it.omitidos} mensaje${it.omitidos === 1 ? '' : 's'} más)` : `[${formatoHora(it.ts)}] ${it.autor}: ${it.texto}`))
    .join('\n');
}
