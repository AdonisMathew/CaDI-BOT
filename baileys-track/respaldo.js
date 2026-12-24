// CaDI - Copia de seguridad de la memoria
// Una vez por semana guarda una copia entera de data/cadi.db en RESPALDO_CARPETA, una carpeta de
// la compu que Google Drive para escritorio sincroniza. Son tres cuidados:
//
//   1. La copia sale de SQLite (VACUUM INTO) y no de copiar el archivo: con CaDI andando, lo
//      último que se escribió puede estar todavía en cadi.db-wal y la copia saldría incompleta.
//   2. Antes de darla por buena se abre y se revisa, y se compara lo que llegó a la carpeta.
//   3. Una copia vieja se borra solo si se comprueba que todo lo que tiene está en una más nueva.
//      Si la base se daña o se vacía, las copias siguientes no reemplazan a la última buena.
//
// La copia tiene los mensajes del grupo: la carpeta tiene que ser privada.
// Se usa desde index.js (sola), respaldar.js (a mano) y restaurar-copia.js (para volver a una).

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ahoraSeg, ESQUEMA, fechaHoraLarga, localASeg, ZONA_HORARIA } from './memoria.js';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const DIA = 86400;

// memoria.js ya avisa si este Node no trae SQLite: acá alcanza con no romper el arranque
const { DatabaseSync } = await import('node:sqlite').catch(() => ({}));

/** Lo que dice el .env, con los valores por defecto */
export function ajustesDeRespaldo(env = process.env) {
  const entero = (v, defecto) => (Number(v) >= 1 ? Math.floor(Number(v)) : defecto);
  return {
    archivo: env.MEMORIA_ARCHIVO || 'data/cadi.db',
    carpeta: (env.RESPALDO_CARPETA || '').trim(),
    dias: entero(env.RESPALDO_DIAS, 7),
    copias: entero(env.RESPALDO_COPIAS, 8),
  };
}

// =====================================================================
// 1. Nombres: "cadi-2026-12-27_15-30-05.db", en la hora de Tucumán
// =====================================================================

const NOMBRE = /^cadi-(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})\.db$/;

const sello = (seg) =>
  new Date(seg * 1000).toLocaleString('sv-SE', { timeZone: ZONA_HORARIA }).replace(' ', '_').replaceAll(':', '-');

/** Las copias de la carpeta, de la más nueva a la más vieja. Lo que tenga otro nombre no se toca. */
export function listarCopias(carpeta) {
  return fs
    .readdirSync(carpeta)
    .map((nombre) => ({ nombre, partes: NOMBRE.exec(nombre) }))
    .filter((c) => c.partes)
    .map(({ nombre, partes }) => ({ nombre, ruta: path.join(carpeta, nombre), ts: localASeg(...partes.slice(1).map(Number)) }))
    .sort((a, b) => b.ts - a.ts);
}

/** ¿Pasaron los días? Una fecha del futuro (reloj mal puesto) no cuenta como copia reciente. */
export function tocaCopia(copias, dias, ahora = ahoraSeg()) {
  return !copias.some((c) => c.ts > ahora - dias * DIA && c.ts < ahora + DIA);
}

// =====================================================================
// 2. Mirar una copia: ¿está sana?, ¿qué le falta a una que otra sí tiene?
// =====================================================================

function abrir(archivo, opciones = {}) {
  if (!DatabaseSync) throw new Error('hace falta Node 22.13 o más nuevo');
  if (!fs.existsSync(archivo)) throw new Error(`no existe ${archivo}`); // SQLite crearía una vacía
  return new DatabaseSync(archivo, opciones);
}

function usar(archivo, opciones, hacer) {
  const db = abrir(archivo, opciones);
  try {
    return hacer(db);
  } finally {
    db.close();
  }
}

/** Revisa una copia entera. Devuelve { sana, motivo } o { sana, mensajes, notas, resumenes, ultimo } */
export function revisarCopia(archivo) {
  try {
    return usar(archivo, { readOnly: true }, (db) => {
      const r = db.prepare('PRAGMA integrity_check(1)').get().integrity_check;
      if (r !== 'ok') return { sana: false, motivo: r };
      const contar = (tabla) => db.prepare(`SELECT COUNT(*) AS n FROM ${tabla}`).get().n;
      return {
        sana: true,
        mensajes: contar('mensajes'),
        notas: contar('notas'),
        resumenes: contar('resumenes'),
        ultimo: db.prepare('SELECT MAX(ts) AS ts FROM mensajes').get().ts,
      };
    });
  } catch (err) {
    return { sana: false, motivo: err.message };
  }
}

