// CaDI - El chat exportado de WhatsApp
//
// Lee el archivo que da "Exportar chat → Sin archivos" (.txt, o el .zip que lo trae adentro) y lo
// compara con lo que CaDI ya tiene guardado, para sumar solo lo que falta.
//
// Hace falta porque CaDI no ve lo que se escribe mientras la compu está apagada: al volver,
// WhatsApp le manda una parte, y no hay forma de saber si es todo. El exportado sí tiene todo.
// Lo usan importar-chat.js (el historial de antes de CaDI) y los Awards (awards-mes.js).

import { inflateRawSync } from 'node:zlib';
import { localASeg, normalizar } from './memoria.js';

const MAXIMO_BYTES = 200 * 1024 * 1024; // dos años del grupo son unos 10 MB

// ---------- Abrir el archivo ----------

// El .txt que hay adentro de un .zip, sin instalar nada: se lee el índice del final del archivo
function txtDelZip(b) {
  let fin = b.length - 22;
  while (fin >= 0 && b.readUInt32LE(fin) !== 0x06054b50) fin--;
  if (fin < 0) throw new Error('el .zip está dañado');
  let p = b.readUInt32LE(fin + 16);
  for (let n = b.readUInt16LE(fin + 10); n > 0 && b.readUInt32LE(p) === 0x02014b50; n--) {
    const metodo = b.readUInt16LE(p + 10);
    const comprimido = b.readUInt32LE(p + 20);
    const largoNombre = b.readUInt16LE(p + 28);
    const local = b.readUInt32LE(p + 42);
    const nombre = b.toString('utf8', p + 46, p + 46 + largoNombre);
    if (/\.txt$/i.test(nombre)) {
      const datos = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
      const trozo = b.subarray(datos, datos + comprimido);
      if (metodo === 0) return trozo;
      if (metodo === 8) return inflateRawSync(trozo, { maxOutputLength: MAXIMO_BYTES });
      throw new Error('no sé abrir ese .zip');
    }
    p += 46 + largoNombre + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  }
  throw new Error('el .zip no trae el .txt del chat');
}

/** Buffer de un .txt o un .zip -> el texto del chat */
export function textoDelArchivo(buffer) {
  const esZip = buffer.length > 22 && buffer.readUInt32LE(0) === 0x04034b50;
  return (esZip ? txtDelZip(buffer) : buffer).toString('utf8');
}

// Una línea que empieza un mensaje. Cubre Android e iPhone, con o sin coma, segundos y "p. m.":
//   19/10/26, 20:22 - Juan: hola
//   19/10/2026 8:22 p. m. - Juan: hola
//   [19/10/26, 20:22:13] Juan: hola
const INICIO =
  /^\[?(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([ap])\.?\s*m\.?)?\]?\s*(?:-\s*)?(.*)$/i;

// Reemplazos de lo que WhatsApp escribe en vez de los archivos
const MULTIMEDIA = [
  [/^<?(multimedia omitido|media omitted)>?$/i, '[multimedia]'],
  [/^<?(imagen omitida|image omitted)>?$/i, '[foto]'],
  [/^<?(video omitido|video omitted)>?$/i, '[video]'],
  [/^<?(audio omitido|audio omitted)>?$/i, '[audio]'],
  [/^<?(sticker omitido|sticker omitted)>?$/i, '[sticker]'],
  [/^<?(gif omitido|gif omitted)>?$/i, '[gif]'],
  [/^<?(documento omitido|document omitted)>?$/i, '[archivo]'],
  [/^<adjunto: .*>$/i, '[archivo]'],
  [/^<attached: .*>$/i, '[archivo]'],
  [/\(archivo adjunto\)$/i, '[archivo]'],
];
const BORRADO = /^(se eliminó este mensaje|eliminaste este mensaje|this message was deleted|you deleted this message)\.?$/i;
const EDITADO = /\s*<(se editó este mensaje|this message was edited)\.?>\s*$/i;

function limpiarTexto(texto) {
  let t = texto.replace(EDITADO, '').trim();
  for (const [re, reemplazo] of MULTIMEDIA) if (re.test(t)) return reemplazo;
  return t;
}

/**
 * El texto del chat -> { filas: [{ autor, texto, ts }], avisos: [{ texto, ts }], ... }.
 * avisos: las líneas de WhatsApp sin autor ("Ana salió del grupo").
 * desdeMes ("2026-11"): saltea lo anterior sin procesarlo, que en un chat de años tarda.
 */
