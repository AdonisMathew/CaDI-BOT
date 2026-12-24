// CaDI - Hacer ahora una copia de seguridad de la memoria (con CaDI andando o no)
//
//      node respaldar.js
//
// La guarda en RESPALDO_CARPETA (.env). La semanal sale sola: esto sirve para la primera vez
// o antes de tocar algo. Con --json devuelve el resultado para el bridge.

import 'dotenv/config';
import { ajustesDeRespaldo, contenidoATexto, faltantesATexto, hacerCopia } from './respaldo.js';

const json = process.argv.includes('--json');
try {
  const { archivo, carpeta, copias } = ajustesDeRespaldo();
  const r = hacerCopia({ archivo, carpeta, copias });
  if (json) {
    console.log(JSON.stringify(r));
  } else {
    console.log(`✅ Copia hecha y revisada: ${r.nombre} (${r.tamañoMB} MB)`);
    console.log(`   ${contenidoATexto(r)}`);
    console.log(`   en ${carpeta}, donde ahora hay ${r.quedan.length} copia(s)`);
    if (r.borradas.length) console.log(`   se borraron ${r.borradas.length} vieja(s): todo lo suyo está en una más nueva`);
    if (r.conAlgoUnico.length) console.log(`   se quedan, porque tienen algo que las más nuevas no: ${r.conAlgoUnico.join(', ')}`);
    if (Object.keys(r.faltan).length) console.log(`⚠️  A esta copia le falta algo que la anterior (${r.anterior}) sí tiene: ${faltantesATexto(r.faltan)}`);
  }
} catch (err) {
  if (json) console.log(JSON.stringify({ error: err.message }));
  else console.error(`❌ No se hizo la copia: ${err.message}`);
  process.exitCode = 1;
}
