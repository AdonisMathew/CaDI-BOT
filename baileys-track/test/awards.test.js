// Pruebas de awards.js. Correr con: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localASeg } from '../memoria.js';
import {
  apodosDe, armarMemoria, armarPremio, buscarMuletilla, contar, diaSocial, ejemplosDe, escribirPremio, etiquetar, leerEdicion, leerMomentos, leerPedido, lineaDeNumeros, llamaATodos, comoAll,
  material, mesDe, nombresVisibles, premiosFijos, promptPremio, racha, repartir, textoDeRacha, tramosDelDia, ubicarCita,
} from '../awards.js';
import { EDICIONES } from './charla-inventada.js';

const t = (d, h, m = 0, s = 0) => localASeg(2026, 12, d, h, m, s);
const fila = (nombre, texto, ts, esBot = false) => ({ nombre, texto, ts, esBot });

test('una noche que termina de madrugada es del día en que empezó', () => {
  assert.equal(diaSocial(t(31, 23)), '2026-12-31');
  assert.equal(diaSocial(localASeg(2027, 1, 1, 4)), '2026-12-31');
  const m = mesDe('2026-12');
  assert.equal(m.siguiente, 'enero');
  assert.equal(m.leerHasta - m.hasta, 6 * 3600);
});

test('los nombres salen cortos y sin letras raras', () => {
  const v = nombresVisibles(['𝕽𝖆𝖒𝖎𝖗𝖔 ✨', 'Carla Gómez', 'Carla Ruiz', 'Ana']);
  assert.deepEqual([...v.values()], ['Ramiro', 'Carla Gómez', 'Carla Ruiz', 'Ana']);
});

test('una cita es lo que dice el mensaje original, no lo que copió el modelo', () => {
  const filas = [fila('Ana', 'nose q hacer con la heladerra rota, la vrdad', t(3, 20)), fila('Beto', 'tirala', t(3, 20, 1)), fila('Beto', 'y comprate un balde', t(3, 20, 2))];
  // Con sus errores, aunque el modelo los haya corregido
  assert.deepEqual(ubicarCita('nose q hacer con la heladera rota, la vrdad', filas), { texto: 'nose q hacer con la heladerra rota, la vrdad', nombre: 'Ana', ts: t(3, 20) });
  assert.equal(ubicarCita('tirala / y comprate un balde', filas).texto, 'tirala | y comprate un balde');
  // Se la atribuyó a otro: vale quien lo dijo
  assert.equal(ubicarCita('y comprate un balde', filas, 'Ana').nombre, 'Beto');
  assert.equal(ubicarCita('comprate una heladera nueva', filas), null);
  assert.equal(ubicarCita('hacer', filas), null); // una palabra suelta no alcanza
  assert.equal(ubicarCita('mi alias es 1234567890', [fila('Ana', 'mi alias es 1234567890', t(3, 21))]), null);
});

test('de lo que anota el modelo queda solo lo que se puede comprobar', () => {
  const filas = [fila('Ana', 'llegué a las 9 y no había nadie', t(3, 21, 30)), fila('Beto', 'yo estaba en la puerta', t(3, 21, 31)), fila('Ana', 'me quiero matarme de la risa', t(3, 21, 35))];
  const r = leerMomentos(
    `**MOMENTO:** Ana llegó a las 9 de la noche y no encontró a nadie. Esperó 45 minutos.
GENTE: Ana, Beto, Ramona
TIPO: Risa
PUNTOS: 4/5
CITA: Beto: "yo estaba en la puerta"
CITA: Ana: nunca más vuelvo a venir temprano
SENSIBLE: no
MOMENTO: Ana se rió mucho.
GENTE: Ana
CITA: me quiero matarme de la risa
MOMENTO: Vinieron 300 personas.
GENTE: Beto`,
    { dia: '2026-12-03', filas }
  );
  assert.equal(r.length, 2);
  assert.equal(r[0].que, 'Ana llegó a las 9 de la noche y no encontró a nadie.'); // los 45 minutos no existen
  assert.deepEqual(r[0].gente, ['Ana', 'Beto']);
  assert.deepEqual(r[0].citas.map((c) => c.texto), ['yo estaba en la puerta']);
  assert.equal(r[0].sensible, null);
  assert.equal(r[1].sensible, 'tema delicado');
  assert.deepEqual(leerMomentos('NADA', { dia: '2026-12-03', filas }), []);
});