export function parsearExportado(contenido, formato, { desdeMes = null } = {}) {
  // Espacios raros de WhatsApp (U+202F antes de "p. m.", U+00A0) y marcas invisibles de dirección
  const lineas = contenido
    .replace(/^\uFEFF/, '')
    .replace(/[\u202F\u00A0]/g, ' ')
    .replace(/[\u200E\u200F\u202A-\u202E]/g, '')
    .split(/\r?\n/);

  const crudos = [];
  for (const linea of lineas) {
    const m = INICIO.exec(linea);
    if (m) crudos.push({ partes: m, texto: m[8] });
    else if (crudos.length) crudos.at(-1).texto += `\n${linea}`; // mensaje de varias líneas
  }

  // ¿Día/mes o mes/día? Si algún primer número pasa de 12, seguro es el día
  let mdy = formato === 'mdy';
  if (!formato) {
    const primeros = crudos.map((c) => +c.partes[1]);
    const segundos = crudos.map((c) => +c.partes[2]);
    mdy = !primeros.some((n) => n > 12) && segundos.some((n) => n > 12);
  }

  const filas = [];
  const avisos = [];
  let borrados = 0;
  let invalidos = 0;
  for (const { partes, texto } of crudos) {
    const [, a, b, año, h, min, seg, ampm] = partes;
    const dia = mdy ? +b : +a;
    const mes = mdy ? +a : +b;
    let hora = +h;
    if (ampm) {
      const pm = ampm.toLowerCase() === 'p';
      if (pm && hora < 12) hora += 12;
      if (!pm && hora === 12) hora = 0;
    }
    const añoCompleto = año.length === 2 ? 2000 + +año : +año;
    if (mes < 1 || mes > 12 || dia < 1 || dia > 31 || hora > 23) {
      invalidos++;
      continue;
    }
    if (desdeMes && `${añoCompleto}-${String(mes).padStart(2, '0')}` < desdeMes) continue;
    const cuando = () => localASeg(añoCompleto, mes, dia, hora, +min, +(seg ?? 0));

    // "Nombre: mensaje". Sin los dos puntos es un aviso del sistema ("X se unió", etc.)
    const separador = texto.indexOf(': ');
    if (separador <= 0 || separador > 60) {
      avisos.push({ texto: texto.trim(), ts: cuando() });
      continue;
    }
    const autor = texto.slice(0, separador).trim();
    const mensaje = limpiarTexto(texto.slice(separador + 2));
    if (!mensaje) continue;
    if (BORRADO.test(mensaje)) {
      borrados++;
      continue;
    }
    filas.push({ autor, texto: mensaje, ts: cuando() });
  }
  filas.sort((x, y) => x.ts - y.ts);
  return { filas, avisos, sistema: avisos.length, borrados, invalidos, mdy };
}


// ---------- Quién entró, quién salió ----------

const MOVIMIENTOS = [
  [/^(.+?) (?:eliminó|expulsó|sacó) a (.+?)(?: del grupo)?\.?$/i, (m) => ({ que: 'expulsion', quien: m[2], por: m[1] })],
  [/^eliminaste a (.+?)(?: del grupo)?\.?$/i, (m) => ({ que: 'expulsion', quien: m[1], por: null })],
  [/^(.+?) (?:añadió|agregó) a (.+?)(?: al grupo)?\.?$/i, (m) => ({ que: 'entrada', quien: m[2], por: m[1] })],
  [/^(?:añadiste|agregaste) a (.+?)(?: al grupo)?\.?$/i, (m) => ({ que: 'entrada', quien: m[1], por: null })],
  [/^(.+?) se unió(?=[\s.]|$)/i, (m) => ({ que: 'entrada', quien: m[1], por: null })],
  [/^se unió (.+?)(?: (?:con|usando|mediante|desde)\b.*)?\.?$/i, (m) => ({ que: 'entrada', quien: m[1], por: null })],
  [/^(.+?) (?:salió|abandonó)(?: del grupo| el grupo)?\.?$/i, (m) => ({ que: 'salida', quien: m[1], por: null })],
  [/solo (?:los |las )?admin\w*.*\benviar mensajes/i, () => ({ que: 'cierre', quien: null, por: null })],
];

/** "Ana eliminó a Beto" -> { que: 'expulsion', quien: 'Beto', por: 'Ana' }; null si es otro aviso */
export function movimientoDe(texto) {
  for (const [re, leer] of MOVIMIENTOS) {
    const m = re.exec(texto);
    if (m) return leer(m);
  }
  return null;
}

// ---------- Qué mensajes del exportado no están en la memoria ----------

