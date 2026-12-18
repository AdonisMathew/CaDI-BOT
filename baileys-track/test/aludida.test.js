// Pruebas de aludida.js. Correr con: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearDetectorDeNombre, crearDetectorDeAludida } from '../aludida.js';

const laLlaman = crearDetectorDeNombre('CaDI');

test('la llaman cuando el mensaje empieza con su nombre', () => {
  for (const t of [
    'CaDI resumen',
    'cadi ayuda',
    'Cadi, top 3 alfajores',
    '¿CaDI qué día es hoy?',
    '*CaDI* resumen',
    'CADI',
    'Cadi?',
    '  CaDI cerrá el grupo',
    'Hey CaDi, Matías está hackeado?',
    'Hola cadi como estás?',
    'che cadi',
    'Buenos días, CaDI',
  ]) {
    assert.equal(laLlaman(t), true, t);
  }
});

test('la llaman con el nombre después de una coma, al final', () => {
  for (const t of [
    'Hacé un evento para el sábado, CaDI',
    'qué opinás, cadi?',
    'Gracias, CaDI!',
    'Contame un chiste, CaDI 😂',
    'Hacé la encuesta, CaDI, y después el evento',
  ]) {
    assert.equal(laLlaman(t), true, t);
  }
});

test('la llaman en una pregunta que termina con su nombre', () => {
  for (const t of [
    'Cuántas letras hay aquí cadi?',
    'Puede ser que te actualizaron ahora CaDI?',
    'Mañana juega River, qué predicción das CaDI ?',
    'De qué año fue ese partido CaDI? Yo me refiero al de ayer',
  ]) {
    assert.equal(laLlaman(t), true, t);
  }
});

test('no la llaman cuando la pregunta es sobre la salida o sobre ella', () => {
  for (const t of [
    'Vamos al cadi?',
    'Sale cadi?',
    'Cuando hay otro cadi?',
    'Primera vez en cadi?',
    'Funcionó el @todos de cadi? les llegó la notificación?',
    'Por qué copa bot CaDI?',
    'Qué le pasa a CaDI?',
  ]) {
    assert.equal(laLlaman(t), false, t);
  }
});

test('no la llaman cuando "cadi" es la salida del grupo o se habla de ella', () => {
  for (const t of [
    'Sale cadi',
    'Vamos al Cadi en moto',
    'Es en el cadi',
    'Un cadi para despedir el año',
    'Nueva regla del Cadi: no pelear',
    'Te odia CaDI',
    'Está descansando CaDI',
    'Ya parecen el bot CaDI de tanto que duermen',
    'Bueno, cadi el sábado',
    '@Juan cadi dice que sos un capo',
    '- CaDI ya inicia sola\n- CaDI ya responde solo cuando le hablan\n- CaDI genera un resumen cada hora',
    '• CaDI 24/7',
    'CADI AWARDS',
    '🏆 *CADI AWARDS — NOVIEMBRE 2026* 🏆',
  ]) {
    assert.equal(laLlaman(t), false, t);
  }
});

test('no confunde palabras parecidas', () => {
  for (const t of ['cadista', 'Cadillac nuevo', 'vamos al cadillal', '', undefined]) {
    assert.equal(laLlaman(t), false, String(t));
  }
});

test('usa el nombre configurado y escapa sus signos', () => {
  const otro = crearDetectorDeNombre('Bot.Z');
  assert.equal(otro('Bot.Z resumen'), true);
  assert.equal(otro('BotXZ resumen'), false);
  assert.equal(crearDetectorDeNombre('')('CaDI resumen'), false);
});

const CADI = '100000000000001@lid';
const CADI_NUMERO = '5490000000001@s.whatsapp.net';
const JUAN = '100000000000002@lid';
const porQue = crearDetectorDeAludida({ nombre: 'CaDI', esCaDI: (jid) => jid === CADI || jid === CADI_NUMERO });

test('en privado siempre es para CaDI', () => {
  assert.equal(porQue({ esGrupo: false, texto: 'hola' }), 'privado');
});

test('en un grupo, etiquetarla con @ siempre cuenta', () => {
  assert.equal(porQue({ esGrupo: true, texto: '@100000000000001 cuánto es 2+2', mencionados: [CADI] }), 'etiqueta');
  assert.equal(porQue({ esGrupo: true, texto: 'saludá a @Juan', mencionados: [JUAN, CADI_NUMERO] }), 'etiqueta');
});

test('responder a un mensaje suyo cuenta si no etiquetan a nadie más', () => {
  assert.equal(porQue({ esGrupo: true, texto: 'y mañana?', respondeA: CADI }), 'respuesta');
  assert.equal(porQue({ esGrupo: true, texto: '@Juan mirá lo que dijo xd', mencionados: [JUAN], respondeA: CADI }), null);
  assert.equal(porQue({ esGrupo: true, texto: 'CaDI, sacá a @Juan', mencionados: [JUAN], respondeA: CADI }), 'nombre');
});

test('responder a otra persona no cuenta', () => {
  assert.equal(porQue({ esGrupo: true, texto: 'jajaja', respondeA: JUAN }), null);
});

test('en un grupo, el nombre cuenta solo como llamado', () => {
  assert.equal(porQue({ esGrupo: true, texto: 'CaDI resumen' }), 'nombre');
  assert.equal(porQue({ esGrupo: true, texto: 'Sale cadi' }), null);
});
