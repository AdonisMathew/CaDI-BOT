// Pruebas de los días pendientes de resumen (workflow "CaDI - Resumen diario").
// Correr con: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { abrirMemoria, fechaISO, relojLocal } from '../memoria.js';

const CHAT = '120000000000000001@g.us';

function memoriaDePrueba() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cadi-resumenes-'));
  const silencio = { info() {}, warn() {}, error() {} };
  const memoria = abrirMemoria({ archivo: path.join(dir, 'prueba.db'), logger: silencio });
  return {
    memoria,
    cerrar() {
      memoria.cerrar();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

// Un día de charla: n mensajes desde `desde`, uno por minuto
function charla(memoria, prefijo, desde, n) {
  for (let i = 0; i < n; i++) {
    const autor = i % 2 ? 'Ana' : 'Beto';
    memoria.guardarMensaje({ waId: `${prefijo}${i}`, chat: CHAT, autor, texto: `mensaje ${i} ${'de charla '.repeat(8)}`, ts: desde + i * 60 });
  }
}

test('si una tanda se cortó a mitad de un día, entrega solo las partes que faltan', () => {
  const { memoria, cerrar } = memoriaDePrueba();
  try {
    const dia = relojLocal().aSeg(3, 10); // hace 3 días, a las 10
    charla(memoria, 'a', dia, 60);
    const fecha = fechaISO(dia);
    const partes = () => memoria.pendientesDeResumen({ maxCaracteres: 1500 }).filter((p) => p.fecha === fecha).map((p) => p.parte);

    const todas = partes();
    assert.ok(todas.length >= 3, `se esperaban varias partes y hubo ${todas.length}`);
    memoria.guardarResumen(CHAT, fecha, 1, 'Resumen de la primera parte');
    assert.deepEqual(partes(), todas.slice(1));
    for (const p of todas) memoria.guardarResumen(CHAT, fecha, p, 'Listo');
    assert.deepEqual(partes(), []);
  } finally {
    cerrar();
  }
});

test('no resume el día de hoy, y mira tan atrás como se le pida', () => {
  const { memoria, cerrar } = memoriaDePrueba();
  try {
    const reloj = relojLocal();
    charla(memoria, 'h', reloj.ahora - 20 * 60, 20); // los últimos 20 minutos
    const hace20 = reloj.aSeg(20, 15);
    charla(memoria, 'v', hace20, 20);

    const fechas = (maxDias) => [...new Set(memoria.pendientesDeResumen({ maxDias }).map((p) => p.fecha))];
    assert.ok(!fechas(7).includes(fechaISO(hace20)));
    assert.ok(fechas(30).includes(fechaISO(hace20)));
    assert.ok(!fechas(30).includes(fechaISO(reloj.ahora)));
  } finally {
    cerrar();
  }
});
