import test from 'node:test';
import assert from 'node:assert/strict';
import { diaDe, juntarParrafos } from '../agenda.js';
import { notaDeEventos, notaSinAgendas, pideEventos, revisarRespuesta } from '../preguntas.js';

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

test('reconoce "planes para mañana" y "buscá planes", sin "qué" ni "hay"', () => {
  for (const t of ['CaDI planes para mañana', 'CaDI planes para mañana sábado 1/1', 'Planes para mañana, CaDI', 'CaDI, buscá planes para el sábado', 'CaDI buscame eventos para mañana porfa', 'CaDI podés buscar planes para mañana?', 'CaDI fijate en internet si hay recitales el sábado', 'CaDI buscá en internet planes para mañana en los lugares que solemos ir', 'CaDI buscá algo para hacer el sábado', 'CaDI buscá qué hacer mañana']) assert.equal(dias(t), '19', t);
  assert.equal(dias('CaDI planes para el finde'), '18,19,20');
  assert.equal(dias('CaDI buscá planes'), '18,19,20');
  assert.equal(dias('CaDI y el domingo?', ['CaDI planes para mañana']), '20');
});

test('un comentario o un pedido que nombra planes no dispara la búsqueda', () => {
  for (const t of ['CaDI planes para mañana no tengo', 'mis planes para mañana son dormir', 'cancelé los planes de mañana', 'CaDI mañana tenemos plan', 'Juan busca planes para el sábado', 'CaDI fiesta el sábado', 'CaDI armá un plan para mañana', 'CaDI buscá un plan de celular', 'CaDI buscá planes para bajar de peso', 'CaDI buscá un plan de entrenamiento para el lunes', 'CaDI buscá el evento que armó Juan el sábado', 'CaDI buscá el clima para mañana', 'CaDI necesito un plan', 'CaDI buscá algo', 'CaDI planes para el 20/3', 'CaDI buscá planes para el 20 de marzo']) assert.equal(pideEventos(t, HOY), null, t);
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

test('antes de mandarla, saca lo que la nota no dice y agrega el enlace olvidado', () => {
  const nota = '(aclaración)\nPublicado:\n- (Viernes 18) Feria de emprendedores en la plaza desde las 20. https://diario.example/1\n- (Viernes 18) Show acústico de Ana Ruiz, a las 21.30 en el Bar Norte, gratis y hasta la medianoche. https://diario.example/2';
  assert.equal(revisarRespuesta('• Feria de emprendedores, 20 h (hasta la noche), plaza (sin costo)\nhttps://diario.example/1\n• Show de Ana Ruiz, 21:30 h, Bar Norte (Calle Uno 380) (gratis)', nota), '• Feria de emprendedores, 20 h, plaza\nhttps://diario.example/1\n• Show de Ana Ruiz, 21:30 h, Bar Norte (Calle Uno 380) (gratis)');
  const una = '(aclaración)\nEn los lugares:\n- (Viernes 18) después de la medianoche toca Izquierda Cero en José Cuervo. https://diario.example/3';
  assert.equal(revisarRespuesta('En José Cuervo toca Izquierda Cero después de la medianoche.', una), 'En José Cuervo toca Izquierda Cero después de la medianoche.\nhttps://diario.example/3');
  assert.equal(revisarRespuesta('De nada. Esto va a mi currículum.', una), 'De nada. Esto va a mi currículum.');
  assert.equal(revisarRespuesta('No hay nada publicado (por ahora)', '(preguntan qué hay: no hay nada publicado)'), 'No hay nada publicado (por ahora)');
});

test('además de lo publicado, pide contar lo que el grupo tiene anotado', () => {
  const parrafos = [{ dias: ['2026-12-19'], texto: 'Feria en la plaza desde las 18.', url: 'https://diario.example/2' }];
  const planes = pideEventos('CaDI planes para mañana', HOY);
  const casos = [notaDeEventos(planes, { parrafos }), notaDeEventos(planes, { parrafos: [] }), notaSinAgendas(planes)];
  for (const nota of casos) {
    assert.match(nota, /ya tiene anotado.*Notas guardadas.*Resúmenes/);
    assert.doesNotMatch(nota, /contestá solo con esto/);
  }
  assert.match(casos[1], /no hay nada publicado/);
  assert.match(casos[2], /no se pudieron leer las agendas/);
  // por un lugar o por el cine, solo lo publicado
  for (const t of ['qué hay en boris el sábado?', 'qué se estrena en el cine?']) {
    const p = pideEventos(t, HOY);
    for (const nota of [notaDeEventos(p, { parrafos: [] }), notaSinAgendas(p)]) assert.doesNotMatch(nota, /anotado/, t);
  }
});

test('la revisión no toca lo anotado del grupo, y el enlace olvidado va antes', () => {
  const nota = '(aclaración)\nPublicado:\n- (Sábado 19) Feria de emprendedores en la plaza desde las 20. https://diario.example/1';
  const delGrupo = 'Ya anotado acá:\n• Asado en lo de Ana, sábado 19 a las 21 (hasta las 3)\n• Fiesta de Beto, 20 de marzo (entrada libre)';
  const publicado = '• Feria de emprendedores, 20 h, plaza';
  assert.equal(revisarRespuesta(`${publicado} (sin costo)\nhttps://diario.example/1\n\n${delGrupo}`, nota), `${publicado}\nhttps://diario.example/1\n\n${delGrupo}`);
  assert.equal(revisarRespuesta(`${publicado}\n\n${delGrupo}`, nota), `${publicado}\nhttps://diario.example/1\n\n${delGrupo}`);
  // sin el título, lo reconoce por lo que vio el modelo
  const suelto = 'También tienen el asado en lo de Ana el sábado (hasta las 3)';
  assert.equal(revisarRespuesta(`${publicado} (sin costo)\nhttps://diario.example/1\n${suelto}`, nota, ['El asado en lo de Ana es el sábado, hasta las 3']), `${publicado}\nhttps://diario.example/1\n${suelto}`);
});

test('no toma notas del finde anterior y dice de qué ciudad es cada cosa', () => {
  const texto = 'Actividades en Pueblo Lejano\nEl viernes se realizará una Feria Navideña en la plaza principal desde las 20.\nActividades en Yerba Buena\nEl viernes habrá una feria de diseño en el parque desde las 19.';
  const el18 = [diaDe(HOY)];
  assert.deepEqual(juntarParrafos([{ texto, url: 'https://diario.example/1', publicada: '2026-12-12T13:00:00-03:00' }], el18), []);
  const p = juntarParrafos([{ texto, url: 'https://diario.example/1', publicada: '2026-12-17T13:00:00-03:00' }], el18);
  assert.match(p[0].texto, /^En Yerba Buena: El viernes habrá una feria de diseño/);
  assert.match(p[1].texto, /^En Pueblo Lejano: El viernes se realizará/);
  // el viernes ya salen las notas de la semana que viene
  assert.equal(juntarParrafos([{ texto: 'El martes toca Ana Ruiz a las 21 en el Bar Norte.', publicada: '2026-12-18T10:00:00-03:00' }], [diaDe('2026-12-22')]).length, 1);
});

test('si no hay nada publicado o no se pudo leer el cine, la nota pide decirlo', () => {
  assert.match(notaDeEventos(pideEventos('qué hay en boris el sábado?', HOY), { parrafos: [] }), /en Boris el sábado 19: .*no hay nada publicado/);
  assert.match(notaDeEventos(pideEventos('qué se estrena en el cine?', HOY), { cine: null }), /no se pudo leer la cartelera/);
  const cine = notaDeEventos(pideEventos('qué se estrena en el cine?', HOY), { cine: { estrenos: ['Peli Uno'], enCartel: ['Peli Dos', 'Peli Tres'] } });
  assert.match(cine, /Estrenos: Peli Uno\. También en cartel: Peli Dos y Peli Tres\./);
});
