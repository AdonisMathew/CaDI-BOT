// Se carga antes que n8n (`node_args` en ecosystem.config.cjs) para que los
// procesos que lanza n8n no abran ventanas.
//
// Por qué: PM2 arranca a n8n sin consola, y n8n lanza su "task runner" (el
// proceso que corre los nodos Code, como Armar contexto) sin `windowsHide`.
// Windows le abre entonces una ventana de terminal vacía, "n8n task-runner";
// si alguien la cierra, el runner se corta. Con esto, todo proceso que lance
// n8n arranca sin ventana, salvo que pida explícitamente `windowsHide: false`.
'use strict';

/**
 * Devuelve los argumentos de spawn/exec/execFile/fork con `windowsHide: true`
 * en las opciones (si no lo traían), respetando las formas de llamarlos:
 * (comando), (comando, args), (comando, opciones), (comando, args, opciones),
 * y con un callback al final en exec/execFile.
 */
function conVentanaOculta(argumentos) {
  const a = [...argumentos];
  const conArgs = Array.isArray(a[1]) || (a[1] == null && a.length > 2);
  const i = conArgs ? 2 : 1;
  if (a[i] == null) {
    a[i] = { windowsHide: true };
  } else if (typeof a[i] === 'function') {
    a.splice(i, 0, { windowsHide: true });
  } else if (typeof a[i] === 'object' && a[i].windowsHide === undefined) {
    a[i] = { ...a[i], windowsHide: true };
  }
  return a;
}

const FUNCIONES = ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork'];

function ocultarVentanas() {
  const cp = require('node:child_process');
  if (cp.__cadiVentanasOcultas) return;
  for (const nombre of FUNCIONES) {
    const original = cp[nombre];
    cp[nombre] = function (...argumentos) {
      return original.apply(this, conVentanaOculta(argumentos));
    };
  }
  cp.__cadiVentanasOcultas = true;
  // Que también lo vean los `import { spawn } from 'node:child_process'`.
  require('node:module').syncBuiltinESMExports();
}

if (process.platform === 'win32') ocultarVentanas();

module.exports = { conVentanaOculta, ocultarVentanas };
