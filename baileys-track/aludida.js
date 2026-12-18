// CaDI - ¿Le hablan a CaDI?
//
// En el grupo, "cadi" también es jerga: "Sale cadi", "vamos al Cadi", "CADI AWARDS".
// Antes alcanzaba con que la palabra apareciera en cualquier parte del mensaje, y CaDI
// se metía en charlas que no eran para ella: del 3 al 8 de diciembre de 2026, 21 de sus
// 62 respuestas fueron a mensajes que no le hablaban, y el grupo se quejó.
//
// En un grupo, CaDI se da por aludida solo si:
//   - la etiquetan con @;
//   - responden a un mensaje suyo sin etiquetar a nadie más (si al responderle
//     etiquetan a @Juan, le hablan a Juan de lo que dijo CaDI);
//   - la llaman por el nombre: al principio del mensaje ("CaDI resumen",
//     "Hey CaDI, ..."), después de una coma al final ("Hacé un evento, CaDI")
//     o en una pregunta ("¿Qué predicción das CaDI?"), salvo que el nombre venga
//     después de un artículo o una preposición ("¿vamos al cadi?", "¿sale cadi?").
// Lo que no cuenta, porque así también se habla de la salida o de ella: el nombre
// suelto en el medio o al final sin coma ("Te odia CaDI", "Sale cadi").
// En un privado, siempre (quién puede escribirle lo decide privado.js).
// El "@todos" se resuelve aparte, en todos.js.

const escapar = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Saludos que pueden ir antes del nombre: "Hey CaDI", "Che cadi", "Hola, CaDI"
const SALUDOS = ['hey', 'ey', 'eu', 'che', 'hola', 'holis', 'oye', 'oe', 'epa', 'buenas', 'buen día', 'buen dia', 'buenos días', 'buenos dias', 'buenas tardes', 'buenas noches'];

// "CADI AWARDS" son los premios del grupo, no un llamado
const DESPUES_QUE_NO_LLAMAN = ['award', 'awards'];

// Palabras que, justo antes del nombre en una pregunta, indican que se habla de la salida
// o de CaDI y no que se le pregunta a ella: "¿vamos al cadi?", "¿cuándo hay otro cadi?"
const ANTES_QUE_NO_LLAMAN = new Set([
  'el', 'al', 'del', 'de', 'en', 'un', 'una', 'la', 'a', 'con', 'para', 'por',
  'otro', 'otra', 'ese', 'este', 'mi', 'tu', 'su', 'sale', 'bot', 'proyecto', 'project',
]);

export function crearDetectorDeNombre(nombre) {
  const n = escapar(String(nombre || '').trim());
  if (!n) return () => false;
  const finDePalabra = '(?![\\p{L}\\p{N}])'; // "cadista" o "Cadillac" no son el nombre
  const saludos = SALUDOS.map((s) => escapar(s).replace(/ /g, '\\s+')).join('|');
  const noLlaman = DESPUES_QUE_NO_LLAMAN.map(escapar).join('|');

  // Al principio: signos o emojis opcionales ("¿", "*"), un saludo opcional y el nombre.
  // No cuenta si el mensaje empieza etiquetando a otro ("@Juan cadi dice que...") ni si es
  // una lista que habla de ella ("- CaDI ya arranca sola\n- CaDI ya responde...").
  const alPrincipio = new RegExp(
    `^(?!\\s*[-–—•*]\\s)[^\\p{L}\\p{N}@]*(?:(?:${saludos})[\\s,.!]+)?${n}${finDePalabra}(?![^\\p{L}\\p{N}]*(?:${noLlaman})${finDePalabra})`,
    'iu'
  );
  // Después de una coma, y seguido del final del mensaje o de un signo:
  // "Hacé un evento, CaDI", "¿qué opinás, cadi?", "Hacé la encuesta, CaDI, y después..."
  const trasUnaComa = new RegExp(`,\\s*${n}${finDePalabra}(?=\\s*(?:$|[,.;:!?…)]|\\p{Extended_Pictographic}))`, 'iu');
  // En una pregunta: el nombre seguido de "?" ("¿Qué opinás cadi?", "¿De qué año es, CaDI? ...")
  const enPregunta = new RegExp(`(^|[^\\p{L}\\p{N}])${n}${finDePalabra}(?=\\s*\\?)`, 'giu');

  function lePreguntan(t) {
    for (const m of t.matchAll(enPregunta)) {
      const antes = t.slice(0, m.index + m[1].length).trimEnd();
      const palabraAnterior = (antes.match(/(\p{L}+)$/u)?.[1] || '').toLowerCase();
      if (!ANTES_QUE_NO_LLAMAN.has(palabraAnterior)) return true;
    }
    return false;
  }

  return function laLlamanPorNombre(texto) {
    const t = String(texto || '').trim();
    return alPrincipio.test(t) || trasUnaComa.test(t) || lePreguntan(t);
  };
}

// Devuelve por qué el mensaje es para CaDI ('privado', 'etiqueta', 'respuesta' o 'nombre'),
// o null si no es para ella. esCaDI(jid) dice si un JID es de CaDI (su número o su @lid).
// mencionados: los JID etiquetados en el mensaje. respondeA: el autor del mensaje citado.
export function crearDetectorDeAludida({ nombre, esCaDI }) {
  const laLlamanPorNombre = crearDetectorDeNombre(nombre);
  return function porQueEsParaCaDI({ esGrupo, texto, mencionados = [], respondeA = null }) {
    if (!esGrupo) return 'privado';
    if (mencionados.some((jid) => esCaDI(jid))) return 'etiqueta';
    if (respondeA && esCaDI(respondeA) && mencionados.length === 0) return 'respuesta';
    if (laLlamanPorNombre(texto)) return 'nombre';
    return null;
  };
}
