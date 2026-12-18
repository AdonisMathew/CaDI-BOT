// Pruebas de las intervenciones: descripcion.js, agenda.js e intervenciones.js. Correr con: npm test
// Los nombres, lugares y notas son inventados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hablaDeLaDescripcion, leerCumples } from '../descripcion.js';
import zlib from 'node:zlib';
import { diaDe, juntarParrafos, mensajeAgenda, mensajeAviso, parrafosDeLugares, parrafosDeNota, planesVerificados, promptAgenda, promptAviso, ventanaDelFinde } from '../agenda.js';
import { buscarEstrenos, buscarNotas, CINE, enlacesDeSalidas, eventosDeTeatro, eventosElevenflow, eventosElTucumano, notaDeHtml, peliculasDelPDF, peliculasDeSunstar } from '../fuentes.js';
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
  assert.notEqual(toca('2028-02-28', 12)?.tipo, 'cumple');
  assert.equal(toca('2028-02-29', 12).nombres[0], 'Beto');
});

test('la agenda sale una vez por finde, del viernes a la mañana al sábado a la siesta', () => {
  const sin = (hoyISO, hora, hechas) => queToca({ hoyISO, hora, hechas })?.tipo ?? null;
  assert.equal(sin('2026-12-09', 18), 'aviso'); // miércoles
  assert.equal(sin('2026-12-10', 17), 'aviso'); // jueves: todavía no se sabe qué toca en los bares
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
  const notas = await buscarNotas({ pedir, listados: [], secciones: [{ url: 'https://uno.example/' }, { url: 'https://dos.example/' }] });
  assert.deepEqual(notas.map((x) => [x.url, x.publicada]), [['https://uno.example/nota/5/x/que-hacer-finde.html', '2026-12-17']]);
  await assert.rejects(buscarNotas({ pedir, listados: [], secciones: [{ url: 'https://dos.example/' }] }), /ninguna página/);
});

test('en una nota del día, "hoy", "mañana" o no decir nada cuentan desde la fecha de la nota', () => {
  const dias = (texto, publicada = '2026-12-18T00:00:00-03:00') => parrafosDeNota({ texto, publicada }, FINDE).map((p) => p.dias.join());
  assert.deepEqual(dias('La banda Luna toca hoy a las 22 en el Bar Azul'), ['2026-12-18']);
  assert.deepEqual(dias('La banda Luna toca mañana a las 22 en el Bar Azul'), ['2026-12-19']);
  assert.deepEqual(dias('La feria abre a la mañana, desde las 10, en la Plaza Norte'), ['2026-12-18']);
  assert.deepEqual(dias('La banda Luna actuará a las 22 en el Bar Azul'), ['2026-12-18']);
  assert.deepEqual(dias('El domingo habrá trekking a las 9: una mañana de aire libre para arrancar hoy mismo'), ['2026-12-20']);
  // Nombra otro día: lo que no aclara la fecha no se puede saber
  assert.deepEqual(dias('El sábado a las 21 toca Luna en el Bar Azul\nLas entradas se venden desde las 18 en la puerta'), ['2026-12-19']);
  assert.deepEqual(dias('La banda Luna toca hoy a las 22 en el Bar Azul', '2026-12-15T00:00:00-03:00'), []);
  // Salió el jueves a las 22 de acá, que en UTC ya es viernes
  assert.deepEqual(dias('La banda Luna toca hoy a las 22 en el Bar Azul', '2026-12-17T22:00:00-03:00'), []);
});

const LARGO = `Entre los músicos, Ana Pérez hará un show desde las 21.30 en el Bar Norte (Calle Uno 380). ${'Otra banda repasará clásicos a las 22 en el Bar Sur de la calle Dos. '.repeat(7)}Después de la medianoche tocará Izquierda Cero en José Cuervo (Calle Tres 352).`;