const momento = (gente, que, citas = [], extra = {}) => ({ dia: '2026-12-03', que, tipo: 'risa', puntos: 4, sensible: null, gente, citas: citas.map(([nombre, texto]) => ({ nombre, texto, ts: t(3, 20) })), ...extra });

test('el premio sale con las citas originales y quién las dijo', () => {
  const plan = { clase: 'persona', personas: ['Ana'] };
  const mat = material([momento(['Ana'], 'Ana prometió ordenar.', [['Ana', 'mañana ordeno'], ['Beto', 'cuál mañana'], ['Caro', 'la del 2030']])]);
  const nombres = ['Ana', 'Beto', 'Caro', 'Dani'];
  const ok = armarPremio('TITULO: 🧹 Orden Mundial\nTEXTO: El 3/12 lo juró: [C1]. Le preguntaron: "[C2]".\nCIERRE: [C3]', plan, mat, { nombres });
  assert.equal(ok.texto, 'El 3/12 lo juró: _"mañana ordeno"_. Le preguntaron: _"cuál mañana"_ (Beto).');
  assert.deepEqual([ok.emoji, ok.titulo, ok.cierre], ['🧹', 'Orden Mundial', { texto: 'la del 2030', nombre: 'Caro' }]);
  // "Caro:" pero lo dijo Beto: se corrige
  assert.match(armarPremio('TITULO: 🧹 Orden\nTEXTO: Ana lo juró y nadie le creyó. Caro: [C2].\nCIERRE: NO', plan, mat, { nombres }).texto, /Beto: _"cuál mañana"_/);
});

test('el premio se rechaza si inventa', () => {
  const plan = { clase: 'persona', personas: ['Ana'] };
  const mat = material([momento(['Ana'], 'Ana prometió ordenar.', [['Ana', 'mañana ordeno']])], ['Ana: 120 mensajes']);
  const error = (texto, op = {}) => armarPremio(`TITULO: 🧹 Orden\nTEXTO: ${texto}\nCIERRE: NO`, plan, mat, { nombres: ['Ana', 'Dani'], ...op }).error;
  assert.match(error('Lo prometió otra vez: [C7].'), /no está/);
  assert.match(error('Ana dijo "voy a limpiar todo el barrio". [C1]'), /comillas/);
  assert.match(error('Ana lo prometió delante de Dani: [C1].'), /Dani/);
  assert.match(error('Rompió 14 platos en 3 días: [C1].'), /números/);
  assert.match(error('Ana mandó un montón de mensajes este mes.'), /ninguna cita/);
  assert.match(error('Llevó el termo a un casamiento y lo sentó en la mesa: [C1].', { ejemplos: ['Llevó el termo a un casamiento y lo sentó en la mesa principal.'] }), /otro mes/);
  // Una oración con un número inventado se saca y el resto queda
  assert.equal(armarPremio('TITULO: 🧹 Orden\nTEXTO: Ana mandó 120 mensajes y una promesa: [C1]. Rompió 14 platos.\nCIERRE: NO', plan, mat, { nombres: ['Ana'] }).texto, 'Ana mandó 120 mensajes y una promesa: _"mañana ordeno"_.');
});

// Cómo contestó el modelo de verdad a la charla inventada, el 24/12
test('un premio que vino sin etiquetas, con la forma del mensaje, se entiende igual', () => {
  const plan = { clase: 'persona', personas: ['Fede'] };
  const mat = material([momento(['Eli', 'Fede'], 'Fede llevó una cubetera y dijo que había venido así de fábrica.', [['Fede', 'nadie dijo cuánto'], ['Caro', 'está todo controlado']])]);
  const p = armarPremio('🧊 Premio Cubetera\n@Fede\nPidieron hielo y vino una sola, "había venido así de fábrica" [C1].\n[C2]', plan, mat, { nombres: ['Caro', 'Eli', 'Fede'] });
  assert.deepEqual([p.emoji, p.titulo, p.cierre], ['🧊', 'Premio Cubetera', { texto: 'está todo controlado', nombre: 'Caro' }]);
  assert.equal(p.texto, 'Pidieron hielo y vino una sola, había venido así de fábrica: _"nadie dijo cuánto"_.');
  assert.ok(armarPremio('No sé qué poner.', plan, mat).error);
});

