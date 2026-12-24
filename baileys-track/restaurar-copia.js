// CaDI - Volver a una copia de seguridad de la memoria
//
//      node restaurar-copia.js              muestra las copias que hay, numeradas
//      node restaurar-copia.js 1            vuelve a la 1 (también acepta la ruta de un archivo)
//
// CaDI tiene que estar apagada (pm2 stop cadi-bridge). La memoria actual no se borra: queda en
// data/antes-de-restaurar-<fecha>/. Si tiene algo que la copia no, avisa y no toca nada hasta que
// elijas:
//      --sumar        la copia más lo que solo está en la memoria actual
//      --reemplazar   la copia tal cual

import 'dotenv/config';
import fs from 'node:fs';
import { fechaHoraLarga } from './memoria.js';
import { ajustesDeRespaldo, contenidoATexto, faltantesATexto, listarCopias, loQueLeFalta, restaurarCopia, revisarCopia } from './respaldo.js';

const { archivo, carpeta } = ajustesDeRespaldo();
const args = process.argv.slice(2);
const cual = args.find((a) => !a.startsWith('--'));
const modo = args.includes('--sumar') ? 'sumar' : args.includes('--reemplazar') ? 'reemplazar' : null;

function salir(texto) {
  console.error(`❌ ${texto}`);
  process.exit(1);
}

const copias = carpeta && fs.existsSync(carpeta) ? listarCopias(carpeta) : [];

if (!cual) {
  if (!copias.length) salir(carpeta ? `No hay copias en ${carpeta}` : 'Falta RESPALDO_CARPETA en el .env (o pasá la ruta de una copia)');
  const nueva = copias.find((c) => revisarCopia(c.ruta).sana);
  console.log(`Copias en ${carpeta}:\n`);
  copias.forEach((c, i) => {
    const r = revisarCopia(c.ruta);
    let detalle = `dañada: ${r.motivo}`;
    if (r.sana) {
      detalle = contenidoATexto(r);
      const faltan = c === nueva ? {} : loQueLeFalta(nueva.ruta, c.ruta);
      if (Object.keys(faltan).length) detalle += `  ⚠️ tiene ${faltantesATexto(faltan)} que la más nueva no`;
    }
    console.log(`  ${i + 1}. ${fechaHoraLarga(c.ts)}  ${detalle}`);
  });
  console.log('\nPara volver a una: apagá a CaDI (pm2 stop cadi-bridge) y corré  node restaurar-copia.js <número>');
  process.exit(0);
}

const copia = /^\d+$/.test(cual) ? copias[Number(cual) - 1]?.ruta : cual;
if (!copia) salir(`No hay una copia número ${cual}. Corré  node restaurar-copia.js  para ver la lista.`);

// Con CaDI andando, seguiría escribiendo en la base que se está cambiando
const puerto = process.env.BRIDGE_PORT || 3001;
const andando = await fetch(`http://127.0.0.1:${puerto}/health`, { signal: AbortSignal.timeout(3000) }).then(() => true, (err) => err.name === 'TimeoutError');
if (andando) salir('CaDI está andando. Apagala primero: pm2 stop cadi-bridge');

try {
  const r = restaurarCopia({ copia, archivo, modo });
  if (!r.hecho) {
    console.log(`⚠️  La memoria actual tiene algo que esa copia no: ${faltantesATexto(r.faltan)}.`);
    console.log('   No toqué nada. Repetí el comando con una de estas dos opciones:');
    console.log('     --sumar        vuelve a la copia y le agrega eso (lo más común)');
    console.log('     --reemplazar   vuelve a la copia tal cual (si lo nuevo no sirve)');
    process.exitCode = 1;
  } else {
    if (r.actualDañada) console.log(`ℹ️  La memoria que había no se podía leer (${r.actualDañada}).`);
    console.log(`✅ Listo: la memoria tiene ${contenidoATexto(r)}.`);
    if (r.aparte) console.log(`   Lo que había antes quedó en ${r.aparte}`);
    console.log('   Prendé a CaDI: pm2 start cadi-bridge');
  }
} catch (err) {
  salir(`No se pudo restaurar: ${err.message}${['EBUSY', 'EPERM', 'EACCES'].includes(err.code) ? ' (¿quedó CaDI u otro programa usando la base?)' : ''}`);
}
