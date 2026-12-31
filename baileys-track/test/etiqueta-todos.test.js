import test from 'node:test';
import assert from 'node:assert/strict';
import { habilitarEtiquetaATodos } from '../etiqueta-todos.js';

// Un protobuf de mentira, con lo justo: anota lo que se escribiría
function protoFalso() {
  class ContextInfo {}
  ContextInfo.fromObject = (o) => Object.assign(new ContextInfo(), { mentionedJid: o.mentionedJid });
  ContextInfo.encode = (m, w) => w.uint32(122).uint32(m.mentionedJid.length);
  return { ContextInfo };
}
const papel = () => ({ escrito: [], uint32(n) { this.escrito.push(n); return this; } });

test('el mensaje a todos lleva la marca de WhatsApp; los demás quedan igual', () => {
  const proto = protoFalso();
  habilitarEtiquetaATodos(proto);
  habilitarEtiquetaATodos(proto); // dos veces no la escribe dos veces
  const { fromObject, encode } = proto.ContextInfo;
  assert.deepEqual(encode(fromObject({ mentionedJid: ['a'], nonJidMentions: 1 }), papel()).escrito, [122, 1, 560, 1]);
  assert.deepEqual(encode(fromObject({ mentionedJid: ['a'] }), papel()).escrito, [122, 1]);
});

test('si Baileys ya conoce la marca, no se toca nada', () => {
  const proto = protoFalso();
  proto.ContextInfo.prototype.nonJidMentions = null;
  const { encode } = proto.ContextInfo;
  habilitarEtiquetaATodos(proto);
  assert.equal(proto.ContextInfo.encode, encode);
});
