// Pruebas de las intervenciones: descripcion.js, agenda.js e intervenciones.js. Correr con: npm test
// Los nombres, lugares y notas son inventados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hablaDeLaDescripcion, leerCumples } from '../descripcion.js';
import { buscarNotas, enlacesDeSalidas, juntarParrafos, mensajeAgenda, notaDeHtml, parrafosDeNota, planesVerificados, promptAgenda, ventanaDelFinde } from '../agenda.js';
import { buscarIntegrante, mensajeCumple, paraEnsayar, queToca } from '../intervenciones.js';

const cortos = (d) => leerCumples(d).map((c) => `${c.nombre} ${c.dia}/${c.mes}`);

test('lee los cumpleaños escritos de varias formas', () => {
  const ana = ['Ana 12/3', 'Beto 5/11'];
  for (const [forma, lista] of Object.entries({
    'nombre y fecha': '🎂 Cumpleaños:\nAna 12/3\nBeto 05/11',
    'fecha y nombre': 'CUMPLEAÑOS\n12/03 - Ana\n05/11 - Beto',
    'en palabras': 'Cumples 🎉\n• Ana: 12 de marzo\n• Beto: 5 de noviembre',
    'con año': 'Cumpleaños\nAna 12/03/2001\nBeto 05-11-1999',
    'por mes': 'Cumpleaños\nMarzo\n12 Ana\nNoviembre\nBeto 5',
    'mes y lista': 'Cumpleaños\nMarzo: Ana 12\nNoviembre: Beto 5',
    'todo en un renglón': 'Cumples: Ana 12/3, Beto 5/11',
    'renglones sueltos': 'Cumple de Ana 12/3\nCumple de Beto: 5 de noviembre',
  })) assert.deepEqual(cortos(lista), ana, forma);
  assert.deepEqual(cortos('Cumpleaños\n12/3: Ana y Beto'), ['Ana 12/3', 'Beto 12/3']);
});

test('no confunde con cumpleaños los alias, las direcciones ni otras fechas', () => {
  const d = 'Reglas: no pelear\nJuntada 20/12 en lo de Beto\n\n🎂 Cumpleaños\nAna 12/3\n\n💸 Alias\nana.mate.sol\nBeto: 0000003100012345678901\n\n📍 Direcciones\nBeto: Calle Falsa 123\nAsado 24/12';
  assert.deepEqual(cortos(d), ['Ana 12/3']);
  assert.deepEqual(cortos('Juntada el 20/12\nAlias: ana.mate.sol'), []);
  assert.deepEqual(cortos('Cumpleaños\nAna 45/13\nBeto 31/2'), []);
  assert.deepEqual(cortos(undefined), []);
});

test('sabe cuándo hace falta la descripción', () => {
  for (const t of ['cuál es el alias de Ana?', 'cuándo cumple Beto', 'a dónde le transfiero', 'dónde queda lo de Ana', 'pasame la dirección']) assert.ok(hablaDeLaDescripcion(t), t);
  for (const t of ['contame un chiste', 'va a llover?', 'sos team iron man?', '', undefined]) assert.ok(!hablaDeLaDescripcion(t), String(t));
  assert.ok(hablaDeLaDescripcion('y el de Beto?', 'cuál es el alias de Ana?'));
});

// ---------- Cuándo habla ----------

const CUMPLES = [{ nombre: 'Ana', dia: 17, mes: 12 }, { nombre: 'Beto', dia: 29, mes: 2 }];
const toca = (hoyISO, hora, hechas = []) => queToca({ hoyISO, hora, cumples: CUMPLES, hechas });

test('saluda el día del cumple, de 10 a 22 y una sola vez', () => {
  assert.equal(toca('2026-12-17', 9), null);
  assert.deepEqual(toca('2026-12-17', 10), { tipo: 'cumple', clave: '2026-12-17', nombres: ['Ana'], tarde: false });
  assert.equal(toca('2026-12-17', 22), null);
  assert.equal(toca('2026-12-17', 15, [{ tipo: 'cumple', clave: '2026-12-17', fecha: '2026-12-17' }]), null);
});

