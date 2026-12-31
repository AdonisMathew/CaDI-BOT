// Pruebas de awards-mes.js: el mes de punta a punta, con charla inventada y un modelo simulado.
// Correr con: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { abrirMemoria, localASeg } from '../memoria.js';
import { crearAwards } from '../awards-mes.js';
import { charlaInventada, EDICIONES, GRUPO, JIDS } from './charla-inventada.js';
import { crearModeloSimulado } from './modelo-simulado.js';

const ENSAYO = '120000000000000010@g.us';
const silencio = { info() {}, warn() {}, error() {} };
const en = (mes, dia, h = 12, m = 0) => localASeg(2026, mes, dia, h, m);

function escenario({ desde = en(12, 1, 0), sinVer = () => false, ...op } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cadi-awards-'));
  const memoria = abrirMemoria({ archivo: path.join(dir, 'prueba.db'), logger: silencio });
  EDICIONES.forEach((texto, i) => memoria.guardarMensaje({ waId: `e${i}`, chat: GRUPO, autor: 'Dani', texto, ts: en(11 + i, 1, 20) }));
  const charla = charlaInventada({ porDia: 14 });
  charla.forEach((f, i) => sinVer(f.ts) || memoria.guardarMensaje({ waId: `m${i}`, chat: GRUPO, autor: f.nombre, autorJid: f.jid, texto: f.texto, ts: f.ts, esBot: f.esBot }));
  const { modelo, pedidos } = crearModeloSimulado();
  const e = { dir, memoria, charla, pedidos, ahora: desde, conectado: true, falla: false, privados: [], grupo: [] };
  const crear = () => crearAwards({
    memoria, logger: silencio, grupo: GRUPO, carpeta: path.join(dir, 'awards'),
    ahora: () => e.ahora,
    conectado: () => e.conectado,
    pedirAlModelo: async (p) => { if (e.falla) throw new Error('Groq no anda'); return modelo(p); },
    alDueño: async (t) => { e.privados.push(t); },
    alGrupo: async (jid, texto, etiquetas) => { e.grupo.push({ jid, texto, etiquetas }); },
    ...op,
  });
  e.awards = crear();
  e.reiniciar = () => (e.awards = crear());
  e.hasta = async (t, paso = 1800) => { for (; e.ahora < t; e.ahora += paso) await e.awards.revisar(); };
  e.decir = async (texto) => { const r = e.awards.pedido(texto); await e.awards.esperar(); return r; };
  e.cerrar = () => { memoria.cerrar(); fs.rmSync(dir, { recursive: true, force: true }); };
  // Con 14 minutos entre chequeos no cuenta como desconectada
  e.prendida = (t) => e.hasta(t, 14 * 60);
  return e;
}
const conCierre = (fn, op) => async () => {
  const e = escenario(op);
  try { await fn(e); } finally { e.cerrar(); }
};

test('lee de a poco, y el 1 manda el borrador al dueño y nada al grupo', conCierre(async (e) => {
  await e.prendida(en(12, 20));
  const leidos = e.pedidos.length;
  assert.ok(leidos >= 15 && leidos < 25, `leyó ${leidos}`); // un día terminado, un pedido
  assert.deepEqual(e.privados, []);
  await e.prendida(localASeg(2027, 1, 1, 9));
  assert.deepEqual(e.privados, []); // a las 9 todavía no
  await e.prendida(localASeg(2027, 1, 1, 12));
  assert.equal(e.privados.length, 2);
  const [mensaje, portada] = e.privados;
  assert.match(mensaje, /^🏆 \*CADI AWARDS — DICIEMBRE 2026\* 🏆/);
  assert.match(mensaje, /\*Presidenta del Mate\* \(tricampeona\)\n@Ana/);
  assert.match(mensaje, /\*Muletilla de Oro\*\n@Ana: \*"Posta"\* x\d+ \(tricampeona\)/);
  assert.match(mensaje, /_"me quedé dormido con las zapatillas puestas"_/);
  assert.match(mensaje, /\*Corresponsal Andino\*: Gabi/);
  assert.match(mensaje, /Nos vemos en enero 🥂$/);
  assert.doesNotMatch(mensaje, /abuelo|14 tortas|Titanic|elefante|nadie en ningún momento/);
  assert.match(portada, /Dejé afuera, por delicado: Dani y Ana el 20\/12 \(una muerte en la familia\)/);
  assert.doesNotMatch(portada, /puede faltar charla/);
  await e.prendida(localASeg(2027, 1, 2, 20));
  assert.equal(e.privados.length, 2); // no insiste
  assert.deepEqual(e.grupo, []);
}));

