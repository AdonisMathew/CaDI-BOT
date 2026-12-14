// Arranca a CaDI (bridge + n8n) con PM2, pero solo lo que no está corriendo.
//
// Lo usa la tarea "CaDI" del Programador de tareas de Windows cada vez que
// iniciás sesión (la registra instalar-arranque.ps1). También se puede correr
// a mano (`node arrancar.cjs`): si ya anda todo, no toca nada.
//
// Lee ecosystem.config.cjs cada vez, así que no depende de `pm2 save` ni de
// una lista de procesos guardada con una configuración vieja.
'use strict';

const { execFileSync, execSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const AQUI = __dirname;
const LOG = path.join(AQUI, 'data', 'arranque.log');
const LOG_MAX_BYTES = 200_000;
const ESTADOS_OK = new Set(['online', 'launching']);
const INTENTOS = 3;
const ESPERA_ENTRE_INTENTOS_MS = 30_000;
const ESPERA_ONLINE_MS = 60_000;

/** Nombres de las apps de PM2 que todavía no están corriendo. */
function appsQueFaltan(salidaJlist, apps) {
  // Si el daemon no estaba prendido, `pm2 jlist` primero escribe líneas como
  // "[PM2] Spawning PM2 daemon..."; la lista es la línea que empieza con [{ o [].
  const linea = String(salidaJlist)
    .split(/\r?\n/)
    .find((l) => /^\[(\{|\])/.test(l.trim()));
  if (!linea) throw new Error('pm2 jlist no devolvió la lista de procesos');
  const corriendo = new Set(
    JSON.parse(linea.trim())
      .filter((p) => ESTADOS_OK.has(p.pm2_env?.status))
      .map((p) => p.name),
  );
  return apps.filter((nombre) => !corriendo.has(nombre));
}

function anotar(texto) {
  const linea = `${new Date().toLocaleString('sv-SE')} ${texto}\n`;
  try {
    fs.mkdirSync(path.dirname(LOG), { recursive: true });
    if (fs.existsSync(LOG) && fs.statSync(LOG).size > LOG_MAX_BYTES) {
      fs.renameSync(LOG, `${LOG}.1`);
    }
    fs.appendFileSync(LOG, linea);
  } catch {
    // Sin log no se frena el arranque.
  }
  process.stdout.write(linea);
}

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const pm2Cli = path.join(
    execSync('npm root -g', { encoding: 'utf8', windowsHide: true }).trim(),
    'pm2',
    'bin',
    'pm2',
  );
  const pm2 = (...args) =>
    execFileSync(process.execPath, [pm2Cli, ...args], {
      cwd: AQUI,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 120_000,
    });
  const apps = require('./ecosystem.config.cjs').apps.map((a) => a.name);

  for (let intento = 1; intento <= INTENTOS; intento++) {
    try {
      const faltan = appsQueFaltan(pm2('jlist'), apps);
      if (faltan.length === 0) {
        anotar(intento === 1 ? 'Ya estaba todo andando.' : 'Todo andando.');
        return 0;
      }
      anotar(`Arranco: ${faltan.join(', ')} (intento ${intento})`);
      pm2('start', 'ecosystem.config.cjs', '--only', faltan.join(','));

      const hasta = Date.now() + ESPERA_ONLINE_MS;
      while (Date.now() < hasta) {
        await dormir(5_000);
        if (appsQueFaltan(pm2('jlist'), apps).length === 0) {
          anotar('Todo andando.');
          return 0;
        }
      }
      anotar(`Siguen sin arrancar: ${appsQueFaltan(pm2('jlist'), apps).join(', ')}`);
    } catch (err) {
      anotar(`Error: ${String(err.message || err).split('\n')[0]}`);
    }
    if (intento < INTENTOS) await dormir(ESPERA_ENTRE_INTENTOS_MS);
  }
  return 1;
}

if (require.main === module) {
  main().then((codigo) => process.exit(codigo));
}

module.exports = { appsQueFaltan };
