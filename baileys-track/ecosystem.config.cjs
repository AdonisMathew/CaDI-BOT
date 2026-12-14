// Configuración de PM2: mantiene al bridge y a n8n corriendo en segundo plano
// y los vuelve a levantar solos si se caen.
//
//   npm install -g pm2           (una sola vez)
//   pm2 start ecosystem.config.cjs
//   pm2 status | pm2 logs | pm2 restart cadi-bridge | pm2 stop all
//
// Funciona igual en Windows y en Linux (por ejemplo, en la netbook).

const path = require('path');
const { execSync } = require('child_process');

// Ruta al n8n instalado globalmente (npm install -g n8n). En Windows, PM2 no
// puede arrancar el atajo "n8n.cmd", así que le pasamos el archivo JS real.
const N8N_BIN =
  process.env.N8N_BIN ||
  path.join(execSync('npm root -g').toString().trim(), 'n8n', 'bin', 'n8n');

module.exports = {
  apps: [
    {
      name: 'cadi-bridge',
      script: 'index.js',
      cwd: __dirname,
      autorestart: true,
      exp_backoff_restart_delay: 2000, // si se cae en bucle, espera cada vez más entre reinicios
      max_memory_restart: '400M',      // red de seguridad ante pérdidas de memoria
      kill_timeout: 3000,              // le da tiempo a cerrar la sesión de WhatsApp prolijamente
      time: true,                      // fecha y hora en cada línea de log
      env: {
        // Conectarse primero por IPv4: en algunas redes hogareñas el IPv6 de Windows
        // falla en silencio y las conexiones nuevas tardan hasta cortarse por timeout
        NODE_OPTIONS: '--dns-result-order=ipv4first',
      },
    },
    {
      name: 'n8n',
      script: N8N_BIN,
      args: 'start',
      interpreter: 'node',
      // Que los procesos que lanza n8n (su "task runner") no abran una ventana de
      // terminal vacía en Windows. Ver ocultar-ventanas.cjs
      node_args: ['--require', path.join(__dirname, 'ocultar-ventanas.cjs')],
      autorestart: true,
      exp_backoff_restart_delay: 5000,
      max_memory_restart: '1500M',
      kill_timeout: 10000,
      time: true,
      env: {
        // Borra ejecuciones viejas para que la base de datos no crezca sin límite
        // (una base gigante hace que n8n tarde mucho en arrancar)
        EXECUTIONS_DATA_PRUNE: 'true',
        EXECUTIONS_DATA_MAX_AGE: '168',          // horas (7 días)
        EXECUTIONS_DATA_PRUNE_MAX_COUNT: '2000', // como mucho, 2000 ejecuciones guardadas
        N8N_DIAGNOSTICS_ENABLED: 'false',        // sin telemetría: un pedido de red menos al arrancar
        // Hora de Tucumán para $now y para el horario del workflow "CaDI - Resumen diario"
        GENERIC_TIMEZONE: 'America/Argentina/Tucuman',
        // n8n solo atiende a esta compu (por defecto escucha en toda la red). Si algún día
        // entrás al editor desde otra compu (por ejemplo, n8n en la netbook), borrá esta línea.
        N8N_LISTEN_ADDRESS: '127.0.0.1',
        // Igual que en el bridge: preferir IPv4. Las llamadas a Groq que fallaron
        // cortaron siempre a los ~10s, que es el límite para *abrir* la conexión
        NODE_OPTIONS: '--dns-result-order=ipv4first',
      },
    },
  ],
};