test('sale al grupo una sola vez, cuando el dueño lo dice, con las etiquetas', conCierre(async (e) => {
  await e.prendida(localASeg(2027, 1, 1, 12));
  assert.equal(await e.decir('jaja quedaron bárbaros'), false); // no es un pedido: sigue su camino
  assert.deepEqual(e.grupo, []);
  await e.decir('awards sin 1');
  assert.doesNotMatch(e.privados.at(-2), /Puntualidad Suiza/);
  await e.decir('awards sumá lo de la cubetera de hielo');
  assert.match(e.privados.at(-2), /\*Comisión de Hielo\*/);
  await e.decir('mandá los awards');
  await e.decir('mandá los awards');
  assert.equal(e.grupo.length, 1);
  assert.equal(e.grupo[0].jid, GRUPO);
  assert.equal(e.grupo[0].etiquetas.Ana, '100000000000001@lid');
  assert.match(e.privados.at(-1), /ya salieron/);
}));

test('si lo corrige a mano, va su texto tal cual, también después de un reinicio', conCierre(async (e) => {
  await e.prendida(localASeg(2027, 1, 1, 12));
  const suyo = e.privados[0].replace('Ecologista a la Fuerza', 'Piloto de Pruebas');
  await e.decir(suyo);
  await e.decir('awards sin 2');
  assert.match(e.privados.at(-1), /lo corregiste vos/);
  e.reiniciar();
  await e.decir('mandá los awards');
  assert.equal(e.grupo[0].texto, suyo);
}));

test('publica los que escribió él aunque no haya borrador, y dice a quién etiqueta', conCierre(async (e) => {
  e.ahora = en(12, 31, 21);
  const suyo = `🏆 *CADI AWARDS — DICIEMBRE 2026* 🏆\n\n🧉 *Presidenta del Mate*\n@ana\n${'Tomó mate todo el mes. '.repeat(15)}\n\n🏍️ *Piloto*\n@Dani & @Zoe\nDijo _"@all vengan"_.`;
  await e.decir(suyo);
  assert.match(e.privados.at(-1), /Uso tu versión de los Awards de diciembre/);
  assert.match(e.privados.at(-1), /etiquetar a Ana, Dani\./);
  assert.match(e.privados.at(-1), /No sé quién es @Zoe:/);
  assert.equal(e.grupo.length, 0);
  await e.decir('mandá los awards');
  assert.equal(e.grupo[0].jid, GRUPO);
  assert.equal(e.grupo[0].texto, suyo.replace('@ana', '@Ana'));
  assert.deepEqual(Object.keys(e.grupo[0].etiquetas), ['Ana', 'Dani']);
  // Ya salieron: el 1 no arma otros
  const n = e.privados.length;
  await e.hasta(localASeg(2027, 1, 2, 12));
  assert.equal(e.privados.length, n);
  await e.decir(suyo.replace('DICIEMBRE', 'AGOSTO'));
  assert.match(e.privados.at(-1), /Solo puedo mandar/);
}));

test('en ensayo se puede probar con los del mes pasado, y no tapan al ensayo de este', conCierre(async (e) => {
  await e.prendida(en(12, 20));
  await e.decir(EDICIONES[1]);
  await e.decir('mandá los awards');
  assert.match(e.grupo.at(-1).texto, /NOVIEMBRE/);
  e.ahora += 60;
  await e.decir('awards de prueba');
  await e.decir('mandá los awards');
  assert.match(e.grupo.at(-1).texto, /DICIEMBRE/);
  assert.ok(e.grupo.every((g) => g.jid === ENSAYO));
}, { ensayo: ENSAYO }));