test('pide otra versión si cuenta dos veces lo mismo o habla de otro, y se queda con la mejor', async () => {
  const plan = { clase: 'persona', personas: ['Beto'], momentos: [momento(['Beto', 'Ana'], 'Beto llegó tarde.', [['Beto', 'me quedé dormido con las zapatillas puestas'], ['Ana', 'son las 12 y media']])] };
  const con = (...textos) => {
    const prompts = [];
    const pedir = async (p) => { prompts.push(p); return textos[prompts.length - 1]; };
    return escribirPremio(plan, { mes: { nombre: 'diciembre' }, cuentas: { personas: new Map() }, usadas: new Set(), ejemplos: [], titulos: [], nombres: ['Ana', 'Beto'], pedir }).then((premio) => ({ premio, prompts }));
  };
  const repetido = 'TITULO: 👟 Premio Zapatilla\nTEXTO: Amaneció dormido con las zapatillas puestas [C1].\nCIERRE: NO';
  const bueno = 'TITULO: 👟 Premio Zapatilla\nTEXTO: Dio su versión pasada la medianoche: [C1].\nCIERRE: [C2]';
  const a = await con(repetido, bueno);
  assert.equal(a.prompts.length, 2);
  assert.match(a.prompts[1], /lo mismo que dice la cita \[C1\]/);
  assert.match(a.premio.texto, /^Dio su versión/);
  const b = await con(repetido, 'cualquier cosa');
  assert.match(b.premio.texto, /^Amaneció dormido/); // peor es nada
  const c = await con('TITULO: 👟 Premio\nTEXTO: Ana miró el reloj y lo dejó escrito: [C2].\nCIERRE: NO', bueno);
  assert.match(c.prompts[1], /el premio es de Beto/);
});

// Lo que salió mal en la segunda corrida con el modelo de verdad
test('no cambia el nombre de quien no está hablando', () => {
  const plan = { clase: 'persona', personas: ['Beto'] };
  const mat = material([momento(['Dani', 'Beto'], 'A Dani se le murió la moto.', [['Beto', 'le guardamos un minuto de silencio']])]);
  const texto = (t) => armarPremio(`TITULO: ⏱️ Premio\nTEXTO: ${t}\nCIERRE: NO`, plan, mat, { nombres: ['Beto', 'Dani'] }).texto;
  assert.equal(texto('Prometió llegar. Murió la moto de Dani: [C1].'), 'Prometió llegar. Murió la moto de Dani: _"le guardamos un minuto de silencio"_.');
  assert.equal(texto('Murió la moto. Dani: [C1].'), 'Murió la moto. Beto: _"le guardamos un minuto de silencio"_.');
  assert.equal(texto('Dani lloraba, pero Beto cumplió: [C1].'), 'Dani lloraba, pero Beto cumplió: _"le guardamos un minuto de silencio"_.');
});

test('dos premios no salen con el mismo nombre', async () => {
  const plan = { clase: 'persona', personas: ['Ana'], momentos: [momento(['Ana'], 'Ana hizo algo.', [['Ana', 'fui yo y no me arrepiento']])] };
  const prompts = [];
  const pedir = async (p) => { prompts.push(p); return `TITULO: 🍰 Premio Torta ${prompts.length === 1 ? 'Inversa' : 'Fugada'}\nTEXTO: Confesó sin que le preguntaran: [C1].\nCIERRE: NO`; };
  const p = await escribirPremio(plan, { mes: { nombre: 'diciembre' }, cuentas: { personas: new Map() }, usadas: new Set(), ejemplos: [], titulos: ['Premio Torta Inversa'], nombres: ['Ana'], pedir });
  assert.equal(p.titulo, 'Premio Torta Fugada');
  assert.match(prompts[1], /ya se usó/);
});