test('si la compu estuvo apagada, saluda tarde hasta las 14 del día siguiente', () => {
  assert.equal(toca('2026-12-18', 11).tarde, true);
  assert.notEqual(toca('2026-12-18', 15)?.tipo, 'cumple');
  const saludado = [{ tipo: 'cumple', clave: '2026-12-17', fecha: '2026-12-17' }];
  assert.equal(toca('2026-12-18', 11, saludado).tipo, 'agenda');
});

test('el 29 de febrero se festeja el 28 si el año no es bisiesto', () => {
  assert.equal(toca('2027-02-28', 12).nombres[0], 'Beto');
  assert.equal(toca('2028-02-28', 12), null);
  assert.equal(toca('2028-02-29', 12).nombres[0], 'Beto');
});

test('la agenda sale una vez por finde, del jueves a la tarde al sábado a la siesta', () => {
  const sin = (hoyISO, hora, hechas) => queToca({ hoyISO, hora, hechas })?.tipo ?? null;
  assert.equal(sin('2026-12-09', 18), null); // miércoles
  assert.equal(sin('2026-12-10', 16), null);
  assert.equal(sin('2026-12-10', 17), 'agenda'); // jueves
  assert.equal(sin('2026-12-11', 23), null);
  assert.equal(sin('2026-12-12', 14), 'agenda'); // sábado
  assert.equal(sin('2026-12-12', 15), null);
  assert.equal(sin('2026-12-13', 12), null); // domingo
  assert.equal(sin('2026-12-11', 12, [{ tipo: 'agenda', clave: '2026-12-13', fecha: '2026-12-10' }]), null);
});

test('nunca manda dos cosas el mismo día', () => {
  assert.equal(toca('2026-12-17', 18, [{ tipo: 'cumple', clave: '2026-12-17', fecha: '2026-12-17' }]), null);
  assert.equal(toca('2026-12-18', 18, [{ tipo: 'cumple', clave: '2026-12-17', fecha: '2026-12-17' }]).tipo, 'agenda');
});

test('el ensayo de cumple usa el próximo de la lista', () => {
  assert.deepEqual(paraEnsayar('cumple', { hoyISO: '2026-12-18', cumples: CUMPLES }).nombres, ['Beto']);
  assert.equal(paraEnsayar('cumple', { hoyISO: '2026-12-18', cumples: [] }), null);
  assert.equal(paraEnsayar('agenda', { hoyISO: '2026-12-18' }).clave, '2026-12-20');
});

// ---------- El saludo ----------

test('el saludo etiqueta a la persona si la encuentra sin dudas', () => {
  const gente = [{ nombre: 'Ána Pérez', mencion: '@100000001' }, { nombre: 'Beto', mencion: '@100000002' }, { nombre: 'Caro A', mencion: '@100000003' }, { nombre: 'Caro B', mencion: '@100000004' }];
  assert.equal(buscarIntegrante('Ana', gente), '@100000001');
  assert.equal(buscarIntegrante('Caro', gente), null); // hay dos
  assert.equal(buscarIntegrante('Dani', gente), null);
  const m = mensajeCumple('Hoy cumple Ana y esta directora declara asueto.', { nombres: ['Ana'] }, (n) => buscarIntegrante(n, gente));
  assert.equal(m, '🎂 Hoy cumple @100000001 y esta directora declara asueto.');
});

test('si el modelo falla o inventa números, el saludo sale igual', () => {
  for (const malo of ['', undefined, 'Feliz cumpleaños a todos, que la pasen lindo', 'Ana cumple 30 años hoy, qué alegría']) {
    assert.equal(mensajeCumple(malo, { nombres: ['Ana'] }), '🎂 Hoy cumple años Ana. Feliz cumpleaños de parte de la directora de este grupo.');
  }
});

// ---------- La agenda ----------

