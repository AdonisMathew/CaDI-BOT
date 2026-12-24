// Un "modelo" que contesta siempre lo mismo a la charla inventada. Sirve para probar todo lo que
// hay alrededor (citas, conteos, orden, pedidos) sin gastar cupo. No dice nada de cómo escribe el
// de verdad: para eso está probar-awards.js.

const LECTURAS = [
  ['anoten', `MOMENTO: Beto prometió llegar puntual el sábado y Ana le recordó que nunca llegó a horario.
GENTE: Beto, Ana
TIPO: risa
PUNTOS: 4
CITA: Beto: el sabado llego a las 9 en punto, anoten
CITA: Ana: nunca llegaste a las 9 a ningún lado, ni a tu cumpleaños
CITA: Caro: esto no lo dijo nadie en ningún momento
SENSIBLE: no`],
  ['zapatillas', `MOMENTO: Beto avisó que salía pasada la medianoche, porque se había quedado dormido.
GENTE: Beto
TIPO: risa
PUNTOS: 5
CITA: Beto: me quedé dormido con las zapatillas puestas
CITA: Dani: por lo menos estabas listo
SENSIBLE: no`],
  ['San Javier', `**MOMENTO:** A Dani se le murió la moto subiendo a San Javier y bajó en punto muerto.
**GENTE:** Dani
**TIPO:** final
**PUNTOS:** 5
**CITA:** Dani: "vengo bajando en punto muerto, me pasan ciclistas y me saludan"
**CITA:** Beto: le guardamos un minuto de silencio, más que lo que duró prendida
**CITA:** Eli: decí que fue una decisión ecológica
**SENSIBLE:** no`],
  ['pedazo del lado', `MOMENTO: Fede se comió un pedazo de la torta que Caro había hecho para Eli y lo confesó tarde.
GENTE: Fede, Caro, Eli
TIPO: risa
PUNTOS: 5
CITA: Fede: habrá venido así de fábrica
CITA: Caro: LA HICE YO FEDE
CITA: Eli: era mi torta y me enteré por el grupo
SENSIBLE: no
MOMENTO: Fede se comió 14 tortas en 3 minutos.
GENTE: Fede
CITA: Fede: bueno estaba rica`],
  ['Los Pibes', `MOMENTO: Ana y Fede discutieron por el nombre del equipo y terminaron hablando de un gol en contra.
GENTE: Ana, Fede
TIPO: pelea
PUNTOS: 4
CITA: Ana: y así hice más goles que vos, pecho frío
CITA: Fede: fue en contra el gol Ana
CITA: Ana: un gol es un gol
SENSIBLE: no`],
  ['UNA cubetera', `MOMENTO: Eli hizo un asado en su casa, pidió hielo y Fede llegó con una sola cubetera.
GENTE: Eli, Fede
TIPO: evento
PUNTOS: 4
CITA: Eli: Fede trajo UNA cubetera
CITA: Fede: nadie dijo cuánto
SENSIBLE: no
MOMENTO: En el asado se prendió fuego un repasador.
GENTE: Caro, Dani
TIPO: evento
PUNTOS: 4
CITA: Caro: se prendió fuego el repasador pero está todo controlado
CITA: Dani: define controlado
SENSIBLE: no
MOMENTO: Ana se puso tierna a las 3 de la mañana.
GENTE: Ana
TIPO: risa
PUNTOS: 4
CITA: Ana: este grupo es lo peor que me pasó y no lo cambio por nada
SENSIBLE: no`],
  ['llama con bufanda', `MOMENTO: Gabi mandó saludos desde la ruta y contó que vio una llama con bufanda.
GENTE: Gabi
TIPO: risa
PUNTOS: 3
CITA: Gabi: vi una llama con bufanda
SENSIBLE: no`],
  ['un señor con la misma', `MOMENTO: Gabi volvió a buscar la llama y encontró a un señor con la misma bufanda.
GENTE: Gabi
TIPO: risa
PUNTOS: 4
CITA: Gabi: la llama no estaba, estaba un señor con la misma bufanda
SENSIBLE: no`],
  ['menos escribe', `MOMENTO: Beto le preguntó a CaDI quién era la persona más inteligente y CaDI le dijo que la que menos escribe.
GENTE: CaDI, Beto
TIPO: risa
PUNTOS: 4
CITA: CaDI: La respuesta es el que menos escribe
CITA: Beto: me voy a callar un rato por las dudas
SENSIBLE: no`],
  ['mi abuelo', `MOMENTO: Dani contó que murió su abuelo y el grupo lo acompañó.
GENTE: Dani, Ana
TIPO: final
PUNTOS: 4
CITA: Dani: se murió mi abuelo, por eso no contesto
SENSIBLE: una muerte en la familia`],
];

