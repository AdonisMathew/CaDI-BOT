// Pruebas de periodo.js (resúmenes de un período). Correr con: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { comprimirPeriodo, detectarPedidoDeResumen, esRuido, periodoATexto } from '../periodo.js';
import { abrirMemoria, horaCorta, localASeg, relojLocal } from '../memoria.js';

const H = 3600;
const local = (dia, hora, min = 0) => localASeg(2026, 12, dia, hora, min); // diciembre de 2026, hora de Tucumán
const AHORA = local(12, 21); // sábado 12/12/2026 a las 21:00
const reloj = relojLocal(AHORA);
const detectar = (texto, r = reloj) => detectarPedidoDeResumen(texto, r);

test('reconoce los pedidos de resumen y el período que piden', () => {
  // Pedidos parecidos a los que hubo en el grupo
  const casos = [
    ['CaDI resumen', 3 * H],
    ['cadi resumen', 3 * H],
    ['Resumen CaDI', 3 * H],
    ['CaDi resumen de la charla', 3 * H],
    ['CaDI resumen? estaba ocupada', 3 * H],
    ['CaDI hablaron una banda, me resumen?', 3 * H],
    ['CaDI qué me perdí?', 3 * H],
    ['CaDI resumen de las últimas 4 horas', 4 * H],
    ['CaDI, resumen de las últimas 3 horas', 3 * H],
    ['CaDI resumen para Juan de las últimas 3 horas', 3 * H],
    ['Cadi resumen de la última hora', H],
    ['CaDI resumen de las últimas dos horas', 2 * H],
    ['CaDI quiero un resumen preciso de lo que se habló en la última hora', H],
    ['CaDi dame un resumen de este chat de las últimas 4 horas', 4 * H],
    ['CaDI de qué estuvimos hablando los útlimos 5 minutos?', 5 * 60],
    ['CaDI resumen de la última media hora', H / 2],
  ];
  for (const [texto, duracion] of casos) {
    const p = detectar(texto);
    assert.ok(p, texto);
    assert.equal(p.tipo, 'rango', texto);
    assert.equal(p.hasta, AHORA, texto);
    assert.equal(p.hasta - p.desde, duracion, texto);
  }
  assert.match(detectar('CaDI resumen').etiqueta, /no dijeron de cuándo/);
});

test('entiende "los últimos N mensajes"', () => {
  const casos = [
    ['Cadi, Lee los últimos 30 chats y resume', 30],
    ['CaDI resumen de los ult 100 msj', 100],
    ['CaDI resumen de 800 mensajes', 800],
    ['CaDI resuman 700 msj porfi', 700],
  ];
  for (const [texto, cantidad] of casos) {
    const p = detectar(texto);
    assert.equal(p?.tipo, 'ultimos', texto);
    assert.equal(p.cantidad, cantidad, texto);
  }
});

test('días, partes del día y horas, en la hora de Tucumán', () => {
  const casos = [
    ['CaDI resumen de hoy', local(12, 0), AHORA, 'hoy'],
    ['CaDI qué pasó ayer en el grupo?', local(11, 0), local(12, 0), 'ayer'],
    ['CaDI resumen de anoche', local(11, 20), local(12, 6), 'anoche'],
    ['CaDI resumen de esta tarde', local(12, 12), local(12, 20), 'esta tarde'],
    ['CaDI resumen de ayer a la noche', local(11, 20), local(12, 6), 'ayer a la noche'],
    ['CaDI resumen desde las 15', local(12, 15), AHORA, 'desde las 15:00'],
    ['CaDI resumen desde las 3 de la tarde', local(12, 15), AHORA, 'desde las 15:00'],
    ['CaDI resumen desde las 23', local(11, 23), AHORA, 'desde las 23:00'], // hoy todavía no fueron las 23
  ];
  for (const [texto, desde, hasta, etiqueta] of casos) {
    const p = detectar(texto);
    assert.ok(p, texto);
    assert.deepEqual([p.desde, p.hasta, p.etiqueta], [desde, hasta, etiqueta], texto);
  }
  // A la 1 de la mañana, "esta noche" es la que empezó ayer a las 20
  const p = detectar('CaDI resumen de esta noche', relojLocal(local(13, 1)));
  assert.deepEqual([p.desde, p.hasta], [local(12, 20), local(13, 1)]);
});

test('los períodos largos se recortan a 7 días y lo avisa', () => {
  const p = detectar('CaDI resumen de los últimos 60 días');
  assert.equal(p.hasta - p.desde, 7 * 24 * H);
  assert.match(p.aviso, /los últimos 60 días/);
  const m = detectar('CaDI me das un resumen de lo que se habló el mes pasado?');
  assert.equal(m.etiqueta, 'el mes pasado');
  // Del 1/11 al 1/12 son 30 días: quedan los últimos 7 de ese mes
  assert.deepEqual([m.desde, m.hasta], [local(1, 0) - 7 * 24 * H, local(1, 0)]);
  assert.match(m.aviso, /el mes pasado/);
});

