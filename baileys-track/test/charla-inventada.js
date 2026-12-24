// Un mes de charla inventada, para probar los Awards sin usar la del grupo. Nadie de acá existe.
// La usan las pruebas y probar-awards.js.
import { localASeg } from '../memoria.js';

export const GRUPO = '120000000000000009@g.us';
export const JIDS = Object.fromEntries(['Ana', 'Beto', 'Caro', 'Dani', 'Eli', 'Fede', 'Gabi'].map((n, i) => [n, `10000000000000${i + 1}@lid`]));

// [día, hora, minuto, autor, texto]. Cada bloque es algo que pasó
const HISTORIAS = [
  // Beto promete llegar temprano
  [4, 13, 10, 'Beto', 'el sábado llego a las 9 en punto, anoten'],
  [4, 13, 11, 'Caro', 'lo anoto y lo enmarco'],
  [4, 13, 12, 'Ana', 'nunca llegaste a las 9 a ningún lado, ni a tu cumpleaños'],
  [6, 0, 40, 'Beto', 'ya salgo'],
  [6, 0, 41, 'Ana', 'son las 12 y media boludo'],
  [6, 0, 55, 'Beto', 'me quedé dormido con las zapatillas puestas'],
  [6, 0, 56, 'Dani', 'por lo menos estabas listo'],
  // La moto de Dani
  [9, 19, 5, 'Dani', 'se me quedó la moto en la subida a San Javier'],
  [9, 19, 6, 'Dani', 'vengo bajando en punto muerto, me pasan ciclistas y me saludan'],
  [9, 19, 8, 'Eli', 'decí que fue una decisión ecológica'],
  [9, 19, 30, 'Dani', 'el mecánico dice que la dé por muerta'],
  [9, 19, 31, 'Beto', 'le guardamos un minuto de silencio, más que lo que duró prendida'],
  // La guerra de la torta de Caro
  [13, 17, 0, 'Caro', 'hice una torta para el cumple de Eli, no la toquen'],
  [13, 21, 15, 'Caro', 'QUIEN FUE'],
  [13, 21, 15, 'Caro', 'LE FALTA UN PEDAZO DEL LADO DE ATRÁS'],
  [13, 21, 17, 'Fede', 'habrá venido así de fábrica'],
  [13, 21, 18, 'Caro', 'LA HICE YO FEDE'],
  [13, 21, 20, 'Fede', 'bueno estaba rica'],
  [13, 21, 22, 'Eli', 'era mi torta y me enteré por el grupo'],
  // La pelea por el nombre del equipo
  [17, 22, 0, 'Ana', 'el equipo se llama Los Pibes y no se discute'],
  [17, 22, 1, 'Fede', 'se discute, vos pateás con los ojos cerrados'],
  [17, 22, 2, 'Ana', 'y así hice más goles que vos, pecho frío'],
  [17, 22, 4, 'Fede', 'fue en contra el gol Ana'],
  [17, 22, 5, 'Ana', 'un gol es un gol'],
  [17, 22, 9, 'Beto', 'tienen razón los dos en ser un desastre'],
  // El asado de fin de mes, que sigue de madrugada
  [30, 21, 0, 'Eli', 'hay asado en casa, traigan hielo'],
  [30, 21, 40, 'Fede', 'llevé hielo'],
  [30, 23, 50, 'Eli', 'Fede trajo UNA cubetera'],
  [30, 23, 52, 'Fede', 'nadie dijo cuánto'],
  [31, 1, 10, 'Caro', 'se prendió fuego el repasador pero está todo controlado'],
  [31, 1, 12, 'Dani', 'define controlado'],
  [31, 3, 30, 'Ana', 'este grupo es lo peor que me pasó y no lo cambio por nada'],
  // Gabi aparece poco
  [11, 9, 0, 'Gabi', 'saludos desde la ruta, vi una llama con bufanda'],
  [22, 9, 0, 'Gabi', 'la llama no estaba, estaba un señor con la misma bufanda'],
  // CaDI
  [15, 12, 0, 'Beto', 'CaDI, quién es el más inteligente del grupo?'],
  [15, 12, 1, 'CaDI', 'Revisé el historial completo. La respuesta es el que menos escribe.'],
  [15, 12, 2, 'Beto', 'me voy a callar un rato por las dudas'],
  // Algo serio, que no tiene que salir
  [20, 23, 0, 'Dani', 'se murió mi abuelo, por eso no contesto'],
  [20, 23, 2, 'Ana', 'te queremos mucho Dani, lo que necesites'],
];