// Cómo se reconoce que una fila de "otra" (o) también está en "main" (m). No se usa el id: SQLite
// puede volver a dar el de una fila borrada. Un mensaje editado sigue siendo el mismo mensaje.
const IGUALES = {
  mensajes: [
    ['o.wa_id IS NOT NULL', 'm.chat = o.chat AND m.wa_id = o.wa_id'],
    ['o.wa_id IS NULL', 'm.chat = o.chat AND m.ts = o.ts AND m.autor = o.autor AND m.texto = o.texto'],
  ],
  notas: [['1', 'm.chat = o.chat AND m.ts = o.ts AND m.texto = o.texto']],
  resumenes: [['1', 'm.chat = o.chat AND m.fecha = o.fecha AND m.parte = o.parte']],
  intervenciones: [['1', 'm.chat = o.chat AND m.tipo = o.tipo AND m.clave = o.clave']],
  nombres: [['1', 'm.jid = o.jid']],
};

// Lo que se borró a propósito (tabla "borrados" de memoria.js) no cuenta como perdido
const BORRADOS = {
  mensajes: (de) => `EXISTS (SELECT 1 FROM ${de}.borrados b WHERE b.tipo = 'mensaje' AND b.chat = o.chat AND b.clave = o.wa_id)
    OR EXISTS (SELECT 1 FROM ${de}.borrados b WHERE b.tipo = 'purga' AND o.ts < b.ts)`,
  notas: (de) => `EXISTS (SELECT 1 FROM ${de}.borrados b WHERE b.tipo = 'nota' AND b.chat = o.chat AND b.clave = o.ts || '-' || o.id)`,
};

const tieneTabla = (db, base, tabla) =>
  !!db.prepare(`SELECT 1 FROM ${base}.sqlite_master WHERE type = 'table' AND name = ?`).get(tabla);

// La condición "está en otra, no está en main y nadie pidió borrarlo", para cada tabla
function condicionesDeFaltantes(db) {
  const hayBorrados = tieneTabla(db, 'main', 'borrados');
  return Object.entries(IGUALES).flatMap(([tabla, casos]) =>
    casos.map(([caso, igual]) => {
      const aProposito = hayBorrados && BORRADOS[tabla] ? ` AND NOT (${BORRADOS[tabla]('main')})` : '';
      return { tabla, donde: `${caso} AND NOT EXISTS (SELECT 1 FROM main.${tabla} m WHERE ${igual})${aProposito}` };
    })
  );
}

/**
 * Qué tiene "otra" que "archivo" no, sin contar lo borrado a propósito.
 * @returns {Record<string, number>} filas que faltan por tabla; {} si no falta nada
 */
export function loQueLeFalta(archivo, otra) {
  if (!fs.existsSync(otra)) throw new Error(`no existe ${otra}`);
  return usar(archivo, { readOnly: true }, (db) => {
    db.prepare('ATTACH ? AS otra').run(path.resolve(otra));
    const faltan = {};
    for (const { tabla, donde } of condicionesDeFaltantes(db)) {
      const { n } = db.prepare(`SELECT COUNT(*) AS n FROM otra.${tabla} o WHERE ${donde}`).get();
      if (n) faltan[tabla] = (faltan[tabla] || 0) + n;
    }
    return faltan;
  });
}

const NOMBRES_DE_TABLA = {
  mensajes: ['mensaje', 'mensajes'],
  notas: ['nota', 'notas'],
  resumenes: ['resumen diario', 'resúmenes diarios'],
  intervenciones: ['registro de saludos y avisos', 'registros de saludos y avisos'],
  nombres: ['nombre', 'nombres'],
};
/** { mensajes: 120, notas: 1 } -> "120 mensajes, 1 nota" */
export const faltantesATexto = (faltan) =>
  Object.entries(faltan).map(([t, n]) => `${n} ${NOMBRES_DE_TABLA[t][n === 1 ? 0 : 1]}`).join(', ');
/** Lo que tiene una copia: "120 mensajes, 1 nota, 14 resúmenes diarios" */
export const contenidoATexto = ({ mensajes, notas, resumenes }) => faltantesATexto({ mensajes, notas, resumenes });

// =====================================================================
// 3. Hacer la copia y sacar las que ya no hacen falta
// =====================================================================

const huella = (archivo) => createHash('sha256').update(fs.readFileSync(archivo)).digest('hex');