test('un párrafo largo se parte en oraciones y los lugares del grupo van primero', () => {
  const p = juntarParrafos([{ url: 'https://diario.example/1', publicada: '2026-12-18T00:00:00-03:00', texto: LARGO }], FINDE);
  assert.ok(p.length >= 2 && p.every((x) => x.texto.length <= 480));
  assert.equal(p[0].favorito, 'José Cuervo');
  assert.match(p[0].texto, /Izquierda Cero en José Cuervo \(Calle Tres 352\)/);
  assert.match(promptAgenda(p), /\(Viernes 18\) ★ (?!José Cuervo:)/); // la marca no nombra el lugar: el modelo la copiaba
  // Una persona que se llama Boris no es el bar
  assert.equal(juntarParrafos([{ texto: 'Viernes 18: charla de Boris Gómez a las 19 en la Biblioteca' }], FINDE)[0].favorito, null);
});

test('no repite un evento que cuentan dos páginas, y ordena la madrugada al final', () => {
  const parrafos = juntarParrafos([{ texto: 'Sábado 19 de diciembre: Banda Luna, a las 22:00, en Bar Azul\nSábado 19 de diciembre: Gran noche con Luna en vivo, a las 22:00, en el Bar Azul\nSábado 19 de diciembre: Fiesta Roja, a las 01:30, en Galpón Verde' }], FINDE);
  const { planes } = planesVerificados(JSON.stringify({ planes: [{ dia: 'sábado', nombre: 'Fiesta Roja', hora: '01:30', lugar: 'Galpón Verde' }, { dia: 'sábado', nombre: 'Banda Luna', hora: '22:00', lugar: 'Bar Azul' }, { dia: 'sábado', nombre: 'Gran noche con Luna', hora: '22', lugar: 'el Bar Azul' }] }), parrafos, { hoyISO: '2026-12-18', hora: 12 });
  assert.deepEqual(planes.map((p) => [p.nombre, p.cuando]), [['Banda Luna', '22'], ['Fiesta Roja', '01:30']]);
});