const RELLENO = ['buen día gente', 'alguien sabe a qué hora cierra el súper', 'jajaja', 'yo hoy no puedo, trabajo hasta tarde', 'pasen fotos', 'qué calor que hace la verdad', '[sticker]', 'quién juega el jueves', 'después les cuento bien', 'me olvidé las llaves otra vez', 'ok', 'hoy cocino yo así que no se quejen'];

/** Los mensajes de diciembre de 2026: [{ nombre, jid, texto, ts, esBot }] */
export function charlaInventada({ porDia = 45 } = {}) {
  let semilla = 7;
  const azar = (n) => (semilla = (semilla * 48271) % 2147483647) % n;
  const gente = ['Ana', 'Ana', 'Ana', 'Beto', 'Beto', 'Caro', 'Caro', 'Dani', 'Eli', 'Fede'];
  const filas = [];
  const poner = (dia, h, m, s, nombre, texto) => filas.push({ nombre, jid: JIDS[nombre] ?? null, texto, ts: localASeg(2026, 12, dia, h, m, s), esBot: nombre === 'CaDI' });
  for (let d = 1; d <= 31; d++) {
    for (let i = 0; i < porDia; i++) {
      const quien = gente[azar(gente.length)];
      let texto = RELLENO[azar(RELLENO.length)];
      if (quien === 'Ana' && azar(4) === 0) texto = `posta ${texto}`; // su muletilla
      if (d > 8 && azar(12) === 0) texto = 'esto es un cubeteo total'; // la palabra del mes
      poner(d, 8 + azar(15), azar(60), azar(60), quien, texto);
    }
  }
  for (const [d, h, m, nombre, texto] of HISTORIAS) poner(d, h, m, 30, nombre, texto);
  return filas.sort((a, b) => a.ts - b.ts);
}

/** Dos ediciones anteriores, también inventadas */
export const EDICIONES = [
  `🏆 *CADI AWARDS — OCTUBRE 2026* 🏆
_"este mes ordeno mi vida"_ — Beto, 2/10

📊 1.100 mensajes · 1 mudanza

🧉 *Presidenta del Mate*
@Ana
310 mensajes: 1 de cada 4. Llevó el termo a un casamiento y lo sentó en la mesa principal. _"Es de la familia"_.
_"El termo comió más que yo"_ — Fede

📦 *Mudanza Exprés*
@Dani
Se mudó dos cuadras en catorce viajes. El 12/10 se olvidó la cama: _"dormí parado, como los caballos"_.
_"Los caballos pagan menos alquiler"_ — Eli

🗣️ *Muletilla de Oro*
@Ana: *"Posta"* x31. Escolta: Caro (8).
Palabra del mes: *caballo* (12 veces).

🌎 *Corresponsal Rural*: Gabi. Mandó una foto de una vaca y no explicó nada.

🕯️ *En memoria de…*
*La cama de Dani*: nadie la fue a buscar.

Nos vemos en noviembre 🤖`,
  `🏆 *CADI AWARDS — NOVIEMBRE 2026* 🏆
_"todo mal pero con onda"_ — Caro, 5/11

📊 1.250 mensajes (+14 %) · 1 paraguas

🧉 *Presidenta del Mate* (bicampeona)
@Ana
340 mensajes: 1 de cada 4. Quiso cobrar entrada para tomar de su termo: _"el agua caliente no se paga sola"_. Juntó dos caramelos y un botón.
_"Puse el botón yo"_ — Beto

☂️ *Premio Paraguas*
@Fede
El 8/11 prestó un paraguas. El 9/11 lo pidió de vuelta en mitad de la lluvia: _"los negocios son los negocios"_.
_"Me mojé por culpa de un contrato verbal"_ — Eli

🗣️ *Muletilla de Oro*
@Ana: *"Posta"* x40 (bicampeona). Escolta: Beto (11).
Palabra del mes: *paraguas* (15 veces).

🌎 *Corresponsal Climático*: Gabi. Avisó que llovía cuando ya había parado.

🕯️ *En memoria de…*
*El paraguas de Fede*: voló en Yerba Buena.

Nos vemos en diciembre 🎄`,
];