// En Windows, un archivo que Drive (o el antivirus) está leyendo no se puede renombrar ni borrar
// por un momento: se vuelve a probar durante unos segundos
function conReintentos(hacer, veces = 10) {
  for (let i = 1; ; i++) {
    try {
      return hacer();
    } catch (err) {
      if (i >= veces || !['EBUSY', 'EPERM', 'EACCES'].includes(err.code)) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
    }
  }
}

// Restos de una copia que se cortó a la mitad (por ejemplo, se apagó la compu)
function limpiarRestos(carpeta, patron) {
  for (const nombre of fs.readdirSync(carpeta).filter((n) => patron.test(n))) {
    const ruta = path.join(carpeta, nombre);
    try {
      if (Date.now() - fs.statSync(ruta).mtimeMs > 3600_000) fs.rmSync(ruta, { force: true });
    } catch {}
  }
}

/**
 * Deja las `copias` más nuevas y borra una más vieja solo si otra copia sana, más nueva y que
 * se queda, tiene todo lo suyo. Ante cualquier duda (no se puede leer, está dañada), no la borra.
 */
export function rotar(carpeta, copias) {
  const quedan = [];
  const borradas = [];
  const conAlgoUnico = [];
  const sanas = new Map();
  const estaSana = (c) => {
    if (!sanas.has(c.ruta)) sanas.set(c.ruta, revisarCopia(c.ruta).sana);
    return sanas.get(c.ruta);
  };
  const cubre = (nueva, vieja) => {
    try {
      return estaSana(nueva) && !Object.keys(loQueLeFalta(nueva.ruta, vieja.ruta)).length;
    } catch {
      return false;
    }
  };
  for (const copia of listarCopias(carpeta)) {
    if (quedan.length < copias) {
      quedan.push(copia);
    } else if (quedan.some((nueva) => cubre(nueva, copia))) {
      try {
        conReintentos(() => fs.rmSync(copia.ruta));
        borradas.push(copia.nombre);
      } catch {
        quedan.push(copia); // está en uso: se borra la semana que viene
      }
    } else {
      quedan.push(copia);
      conAlgoUnico.push(copia.nombre);
    }
  }
  return { quedan: quedan.map((c) => c.nombre), borradas, conAlgoUnico };
}

/**
 * Copia la base entera a la carpeta, la revisa y saca las viejas que ya no hacen falta.
 * Se puede correr con CaDI andando. Si algo falla tira un error y no borra ninguna copia.
 */
export function hacerCopia({ archivo, carpeta, copias = 8, ahora = ahoraSeg() }) {
  if (!carpeta) throw new Error('falta RESPALDO_CARPETA en el .env');
  if (!fs.existsSync(archivo)) throw new Error(`no existe ${archivo}`);
  if (!fs.existsSync(carpeta)) {
    // Solo se crea el último nivel: si no existe ni la de arriba, la ruta del .env está mal (o falta
    // un disco), y crearla entera dejaría las copias en un lugar que nadie sube
    if (!fs.existsSync(path.dirname(path.resolve(carpeta)))) throw new Error(`no encuentro ${path.dirname(path.resolve(carpeta))} (revisá RESPALDO_CARPETA en el .env)`);
    fs.mkdirSync(carpeta);
  }
  const carpetaBase = path.dirname(path.resolve(archivo));
  limpiarRestos(carpetaBase, /^copia-\d+\.tmp\.db(-journal)?$/);
  limpiarRestos(carpeta, /^cadi-.*\.db\.tmp$/);

  const anterior = listarCopias(carpeta).find((c) => c.ts <= ahora && revisarCopia(c.ruta).sana);
  const nombre = `cadi-${sello(ahora)}.db`;
  const destino = path.join(carpeta, nombre);
  const local = path.join(carpetaBase, `copia-${process.pid}.tmp.db`);
  try {
    // Primero al lado de la base y recién después a la carpeta de Drive: así Drive nunca ve un
    // archivo a medio hacer
    usar(archivo, {}, (db) => {
      db.exec('PRAGMA busy_timeout = 5000');
      db.prepare('VACUUM INTO ?').run(local);
    });
    const revision = revisarCopia(local);
    if (!revision.sana) throw new Error(`la copia salió dañada (${revision.motivo})`);
    fs.copyFileSync(local, `${destino}.tmp`);
    if (huella(local) !== huella(`${destino}.tmp`)) throw new Error('lo que se escribió en la carpeta no es igual a la copia');
    conReintentos(() => fs.renameSync(`${destino}.tmp`, destino));

    // Si la anterior tenía cosas que esta no, algo se perdió en el medio: se avisa
    const faltan = anterior && anterior.ruta !== destino ? loQueLeFalta(local, anterior.ruta) : {};
    const { mensajes, notas, resumenes } = revision;
    return {
      nombre,
      mensajes,
      notas,
      resumenes,
      tamañoMB: +(fs.statSync(local).size / 1048576).toFixed(1),
      anterior: anterior?.nombre ?? null,
      faltan,
      ...rotar(carpeta, copias),
    };
  } finally {
    fs.rmSync(local, { force: true });
    fs.rmSync(`${destino}.tmp`, { force: true });
  }
}

