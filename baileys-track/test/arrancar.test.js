// Pruebas de arrancar.cjs (qué apps de PM2 hay que arrancar). Correr con: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import arrancar from '../arrancar.cjs';

const { appsQueFaltan } = arrancar;
const APPS = ['cadi-bridge', 'n8n'];
const proceso = (name, status) => ({ name, pm2_env: { status } });
const jlist = (...procesos) => JSON.stringify(procesos);

test('no arranca nada si las dos apps ya están corriendo', () => {
  const salida = jlist(proceso('cadi-bridge', 'online'), proceso('n8n', 'launching'));
  assert.deepEqual(appsQueFaltan(salida, APPS), []);
});

test('arranca las que faltan, las paradas y las que fallaron', () => {
  assert.deepEqual(appsQueFaltan(jlist(proceso('n8n', 'online')), APPS), ['cadi-bridge']);
  const salida = jlist(proceso('cadi-bridge', 'stopped'), proceso('n8n', 'errored'));
  assert.deepEqual(appsQueFaltan(salida, APPS), APPS);
});

test('entiende la salida de pm2 cuando recién prende el daemon', () => {
  const salida = '[PM2] Spawning PM2 daemon with pm2_home=C:\\Users\\x\\.pm2\r\n[PM2] PM2 Successfully daemonized\r\n[]\r\n';
  assert.deepEqual(appsQueFaltan(salida, APPS), APPS);
});

test('avisa si pm2 no devolvió la lista', () => {
  assert.throws(() => appsQueFaltan('[PM2][ERROR] algo salió mal', APPS), /no devolvió la lista/);
});
