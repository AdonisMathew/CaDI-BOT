// La etiqueta "@all" de WhatsApp: la que sale en color y le avisa a todo el grupo.
//
// No es una lista de personas: es el texto "@all" más una marca en el mensaje (nonJidMentions, el campo
// 70 de ContextInfo). Baileys 6.7.23 no conoce ese campo y lo borraría al armar el mensaje, así que acá
// se le enseña. En Baileys 7 ya viene, y entonces esto no hace nada.
//
// En grupos de más de 32 personas, WhatsApp solo se la acepta a los administradores.

const CAMPO = (70 << 3) | 0; // número de campo y tipo (0 = entero), como lo pide protobuf

export function habilitarEtiquetaATodos(proto) {
  const info = proto.ContextInfo;
  if ('nonJidMentions' in info.prototype) return;
  info.prototype.nonJidMentions = null;
  const { fromObject, encode } = info;
  info.fromObject = (objeto) => {
    const m = fromObject(objeto);
    if (objeto.nonJidMentions) m.nonJidMentions = objeto.nonJidMentions;
    return m;
  };
  info.encode = (mensaje, writer) => {
    const w = encode(mensaje, writer);
    return mensaje.nonJidMentions ? w.uint32(CAMPO).uint32(mensaje.nonJidMentions) : w;
  };
}