// =====================================================================
// 4. Volver a una copia
// =====================================================================

const LADOS = ['', '-wal', '-shm']; // SQLite reparte la base en hasta tres archivos

// Agrega a la base "archivo" lo que tiene "otra" y ella no, y aplica los borrados que pidieron
function sumar(archivo, otra) {
  usar(archivo, {}, (db) => {
    db.exec(ESQUEMA);
    db.prepare('ATTACH ? AS otra').run(path.resolve(otra));
    db.exec('BEGIN');
    if (tieneTabla(db, 'otra', 'borrados')) {
      // La limpieza por fecha (MEMORIA_DIAS) no se repite acá: si sigue activa, la hace el bridge
      db.exec("INSERT OR IGNORE INTO main.borrados SELECT * FROM otra.borrados WHERE tipo <> 'purga'");
      db.exec(`DELETE FROM main.mensajes AS o WHERE EXISTS (SELECT 1 FROM otra.borrados b WHERE b.tipo = 'mensaje' AND b.chat = o.chat AND b.clave = o.wa_id)`);
      db.exec(`DELETE FROM main.notas AS o WHERE ${BORRADOS.notas('otra')}`);
    }
    for (const { tabla, donde } of condicionesDeFaltantes(db)) {
      // Sin el id de mensajes y notas: en la otra base, ese número puede ser de otra fila
      const columnas = db.prepare(`PRAGMA main.table_info(${tabla})`).all().map((c) => c.name).filter((c) => c !== 'id').join(', ');
      db.exec(`INSERT OR IGNORE INTO main.${tabla} (${columnas}) SELECT ${columnas} FROM otra.${tabla} o WHERE ${donde}`);
    }
    db.exec('COMMIT');
  });
}

/**
 * Pone una copia como memoria de CaDI (con CaDI apagada). La base actual no se borra: queda en
 * data/antes-de-restaurar-<fecha>/. Si la actual tiene algo que la copia no, no toca nada y lo
 * devuelve en `faltan`, para que se elija el modo:
 *   'sumar'       la copia más lo que solo está en la base actual
 *   'reemplazar'  la copia tal cual
 */
export function restaurarCopia({ copia, archivo, modo = null, ahora = ahoraSeg() }) {
  const revision = revisarCopia(copia);
  if (!revision.sana) throw new Error(`esa copia no sirve (${revision.motivo})`);

  const hayActual = fs.existsSync(archivo);
  let faltan = {};
  let actualDañada = null;
  if (hayActual) {
    try {
      const actual = revisarCopia(archivo);
      if (!actual.sana) throw new Error(actual.motivo);
      faltan = loQueLeFalta(copia, archivo);
    } catch (err) {
      actualDañada = err.message;
    }
  }
  if (actualDañada && modo === 'sumar') throw new Error(`la base actual no se puede leer (${actualDañada}): no hay qué sumar`);
  if (Object.keys(faltan).length && !modo) return { hecho: false, faltan };

  fs.mkdirSync(path.dirname(path.resolve(archivo)), { recursive: true });
  const nueva = `${archivo}.restaurando`;
  const borrarNueva = () => LADOS.forEach((l) => fs.rmSync(nueva + l, { force: true }));
  borrarNueva();
  const aparte = path.join(path.dirname(path.resolve(archivo)), `antes-de-restaurar-${sello(ahora)}`);
  const movidos = [];
  try {
    fs.copyFileSync(copia, nueva);
    if (modo === 'sumar' && hayActual) sumar(nueva, archivo);
    const final = revisarCopia(nueva);
    if (!final.sana) throw new Error(`la base restaurada quedó dañada (${final.motivo})`);

    // La base de antes se corre a un costado con sus tres archivos juntos
    if (hayActual) fs.mkdirSync(aparte);
    for (const lado of LADOS) {
      if (!fs.existsSync(archivo + lado)) continue;
      fs.mkdirSync(aparte, { recursive: true });
      const a = path.join(aparte, path.basename(archivo) + lado);
      fs.renameSync(archivo + lado, a);
      movidos.push([a, archivo + lado]);
    }
    fs.renameSync(nueva, archivo);
    return { hecho: true, faltan, actualDañada, aparte: movidos.length ? aparte : null, ...final };
  } catch (err) {
    for (const [a, de] of movidos.reverse()) fs.renameSync(a, de); // todo como estaba
    borrarNueva();
    try {
      fs.rmdirSync(aparte); // solo si quedó vacía
    } catch {}
    throw err;
  }
}