test('una juntada es el evento del mes aunque el modelo la anote como otra cosa', () => {
  const asado = momento(['Eli', 'Fede'], 'Eli organizó un asado y Fede llevó una sola cubetera.', [['Fede', 'nadie dijo cuánto']], { tipo: 'pelea' });
  const fuego = momento(['Caro'], 'Se prendió fuego el repasador durante la juntada.', [['Caro', 'todo controlado']]);
  const torta = momento(['Caro'], 'Caro hizo una torta para el cumpleaños de Eli.', [['Caro', 'QUIEN FUE']], { dia: '2026-12-13', puntos: 5 });
  const plan = repartir({ momentos: [torta, asado, fuego], cuentas: { personas: new Map([['Caro', { mensajes: 60, datos: [] }]]) }, ediciones: [] });
  assert.deepEqual(plan.find((p) => p.clase === 'evento').momentos.map((m) => m.que), [asado.que, fuego.que]);
});

test('los ejemplos van con la forma en que tiene que contestar', async () => {
  const [ejemplo] = ejemplosDe(EDICIONES.map(leerEdicion));
  const p = promptPremio({ clase: 'persona', personas: ['Ana'] }, { texto: '' }, { mes: { nombre: 'diciembre' }, ejemplos: [ejemplo] });
  assert.match(p, /TEXTO: 340 mensajes: 1 de cada 4\. Quiso cobrar entrada para tomar de su termo: \[C1\]\. Juntó dos caramelos y un botón\.\nCIERRE: \[C2\]/);
  assert.ok(!p.includes('@Ana'));
});

test('cada uno cuenta lo suyo: las citas de una historia son de su protagonista', () => {
  const llegada = momento(['Beto', 'Ana'], 'Beto prometió llegar temprano.', [['Beto', 'llego a las 9'], ['Ana', 'nunca llegaste']]);
  const otros = ['Ana', 'Ana', 'Beto'].map((n, i) => momento([n], `Cosa ${i}.`, [[n, `frase número ${i}`]]));
  const pelea = momento(['Ana', 'Beto', 'Caro'], 'Discutieron y Caro cerró.', [['Ana', 'mal'], ['Beto', 'peor'], ['Caro', 'los dos']], { tipo: 'pelea', puntos: 5 });
  const moto = momento(['Caro'], 'A Caro se le rompió la moto.', [['Caro', 'chau moto']]);
  const personas = new Map(['Ana', 'Beto', 'Gabi'].map((n) => [n, { mensajes: 60, datos: [] }]));
  const filas = [fila('Gabi', 'vi una llama con bufanda', t(4, 9)), fila('Gabi', 'mi teléfono es 0000000000 por las dudas', t(5, 9))];
  const plan = repartir({ momentos: [llegada, ...otros, pelea, moto], cuentas: { personas }, ediciones: EDICIONES.map(leerEdicion), filas });
  const de = (n) => plan.find((p) => p.clase === 'persona' && p.personas[0] === n).momentos.find((m) => m.que === llegada.que).citas.map((c) => c.nombre);
  assert.deepEqual([de('Ana'), de('Beto')], [['Ana'], ['Beto', 'Ana']]);
  assert.deepEqual(plan.find((p) => p.clase === 'duelo').personas, ['Ana', 'Beto']);
  assert.deepEqual(plan.find((p) => p.clase === 'memoria').momentos, [moto]);
  // Gabi no quedó en ningún momento, pero su línea no falta
  assert.deepEqual(plan.find((p) => p.clase === 'corresponsal').momentos.flatMap((m) => m.citas.map((c) => c.texto)), ['vi una llama con bufanda']);
});

test('una hora que nadie dijo se saca sin perder lo que pasó', () => {
  const filas = [fila('Caro', 'hoy cocino yo', t(5, 9, 26)), fila('Beto', 'me quedé dormido', t(6, 0, 55))];
  const que = (texto) => leerMomentos(`MOMENTO: ${texto}\nGENTE: Beto\nCITA: Beto: me quedé dormido`, { dia: '2026-12-05', filas })[0].que;
  assert.equal(que('Beto prometió salir a las 09:26 pero se quedó dormido.'), 'Beto prometió salir pero se quedó dormido.');
  assert.equal(que('Beto avisó a las 00:55 que "se durmió".'), 'Beto avisó a las 00:55 que se durmió.');
});

