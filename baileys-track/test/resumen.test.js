import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { charlaCompacta, enPartes, mensajeResumen, nombresCortos, promptParte, promptResumen, rematesDe, separarPedido } from '../resumen.js';
import { detectarPedidoDeResumen } from '../periodo.js';
import { abrirMemoria, fechaISO, relojLocal } from '../memoria.js';

const hora = (ts) => `h${ts}`;
const item = (ts, autor, texto, esBot = false) => ({ ts, autor, texto, esBot });
const pedido = (texto) => detectarPedidoDeResumen(texto, relojLocal(1_797_000_000), { nombre: 'CaDI' });

test('la charla compacta lleva la hora cada tanto y los nombres cortos', () => {
  const { texto, autores } = charlaCompacta(
    [item(0, '𝕽𝖆𝖒𝖎𝖗𝖔', 'hola'), item(60, 'Carla Gómez', 'qué hacen'), item(700, 'CaDI', 'Observo.', true), { omitidos: 4, ts: 800 }],
    hora
  );
  assert.equal(texto, '(h0)\nRamiro: hola\nCarla: qué hacen\n(h700)\nCaDI: Observo.\n… (4 mensajes más)');
  assert.deepEqual(autores, ['Ramiro', 'Carla']);
});

test('con dos personas del mismo nombre va el nombre entero', () => {
  const n = nombresCortos(['Carla Gómez', 'Carla Ruiz', 'Beto Díaz']);
  assert.deepEqual([...n.values()], ['Carla Gómez', 'Carla Ruiz', 'Beto']);
});

test('los resúmenes anteriores no llegan al modelo, y lo demás va completo', () => {
  const { texto } = charlaCompacta(
    [item(0, 'Carla', 'empecé terapia'), item(1, 'Beto', 'vamos al cine'), item(2, 'CaDI', '*En general:* charla de cine.', true)],
    hora
  );
  assert.equal(texto, '(h0)\nCarla: empecé terapia\nBeto: vamos al cine');
});

test('una charla larga se parte sin perder ni cortar renglones', () => {
  const lineas = Array.from({ length: 900 }, (_, i) => `Beto: este es el mensaje número ${i}`);
  const partes = enPartes(lineas.join('\n'));
  assert.equal(partes.length, 5);
  const largos = partes.map((p) => p.length);
  assert.ok(Math.max(...largos) < 1.3 * Math.min(...largos), largos.join());
  assert.deepEqual(partes.join('\n').split('\n'), lineas);
  assert.equal(enPartes('corta').length, 1);
});

test('los pedidos llevan la charla, las palabras del pedido y los remates usados', () => {
  const p = promptResumen('Beto: hola', { pedido: 'resumen cortito', etiqueta: 'hoy', mensajes: 12, remates: ['Leí todo.'] });
  assert.match(p, /"resumen cortito"/);
  assert.match(p, /hoy, 12 mensajes/);
  assert.match(p, /"Leí todo\."/);
  assert.ok(p.endsWith('CHARLA\nBeto: hola'));
  assert.match(promptResumen('x', { etiqueta: 'hoy', mensajes: 1, conNotas: true }), /NOTAS\nx$/);
  assert.match(promptParte('x', { parte: 2, partes: 3 }), /tramo 2 de 3/);
});

const fuente = 'Carla: el sábado a las 21:30 cenamos en lo de Beto\nBeto: dale, pongo $5000\nCarla: "hoy no salgo"';
const responde = (extra = {}) =>
  JSON.stringify({
    general: 'organizaron una cena para el sábado',
    puntos: [{ tema: 'cena', texto: 'Carla propuso cenar en lo de Beto y Beto aceptó' }],
    pendiente: 'confirmar la cena del sábado a las 21:30',
    seria: false,
    remate: 'Van a comer juntos. Lo voy a registrar como un logro!',
    ...extra,
  });
const armar = (extra, opciones) => mensajeResumen(responde(extra), { fuente, personas: ['Carla Gómez', 'Beto', 'Ramiro'], ...opciones });

test('el resumen sale siempre con la misma forma', () => {
  assert.equal(
    armar(),
    '*En general:* organizaron una cena para el sábado.\n\n• *Cena:* Carla propuso cenar en lo de Beto y Beto aceptó.\n• *Quedó abierto:* confirmar la cena del sábado a las 21:30.\n\nVan a comer juntos. Lo voy a registrar como un logro.'
  );
  assert.ok(armar({}, { aviso: 'Cubre solo 7 días.' }).startsWith('(Cubre solo 7 días.)\n\n*En general:*'));
});

test('si la charla fue seria, o el remate nombra a alguien, va sin remate', () => {
  for (const extra of [{ seria: true }, { remate: 'Beto sigue sin aprender.' }]) assert.ok(armar(extra).endsWith('21:30.'));
});

test('un remate repetido no vuelve a salir', () => {
  assert.ok(armar({}, { remates: ['Van a comer juntos. Lo voy a registrar como un logro.'] }).endsWith('21:30.'));
  assert.ok(armar({}, { remates: ['Otro remate.'] }).endsWith('un logro.'));
});

