// Pruebas de ocultar-ventanas.cjs (procesos de n8n sin ventana). Correr con: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as cp from 'node:child_process';
import ocultar from '../ocultar-ventanas.cjs';

const { conVentanaOculta, ocultarVentanas } = ocultar;
const cb = () => {};

test('agrega windowsHide en cada forma de llamar a spawn y exec', () => {
  assert.deepEqual(conVentanaOculta(['node']), ['node', { windowsHide: true }]);
  assert.deepEqual(conVentanaOculta(['node', ['-v']]), ['node', ['-v'], { windowsHide: true }]);
  assert.deepEqual(conVentanaOculta(['node', { cwd: 'x' }]), ['node', { cwd: 'x', windowsHide: true }]);
  assert.deepEqual(conVentanaOculta(['node', ['-v'], { env: {} }]), ['node', ['-v'], { env: {}, windowsHide: true }]);
  assert.deepEqual(conVentanaOculta(['node', undefined, { cwd: 'x' }]), ['node', undefined, { cwd: 'x', windowsHide: true }]);
  assert.deepEqual(conVentanaOculta(['dir', cb]), ['dir', { windowsHide: true }, cb]);
  assert.deepEqual(conVentanaOculta(['node', ['-v'], cb]), ['node', ['-v'], { windowsHide: true }, cb]);
});

test('respeta a quien pide la ventana a propósito', () => {
  assert.deepEqual(conVentanaOculta(['node', ['-v'], { windowsHide: false }]), ['node', ['-v'], { windowsHide: false }]);
});

test('con el parche, child_process sigue andando igual', async () => {
  ocultarVentanas();
  ocultarVentanas(); // dos veces no lo envuelve dos veces
  const salida = cp.execFileSync(process.execPath, ['-e', 'process.stdout.write("ok")'], { encoding: 'utf8' });
  assert.equal(salida, 'ok');
  assert.equal(cp.spawnSync(process.execPath, ['-e', 'process.exit(3)']).status, 3);
  const deExec = await new Promise((resolve, reject) =>
    cp.execFile(process.execPath, ['-e', 'process.stdout.write("hola")'], (err, out) => (err ? reject(err) : resolve(out))),
  );
  assert.equal(deExec, 'hola');
});