test('lee los Awards de otros meses y sigue las rachas', () => {
  const ediciones = EDICIONES.map(leerEdicion);
  assert.deepEqual(ediciones.map((e) => e.mes), ['2026-10', '2026-11']);
  assert.equal(ediciones[1].mensajes, 1250);
  assert.deepEqual(ediciones[1].muletilla, { persona: 'Ana', palabra: 'Posta', racha: 'bicampeona' });
  assert.deepEqual(premiosFijos(ediciones).map((p) => [p.titulo, p.persona]), [['Presidenta del Mate', 'Ana']]);
  assert.equal(racha(ediciones, 'presidenta del mate', 'Ana'), 'tricampeona');
  assert.equal(racha(ediciones, 'Premio Paraguas', 'Fede'), 'segundo mes seguido'); // no se sabe si campeón o campeona
  assert.equal(racha(ediciones, 'Mudanza Exprés', 'Dani'), null); // no fue el mes pasado
  assert.equal(textoDeRacha(4, 'tricampeón'), 'tetracampeón');
  assert.equal(ejemplosDe(ediciones).length, 2);
  assert.equal(leerEdicion('🏆 vamos a los CADI AWARDS de noviembre 2026'), null);
});

test('cuenta mensajes, récords, quién es nuevo y quién volvió', () => {
  const antes = [fila('Ana', 'hola hola', localASeg(2026, 9, 1, 12)), fila('Caro', 'chau gente', localASeg(2026, 10, 1, 12)), fila('Ana', 'sigo acá', localASeg(2026, 11, 30, 12))];
  const filas = [
    ...Array.from({ length: 30 }, (_, i) => fila('Ana', 'BASTA DE RUIDO', t(2, 3, i))),
    ...Array.from({ length: 6 }, (_, i) => fila('Beto', 'Buenos días ✨', t(3 + i, 9))),
    fila('Caro', 'volví gente', t(9, 9)),
  ];
  const c = contar(filas, { antes, movimientos: [
    { ts: t(3, 8), que: 'entrada', quien: 'Beto' }, { ts: t(4, 8), que: 'salida', quien: 'Dani' }, { ts: t(5, 8), que: 'entrada', quien: 'Dani' },
    { ts: t(6, 8), que: 'expulsion', quien: 'Eli' }, { ts: t(7, 8), que: 'cierre', quien: null },
  ] });
  assert.equal(c.total, 37);
  assert.ok(c.personas.get('Ana').datos.includes('30 mensajes (1 de cada 1 del mes), quien más escribió'));
  assert.ok(c.personas.get('Ana').datos.includes('30 mensajes entre la 1 y las 6 de la mañana (récord del mes)'));
  assert.ok(c.personas.get('Beto').datos.includes('6 veces escribió "Buenos días ✨"'));
  assert.equal(c.personas.get('Beto').llegada, 'nuevo');
  assert.equal(c.personas.get('Caro').llegada, 'volvio');
  assert.deepEqual(c.vidas.bajas, ['Eli']);
  assert.equal(lineaDeNumeros({ cuentas: c, anterior: 50, curiosidades: ['1 bici'] }), '📊 37 mensajes (-26 %) · 1 fichaje · 1 regreso · 1 baja · 1 expulsión · 1 cierre de grupo · 1 bici');
});

test('la muletilla sigue siendo la del mes pasado si se usa; si no, busca otra', () => {
  const filas = [
    ...Array.from({ length: 12 }, (_, i) => fila('Ana', 'posta que sí', t(2, 9, i))),
    ...Array.from({ length: 20 }, (_, i) => fila('Beto', `${i % 2 ? 'epa' : 'qué'} pasó epa`, t(3, 9, i))),
    ...Array.from({ length: 5 }, (_, i) => fila('Caro', 'posta', t(4, 9, i))),
  ];
  assert.deepEqual(buscarMuletilla(filas, 'Posta').orden, [['Ana', 12], ['Caro', 5]]);
  assert.equal(buscarMuletilla(filas, 'dale').palabra, 'epa');
});