test('los del mes pasado, que ya están en el grupo, no salen otra vez al apagar el ensayo', conCierre(async (e) => {
  e.ahora = en(12, 30, 22);
  e.memoria.guardarMensaje({ waId: 'nov', chat: GRUPO, autor: 'Dani', texto: EDICIONES[1], ts: en(12, 1, 20) });
  const dir = path.join(e.dir, 'awards', '2026-11.json');
  fs.writeFileSync(dir, JSON.stringify({ borrador: { premios: [], fuera: [], texto: EDICIONES[1], etiquetas: {}, editado: true, prueba: false, puesto: e.ahora } }));
  e.reiniciar();
  await e.decir('mandá los awards');
  assert.equal(e.grupo.length, 0);
  assert.match(e.privados.at(-1), /noviembre ya salieron/);
}));

test('avisa a quiénes no pudo etiquetar', conCierre(async (e) => {
  await e.prendida(en(12, 20));
  await e.decir(EDICIONES[1]);
  await e.decir('mandá los awards');
  assert.match(e.privados.at(-1), /sin etiquetar, porque no están en ese grupo: Ana, Fede\./);
}, { ensayo: ENSAYO, alGrupo: async () => ({ afuera: ['Ana', 'Fede'] }) }));

test('en ensayo va al grupo de prueba y no cuenta como publicado', conCierre(async (e) => {
  await e.prendida(en(12, 20));
  await e.decir('awards de prueba');
  assert.match(e.privados.at(-1), /es un ensayo/);
  await e.decir('mandá los awards');
  assert.deepEqual(e.grupo.map((g) => g.jid), [ENSAYO]);
}, { ensayo: ENSAYO }));

test('un ensayo del mes en curso nunca va al grupo real', conCierre(async (e) => {
  await e.prendida(en(12, 20));
  await e.decir('awards de prueba');
  await e.decir('mandá los awards');
  assert.deepEqual(e.grupo, []);
  assert.match(e.privados.at(-1), /todavía no terminó/);
}));

const apagada = (ts) => ts >= en(12, 9, 0) && ts < en(12, 12, 0);
const AGENDA = { Caro: 'Carolina Gómez', CaDI: 'CaDI' };
const exportadoDe = (filas) => {
  const dos = (n) => String(n).padStart(2, '0');
  return Buffer.from(filas.map((f) => {
    const d = new Date((f.ts - 3 * 3600) * 1000);
    return `${d.getUTCDate()}/${d.getUTCMonth() + 1}/${d.getUTCFullYear()}, ${dos(d.getUTCHours())}:${dos(d.getUTCMinutes())} - ${AGENDA[f.nombre] ?? `${f.nombre} Pérez`}: ${f.texto === '[sticker]' ? '<Multimedia omitido>' : f.texto}`;
  }).join('\n'));
};