const FINDE = ventanaDelFinde('2026-12-18'); // viernes 18 a domingo 20
const NOTA = {
  url: 'https://diario.example/1',
  publicada: 'Thu, 17 Dec 2026 12:00:00 GMT',
  texto: `# Qué hacer
**Viernes 18: música en vivo**
A las 22, la banda Los Cometas toca en el Bar Luna, Calle Falsa 123. Entradas a $8.000.
Feria del Parque | Tucumán | 10:00 h | Parque Central
**Sábado y domingo**
Feria de Diseño con entrada gratuita, desde las 17 hasta las 23 en la Plaza Norte.
El domingo 20, a las 20.30 hs, Humor en Pijama en el Teatro Sur.
**Lunes 21**
Taller de cerámica a las 18 en el Centro Cultural.`,
};

test('separa los párrafos por día y descarta los de otra fecha', () => {
  const p = parrafosDeNota(NOTA, FINDE);
  assert.deepEqual(p.map((x) => x.dias.map((d) => d.slice(8)).join('+')), ['18', '18', '19+20', '20']);
});

test('reconoce las distintas formas de decir la hora', () => {
  const hay = (t) => parrafosDeNota({ texto: `Sábado 19\n${t}` }, FINDE).length;
  for (const t of ['De 19 a 23, feria de diseño en la Galería Roja', 'Un concierto previsto para las 20 en el Taller Azul', 'La banda toca desde la medianoche en el Bar Luna', 'Feria Gourmet | Tucumán | 20:00 h | Plaza Norte']) assert.equal(hay(t), 1, t);
  for (const t of ['Un taller para chicos de 5 a 10 años en la plaza', 'La feria reúne a más de 60 emprendimientos de la zona']) assert.equal(hay(t), 0, t);
  const p = [{ dias: ['2026-12-19'], texto: 'La banda toca desde la medianoche en el Bar Luna' }, { dias: ['2026-12-20'], texto: 'De 19 a 23, feria en la Galería Roja' }];
  const m = mensajeAgenda(JSON.stringify({ planes: [{ dia: 'sábado', nombre: 'La banda', hora: 'medianoche', lugar: 'Bar Luna' }, { dia: 'domingo', nombre: 'Feria', hora: '19 a 23', lugar: 'Galería Roja' }] }), p, { hoyISO: '2026-12-18', hora: 12 });
  assert.match(m, /La banda, medianoche, Bar Luna/);
  assert.match(m, /Feria, 19 a 23 h, Galería Roja/);
});

test('no usa notas de otra semana', () => {
  assert.equal(parrafosDeNota({ ...NOTA, publicada: 'Sat, 12 Dec 2026 12:00:00 GMT' }, FINDE).length, 0);
  // El 19 y 20 de diciembre de 2025 cayeron viernes y sábado
  assert.equal(parrafosDeNota({ texto: 'Viernes 19 de diciembre\nFeria navideña a las 20 en la Plaza Norte' }, FINDE).length, 0);
  // Sin fecha de publicación ni número de día no se sabe de cuándo es
  assert.equal(parrafosDeNota({ texto: 'Sábado\nFeria navideña a las 20 en la Plaza Norte' }, FINDE).length, 0);
});

const parrafos = juntarParrafos([NOTA], FINDE);
const BUENOS = [
  { dia: 'domingo', nombre: 'Humor en Pijama', hora: '20.30', lugar: 'Teatro Sur' },
  { dia: 'viernes', nombre: 'Los Cometas en vivo', hora: '22', lugar: 'Bar Luna' },
  { dia: 'Sábado', nombre: 'Feria de Diseño', hora: '17 a 23 h', lugar: 'Plaza Norte' },
];
const resp = (planes, entrada = 'Esta directora les organizó la vida social.') => '```json\n' + JSON.stringify({ entrada, planes }) + '\n```';
const AHORA = { hoyISO: '2026-12-18', hora: 12 };

test('arma el mensaje ordenado por día, con la fuente', () => {
  assert.equal(
    mensajeAgenda(resp(BUENOS), parrafos, AHORA),
    `Esta directora les organizó la vida social.

*Viernes 18*
• Los Cometas en vivo, 22 h, Bar Luna

*Sábado 19*
• Feria de Diseño, 17 a 23 h, Plaza Norte (gratis)

*Domingo 20*
• Humor en Pijama, 20.30 h, Teatro Sur

Confirmen el horario antes de salir:
https://diario.example/1`
  );
});