test('reparte: lo sensible queda afuera y lo del evento no se repite', () => {
  const asado = momento(['Ana', 'Beto'], 'Hubo asado.', [['Ana', 'traigan hielo']], { tipo: 'evento' });
  const duelo = momento(['Ana', 'Beto'], 'Discutieron.', [['Ana', 'mal'], ['Beto', 'peor']], { tipo: 'pelea', puntos: 5 });
  const serio = momento(['Beto'], 'Algo serio.', [['Beto', 'estoy mal']], { sensible: 'salud' });
  const suyos = [momento(['Beto'], 'Uno.'), momento(['Beto'], 'Dos.'), momento(['Ana'], 'Tres.')];
  const personas = new Map([['Ana', { mensajes: 100, datos: [] }], ['Beto', { mensajes: 80, datos: [] }], ['Caro', { mensajes: 90, datos: [] }]]);
  const plan = repartir({ momentos: [asado, duelo, serio, ...suyos], cuentas: { personas }, ediciones: [] });
  assert.deepEqual(plan.map((p) => p.clase), ['persona', 'persona', 'duelo', 'evento', 'memoria']);
  assert.deepEqual(plan[0].personas, ['Beto']);
  assert.ok(plan.every((p) => !p.momentos.includes(serio)));
  assert.ok(!plan[0].momentos.includes(asado) && !plan[0].momentos.includes(duelo));
});

test('en memoria de: nadie que se fue queda sin despedida, y nada inventado', () => {
  const mat = material([momento(['Ana'], 'A Ana se le rompió la bici.', [['Beto', 'era de tu abuela']], { tipo: 'final' })]);
  const r = armarMemoria('CAIDO: La bici de Ana | Se rompió sin avisar. [C1]\nCAIDO: El Titanic | se hundió', mat, ['Dani'], { nombres: ['Ana', 'Beto'] });
  assert.deepEqual(r.lineas, ['*La bici de Ana*: Se rompió sin avisar. _"era de tu abuela"_ (Beto).', '*Dani*: las puertas del grupo quedan abiertas.']);
});

test('un día se parte en tramos y uno casi sin charla no se lee', () => {
  assert.deepEqual(tramosDelDia([fila('Ana', 'buen día', t(3, 9)), fila('Beto', 'jaja', t(3, 9, 1))]), []);
  const muchas = Array.from({ length: 300 }, (_, i) => fila(i % 2 ? 'Ana' : 'Beto', `mensaje número ${i} con algo de charla`, t(3, 9, 0, i * 20)));
  const tramos = tramosDelDia(muchas);
  assert.ok(tramos.length >= 2 && tramos.every((x) => x.length < 7000));
  assert.match(tramos[0], /^\(09:00\)\nBeto: mensaje número 0/);
});

test('entiende lo que le contesta el dueño', () => {
  const tipo = (texto, hayBorrador = false) => leerPedido(texto, { hayBorrador })?.tipo ?? null;
  for (const [texto, esperado] of [
    ['mandá los awards', 'publicar'], ['CaDI, mandá los awards al grupo!', 'publicar'], ['Publicá los CADI Awards', 'publicar'],
    ['awards', 'estado'], ['cómo van los awards?', 'estado'], ['cadi awards', 'estado'],
    ['awards de prueba', 'prueba'], ['awards de nuevo', 'rehacer'], ['rehacé los awards', 'rehacer'],
    ['awards con lo que hay', 'cerrar'], ['awards no sé', 'ayuda'],
    ['resumen de hoy', null], ['mandalos', null],
  ]) assert.equal(tipo(texto), esperado, texto);
  assert.equal(tipo('dale, mandalos', true), 'publicar');
  assert.deepEqual(leerPedido('awards sin 3, 5 y 7'), { tipo: 'sacar', numeros: [3, 5, 7] });
  assert.deepEqual(leerPedido('awards sumá la fiesta del 31/10'), { tipo: 'sumar', que: 'la fiesta del 31/10' });
  assert.equal(leerPedido(EDICIONES[1]).tipo, 'texto');
  // Un "no mandes los awards" no puede publicar nada
  assert.notEqual(tipo('no mandes los awards', true), 'publicar');
  assert.notEqual(tipo('todavía no mandá los awards', true), 'publicar');
});

