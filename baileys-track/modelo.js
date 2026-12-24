// CaDI - Pedirle algo al modelo de los resúmenes
//
// Va por el workflow "CaDI - Resúmenes" de n8n, que se lo pasa a Groq. Espera su turno para no
// pasarse de los tokens por minuto. Lo usan los resúmenes de la charla y los Awards.

import { AJUSTES, LIMITE_POR_MINUTO, tokensDe } from './resumen.js';
import { crearTurnos } from './turnos.js';

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

/** Devuelve la función (prompt, ajustes) => texto */
export function crearPedidos({ url, token = '', tokensPorMinuto = LIMITE_POR_MINUTO }) {
  const turnos = crearTurnos({ tokensPorMinuto, modelos: 1, descuenta: 1, maxEsperaMs: 240_000 });
  return async function pedirAlModelo(prompt, ajustes = AJUSTES) {
    const espera = turnos.reservar(tokensDe(prompt));
    if (espera === null) throw new Error('hay demasiados resúmenes pedidos');
    if (espera > 0) await esperar(espera);
    for (let intento = 0; ; intento++) {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { 'x-cadi-token': token } : {}) },
        body: JSON.stringify({ prompt, ...ajustes }),
        signal: AbortSignal.timeout(90000),
      });
      if (!r.ok) throw new Error(r.status === 404 ? 'el workflow "CaDI - Resúmenes" no está importado o activo en n8n' : `n8n respondió HTTP ${r.status}`);
      const datos = await r.json();
      const { text, error } = (Array.isArray(datos) ? datos[0] : datos) || {};
      if (text?.trim()) return text.trim();
      // La cuenta de tokens es aproximada: si Groq dice que no, se espera un poco más
      if (!/too many requests|rate limit/i.test(String(error)) || intento >= 5) throw new Error(`el modelo no contestó (${error || 'respuesta vacía'})`);
      await esperar(8000);
    }
  };
}
