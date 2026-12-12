// CaDI - Formato de WhatsApp
//
// gpt-oss escribe en Markdown y a veces se le escapa una negrita con dos asteriscos
// (**así**), aunque el prompt le pide el formato de WhatsApp. WhatsApp usa uno solo
// (*así*), así que quedaban asteriscos sueltos. Pasaba en resúmenes y listas: 4 de 227
// respuestas entre el 5/11 y el 12/12 de 2026. El bridge lo corrige antes de enviar.

// "**hola**" -> "*hola*". No toca "2**3" (una potencia) ni asteriscos sin pareja,
// y la negrita no cruza de una línea a otra.
const NEGRITA_MARKDOWN = /(?<![\p{L}\p{N}*])\*\*(?=\S)([^\n]*?\S)\*\*(?![\p{L}\p{N}*])/gu;

export function aFormatoWhatsApp(texto) {
  return String(texto ?? '').replace(NEGRITA_MARKDOWN, '*$1*');
}