test('etiqueta por el nombre corto o el entero, sin fijarse en tildes ni mayúsculas', () => {
  const r = etiquetar('@Eli Gómez ganó. @ELI perdió. @Cain y @Beto: hola. mail@Eli', { Eli: '1@lid', 'Eli Gómez': '1@lid', 'Caín': '2@lid' });
  assert.equal(r.texto, '@Eli Gómez ganó. @Eli perdió. @Caín y @Beto: hola. mail@Eli');
  assert.deepEqual([r.si.length, r.no], [2, ['Beto']]);
  assert.deepEqual(r.etiquetas, { 'Eli Gómez': '1@lid', Eli: '1@lid', 'Caín': '2@lid' });
});

test('aprende cómo le dice el dueño a cada uno, comparando con lo que ya salió', () => {
  const publicado = '🏆 *CADI AWARDS*\n@111111111\nGanó.\n@222222222 & @333333333\n@111111111: *"Dea"* x5. Escolta: Eli (3).\n_"hola @444444444 (sí)"_\n@555555555 cambió';
  const escrito = '🏆 *CADI AWARDS*\n@Vale\nGanó.\n@Beto Pérez & @Caín\n@Vale: *"Dea"* x5. Escolta: Eli (3).\n_"hola @Dani (sí)"_\n@Eli no cambió';
  // "@Eli no cambió" no es una persona que se llame "Eli no"
  assert.deepEqual([...apodosDe(publicado, escrito)], [['111111111', 'Vale'], ['222222222', 'Beto Pérez'], ['333333333', 'Caín'], ['444444444', 'Dani']]);
  assert.deepEqual([...apodosDe('@111111111\nuno\n@222222222\ndos', '@Vale\nuno\n@Beto\ndos')], [['111111111', 'Vale'], ['222222222', 'Beto']]);
  // Si después cambió un renglón, el que sigue ya no se sabe de quién es
  assert.deepEqual([...apodosDe('uno dos\n@111111111', 'uno tres\n@Vale')], []);
});

test('las etiquetas copiadas de WhatsApp, con sus marcas invisibles, también valen', () => {
  const quienes = { Ana: '1@lid', 'Ana Paz': '1@lid', Beto: '2@lid', 'Beto Ruiz': '3@lid' };
  const c = (n) => `@\u2068${n}\u2069`;
  const r = etiquetar(`\u200E${c('Ana Paz 🌙')}\n${c('Beto Ruiz')} & ${c('~ Zoe Vera')}: ganó.\n@beto dijo`, quienes);
  assert.equal(r.texto, '@Ana Paz\n@Beto Ruiz & @~ Zoe Vera: ganó.\n@Beto dijo');
  assert.deepEqual(r.etiquetas, { 'Ana Paz': '1@lid', 'Beto Ruiz': '3@lid', Beto: '2@lid' });
  assert.deepEqual(r.no, ['Zoe Vera']);
  assert.deepEqual([...apodosDe('@111111111\nganó ayer', `${c('Eli')}\nganó ayer`)], [['111111111', 'Eli']]);
});

test('"@all" le avisa a todos solo si está suelto, no si es parte de una cita', () => {
  assert.ok(llamaATodos('🏆 *CADI AWARDS*\n@all\n_"hola"_'));
  assert.ok(llamaATodos('uno\n*@Todos* '));
  assert.ok(!llamaATodos('10:30, Beto: _"@all"_.\nFue el @all número 18\n@Ana'));
});

test('"@todos" suelto se manda como "@all", que es la palabra que WhatsApp reconoce', () => {
  assert.equal(comoAll('🏆 *CADI AWARDS*\n@todos \nBeto: _"@todos"_\n*@Todos*'), '🏆 *CADI AWARDS*\n@all \nBeto: _"@todos"_\n*@all*');
});