test('si estuvo apagada, pide el chat, suma lo que faltaba y recién ahí arma el borrador', conCierre(async (e) => {
  await e.prendida(en(12, 9, 0));
  e.ahora = en(12, 12, 0);
  await e.prendida(localASeg(2027, 1, 1, 12));
  assert.equal(e.privados.length, 1);
  assert.match(e.privados[0], /puede faltarme charla: del 0?8\/12 23:\d\d al 12\/12 00:\d\d \(72 horas en total\)/);

  // Un chat que no es el del grupo no se suma
  const antes = e.memoria.estadisticas().mensajes;
  await e.awards.exportado(async () => exportadoDe(e.charla.map((f) => ({ ...f, texto: `otra cosa ${f.ts}` }))));
  assert.match(e.privados.at(-1), /no coincide/);
  assert.equal(e.memoria.estadisticas().mensajes, antes);

  const faltaban = e.charla.filter((f) => apagada(f.ts)).length;
  await e.awards.exportado(async () => exportadoDe(e.charla));
  assert.match(e.privados.at(-1), new RegExp(`Sumé ${faltaban} mensajes`));
  await e.prendida(localASeg(2027, 1, 1, 20));
  const mensaje = e.privados.at(-2);
  assert.match(mensaje, /vengo bajando en punto muerto/); // pasó el 9, con la compu apagada
  // Lo que se había leído con el nombre de WhatsApp sale con el de la agenda del dueño
  assert.match(mensaje, /controlado"_ \(Carolina\)/);
  assert.doesNotMatch(mensaje, /\(Caro\)|— Caro\b|@Caro\b|\[/);
  assert.doesNotMatch(e.privados.at(-1), /puede faltar charla/);
}, { sinVer: apagada }));

test('si no le mandan el chat, a los 3 días lo arma igual y dice qué falta', conCierre(async (e) => {
  await e.prendida(en(12, 9, 0));
  e.ahora = en(12, 12, 0);
  await e.prendida(localASeg(2027, 1, 3, 20));
  assert.equal(e.privados.length, 1);
  await e.prendida(localASeg(2027, 1, 4, 14));
  assert.equal(e.privados.length, 3);
  assert.match(e.privados[2], /puede faltar charla: del 0?8\/12/);
}, { sinVer: apagada }));

test('"awards con lo que hay" no espera', conCierre(async (e) => {
  await e.prendida(en(12, 9, 0));
  e.ahora = en(12, 12, 0);
  await e.prendida(localASeg(2027, 1, 1, 11));
  await e.decir('awards con lo que hay');
  await e.prendida(localASeg(2027, 1, 1, 12));
  assert.match(e.privados.at(-2), /^🏆 \*CADI AWARDS/);
}, { sinVer: apagada }));

test('activada a mitad de mes: mira los silencios de antes y se pone al día con un tope por día', conCierre(async (e) => {
  await e.prendida(en(12, 25, 18));
  assert.equal(e.pedidos.length, 5); // el tope de hoy
  await e.prendida(en(12, 26, 2));
  assert.equal(e.pedidos.length, 10);
  await e.decir('awards');
  assert.match(e.privados.at(-1), /Diciembre\*: \d+ mensajes/);
  assert.match(e.privados.at(-1), /Puede faltar charla/); // los tres días del 9 al 12
  assert.doesNotMatch(e.privados.at(-1), /Noviembre/);
}, { desde: en(12, 25, 12), sinVer: apagada, tope: { pedidos: 5 } }));

test('si el modelo no anda, reintenta y avisa una sola vez', conCierre(async (e) => {
  await e.prendida(localASeg(2027, 1, 1, 9));
  e.falla = true;
  await e.prendida(localASeg(2027, 1, 1, 21));
  assert.equal(e.privados.length, 1);
  assert.match(e.privados[0], /No pude armar los Awards de diciembre: Groq no anda/);
  e.falla = false;
  await e.decir('awards de nuevo');
  assert.match(e.privados.at(-2), /^🏆 \*CADI AWARDS/);
}));

test('si ese mes ya los mandó él, no hace nada', conCierre(async (e) => {
  await e.prendida(localASeg(2027, 1, 1, 9));
  e.memoria.guardarMensaje({ waId: 'x', chat: GRUPO, autor: 'Dani', texto: EDICIONES[1].replace('NOVIEMBRE', 'DICIEMBRE'), ts: localASeg(2027, 1, 1, 9, 30) });
  await e.prendida(localASeg(2027, 1, 2, 20));
  assert.deepEqual(e.privados, []);
}));

test('un mensaje borrado después de leerlo no se cita', conCierre(async (e) => {
  await e.prendida(localASeg(2027, 1, 1, 9));
  const i = e.charla.findIndex((f) => /zapatillas/.test(f.texto));
  assert.ok(e.memoria.borrarMensaje(GRUPO, `m${i}`));
  await e.prendida(localASeg(2027, 1, 1, 12));
  assert.doesNotMatch(e.privados[0], /zapatillas/);
}));

test('quien pidió no estar en la memoria no entra por el chat exportado', conCierre(async (e) => {
  await e.prendida(localASeg(2027, 1, 1, 9));
  const deEli = (b) => e.memoria.mensajesEntre(GRUPO, en(12, 1, 0), e.ahora).filter((f) => /^Eli/.test(f.autor)).length === b;
  assert.ok(deEli(0));
  await e.awards.exportado(async () => exportadoDe(e.charla));
  assert.ok(deEli(0));
}, { hayExcluidos: true, sinVer: (ts) => charlaInventada({ porDia: 14 }).some((f) => f.nombre === 'Eli' && f.ts === ts) }));

test('aunque esté leyendo, "awards" se contesta al toque y lo demás avisa que espera', async () => {
  let soltar;
  const lento = new Promise((r) => (soltar = r));
  const e = escenario({ desde: en(12, 20), pedirAlModelo: async () => { await lento; return 'NADA'; } });
  try {
    const leyendo = e.awards.revisar();
    e.awards.pedido('awards');
    await new Promise((r) => setImmediate(r));
    assert.match(e.privados[0], /CADI Awards/);
    e.awards.pedido('awards de prueba');
    await new Promise((r) => setImmediate(r));
    assert.match(e.privados[1], /^Te leí/);
    assert.equal(e.privados.length, 2);
    soltar();
    await leyendo;
    await e.awards.esperar();
    assert.match(e.privados[2], /Todavía leí poco/);
  } finally { e.cerrar(); }
});

// Los apodos que usa el dueño no son los nombres que se ponen en WhatsApp
const NOV = (ana, beto) => `🏆 *CADI AWARDS — NOVIEMBRE 2026* 🏆\n\n🧉 *Mate*\n@${ana}\n${'Tomó mate todo el mes. '.repeat(30)}\n\n🏃 *Tarde*\n@${beto}\nNo llegó nunca.\n\n📦 *Caja*\nNadie.`;
const numero = (nombre) => JIDS[nombre].split('@')[0];

test('reconoce los apodos con un mes que él escribió y mandó a mano, y no los olvida', conCierre(async (e) => {
  e.ahora = en(12, 30, 22);
  e.memoria.guardarMensaje({ waId: 'nov', chat: GRUPO, autor: 'Dani', texto: NOV(numero('Ana'), numero('Beto')), ts: en(12, 1, 21) });
  await e.decir(NOV('Vale', 'El Puntual'));
  await e.decir(NOV('Vale', 'El Puntual'));
  assert.match(e.privados.at(-1), /etiquetar a Vale, El Puntual/);
  assert.doesNotMatch(e.privados.at(-1), /No sé quién/);
  e.reiniciar();
  e.ahora = localASeg(2027, 1, 1, 9);
  await e.decir(NOV('Vale', 'El Puntual').replace('NOVIEMBRE', 'DICIEMBRE'));
  assert.match(e.privados.at(-1), /etiquetar a Vale, El Puntual/);
}, { ensayo: ENSAYO }));

test('si no conoce a alguien, pasa la lista y aprende quién es', conCierre(async (e) => {
  e.ahora = en(12, 31, 22);
  await e.decir(NOV('Vale', 'Beto').replace('NOVIEMBRE', 'DICIEMBRE'));
  const aviso = e.privados.at(-1);
  assert.match(aviso, /No sé quién es @Vale:/);
  const n = /^(\d+)\. Ana$/m.exec(aviso)[1];
  assert.doesNotMatch(aviso, /^\d+\. Beto$/m);
  await e.decir(`awards Vale es ${n}`);
  assert.match(e.privados.at(-1), /etiquetar a Vale, Beto\./);
  await e.decir('mandá los awards');
  assert.equal(e.grupo[0].etiquetas.Vale, JIDS.Ana);
  await e.decir('awards la jefa es Ana');
  assert.match(e.privados.at(-1), /Anotado: @la jefa es Ana/);
  await e.decir('awards Pepe es Marciano');
  assert.match(e.privados.at(-1), /No encuentro a "Marciano"/);
}));