test('"desde el último resumen" y "desde acá" quedan para la memoria', () => {
  assert.equal(detectar('CaDi resumen porfa desde el ultimo resumen').tipo, 'desdeUltimoResumen');
  assert.equal(detectar('CaDI resumen desde acá').tipo, 'desdeCitado');
});

test('no confunde otras cosas con un pedido de resumen', () => {
  const noSon = [
    'Resumen: Fulana sale a bailar y nadie la para', // alguien que resume
    'Resumime la segunda guerra mundial con todos los acontecimientos más importantes',
    'CaDI resumime la peli que vimos',
    'CaDI me resumís el audio?',
    'CaDI resumí este mensaje',
    'en resumen, sos un caso perdido',
    'Lo resumí yo ayer',
    'Me encanta que hagamos resúmenes jajaja',
    'paradoja de zeno resumida',
    'Que porcentaje de exactitud le das al resumen?',
    'De qué estás hablando? Te vas de la casa cadi?',
    'CaDI qué pasó con Boca?',
    'Creo que paso por hoy',
    'y quizás los 2kg que perdí en dos semanas',
    'CaDI quiénes tienen cookies de los últimos 60 días?', // eso es una búsqueda, no un resumen
    'Vamos al cadi hoy',
    '',
  ];
  for (const texto of noSon) assert.equal(detectar(texto), null, texto);
});

test('el ruido no entra al resumen', () => {
  for (const t of ['[sticker]', '[multimedia]', '[audio de voz]', 'jajajaja', 'JAJSJSJ', 'xd', 'ok', '?', '👍', '']) {
    assert.equal(esRuido(t), true, t);
  }
  for (const t of ['[foto] mirá el perro', 'jaja qué boludo', 'mañana asado', 'no']) {
    assert.equal(esRuido(t), t === 'no', t);
  }
});

// Un período inventado: 600 mensajes en 4 horas, con stickers y risas en el medio
function periodoDePrueba(desde, { cantidad = 600, duracion = 4 * H } = {}) {
  const autores = ['Ana', 'Beto', 'Caro', 'Dani', 'Eli'];
  const filas = [];
  for (let i = 0; i < cantidad; i++) {
    const ts = desde + Math.floor((i * duracion) / cantidad);
    const autor = autores[(i * 7) % autores.length];
    let texto = `mensaje ${i} de ${autor} sobre el tema ${Math.floor(i / 50)}`.padEnd(20 + ((i * 37) % 120), '.');
    if (i % 9 === 0) texto = '[sticker]';
    if (i % 11 === 0) texto = 'jajajaja';
    filas.push({ ts, autor, texto, es_bot: 0 });
  }
  return filas;
}

test('comprime todo el período sin pasarse del máximo y sin perder tramos', () => {
  const desde = AHORA - 4 * H;
  const filas = periodoDePrueba(desde);
  const c = comprimirPeriodo(filas, { maxCaracteres: 3000 });
  const texto = periodoATexto(c.items, horaCorta);
  assert.ok(texto.length <= 3000, `se pasó: ${texto.length}`);
  assert.equal(c.mensajes, 600);
  assert.ok(!/sticker|jajaja/.test(texto), 'quedó ruido');
  const lineas = c.items.filter((it) => !it.omitidos);
  // Cubre el principio y el final del período, no solo lo último
  assert.ok(lineas[0].ts < desde + H / 2, 'falta el principio');
  assert.ok(lineas[lineas.length - 1].ts > AHORA - H / 2, 'falta el final');
  // Cada hora del período tiene algo
  for (let h = 0; h < 4; h++) {
    assert.ok(lineas.some((l) => l.ts >= desde + h * H && l.ts < desde + (h + 1) * H), `hora ${h} vacía`);
  }
  assert.ok(c.items.some((it) => it.omitidos), 'debería marcar los salteados');
  // En orden
  const ts = c.items.map((it) => it.ts);
  assert.deepEqual(ts, [...ts].sort((a, b) => a - b));
});

test('un período chico va entero; junta los mensajes seguidos de la misma persona', () => {
  const t0 = AHORA - H;
  const filas = [
    { ts: t0, autor: 'Ana', texto: 'mañana hay asado', es_bot: 0 },
    { ts: t0 + 30, autor: 'Ana', texto: 'en lo de Beto', es_bot: 0 },
    { ts: t0 + 60, autor: 'Beto', texto: '[sticker]', es_bot: 0 },
    { ts: t0 + 90, autor: 'Beto', texto: 'dale, llevo carbón', es_bot: 0 },
  ];
  const c = comprimirPeriodo(filas);
  assert.deepEqual(
    c.items.map((it) => `${it.autor}: ${it.texto}`),
    ['Ana: mañana hay asado / en lo de Beto', 'Beto: dale, llevo carbón']
  );
  assert.equal(c.conTexto, 3);
});

// ---------------------------------------------------------------------
// Con la memoria de verdad (una base temporal)
// ---------------------------------------------------------------------

