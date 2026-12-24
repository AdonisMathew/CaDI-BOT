// Pruebas de exportado.js. Correr con: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { localASeg } from '../memoria.js';
import { compararConLaMemoria, movimientoDe, parsearExportado, textoDelArchivo } from '../exportado.js';

// Un .zip con un solo archivo, como el que arma WhatsApp
function zipCon(nombre, contenido) {
  const datos = deflateRawSync(Buffer.from(contenido));
  const n = Buffer.from(nombre);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(datos.length, 18);
  local.writeUInt16LE(n.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(datos.length, 20);
  central.writeUInt16LE(n.length, 28);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0);
  fin.writeUInt16LE(1, 10);
  fin.writeUInt32LE(local.length + n.length + datos.length, 16);
  return Buffer.concat([local, n, datos, central, n, fin]);
}

const CHAT = `1/12/26, 20:10 - Los mensajes están cifrados de extremo a extremo.
3/12/26, 20:15 - Ana Agenda: arranca el asado
traigan hielo
3/12/26, 20:15 - Beto Agenda: @\u2068Ana Agenda\u2069 ya voy para allá
3/12/26, 20:16 - Caro Agenda salió del grupo.
3/12/26, 20:17 - Ana Agenda: <Multimedia omitido>
mirá esa pinta
3/12/26, 20:18 - Beto Agenda: jaja
3/12/26, 20:18 - Beto Agenda: jaja`;

test('lee el .txt y el .zip, con los avisos del grupo aparte', () => {
  for (const archivo of [Buffer.from(CHAT), zipCon('Chat de WhatsApp.txt', CHAT)]) {
    const r = parsearExportado(textoDelArchivo(archivo));
    assert.equal(r.filas.length, 5);
    assert.equal(r.filas[0].texto, 'arranca el asado\ntraigan hielo');
    assert.deepEqual(r.avisos.map((a) => movimientoDe(a.texto)).filter(Boolean), [{ que: 'salida', quien: 'Caro Agenda', por: null }]);
  }
  assert.throws(() => textoDelArchivo(zipCon('foto.jpg', 'x')), /no trae el \.txt/);
  assert.equal(parsearExportado(CHAT, undefined, { desdeMes: '2027-01' }).filas.length, 0);
});

test('reconoce quién entró, quién salió y quién fue echado', () => {
  assert.deepEqual(movimientoDe('Ana eliminó a Beto.'), { que: 'expulsion', quien: 'Beto', por: 'Ana' });
  assert.deepEqual(movimientoDe('Eliminaste a Beto'), { que: 'expulsion', quien: 'Beto', por: null });
  assert.deepEqual(movimientoDe('Ana añadió a Beto'), { que: 'entrada', quien: 'Beto', por: 'Ana' });
  assert.deepEqual(movimientoDe('Beto se unió usando el enlace de invitación de este grupo'), { que: 'entrada', quien: 'Beto', por: null });
  assert.deepEqual(movimientoDe('Se unió Beto con un enlace de invitación.'), { que: 'entrada', quien: 'Beto', por: null });
  assert.equal(movimientoDe('Ana cambió la descripción del grupo.'), null);
});

test('suma solo lo que falta, y aprende quién es quién aunque los nombres no coincidan', () => {
  const t = (h, m, s = 0) => localASeg(2026, 12, 3, h, m, s);
  const vivo = (autor, jid, texto, ts, esBot = false) => ({ autor, jid, texto, ts, esBot });
  const guardadas = [
    vivo('𝓐𝓷𝓪 ✨', '1@lid', 'arranca el asado\ntraigan hielo', t(20, 15, 41)),
    vivo('beto_el_1', '2@lid', '@111222333444 ya voy para allá', t(20, 15, 50)),
    vivo('beto_el_1', '2@lid', 'jaja', t(20, 18, 3)),
    // Una encuesta: en vivo se guarda con otras palabras
    vivo('𝓐𝓷𝓪 ✨', '1@lid', '[encuesta: ¿Asado? — sí / no]', t(20, 30, 3)),
  ];
  const exportadas = [...parsearExportado(CHAT).filas, { autor: 'Ana Agenda', texto: 'ENCUESTA:\n¿Asado?\nOPCIÓN: sí', ts: t(20, 30) }];
  const r = compararConLaMemoria(exportadas, guardadas);
  assert.deepEqual(r.personas.get('Ana Agenda'), { autor: '𝓐𝓷𝓪 ✨', jid: '1@lid', esBot: false });
  assert.equal(r.personas.get('Beto Agenda').jid, '2@lid');
  // Faltan la foto y el segundo "jaja"; quedan a nombre de quien ya conoce la memoria
  assert.deepEqual(r.nuevas.map((n) => [n.autor, n.jid, n.texto]), [
    ['𝓐𝓷𝓪 ✨', '1@lid', '[multimedia] mirá esa pinta'],
    ['beto_el_1', '2@lid', 'jaja'],
  ]);
  assert.equal(r.iguales, 4);
});