const AISLADORES = /[\u2066-\u2069]/g; // WhatsApp encierra con esto los nombres etiquetados
const MARCA_DE_ARCHIVO = /^<(?:multimedia omitido|media omitted)>\s*/i;

// Lo que tienen en común el mismo mensaje visto en vivo y en el exportado: las letras, sin las
// etiquetas (en vivo son un número y en el exportado, un nombre) ni el tipo de archivo
const clave = (texto) =>
  normalizar(String(texto).replace(MARCA_DE_ARCHIVO, '[a] ').replace(/@\u2068[^\u2069]*\u2069|@\d{6,}/g, ' '))
    .replace(/^\[[^\]]*\]/, ' ¤ ')
    .replace(/[^\p{L}\p{N}¤]+/gu, ' ')
    .trim();

/**
 * Empareja cada mensaje del exportado con uno guardado: mismo minuto y mismo texto. De paso
 * aprende quién es quién, porque el exportado usa los nombres de la agenda y la memoria, los de
 * WhatsApp.
 * exportadas: [{ autor, texto, ts }]; guardadas: [{ autor, jid, texto, ts, esBot }].
 * Devuelve { nuevas, iguales, personas }: nuevas son las que faltan, ya con el nombre y el jid
 * que usa la memoria; personas: autor del exportado -> { autor, jid, esBot }.
 */
export function compararConLaMemoria(exportadas, guardadas) {
  const minuto = (ts) => Math.floor(ts / 60);
  const porClave = new Map();
  for (const g of guardadas) {
    const k = `${minuto(g.ts)}|${clave(g.texto)}`;
    if (!porClave.has(k)) porClave.set(k, []);
    porClave.get(k).push(g);
  }
  const usadas = new Set();
  const sueltas = [];
  const votos = new Map(); // autor del exportado -> Map(persona -> veces)
  let iguales = 0;
  const quien = (g) => (g.esBot ? 'bot' : g.jid || g.autor);
  for (const e of exportadas) {
    const k = clave(e.texto);
    let g;
    for (const m of [0, -1, 1]) {
      const lista = porClave.get(`${minuto(e.ts) + m}|${k}`);
      if (!lista?.length) continue;
      const i = lista.findIndex((x) => x.autor === e.autor); // importado antes: mismo nombre
      g = lista.splice(Math.max(0, i), 1)[0];
      break;
    }
    if (!g) {
      sueltas.push(e);
      continue;
    }
    usadas.add(g);
    iguales++;
    if (k.length < 4) continue; // un "ok" o un sticker en el mismo minuto pueden ser de cualquiera
    if (!votos.has(e.autor)) votos.set(e.autor, new Map());
    const v = votos.get(e.autor);
    v.set(quien(g), { n: (v.get(quien(g))?.n || 0) + 1, g });
  }
  const personas = new Map();
  for (const [autor, v] of votos) {
    // Lo importado de antes no tiene jid: si a la misma persona también se la vio en vivo, vale esa
    const enVivo = [...v.values()].filter((x) => x.g.jid || x.g.esBot);
    const [mejor, segundo] = (enVivo.length ? enVivo : [...v.values()]).sort((a, b) => b.n - a.n);
    if (!segundo || mejor.n >= segundo.n * 2) personas.set(autor, { autor: mejor.g.autor, jid: mejor.g.jid || null, esBot: !!mejor.g.esBot });
  }

  // Encuestas, eventos o mensajes editados: en vivo se guardan con otras palabras. Si a esa hora
  // quedó uno sin pareja de la misma persona, es ese
  const libres = new Map();
  for (const g of guardadas) {
    if (usadas.has(g)) continue;
    const k = `${minuto(g.ts)}|${quien(g)}`;
    libres.set(k, (libres.get(k) || 0) + 1);
  }
  const nuevas = [];
  for (const e of sueltas) {
    const p = personas.get(e.autor);
    const k = `${minuto(e.ts)}|${p?.esBot ? 'bot' : p?.jid || p?.autor || e.autor}`;
    if (libres.get(k)) {
      libres.set(k, libres.get(k) - 1);
      iguales++;
      continue;
    }
    nuevas.push({
      ts: e.ts,
      autor: p?.autor ?? e.autor,
      jid: p?.jid ?? null,
      esBot: p?.esBot ?? false,
      deLaAgenda: e.autor,
      texto: e.texto.replace(MARCA_DE_ARCHIVO, '[multimedia] ').replace(AISLADORES, '').trim(),
    });
  }
  return { nuevas, iguales, personas };
}
