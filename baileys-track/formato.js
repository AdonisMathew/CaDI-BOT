// CaDI - Formato de WhatsApp
//
// gpt-oss escribe en Markdown y a veces se le escapa una negrita con dos asteriscos
// (**así**), aunque el prompt le pide el formato de WhatsApp. WhatsApp usa uno solo
// (*así*), así que quedaban asteriscos sueltos. Pasaba en resúmenes y listas: 4 de 227
// respuestas entre el 5/11 y el 12/12 de 2026. El bridge lo corrige antes de enviar.

// "**hola**" -> "*hola*". No toca "2**3" (una potencia) ni asteriscos sin pareja,
// y la negrita no cruza de una línea a otra.
const NEGRITA_MARKDOWN = /(?<![\p{L}\p{N}*])\*\*(?=\S)([^\n]*?\S)\*\*(?![\p{L}\p{N}*])/gu;

// "*Matías Morales, 21:30 h": un asterisco pegado al empezar el renglón y sin pareja es una
// viñeta mal escrita
const VINETA_PEGADA = /^([ \t]*)\*(?=[^\s*])(?=[^*\n]*$)/gm;

// Los datos internos que el modelo recibe con cada mensaje ("[SISTEMA - NO MOSTRAR...:
// remitente=..., nivel_acceso=...]"). A veces los copia en la respuesta, y no siempre con
// la palabra SISTEMA: el 14/12 salió al grupo "[remitente=..., nivel_acceso=...]".
const DATOS_INTERNOS = /\[\s*SISTEMA\b[^\]]*\]|\[[^\]]*\b(?:nivel_acceso|remitente)\s*=[^\]]*\]/gi;

export function sinDatosInternos(texto) {
  return String(texto ?? '')
    .replace(DATOS_INTERNOS, '')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

export function aFormatoWhatsApp(texto) {
  return String(texto ?? '').replace(NEGRITA_MARKDOWN, '*$1*').replace(VINETA_PEGADA, '$1• ');
}
