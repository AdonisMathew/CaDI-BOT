// Que probar-awards.js llegue al final, con un n8n simulado. Correr con: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { crearModeloSimulado } from './modelo-simulado.js';

const guion = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'probar-awards.js');

test('la prueba con charla inventada arma el borrador y anota los pasos', async () => {
  const { modelo } = crearModeloSimulado();
  const n8n = http.createServer((q, r) => {
    let cuerpo = '';
    q.on('data', (d) => (cuerpo += d));
    q.on('end', async () => r.end(JSON.stringify({ text: await modelo(JSON.parse(cuerpo).prompt) })));
  });
  await new Promise((listo) => n8n.listen(0, '127.0.0.1', listo));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cadi-probar-'));
  try {
    const env = { ...process.env, N8N_RESUMEN_URL: `http://127.0.0.1:${n8n.address().port}/webhook/cadi-resumen`, GROQ_RESUMEN_TOKENS_POR_MINUTO: '5000000' };
    const p = spawn(process.execPath, [guion], { cwd: dir, env });
    let salida = '';
    p.stdout.on('data', (d) => (salida += d));
    p.stderr.on('data', (d) => (salida += d));
    const codigo = await new Promise((listo) => p.on('close', listo));
    assert.equal(codigo, 0, salida);
    assert.match(salida, /CADI AWARDS — DICIEMBRE 2026/);
    assert.match(salida, /Ese es el borrador/);
    assert.match(fs.readFileSync(path.join(dir, 'data', 'prueba-awards.txt'), 'utf8'), /PEDIDO 1\n[\s\S]*RESPUESTA/);
  } finally {
    n8n.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