test('se saca lo inventado y a quien no aparece en la charla', () => {
  const puntos = [
    { tema: 'Plata', texto: 'Beto pone $9000 para la cena' },
    { tema: 'Viaje', texto: 'Ramiro se va de viaje la otra semana' },
    { tema: 'Cena', texto: 'Cenan el sábado a las 21:30' },
    { tema: 'cena', texto: 'Cenan el sábado otra vez, repetido' },
  ];
  const m = armar({ puntos, pendiente: 'reunirse a las 23:15' });
  assert.equal((m.match(/•/g) || []).length, 1);
  assert.match(m, /• \*Cena:\* Cenan el sábado a las 21:30\./);
  assert.doesNotMatch(m, /Quedó abierto/);
});

test('las comillas quedan solo si alguien lo dijo así, y nadie queda etiquetado', () => {
  const m = armar({ puntos: [{ tema: 'Salida', texto: '@Carla dijo "hoy no salgo" y Beto contestó "qué lástima"' }] });
  assert.match(m, /Carla dijo "hoy no salgo" y Beto contestó qué lástima\./);
  assert.ok(!m.includes('@'));
});

test('una respuesta que no sirve da null', () => {
  for (const r of ['', 'Hubo una charla linda.', '{"general": "", "puntos": []}', undefined]) assert.equal(mensajeResumen(r, { fuente }), null);
});

test('los remates anteriores se leen de los resúmenes mandados', () => {
  assert.deepEqual(rematesDe([armar(), armar({ seria: true }), 'otra cosa']), ['Van a comer juntos. Lo voy a registrar como un logro.']);
});

test('un kilo son mil mensajes', () => {
  assert.equal(pedido('CaDI, resumen del último kilo de mensajes?').cantidad, 1000);
  const tres = pedido('CaDI resumí los últimos 3kg de conversación');
  assert.equal(tres.cantidad, 1000);
  assert.match(tres.aviso, /3000/);
  assert.equal(pedido('CaDI resumen del kilo de pan que compré ayer')?.tipo, 'rango'); // "ayer", no mil mensajes
});

test('contar lo que CaDI hace no es pedirle un resumen', () => {
  assert.equal(pedido('- CaDI ya contesta\n- CaDI genera un resumen de los mensajes\n\nfalta probarlo'), null);
  assert.equal(pedido('CaDI genera un resumen de los mensajes cada hora'), null);
  assert.ok(pedido('CaDI generá un resumen de los mensajes'));
  assert.ok(pedido('CaDI resumen'));
});

test('un pedido doble se separa, en cualquier orden', () => {
  const separar = (t) => separarPedido(t, pedido);
  const a = separar('CaDI resumen de hoy y armá una encuesta');
  assert.deepEqual([a.resumen, a.resto, a.pedido.etiqueta], ['CaDI resumen de hoy', 'CaDI, armá una encuesta', 'hoy']);
  const b = separar('CaDI armá una encuesta del finde y después haceme un resumen de hoy');
  assert.deepEqual([b.resumen, b.resto], ['CaDI, haceme un resumen de hoy', 'CaDI armá una encuesta del finde']);
  const c = separar('CaDI armá una encuesta y haceme un resumen de hoy');
  assert.deepEqual([c.resumen, c.resto], ['CaDI, haceme un resumen de hoy', 'CaDI armá una encuesta']);
  for (const t of ['CaDI resumen de hoy y de ayer', 'CaDI resumen de la encuesta', 'CaDI resumen']) assert.equal(separar(t), null);
});

test('en varios días usa los resúmenes diarios y no repite esa charla', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cadi-resumen-'));
  const memoria = abrirMemoria({ archivo: path.join(dir, 'prueba.db'), logger: { info() {}, warn() {}, error() {} } });
  try {
    const ahora = Math.floor(Date.now() / 1000);
    const chat = '1@g.us';
    const guardar = (dias, texto, n) => memoria.guardarMensaje({ waId: `m${n}`, chat, autorJid: 'a@s.whatsapp.net', autor: 'Carla', texto, ts: ahora - dias * 86400 - 60, esBot: false });
    guardar(3, 'charla vieja sin resumen', 1);
    guardar(1, 'charla de ayer que ya tiene resumen', 2);
    guardar(0, 'charla de recién', 3);
    memoria.guardarResumen(chat, fechaISO(ahora - 86400 - 60), 1, 'Ayer hablaron de plantas.');
    const rango = { tipo: 'rango', desde: ahora - 5 * 86400, hasta: ahora, etiqueta: 'los últimos 5 días' };
    const p = memoria.periodo(chat, rango, { maxCaracteres: 5000, conGuardados: true });
    assert.deepEqual(p.guardados.map((g) => g.texto), ['Ayer hablaron de plantas.']);
    assert.deepEqual(p.items.map((i) => i.texto), ['charla vieja sin resumen', 'charla de recién']);
    assert.equal(p.mensajes, 3);
    // Como antes si no lo piden, o si es un período corto
    assert.equal(memoria.periodo(chat, rango, { maxCaracteres: 5000 }).items.length, 3);
  } finally {
    memoria.cerrar();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