test('no depende de que el modelo numere bien', () => {
  // En el primer ensayo real numeró sus planes 1, 2, 3... en vez de citar el párrafo
  assert.equal(planesVerificados(resp(BUENOS.map((p, i) => ({ n: i + 1, ...p }))), parrafos, AHORA).planes.length, 3);
});

test('descarta lo que no está todo en un mismo párrafo', () => {
  const malos = [
    { ...BUENOS[0], hora: '21' }, // otra hora
    { ...BUENOS[0], dia: 'sábado' }, // otro día
    { ...BUENOS[0], lugar: 'Estadio Monumental' }, // otro lugar
    { ...BUENOS[0], nombre: 'Recital de una banda famosa' }, // otro evento
    { ...BUENOS[0], lugar: 'Bar Luna' }, // el lugar de otro plan
    { ...BUENOS[0], nombre: 'DJ Z' }, // sin palabras para comparar
    null,
  ];
  assert.deepEqual(planesVerificados(resp(malos), parrafos, AHORA).planes, []);
  assert.equal(mensajeAgenda(resp([BUENOS[0], ...malos]), parrafos, AHORA), null); // con uno solo no alcanza
  for (const roto of ['', undefined, 'no encontré nada', '{"planes":']) assert.equal(mensajeAgenda(roto, parrafos, AHORA), null);
});

test('no recomienda lo que ya empezó ni deja pasar una entrada con datos', () => {
  assert.equal(planesVerificados(resp(BUENOS), parrafos, { hoyISO: '2026-12-18', hora: 22 }).planes.length, 2);
  for (const e of ['Hay 40 planes imperdibles', '¡Ey, gente! Se vienen momentos top']) assert.equal(planesVerificados(resp(BUENOS, e), parrafos, AHORA).entrada, null);
});

test('el pedido al modelo lleva los párrafos y respeta el máximo', () => {
  assert.match(promptAgenda(parrafos), /- \(Viernes 18\) A las 22, la banda Los Cometas/);
  assert.equal(juntarParrafos([NOTA], FINDE, { maxCaracteres: 100 }).length, 1);
});

test('elige las notas de salidas más nuevas y saltea las del clima', () => {
  const html = ['10/cultura/que-hacer-este-fin-semana.html', '30/sociedad/agenda-cultural.html', '20/sociedad/alerta-calor-fin-semana.html', '40/politica/otra-cosa.html', '30/sociedad/agenda-cultural.html?x=1']
    .map((n) => `<a href="/nota/${n}">x</a>`).join('');
  assert.deepEqual(enlacesDeSalidas(html, 'https://diario.example/tags/1'), ['https://diario.example/nota/30/sociedad/agenda-cultural.html', 'https://diario.example/nota/10/cultura/que-hacer-este-fin-semana.html']);
});

test('saca el texto y la fecha de la página de un diario', () => {
  const n = notaDeHtml('<meta property="article:published_time" content="2026-12-17T14:13:01-03:00"/><script>a < b</script><h2>S&aacute;bado 19</h2><p>Feria <b>libre</b>,&nbsp;a las 20&#8230;</p>');
  assert.equal(n.publicada, '2026-12-17T14:13:01-03:00');
  assert.deepEqual(n.texto.trim().split('\n'), ['Sábado 19', 'Feria libre, a las 20…']);
});

test('si un diario no anda, usa el otro; si no anda ninguno, avisa', async () => {
  const web = {
    'https://uno.example/': '<a href="/nota/5/x/que-hacer-finde.html">x</a><a href="/nota/6/x/agenda-rota.html">x</a>',
    'https://uno.example/nota/5/x/que-hacer-finde.html': '"datePublished": "2026-12-17"<p>Hola</p>',
  };
  const pedir = async (url) => (web[url] ? { ok: true, text: async () => web[url] } : { ok: false, status: 500 });
  const notas = await buscarNotas({ pedir, secciones: ['https://uno.example/', 'https://dos.example/'] });
  assert.deepEqual(notas.map((x) => [x.url, x.publicada]), [['https://uno.example/nota/5/x/que-hacer-finde.html', '2026-12-17']]);
  await assert.rejects(buscarNotas({ pedir, secciones: ['https://dos.example/'] }), /ningún diario.*500/);
});
