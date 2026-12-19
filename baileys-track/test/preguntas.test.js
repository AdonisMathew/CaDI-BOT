import test from 'node:test';
import assert from 'node:assert/strict';
import { notaDeEventos, pideEventos } from '../preguntas.js';

const HOY = '2026-12-18'; // viernes
const dias = (t, antes) => pideEventos(t, HOY, antes)?.dias.map((d) => d.iso.slice(8)).join(',') ?? null;

test('reconoce cuando preguntan qué hay para hacer, y para qué día', () => {
  assert.equal(dias('CaDI, qué eventos hay para hoy?'), '18');
  assert.equal(dias('qué hacemos esta noche'), '18');
  assert.equal(dias('hay algún plan para mañana?'), '19');
  assert.equal(dias('hay alguna feria el domingo a la mañana?'), '20');
  assert.equal(dias('a dónde podemos ir el finde'), '18,19,20');
  assert.equal(dias('qué recitales hay esta semana'), '18,19,20,21,22,23,24');
  assert.equal(dias('qué eventos hay?'), '18,19,20');
});

test('reconoce los lugares del grupo y el cine', () => {
  assert.equal(pideEventos('CaDI quién toca en Cuervo?', HOY).sitio, 'José Cuervo');
  assert.equal(pideEventos('hay algo en bailunga el sábado?', HOY).sitio, 'Bailunga');
  assert.equal(pideEventos('qué se estrena en el cine?', HOY).cine, true);
  assert.equal(pideEventos('qué pelis hay en el cine', HOY).cine, true);
  assert.equal(pideEventos('quién es Boris', HOY), null);
});

test('no se activa con pedidos ni charla parecida', () => {
  for (const t of ['creá un evento para el sábado a las 21', 'armame una juntada mañana', 'resumen de hoy', 'qué hora es', 'va a llover el sábado?', 'qué plan de celular me conviene', 'qué banda es esta', 'qué hay de comer hoy', 'qué obra social tenés', 'qué dijo Juan del cine', 'me voy a la feria', 'así que toca estudiar']) assert.equal(pideEventos(t, HOY), null, t);
});

test('"y el sábado?" vale solo si venían preguntando por eso', () => {
  assert.equal(dias('CaDI y el sábado?', ['CaDI qué eventos hay para hoy?']), '19');
  assert.equal(dias('CaDI y el sábado?', ['hola']), null);
});

test('la nota lleva lo publicado con su enlace, y solo lo del lugar si preguntan por uno', () => {
  const parrafos = [
    { dias: ['2026-12-18'], texto: 'A las 22 toca Arde Luna en José Cuervo.', url: 'https://diario.example/1', favorito: 'José Cuervo' },
    { dias: ['2026-12-18'], texto: 'Feria en la plaza desde las 18.', url: 'https://diario.example/2' },
  ];
  const todo = notaDeEventos(pideEventos('qué hay hoy?', HOY), { parrafos });
  assert.match(todo, /para el viernes 18;/);
  assert.match(todo, /- \(Viernes 18\) A las 22 toca Arde Luna en José Cuervo\. https:\/\/diario\.example\/1/);
  assert.match(todo, /Feria en la plaza/);
  assert.doesNotMatch(notaDeEventos(pideEventos('quién toca en cuervo hoy?', HOY), { parrafos }), /Feria/);
  const larga = notaDeEventos(pideEventos('qué hay hoy?', HOY), { parrafos: Array(40).fill(parrafos[0]) }, { maxCaracteres: 500 });
  assert.ok(larga.split('\n').length < 8);
});

test('de hoy deja afuera lo que ya empezó, y lo del grupo va primero y sin repetir', () => {
  const p = (texto, favorito) => ({ dias: [HOY], texto, url: 'https://diario.example/1', favorito });
  const parrafos = [
    p('La banda actuará a las 22 en La Taberna de Saturno', 'La Taberna de Saturno'), p('A las 22, la misma banda estará en La Taberna de Saturno', 'La Taberna de Saturno'),
    p('después de la medianoche toca Izquierda Cero en José Cuervo', 'José Cuervo'), p('Taller de canto, a las 21:00, en el Teatro Norte'), p('Exposición de pesebres, a las 18:00'),
    p('Feria navideña en la plaza desde las 20'), p('Feria de la mañana, de 9 a 13'), p('Función a las 19 y a las 23 en la sala Sur'), p('Muestra del artista, 4 de 10 obras, entrada gratis'), p('Baile hasta las 3 de la madrugada, desde las 21'), p('Ciclo de cine, 20 hs, sala Oeste'), p('Peña folklórica, 22.30hs, en el club'),
  ];
  const nota = notaDeEventos(pideEventos('qué hay hoy?', HOY), { parrafos }, { hoyISO: HOY, hora: 21.2 });
  assert.equal(nota.match(/Taberna de Saturno/g).length, 1);
  assert.ok(nota.indexOf('José Cuervo') < nota.indexOf('Otros:'));
  for (const si of ['plaza desde las 20', 'sala Sur', 'Muestra del artista', 'Baile hasta', 'Peña']) assert.ok(nota.includes(si), si);
  for (const no of ['Taller', 'pesebres', 'Feria de la mañana', 'sala Oeste']) assert.ok(!nota.includes(no), no);
  assert.ok(notaDeEventos(pideEventos('qué hay hoy?', HOY), { parrafos }, { hoyISO: HOY, hora: 12 }).includes('Taller'));
});

test('si no hay nada publicado o no se pudo leer el cine, la nota pide decirlo', () => {
  assert.match(notaDeEventos(pideEventos('qué hay en boris el sábado?', HOY), { parrafos: [] }), /en Boris el sábado 19: .*no hay nada publicado/);
  assert.match(notaDeEventos(pideEventos('qué se estrena en el cine?', HOY), { cine: null }), /no se pudo leer la cartelera/);
  const cine = notaDeEventos(pideEventos('qué se estrena en el cine?', HOY), { cine: { estrenos: ['Peli Uno'], enCartel: ['Peli Dos', 'Peli Tres'] } });
  assert.match(cine, /Estrenos: Peli Uno\. También en cartel: Peli Dos y Peli Tres\./);
});