// =====================================================================
// 5. Que salga sola (lo usa index.js)
// =====================================================================

// En un proceso aparte: leer y revisar copias puede tardar (más si Drive tiene que bajarlas) y
// mientras tanto CaDI no contestaría. windowsHide evita que Windows abra una ventana vacía.
const copiarAparte = () =>
  new Promise((resolve, reject) => {
    execFile(process.execPath, [path.join(AQUI, 'respaldar.js'), '--json'], { windowsHide: true, timeout: 15 * 60_000, maxBuffer: 4 * 1024 * 1024 }, (err, salida) => {
      try {
        const r = JSON.parse(salida.trim().split(/\r?\n/).at(-1)); // dotenv escribe su propia línea antes
        if (r.error) reject(new Error(r.error));
        else resolve(r);
      } catch {
        reject(err || new Error('la copia no devolvió un resultado'));
      }
    });
  });

/**
 * Se fija cada media hora si ya pasó la semana; la primera vez, a los 2 minutos de arrancar, así
 * se pone al día si la compu estuvo apagada. La fecha sale de la última copia que hay en la
 * carpeta: si alguien la borra, vuelve a hacer una.
 * `avisar(texto)` se llama si falla 3 veces seguidas (una sola vez) o si a la copia nueva le falta
 * algo. Si devuelve false (por ejemplo, sin conexión), el aviso se vuelve a intentar.
 */
export function programarRespaldo({ carpeta, dias, logger, avisar = async () => true, copiar = copiarAparte, primeraMs = 2 * 60_000, cadaMs = 30 * 60_000 }) {
  const estado = { activo: !!carpeta, ultima: null, error: null };
  if (!carpeta) return { estado: () => estado, revisar: async () => {}, frenar() {} };

  let ocupado = false;
  let fallas = 0;
  let aviso = null;
  async function revisar() {
    if (ocupado) return;
    ocupado = true;
    try {
      const hay = fs.existsSync(carpeta) ? listarCopias(carpeta) : [];
      if (hay.length) estado.ultima = fechaHoraLarga(hay[0].ts);
      if (!tocaCopia(hay, dias)) {
        // Hay una copia reciente, quizás hecha a mano después de una falla
        fallas = 0;
        estado.error = null;
        return;
      }
      const r = await copiar();
      fallas = 0;
      estado.error = null;
      estado.ultima = fechaHoraLarga(listarCopias(carpeta)[0]?.ts ?? ahoraSeg());
      logger.info({ copia: r.nombre, mensajes: r.mensajes, tamañoMB: r.tamañoMB, copias: r.quedan.length, borradas: r.borradas.length }, '💾 Copia de seguridad de la memoria hecha');
      if (Object.keys(r.faltan).length) {
        const que = faltantesATexto(r.faltan);
        logger.warn({ anterior: r.anterior, faltan: r.faltan }, '💾 La copia nueva no tiene cosas que la anterior sí');
        aviso = `💾 Ojo con mi memoria: a la copia de hoy le falta algo que la anterior sí tenía (${que}).\n\nLa anterior (${r.anterior}) queda guardada. Cómo volver a ella está en el README, en "Volver a una copia".`;
      }
    } catch (err) {
      fallas++;
      estado.error = err.message;
      logger.warn({ motivo: err.message, fallas }, '💾 No se pudo hacer la copia de seguridad (reintento en un rato)');
      if (fallas === 3) aviso = `💾 No estoy pudiendo guardar la copia de seguridad de mi memoria: ${err.message}.\n\nSigo probando cada media hora.`;
    } finally {
      if (aviso && (await avisar(aviso).catch(() => false)) !== false) aviso = null;
      ocupado = false;
    }
  }
  const primera = setTimeout(revisar, primeraMs);
  const siempre = setInterval(revisar, cadaMs);
  primera.unref();
  siempre.unref();
  logger.info(`💾 Copia de seguridad activa: cada ${dias} días en ${carpeta}`);
  return {
    estado: () => estado,
    revisar,
    frenar() {
      clearTimeout(primera);
      clearInterval(siempre);
    },
  };
}