test('lee los listados de eventos', () => {
  const caja = (dia, semana, nombre, hora) => `<span class="fecha-mes">Dic</span><br><span class="fecha-numero">${dia}</span><br> <span class="fecha-dia">${semana}</span><div class="caja-categoria cat-fiestas">Fiestas</div><a href="https://agenda.example/evento/${dia}/x"><h1 itemprop="headline" class="entry-title interna">${nombre}</h1></a><div class="caja-hora">${hora}</div><a href="y"><div class="caja-lugar">La Casona</div></a>`;
  assert.deepEqual(eventosElTucumano(caja(19, 'Sábado', 'Bailunga', '23:59') + caja(20, 'Domingo', 'Sin hora', '')), [{ texto: 'Sábado 19 de diciembre: Bailunga, a las 23:59, en La Casona', url: 'https://agenda.example/evento/19/x' }]);
  assert.deepEqual(eventosDeTeatro('<h2><a href="https://teatro.example/gala/" rel="bookmark">GALA &#8211; BALLET NORTE &#8211; 18/12/2026 &#8211; 21.00hs &#8211; TSM</a></h2><p>viernes 18 de diciembre de 2026 21:00 Teatro Norte - Av. Uno 601 - TUCUMAN</p>'), [{ texto: 'Viernes 18 de diciembre: Gala – Ballet Norte, a las 21:00, en Teatro Norte, Av. Uno 601', url: 'https://teatro.example/gala/' }]);
  const ld = (o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;
  assert.deepEqual(eventosElevenflow(ld({ '@type': 'ItemList', itemListElement: [{ item: { '@type': 'MusicEvent', name: 'Luna', url: 'https://recitales.example/luna', startDate: '2026-12-19T21:30:00-03:00', location: { name: 'Bar Azul' } } }, { item: { '@type': 'MusicEvent', name: 'Sin hora', startDate: '2026-12-19' } }] }) + '<script type="application/ld+json">{roto</script>'), [{ texto: 'Sábado 19 de diciembre: Luna, a las 21:30, en Bar Azul', url: 'https://recitales.example/luna' }]);
  // y lo que sale de ahí se comprueba como cualquier párrafo
  assert.deepEqual(parrafosDeNota({ texto: 'Sábado 19 de diciembre: Bailunga, a las 23:59, en La Casona\nViernes 25 de diciembre: Otra, a las 22:00, en La Casona' }, FINDE).map((p) => p.dias.join()), ['2026-12-19']);
});

const pdfDe = (...textos) => Buffer.concat([Buffer.from('%PDF-1.3\n1 0 obj <</Filter /FlateDecode>>\nstream\n'), zlib.deflateSync(Buffer.from(textos.map((t) => `BT (${t}) Tj ET`).join('\n'), 'latin1')), Buffer.from('\nendstream\nendobj')]);
const CARTELERA = pdfDe('CARTELERA VALIDA DESDE 17/12/2026 AL 23/12/2026', 'EL VIAJE: PARTE TRES - 2D CAST', 'EL VIAJE: PARTE TRES - 2D SUB', 'LA CASA DEL LAGO - 3D CAST', '19:10');

test('los estrenos juntan las carteleras y solo vale lo que confirma una nota de la semana', async () => {
  assert.deepEqual(peliculasDelPDF(CARTELERA), { desde: '2026-12-17', hasta: '2026-12-23', peliculas: ['El Viaje: Parte Tres', 'La Casa del Lago'] });
  assert.equal(peliculasDelPDF(Buffer.from('<html>error</html>')), null);
  const SUNSTAR = '<h4>Duna (Pre-Venta)</h4><h4><svg></svg> El viaje: parte 3 2D Castellano</h4>Horarios<h4>3D El viaje: parte 3 Subtitulada</h4><h4>Perros en el espacio 2D castellano</h4>';
  assert.deepEqual(peliculasDeSunstar(SUNSTAR), ['El Viaje: Parte 3', 'Perros en el Espacio']);
  const nota = (dia) => `<meta property="article:published_time" content="2026-12-${dia}T00:00:00-03:00"/><p>Llega a los cines "El viaje: parte tres", el cierre de la saga</p><p>También se estrena Perros en el espacio</p><p>La directora de La casa del lago opinó</p>`;
  const web = (dia, { cinemacenter = CARTELERA } = {}) => async (url) => new Response(url === CINE.cinemacenter ? cinemacenter : url === CINE.sunstar ? SUNSTAR : url === CINE.notas ? '<a href="/nota/5/espectaculos/estrenos.html">x</a>' : nota(dia));
  const estrenos = await buscarEstrenos({ hoyISO: '2026-12-18', pedir: web('17') });
  assert.deepEqual(estrenos, ['El Viaje: Parte Tres', 'Perros en el Espacio']); // una vez cada una
  assert.deepEqual(await buscarEstrenos({ hoyISO: '2026-12-18', pedir: web('03') }), []); // nota vieja
  assert.deepEqual(await buscarEstrenos({ hoyISO: '2026-12-18', pedir: web('17', { cinemacenter: 'caída' }) }), ['El Viaje: Parte 3', 'Perros en el Espacio']);
  const m = mensajeAgenda(resp(BUENOS), parrafos, { ...AHORA, estrenos });
  assert.match(m, /\n\n\*Estrenos en los cines de Tucumán\*\n• El Viaje: Parte Tres\n• Perros en el Espacio\n\nConfirmen/);
  assert.doesNotMatch(mensajeAgenda(resp(BUENOS), parrafos, { ...AHORA, estrenos: [] }), /cines/);
});

test('cada enlace va debajo de su evento, y uno solo al final si sirve para todos', () => {
  const texto = (nombre, lugar) => `Sábado 19 de diciembre: ${nombre}, a las 22:00, en ${lugar}`;
  const planes = [{ dia: 'sábado', nombre: 'Banda Luna', hora: '22', lugar: 'Bar Azul' }, { dia: 'sábado', nombre: 'Fiesta Roja', hora: '22', lugar: 'Galpón Verde' }];
  const armar = (enlaces) => mensajeAgenda(JSON.stringify({ planes }), juntarParrafos([{ url: 'https://lista.example/', enlaces, texto: `${texto('Banda Luna', 'Bar Azul')}\n${texto('Fiesta Roja', 'Galpón Verde')}` }], FINDE), { hoyISO: '2026-12-18', hora: 12 });
  assert.match(armar({ [texto('Banda Luna', 'Bar Azul')]: 'https://lista.example/luna' }), /• Banda Luna, 22 h, Bar Azul\nhttps:\/\/lista\.example\/luna\n• Fiesta Roja, 22 h, Galpón Verde\nhttps:\/\/lista\.example\/\n\nConfirmen el horario antes de salir\.$/);
  assert.match(armar({}), /• Banda Luna, 22 h, Bar Azul\n• Fiesta Roja, 22 h, Galpón Verde\n\nConfirmen el horario antes de salir:\nhttps:\/\/lista\.example\/$/);
  assert.deepEqual(enlacesDeSalidas('<a href="/nota/77/espectaculos/agenda-larga.html">x</a>', 'https://www.lagaceta.com.ar/tags/1'), ['https://www.lagaceta.com.ar/nota/77/nota.html']);
});

test('si el modelo pone el lugar como nombre, no lo repite, y completa "medianoche"', () => {
  const p = juntarParrafos([{ url: 'https://diario.example/1', publicada: '2026-12-18T00:00:00-03:00', texto: DOS_BARES }, { url: 'https://diario.example/1', texto: 'Viernes 18: Ana hará un show a las 21.30 en el Bar Irlanda (Calle Uno 380)' }], FINDE);
  const m = mensajeAgenda(JSON.stringify({ planes: [{ dia: 'viernes', nombre: 'Bar Irlanda', hora: '21.30', lugar: 'Bar Irlanda (Calle Uno 380)' }, { dia: 'viernes', nombre: 'Izquierda Cero', hora: '', lugar: 'José Cuervo' }] }), p, { hoyISO: '2026-12-18', hora: 12 });
  assert.match(m, /• Bar Irlanda \(Calle Uno 380\), 21\.30 h\n/);
  assert.match(m, /• Izquierda Cero, después de la medianoche, José Cuervo\n/);
  assert.match(promptAgenda(p), /Nunca el nombre del lugar/);
});

test('aclara cuando una banda toca temas de otra', () => {
  const texto = 'Viernes 18: a las 23 se presentará Izquierda Cero con temas de Los Famosos en José Cuervo (Calle Tres 352)\nViernes 18: a las 22 Arde Luna hará su tributo a Reina Vieja, en el Bar Norte';
  const nombres = (...n) => planesVerificados(JSON.stringify({ planes: n.map(([nombre, hora, lugar]) => ({ dia: 'viernes', nombre, hora, lugar })) }), juntarParrafos([{ texto }], FINDE), { hoyISO: '2026-12-18', hora: 12 }).planes.map((p) => p.nombre);
  assert.deepEqual(nombres(['Izquierda Cero, Los Famosos', '23', 'José Cuervo'], ['Arde Luna, Reina Vieja', '22', 'Bar Norte']), ['Arde Luna, tributo a Reina Vieja', 'Izquierda Cero, temas de Los Famosos']);
  assert.deepEqual(nombres(['Izquierda Cero, temas de Los Famosos', '23', 'José Cuervo'], ['Arde Luna', '22', 'Bar Norte']), ['Arde Luna', 'Izquierda Cero, temas de Los Famosos']);
});

test('separa dos lugares del grupo en un mismo párrafo, y suma la oración que presenta a la banda', () => {
  const dos = 'Ana hará un show desde las 21.30 en el Bar Irlanda (Calle Uno 380). Otro grupo recorrerá clásicos en Sala Sur (Calle Dos 427). Más tarde, a las 23, tocará Izquierda Cero en José Cuervo (Calle Tres 352).';
  assert.deepEqual(juntarParrafos([{ publicada: '2026-12-18T00:00:00-03:00', texto: dos }], FINDE).filter((p) => p.favorito).map((p) => [p.favorito, p.texto]).sort(), [['Bar Irlanda', 'Ana hará un show desde las 21.30 en el Bar Irlanda (Calle Uno 380).'], ['José Cuervo', 'Más tarde, a las 23, tocará Izquierda Cero en José Cuervo (Calle Tres 352).']]);
  const presentada = 'Trueno Gris es un clásico del punk nacional. La banda formada en 1999 en el sur actuará a las 22 en La Taberna de Saturno (Calle Uno y Calle Dos), con invitados.';
  assert.match(juntarParrafos([{ publicada: '2026-12-18T00:00:00-03:00', texto: presentada }], FINDE)[0].texto, /^Trueno Gris es .* Taberna de Saturno/);
});

test('reparte los párrafos entre los días y deja afuera la televisión', () => {
  const viernes = Array.from({ length: 30 }, (_, i) => `Viernes 18: la banda número ${i} toca a las 22 en el Bar Azul de la calle Uno`);
  const p = juntarParrafos([{ texto: [...viernes, 'Domingo 20: feria de diseño a las 18 en la Plaza Norte', 'Sábado 19: el programa se emitirá por El Trece a las 22.30'].join('\n') }], FINDE, { maxCaracteres: 600 });
  assert.equal(p[1].dias[0], '2026-12-20');
  assert.ok(p.every((x) => !/El Trece/.test(x.texto)));
  assert.match(promptAgenda(p, { hoyISO: '2026-12-18', hora: 20 }), /Ahora es viernes 18 a las 20: no pongas nada que ya haya empezado/);
});

// ---------- El aviso de entre semana ----------

test('el aviso es de lunes a jueves, de 11 a 21, y cede ante un cumpleaños', () => {
  const que = (hoyISO, hora, hechas) => queToca({ hoyISO, hora, hechas })?.tipo ?? null;
  assert.deepEqual(['2026-12-13', '2026-12-14', '2026-12-17'].map((d) => que(d, 12)), [null, 'aviso', 'aviso']);
  assert.deepEqual([10, 11, 20, 21].map((h) => que('2026-12-15', h)), [null, 'aviso', 'aviso', null]);
  assert.equal(que('2026-12-15', 12, [{ tipo: 'aviso', clave: '2026-12-15', fecha: '2026-12-15' }]), null);
  assert.equal(paraEnsayar('aviso', { hoyISO: '2026-12-15' }).clave, '2026-12-15');
});

const MARTES = diaDe('2026-12-15');
const avisar = (texto, planes, hora = 12) => {
  const p = parrafosDeLugares([{ url: 'https://diario.example/7', publicada: '2026-12-15T00:00:00-03:00', texto }], MARTES);
  return mensajeAviso(JSON.stringify({ entrada: 'Hay algo para hoy, gente', planes }), p, { hora });
};
const DOS_BARES = 'Entre los músicos, Ana toca a las 21 en el Bar Norte, con entrada libre. A su vez, Arde Luna hará su tributo en Mirador (Calle Uno) desde las 22.30, mientras que después de la medianoche se presentará Izquierda Cero con temas propios en José Cuervo (Calle Tres 352).';
const DOS_PELIS = 'Dos películas con entrada libre y gratuita se proyectarán esta noche, ambas desde las 20. En la Sociedad del Centro (Calle Dos 575), dentro del ciclo Zap Cine, se proyectará “Ternura”, una historia de amor. En simultáneo, en el Espacio Sur, se verá “Mozart”, de otro director.';

test('el aviso no mezcla lo de un lugar con lo de al lado', () => {
  const cuervo = (x) => ({ sitio: 'José Cuervo', nombre: 'Izquierda Cero', hora: 'después de la medianoche', lugar: 'José Cuervo', ...x });
  assert.equal(avisar(DOS_BARES, [cuervo()]), 'Hay algo para hoy, gente\n\n• *José Cuervo:* Izquierda Cero, después de la medianoche\n\nConfirmen el horario antes de salir:\nhttps://diario.example/7');
  assert.equal(avisar(DOS_BARES, [cuervo({ nombre: 'Arde Luna' })]), null); // la banda del otro bar
  assert.equal(avisar(DOS_BARES, [cuervo({ hora: '22.30' })]), null); // la hora del otro bar
  assert.equal(avisar(DOS_BARES, [{ sitio: 'Bar Norte', nombre: 'Ana', hora: '21', lugar: 'Bar Norte' }]), null); // no es del grupo
  const zap = (x) => ({ sitio: 'Zap Cine', nombre: 'Ternura', hora: '20', lugar: 'Sociedad del Centro', ...x });
  assert.match(avisar(DOS_PELIS, [zap()]), /• \*Zap Cine:\* Ternura, 20 h, Sociedad del Centro/);
  assert.equal(avisar(DOS_PELIS, [zap({ nombre: 'Mozart' })]), null);
  assert.equal(avisar(DOS_PELIS, [zap()], 20), null); // ya empezó
  // la agenda del finde usa el mismo control
  const viernes = [{ dias: ['2026-12-18'], texto: DOS_BARES }];
  const plan = (nombre) => planesVerificados(JSON.stringify({ planes: [{ dia: 'viernes', nombre, hora: '', lugar: 'José Cuervo' }] }), viernes, { hoyISO: '2026-12-18', hora: 12 }).planes;
  assert.deepEqual([plan('Izquierda Cero').length, plan('Arde Luna').length], [1, 0]);
  assert.equal(plan('Izquierda Cero')[0].gratis, false); // gratis es lo de Ana
});

test('del párrafo que junta dos bares, el modelo ve cada parte por separado', () => {
  const p = juntarParrafos([{ publicada: '2026-12-18T00:00:00-03:00', texto: DOS_BARES }], FINDE);
  assert.deepEqual(p.map((x) => x.favorito), ['José Cuervo', null]);
  assert.match(p[0].texto, /^después de la medianoche se presentará Izquierda Cero .* José Cuervo/);
  assert.match(p[1].texto, /Arde Luna hará su tributo en Mirador \(Calle Uno\) desde las 22\.30$/);
  // Si la hora está en otra oración, queda el párrafo entero
  assert.match(parrafosDeLugares([{ publicada: '2026-12-15T00:00:00-03:00', texto: DOS_PELIS }], MARTES)[0].texto, /ambas desde las 20.*Ternura/);
});

test('sin nada en los lugares del grupo, o con una nota vieja, no hay aviso', () => {
  assert.deepEqual(parrafosDeLugares([{ publicada: '2026-12-15T00:00:00-03:00', texto: 'Hoy a las 21 toca Ana en el Bar Norte, con entrada libre' }], MARTES), []);
  assert.deepEqual(parrafosDeLugares([{ publicada: '2026-12-10T00:00:00-03:00', texto: 'El martes a las 21 tocó Ana en José Cuervo, a sala llena' }], MARTES), []);
  const sinNombre = 'La película se verá esta noche, desde las 19.30, en la Sociedad del Centro (Calle Dos 575) y con entrada libre. Organiza Zap Cine.';
  assert.match(avisar(sinNombre, [{ sitio: 'Zap Cine', nombre: 'Zap Cine', hora: '19.30', lugar: 'Sociedad del Centro' }]), /• \*Zap Cine:\* 19\.30 h, Sociedad del Centro \(gratis\)/);
  const p = parrafosDeLugares([{ publicada: '2026-12-15T00:00:00-03:00', texto: DOS_PELIS }], MARTES);
  assert.match(promptAviso(p, { hoyISO: '2026-12-15', hora: 12 }), /hoy, martes 15\. .*: Zap Cine\. /);
});
