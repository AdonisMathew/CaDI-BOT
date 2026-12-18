// Reparte los pedidos a CaDI en el tiempo para no pasarse del límite de Groq.
//
// Groq deja gastar 8.000 tokens por minuto en cada modelo, y una respuesta usa
// unos 3.800: entran dos seguidas en el modelo principal y dos en el de
// respaldo. Si llegan más, los dos rechazan el pedido y CaDI contesta "Mis
// circuitos no lograron completar...". Acá cada pedido reserva su turno: los
// primeros salen enseguida y los demás esperan lo justo para que haya lugar.
//
// Cada modelo es un balde que se vuelve a llenar de a poco (8.000 por minuto son
// 133 tokens por segundo). Un pedido sale del primer balde que le alcance, en
// orden de llegada. Para dejarlo pasar, Groq exige que entre el pedido completo,
// pero después descuenta menos, porque no cobra la parte del prompt que se
// repite. Con un 80 %, la cuenta reproduce los rechazos reales del 12 al 18/12.
// Es una cuenta, sin temporizadores: quien llama espera.

/**
 * @param {object} opciones
 * @param {number} opciones.tokensPorMinuto límite de cada modelo (0 = sin turnos)
 * @param {number} opciones.modelos cuántos modelos hay (principal y respaldo)
 * @param {number} opciones.descuenta qué parte del pedido termina descontando Groq
 * @param {number} opciones.maxEsperaMs más que esto no se espera: se descarta
 */
export function crearTurnos({ tokensPorMinuto = 8000, modelos = 2, descuenta = 0.8, maxEsperaMs = 120_000 } = {}) {
  const porMs = tokensPorMinuto / 60_000;
  const baldes = Array.from({ length: modelos }, () => ({ saldo: tokensPorMinuto, ts: 0 }));
  let ultimoTurno = 0;

  // Desde cuándo alcanza el saldo de un balde, y cuánto tiene en ese momento
  function cuando(balde, desde, costo) {
    const t = Math.max(desde, balde.ts);
    const saldo = Math.min(tokensPorMinuto, balde.saldo + (t - balde.ts) * porMs);
    return saldo >= costo ? { t, saldo } : { t: t + (costo - saldo) / porMs, saldo: costo };
  }

  return {
    /** Reserva un turno. Devuelve cuántos ms hay que esperar, o null si sería demasiado. */
    reservar(costo, ahora = Date.now()) {
      if (!(tokensPorMinuto > 0)) return 0;
      const pide = Math.min(costo, tokensPorMinuto); // uno más grande que el balde espera a que se llene
      const desde = Math.max(ahora, ultimoTurno); // nadie se adelanta
      let mejor = null;
      for (const balde of baldes) {
        const c = cuando(balde, desde, pide);
        if (!mejor || c.t < mejor.t) mejor = { ...c, balde };
      }
      const espera = Math.ceil(mejor.t - ahora);
      if (espera > maxEsperaMs) return null;
      mejor.balde.saldo = mejor.saldo - pide * descuenta;
      mejor.balde.ts = mejor.t;
      ultimoTurno = mejor.t;
      return espera;
    },
  };
}