const numeroDe = (prompt, frase) => /\[(C\d+)\]/.exec(prompt.split('\n').find((l) => l.includes(frase) && /^\s*\[C\d+\]/.test(l)) || '')?.[1] ?? 'NO';
const frase = (prompt, texto) => /^(F\d+)/.exec(prompt.split('\n').find((l) => /^F\d+ /.test(l) && l.includes(texto)) || '')?.[1] ?? 'F1';
const momento = (prompt, texto) => /^(M\d+)/.exec(prompt.split('\n').find((l) => /^M\d+ /.test(l) && l.includes(texto)) || '')?.[1] ?? 'M99';

const PREMIOS = {
  Ana: (c) => `TITULO: 🧉 Presidenta del Mate\nTEXTO: Defendió el nombre del equipo hasta las últimas consecuencias. A Beto le hizo el historial completo: [${c('nunca llegaste')}].\nCIERRE: NO`,
  Beto: (c) => `TITULO: ⏰ Premio Puntualidad Suiza\nTEXTO: El 4/12 lo dejó por escrito: [${c('9 en punto')}]. Pasada la medianoche del sábado seguía en su casa: [${c('zapatillas')}].\nCIERRE: [${c('por lo menos')}]`,
  Dani: (c) => `TITULO: 🏍️ Ecologista a la Fuerza\nTEXTO: El 9/12 la moto dijo basta en la subida a San Javier. Volvió igual: [${c('punto muerto')}].\nCIERRE: [${c('ecológica')}]`,
  Fede: (c) => `TITULO: 🍰 Enemigo de la Repostería\nTEXTO: Desapareció un pedazo de la torta de Eli y dio su versión: [${c('fábrica')}]. Caro no la compró: [${c('LA HICE YO')}].\nCIERRE: [${c('me enteré')}]`,
  Caro: (c) => `TITULO: 🧯 Jefa de Seguridad\nTEXTO: Hizo una torta y le duró cuatro horas entera. La vigilancia no es lo suyo.\nCIERRE: NO ${c('x')}`,
  CaDI: (c) => `TITULO: 🤖 Diplomacia Artificial\nTEXTO: Beto le preguntó quién era la mente más brillante del grupo. Contestó: [${c('menos escribe')}].\nCIERRE: [${c('me voy a callar')}]`,
};

export function crearModeloSimulado() {
  const pedidos = [];
  const modelo = async (prompt) => {
    pedidos.push(prompt);
    const c = (f) => numeroDe(prompt, f);
    if (prompt.startsWith('Esta es la charla')) {
      const charla = prompt.split('\nCHARLA\n')[1];
      return LECTURAS.filter(([pista]) => charla.toLowerCase().includes(pista.toLowerCase())).map(([, r]) => r).join('\n') || 'NADA';
    }
    if (prompt.includes('En memoria de')) return `CAIDO: La moto de Dani | Se apagó en la subida a San Javier. [${c('minuto de silencio')}]\nCAIDO: El Titanic | se hundió`;
    if (prompt.includes('APERTURA:')) return `APERTURA: ${frase(prompt, 'ya salgo')}\nFINAL: ${frase(prompt, 'no lo cambio')}\nNUMEROS: 1 torta mordida (${momento(prompt, 'torta')}) · 1 repasador (${momento(prompt, 'repasador')}) · 1 elefante (${momento(prompt, 'moto')})\nPALABRA: cubeteo`;
    if (prompt.includes('cruce del mes')) return `TITULO: 🥊 Clásico del Barrio\nTEXTO: Empezó por el nombre del equipo y terminó en la AFA. Ana: [${c('pecho frío')}]. Fede: [${c('en contra')}].\nCIERRE: [${c('un gol es')}]`;
    if (prompt.includes('Te toca el evento del mes')) return `TITULO: 🔥 El asado de Eli\nTEXTO: Se pidió hielo y hubo un malentendido: [${c('UNA cubetera')}]. A la 1:10 el fuego ya no estaba solo en la parrilla: [${c('repasador')}].\nCIERRE: [${c('define')}]`;
    if (prompt.includes('la mención para')) return `TITULO: 🌎 Corresponsal Andino\nTEXTO: Denunció una llama con bufanda y volvió a chequear la fuente: [${c('un señor')}].\nCIERRE: NO`;
    if (prompt.includes('pidió el administrador')) return `TITULO: 🧊 Comisión de Hielo\nTEXTO: Quedó asentado en actas: [${c('nadie dijo')}].\nCIERRE: NO`;
    const quien = /premio de este mes para (\S+) \(/.exec(prompt)?.[1];
    return PREMIOS[quien]?.(c) ?? 'TITULO: 🏅 Premio\nTEXTO: Estuvo.\nCIERRE: NO';
  };
  return { modelo, pedidos };
}