function memoriaDePrueba() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cadi-periodo-'));
  const silencio = { info() {}, warn() {}, error() {} };
  const memoria = abrirMemoria({ archivo: path.join(dir, 'prueba.db'), logger: silencio });
  return {
    memoria,
    cerrar() {
      memoria.cerrar();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
const CHAT = '120000000000000001@g.us';

test('memoria.periodo trae todo el período pedido, sin el mensaje que lo pidió', () => {
  const { memoria, cerrar } = memoriaDePrueba();
  try {
    const filas = periodoDePrueba(AHORA - 6 * H, { cantidad: 900, duracion: 6 * H });
    filas.forEach((f, i) => memoria.guardarMensaje({ waId: `m${i}`, chat: CHAT, autor: f.autor, texto: f.texto, ts: f.ts }));
    memoria.guardarMensaje({ waId: 'pedido', chat: CHAT, autor: 'Ana', texto: 'CaDI resumen de las últimas 4 horas', ts: AHORA });

    const p = memoria.periodo(CHAT, detectar('CaDI resumen de las últimas 4 horas'), { excluirWaId: 'pedido', ahora: AHORA, maxCaracteres: 4000 });
    assert.equal(p.etiqueta, 'las últimas 4 horas');
    assert.deepEqual([p.desde, p.hasta], [AHORA - 4 * H, AHORA]);
    assert.equal(p.mensajes, 600); // los de las últimas 4 horas, sin el pedido
    const lineas = p.items.filter((it) => !it.omitidos);
    assert.ok(lineas.every((l) => l.ts >= AHORA - 4 * H && l.ts < AHORA));
    assert.ok(lineas[0].ts < AHORA - 3.5 * H, 'falta el principio del período');
    assert.ok(!lineas.some((l) => /CaDI resumen/.test(l.texto)), 'se coló el pedido');

    const u = memoria.periodo(CHAT, detectar('CaDI resumen de los últimos 50 mensajes'), { excluirWaId: 'pedido', ahora: AHORA });
    assert.equal(u.mensajes, 50);
  } finally {
    cerrar();
  }
});

test('"desde el último resumen" arranca en la respuesta de CaDI al pedido anterior', () => {
  const { memoria, cerrar } = memoriaDePrueba();
  try {
    const g = (waId, autor, texto, ts, esBot = false) => memoria.guardarMensaje({ waId, chat: CHAT, autor, texto, ts, esBot });
    g('a', 'Ana', 'CaDI resumen', AHORA - 5 * H);
    g('b', 'CaDI', 'Hablaron de todo y de nada.', AHORA - 5 * H + 20, true);
    g('c', 'Beto', 'arrancamos de nuevo', AHORA - 4 * H);
    g('d', 'Caro', 'CaDI resumen', AHORA - 2 * H); // el último pedido
    g('e', 'CaDI', 'Nada nuevo bajo el sol.', AHORA - 2 * H + 15, true);
    g('f', 'Dani', 'después del resumen', AHORA - H);
    g('pedido', 'Eli', 'CaDi resumen porfa desde el ultimo resumen', AHORA);

    const p = memoria.periodo(CHAT, detectar('CaDi resumen porfa desde el ultimo resumen'), { excluirWaId: 'pedido', ahora: AHORA });
    assert.equal(p.desde, AHORA - 2 * H + 15);
    assert.match(p.etiqueta, /desde el último resumen/);
    assert.deepEqual(p.items.map((it) => it.texto), ['Nada nuevo bajo el sol.', 'después del resumen']);

    // Respondiendo a un mensaje: "desde acá" arranca en ese mensaje
    const c = memoria.periodo(CHAT, detectar('CaDI resumen desde acá'), { excluirWaId: 'pedido', citadoWaId: 'c', ahora: AHORA });
    assert.equal(c.desde, AHORA - 4 * H);
    // Sin mensaje citado, las últimas 3 horas
    const s = memoria.periodo(CHAT, detectar('CaDI resumen desde acá'), { excluirWaId: 'pedido', ahora: AHORA });
    assert.equal(s.desde, AHORA - 3 * H);
  } finally {
    cerrar();
  }
});

test('Buscar en el historial sin palabras clave cubre todo el rango, no solo el final', () => {
  const { memoria, cerrar } = memoriaDePrueba();
  try {
    const filas = periodoDePrueba(AHORA - 4 * H, { cantidad: 2000, duracion: 4 * H });
    filas[1].texto = 'ARRANQUE: este es el primer tema largo del período y tiene que aparecer en el resultado aunque haya miles de mensajes después de él'.padEnd(150, '.');
    filas.forEach((f, i) => memoria.guardarMensaje({ waId: `m${i}`, chat: CHAT, autor: f.autor, texto: f.texto, ts: f.ts }));
    const r = memoria.buscar(CHAT, { desde: AHORA - 4 * H, hasta: AHORA });
    assert.equal(r.total, 2000);
    assert.match(r.texto, /ARRANQUE/);
    assert.match(r.texto, /todo el período comprimido/);
    assert.ok(r.texto.length < 3800, `muy largo: ${r.texto.length}`);
    // Con palabras clave sigue buscando como antes
    const k = memoria.buscar(CHAT, { consulta: 'arranque', desde: AHORA - 4 * H, hasta: AHORA });
    assert.equal(k.total, 1);
  } finally {
    cerrar();
  }
});
