// Pruebas de la copia de seguridad (respaldo.js), siempre con bases inventadas en una carpeta
// temporal. Correr con: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { abrirMemoria, ahoraSeg } from '../memoria.js';
import { faltantesATexto, hacerCopia, listarCopias, loQueLeFalta, programarRespaldo, restaurarCopia, revisarCopia, rotar, tocaCopia } from '../respaldo.js';

const CHAT = '120000000000000001@g.us';
const SEMANA = 7 * 86400;
const HOY = ahoraSeg();
const silencio = { info() {}, warn() {}, error() {} };

// Una "compu" de prueba: la base de CaDI y la carpeta que subiría Drive
function escenario(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cadi-respaldo-'));
  const archivo = path.join(dir, 'data', 'cadi.db');
  const carpeta = path.join(dir, 'Documentos', 'Copias de CaDI');
  fs.mkdirSync(path.dirname(carpeta));
  const abiertas = [];
  const abrir = (cual = archivo) => {
    const m = abrirMemoria({ archivo: cual, logger: silencio });
    abiertas.push(m);
    return m;
  };
  t.after(() => {
    abiertas.forEach((m) => m.cerrar());
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const copiar = (semana, copias = 2) => hacerCopia({ archivo, carpeta, copias, ahora: HOY + semana * SEMANA });
  const vaciar = () => ['', '-wal', '-shm'].forEach((l) => fs.rmSync(archivo + l, { force: true }));
  return { dir, archivo, carpeta, abrir, copiar, vaciar, nombres: () => listarCopias(carpeta).map((c) => c.nombre) };
}

const decir = (m, id, texto = `mensaje ${id}`) => m.guardarMensaje({ waId: id, chat: CHAT, autor: 'Ana', texto, ts: HOY });

test('con CaDI andando, la copia trae también lo último que se escribió', (t) => {
  const e = escenario(t);
  const m = e.abrir();
  for (let i = 0; i < 50; i++) decir(m, `a${i}`, `el carbón número ${i}`);
  m.guardarNota(CHAT, 'el asado es el sábado', 'Ana');
  // Lo recién escrito está en el -wal: copiando solo cadi.db se perdería
  assert.ok(fs.statSync(`${e.archivo}-wal`).size > 0);

  const r = e.copiar(0);
  assert.equal(r.mensajes, 50);
  assert.equal(r.notas, 1);
  assert.deepEqual(fs.readdirSync(e.carpeta), [r.nombre], 'en la carpeta queda un solo archivo, completo');
  assert.deepEqual(fs.readdirSync(path.dirname(e.archivo)).filter((n) => n.includes('tmp')), [], 'sin restos al lado de la base');

  decir(m, 'despues'); // CaDI sigue escribiendo como si nada
  const copia = e.abrir(path.join(e.carpeta, r.nombre));
  assert.equal(copia.buscar(CHAT, { consulta: 'carbon' }).total, 15, 'la búsqueda funciona en la copia');
  assert.equal(copia.estadisticas().mensajes, 50);
});

test('borra las viejas cuando todo lo suyo está en una más nueva', (t) => {
  const e = escenario(t);
  const m = e.abrir();
  for (let s = 0; s < 5; s++) {
    decir(m, `semana${s}`);
    e.copiar(s);
  }
  const quedan = e.nombres();
  assert.equal(quedan.length, 2);
  assert.equal(revisarCopia(path.join(e.carpeta, quedan[0])).mensajes, 5, 'la más nueva tiene lo de las cinco semanas');
});

test('si la base se vacía, la última copia buena no se borra nunca y se avisa', (t) => {
  const e = escenario(t);
  const m = e.abrir();
  for (let i = 0; i < 20; i++) decir(m, `a${i}`);
  e.copiar(0);
  decir(m, 'a20');
  const buena = e.copiar(1);
  m.cerrar();
  e.vaciar();

  const nueva = e.abrir();
  decir(nueva, 'b0');
  const r = e.copiar(2);
  assert.deepEqual(r.faltan, { mensajes: 21 });
  assert.equal(faltantesATexto(r.faltan), '21 mensajes');
  for (let s = 3; s < 9; s++) {
    decir(nueva, `b${s}`);
    assert.deepEqual(e.copiar(s).faltan, {}, 'avisa una vez, no todas las semanas');
  }
  assert.equal(e.nombres().length, 3, 'las 2 últimas y la buena');
  assert.ok(e.nombres().includes(buena.nombre));
});

test('si falta una sola nota, la copia vieja se queda', (t) => {
  const e = escenario(t);
  const m = e.abrir();
  decir(m, 'a');
  m.guardarNota(CHAT, 'el cumple de Ana es el 12 de marzo');
  const primera = e.copiar(0);
  m.cerrar();
  e.vaciar();
  const otra = e.abrir();
  decir(otra, 'a');
  otra.guardarNota(CHAT, 'esta nota es otra, con el mismo número');
  e.copiar(1);
  const r = e.copiar(2);
  assert.deepEqual(r.conAlgoUnico, [primera.nombre]);
});

test('lo que alguien pidió borrar o editar no frena la rotación', (t) => {
  const e = escenario(t);
  const m = e.abrir();
  decir(m, 'a');
  decir(m, 'b');
  const { id } = m.guardarNota(CHAT, 'una nota');
  m.guardarMensaje({ waId: 'viejo', chat: CHAT, autor: 'Ana', texto: 'de hace un año', ts: HOY - 365 * 86400 });
  e.copiar(0);
  assert.equal(m.borrarMensaje(CHAT, 'a'), true);
  assert.equal(m.borrarMensaje(CHAT, 'no-existe'), false);
  assert.equal(m.borrarNota(CHAT, id), true);
  assert.equal(m.borrarNota(CHAT, id), false);
  m.editarMensaje(CHAT, 'b', 'corregido');
  assert.equal(m.purgar(180), 1);
  assert.deepEqual(e.copiar(1).faltan, {});
  assert.deepEqual(e.copiar(2).conAlgoUnico, []);
  assert.equal(e.nombres().length, 2);
});

test('una copia dañada no cuenta como respaldo de otra, ni se borra', (t) => {
  const e = escenario(t);
  const m = e.abrir();
  for (let i = 0; i < 300; i++) decir(m, `a${i}`);
  const buena = e.copiar(0);
  const rota = e.copiar(1);
  const ruta = path.join(e.carpeta, rota.nombre);
  const bytes = fs.readFileSync(ruta);
  bytes.fill(7, 4096, 40960);
  fs.writeFileSync(ruta, bytes);
  assert.equal(revisarCopia(ruta).sana, false);
  assert.deepEqual(rotar(e.carpeta, 1).borradas, [], 'la buena no se borra por estar "cubierta" por una rota');
  assert.ok(e.nombres().includes(buena.nombre));
  assert.deepEqual(rotar(e.carpeta, 1).conAlgoUnico, [buena.nombre]);
});

test('si la base está dañada no hay copia nueva y las anteriores quedan', (t) => {
  const e = escenario(t);
  const m = e.abrir();
  for (let i = 0; i < 300; i++) decir(m, `a${i}`);
  e.copiar(0);
  m.cerrar();
  const bytes = fs.readFileSync(e.archivo);
  bytes.fill(7, 4096, 40960);
  fs.writeFileSync(e.archivo, bytes);
  assert.throws(() => e.copiar(1));
  assert.equal(e.nombres().length, 1);
  assert.equal(fs.readdirSync(e.carpeta).length, 1);
  assert.equal(fs.readdirSync(path.dirname(e.archivo)).filter((n) => n.includes('tmp')).length, 0);
});

test('sin la carpeta o sin base, falla sin inventar nada', (t) => {
  const e = escenario(t);
  assert.throws(() => e.copiar(0), /no existe/);
  assert.equal(fs.existsSync(e.archivo), false, 'no crea una base vacía');
  const m = e.abrir();
  decir(m, 'a');
  const sinDisco = path.join(e.dir, 'Pendrive', 'CaDI');
  assert.throws(() => hacerCopia({ archivo: e.archivo, carpeta: sinDisco }), /no encuentro/);
  assert.equal(fs.existsSync(path.dirname(sinDisco)), false);
  assert.throws(() => hacerCopia({ archivo: e.archivo, carpeta: '' }), /RESPALDO_CARPETA/);
});

test('solo toca sus archivos: lo demás que haya en la carpeta queda', (t) => {
  const e = escenario(t);
  const m = e.abrir();
  decir(m, 'a');
  e.copiar(0);
  for (const n of ['fotos.zip', 'cadi-2020-01-01_10-00-00 (1).db', 'cadi.db']) fs.writeFileSync(path.join(e.carpeta, n), 'x');
  e.copiar(1);
  e.copiar(2);
  assert.equal(fs.readdirSync(e.carpeta).length, 2 + 3);
});

test('cuándo toca: a la semana, o si no hay ninguna', () => {
  const hace = (dias) => [{ ts: HOY - dias * 86400 }];
  assert.equal(tocaCopia([], 7, HOY), true);
  assert.equal(tocaCopia(hace(6), 7, HOY), false);
  assert.equal(tocaCopia(hace(8), 7, HOY), true);
  assert.equal(tocaCopia(hace(-400), 7, HOY), true, 'una fecha del futuro no frena las copias');
});

test('volver a una copia en una compu nueva', (t) => {
  const e = escenario(t);
  const m = e.abrir();
  for (let i = 0; i < 30; i++) decir(m, `a${i}`);
  const c = e.copiar(0);
  m.cerrar();
  const otra = path.join(e.dir, 'netbook', 'data', 'cadi.db');
  const r = restaurarCopia({ copia: path.join(e.carpeta, c.nombre), archivo: otra });
  assert.equal(r.hecho, true);
  assert.equal(r.aparte, null);
  const n = e.abrir(otra);
  assert.equal(n.estadisticas().mensajes, 30);
  assert.equal(decir(n, 'nuevo'), true);
  assert.equal(decir(n, 'a3'), false, 'sigue reconociendo los que ya tenía');
  assert.equal(revisarCopia(path.join(e.carpeta, c.nombre)).mensajes, 30, 'la copia queda intacta');
});

test('volver a una copia con una base dañada: la dañada queda aparte', (t) => {
  const e = escenario(t);
  const m = e.abrir();
  for (let i = 0; i < 30; i++) decir(m, `a${i}`);
  const c = e.copiar(0);
  m.cerrar();
  fs.writeFileSync(e.archivo, 'esto no es una base');
  const r = restaurarCopia({ copia: path.join(e.carpeta, c.nombre), archivo: e.archivo });
  assert.ok(r.actualDañada);
  assert.equal(fs.readFileSync(path.join(r.aparte, 'cadi.db'), 'utf8'), 'esto no es una base');
  assert.equal(e.abrir().estadisticas().mensajes, 30);
});

test('si la base actual tiene algo que la copia no, pregunta; con sumar quedan las dos', (t) => {
  const e = escenario(t);
  const m = e.abrir();
  for (let i = 0; i < 30; i++) decir(m, `a${i}`, `lo viejo ${i}`);
  m.guardarNota(CHAT, 'la nota de antes');
  m.guardarNota(CHAT, 'la que piden borrar');
  m.guardarResumen(CHAT, '2026-12-01', 1, 'resumen de antes');
  const c = path.join(e.carpeta, e.copiar(0).nombre);
  m.borrarMensaje(CHAT, 'a0');
  m.borrarNota(CHAT, 2);
  decir(m, 'nuevo', 'lo nuevo');
  t.mock.method(Date, 'now', () => (HOY + 3600) * 1000); // una hora después
  m.guardarNota(CHAT, 'la nota nueva'); // reusa el número de la borrada
  m.guardarResumen(CHAT, '2026-12-20', 1, 'resumen nuevo');
  m.cerrar();

  const antes = fs.readFileSync(e.archivo);
  const pregunta = restaurarCopia({ copia: c, archivo: e.archivo });
  assert.equal(pregunta.hecho, false);
  assert.deepEqual(pregunta.faltan, { mensajes: 1, notas: 1, resumenes: 1 });
  assert.deepEqual(fs.readFileSync(e.archivo), antes, 'no tocó nada');

  const r = restaurarCopia({ copia: c, archivo: e.archivo, modo: 'sumar' });
  assert.equal(r.hecho, true);
  const s = e.abrir();
  assert.deepEqual(s.notas(CHAT).map((n) => n.texto), ['la nota de antes', 'la nota nueva']);
  assert.equal(s.estadisticas().mensajes, 30, '29 de antes (uno lo borraron) y el nuevo');
  assert.equal(s.estadisticas().resumenes, 2);
  assert.equal(s.buscar(CHAT, { consulta: 'nuevo' }).total, 1, 'el buscador encuentra lo sumado');
  assert.deepEqual(loQueLeFalta(e.archivo, c), {}, 'no se perdió nada de la copia');
  assert.deepEqual(loQueLeFalta(e.archivo, path.join(r.aparte, 'cadi.db')), {}, 'ni de la base de antes');
});

test('con reemplazar queda la copia tal cual', (t) => {
  const e = escenario(t);
  const m = e.abrir();
  decir(m, 'a');
  const c = path.join(e.carpeta, e.copiar(0).nombre);
  decir(m, 'inventado');
  m.cerrar();
  restaurarCopia({ copia: c, archivo: e.archivo, modo: 'reemplazar' });
  assert.equal(e.abrir().estadisticas().mensajes, 1);
});

test('una copia dañada no se restaura', (t) => {
  const e = escenario(t);
  const m = e.abrir();
  decir(m, 'a');
  m.cerrar();
  const rota = path.join(e.dir, 'rota.db');
  fs.writeFileSync(rota, 'x');
  assert.throws(() => restaurarCopia({ copia: rota, archivo: e.archivo }), /no sirve/);
  assert.equal(e.abrir().estadisticas().mensajes, 1);
});

// El reloj del bridge, sin esperar: se llama a revisar() a mano
function programado(t, e, extra) {
  const avisos = [];
  const p = programarRespaldo({ carpeta: e.carpeta, dias: 7, logger: silencio, avisar: async (x) => void avisos.push(x), ...extra });
  t.after(() => p.frenar());
  return { p, avisos };
}

test('el bridge copia una vez y no repite hasta la semana siguiente', async (t) => {
  const e = escenario(t);
  decir(e.abrir(), 'a');
  let veces = 0;
  const { p, avisos } = programado(t, e, { copiar: async () => (veces++, e.copiar(0)) });
  await p.revisar();
  await p.revisar();
  assert.equal(veces, 1);
  assert.ok(p.estado().ultima);
  assert.equal(avisos.length, 0, 'si sale bien no molesta');
});

test('el bridge avisa una sola vez a la tercera falla, y reintenta el aviso si no salió', async (t) => {
  const e = escenario(t);
  const avisos = [];
  let hayConexion = false;
  const { p } = programado(t, e, {
    copiar: async () => { throw new Error('no encuentro la carpeta'); },
    avisar: async (x) => (hayConexion ? (avisos.push(x), true) : false),
  });
  for (let i = 0; i < 3; i++) await p.revisar();
  assert.equal(avisos.length, 0);
  hayConexion = true;
  for (let i = 0; i < 3; i++) await p.revisar();
  assert.equal(avisos.length, 1);
  assert.match(avisos[0], /no encuentro la carpeta/);
  assert.equal(p.estado().error, 'no encuentro la carpeta');
});

test('el bridge avisa si a la copia nueva le falta algo', async (t) => {
  const e = escenario(t);
  const { p, avisos } = programado(t, e, {
    copiar: async () => (fs.mkdirSync(e.carpeta, { recursive: true }), { nombre: 'n', anterior: 'cadi-x.db', faltan: { mensajes: 40, notas: 1 }, quedan: [], borradas: [] }),
  });
  await p.revisar();
  assert.match(avisos[0], /40 mensajes, 1 nota/);
});

test('sin RESPALDO_CARPETA queda apagada', async () => {
  const p = programarRespaldo({ carpeta: '', dias: 7, logger: silencio, copiar: () => assert.fail('no tiene que copiar') });
  await p.revisar();
  assert.equal(p.estado().activo, false);
});

test('git ignora las copias aunque queden dentro del repo', () => {
  const raiz = path.join(import.meta.dirname, '..', '..');
  for (const n of ['cadi-2026-12-27_15-30-05.db', 'cadi-2026-12-27_15-30-05.db.tmp', 'baileys-track/copias/cadi-2026-12-27_15-30-05.db']) {
    assert.equal(execFileSync('git', ['check-ignore', n], { cwd: raiz, encoding: 'utf8' }).trim(), n);
  }
});
