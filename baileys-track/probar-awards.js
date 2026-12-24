// CaDI - Probar los Awards con el modelo de verdad y una charla inventada
//
//      node probar-awards.js
//
// Hace falta n8n con el workflow "CaDI - Resúmenes" activo. No toca la memoria de CaDI, no manda
// nada por WhatsApp y no usa la charla del grupo: sirve para ver cómo escribe el modelo antes de
// usarlo en serio. Tarda unos 10 minutos y gasta cerca de un cuarto del cupo diario de los resúmenes.
// Lo que se le pidió y lo que contestó, paso por paso, queda en data/prueba-awards.txt.

import 'dotenv/config';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { abrirMemoria, localASeg } from './memoria.js';
import { crearAwards } from './awards-mes.js';
import { crearPedidos } from './modelo.js';
import { charlaInventada, EDICIONES, GRUPO } from './test/charla-inventada.js';

const webhook = process.env.N8N_WEBHOOK_URL || 'http://localhost:5678/webhook/cadi-grupo';
const pedir = crearPedidos({
  url: process.env.N8N_RESUMEN_URL || webhook.replace(/[^/]+\/?$/, 'cadi-resumen'),
  token: process.env.N8N_WEBHOOK_TOKEN,
  tokensPorMinuto: Number(process.env.GROQ_RESUMEN_TOKENS_POR_MINUTO) || undefined,
});
const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'cadi-awards-'));
const logger = { info() {}, warn: (d, m) => console.log('⚠️ ', m, d?.motivo ?? ''), error: console.error };
process.env.MEMORIA_ACTIVA = 'true';
const memoria = abrirMemoria({ archivo: path.join(carpeta, 'prueba.db'), logger });
EDICIONES.forEach((texto, i) => memoria.guardarMensaje({ waId: `e${i}`, chat: GRUPO, autor: 'Dani', texto: texto.replace('1.250 mensajes', '120 mensajes'), ts: localASeg(2026, 11 + i, 1, 20) }));
// Poco relleno: los días sin historia no gastan un pedido
charlaInventada({ porDia: 3 }).forEach((f, i) => memoria.guardarMensaje({ waId: `m${i}`, chat: GRUPO, autor: f.nombre, autorJid: f.jid, texto: f.texto, ts: f.ts, esBot: f.esBot }));

// El 1 de enero, con CaDI prendida todo diciembre
let ahora = localASeg(2027, 1, 1, 11);
fs.mkdirSync(path.join(carpeta, 'awards'));
fs.writeFileSync(path.join(carpeta, 'awards', 'estado.json'), JSON.stringify({ registroDesde: localASeg(2026, 12, 1) }));
const registro = 'data/prueba-awards.txt';
fs.mkdirSync('data', { recursive: true });
fs.writeFileSync(registro, `Prueba de los Awards, ${new Date().toISOString()}\n`);
const anotar = (texto) => fs.appendFileSync(registro, `${texto}\n`);
let pedidos = 0;
let listo = false;
const awards = crearAwards({
  memoria,
  logger,
  grupo: GRUPO,
  carpeta: path.join(carpeta, 'awards'),
  ahora: () => ahora,
  tope: { pedidos: 500, tokens: Infinity },
  minimo: 1, // la charla inventada es corta a propósito
  pedirAlModelo: async (prompt, ajustes) => {
    anotar(`\n>>>>> PEDIDO ${++pedidos}\n${prompt}`);
    const r = await pedir(prompt, ajustes).catch((err) => {
      anotar(`<<<<< FALLÓ: ${err.message}`);
      throw err;
    });
    anotar(`<<<<< RESPUESTA\n${r}`);
    process.stdout.write(`\r${pedidos} de unos 30 pedidos al modelo...`);
    return r;
  },
  alDueño: async (texto) => {
    listo = true;
    anotar(`\n===== LO QUE LE LLEGARÍA AL DUEÑO\n${texto}`);
    console.log(`\n\n${texto}`);
  },
  alGrupo: async () => {},
});
try {
  for (let i = 0; i < 200 && !listo; i++) {
    await awards.revisar();
    ahora += 120;
  }
  if (!listo) console.log('\nNo llegó a armar el borrador.');
  console.log(`\nTodos los pasos quedaron en ${path.resolve(registro)}`);
  if (!listo) process.exitCode = 1;
} finally {
  memoria.cerrar();
  fs.rmSync(carpeta, { recursive: true, force: true });
}
