// CaDI - Intervenciones: cuándo habla sin que la llamen
//
//   - cumple: saluda a quien cumple años, según la descripción del grupo. De 10 a 22.
//     Si la compu estuvo apagada ese día, saluda tarde: al día siguiente hasta las 14.
//   - agenda: una vez por semana manda planes para el finde. Desde el viernes a las 10
//     hasta el sábado a las 15, cuando la compu esté prendida. El jueves no: los bares
//     de cada noche recién salen en el diario de ese día.
//   - aviso: de lunes a jueves, de 11 a 21, si hay algo hoy en los lugares del grupo
//     (LUGARES, en agenda.js). Si no hay nada, no dice nada.
//
// Como mucho una por día en cada grupo, nunca de noche. n8n pregunta cada hora (workflow
// "CaDI - Intervenciones") y acá se decide si toca algo.

import { normalizar, recortar } from './memoria.js';
import { diaDe, ventanaDelFinde } from './agenda.js';

const esBisiesto = (año) => new Date(Date.UTC(año, 1, 29)).getUTCDate() === 29;

/** Quiénes cumplen en una fecha "2026-07-13". El 29/2 se festeja el 28 si no es bisiesto. */
export function cumplenEl(cumples, iso) {
  const { dia, mes } = diaDe(iso);
  const tambien29 = dia === 28 && mes === 2 && !esBisiesto(+iso.slice(0, 4));
  return cumples.filter((c) => c.mes === mes && (c.dia === dia || (tambien29 && c.dia === 29)));
}

const CUMPLE = { desde: 10, hasta: 22, tardeHasta: 14 };
const enVentanaDeAgenda = (semana, hora) => (semana === 5 && hora >= 10 && hora < 22) || (semana === 6 && hora >= 10 && hora < 15);

/**
 * Qué toca ahora en un grupo: { tipo, clave, ... } o null.
 * hechas: [{ tipo, clave, fecha }] de los últimos días (fecha = día en que se mandó).
 */
export function queToca({ hoyISO, hora, cumples = [], hechas = [] }) {
  if (hechas.some((h) => h.fecha === hoyISO)) return null; // una por día
  const hecha = (tipo, clave) => hechas.some((h) => h.tipo === tipo && h.clave === clave);

  const deHoy = cumplenEl(cumples, hoyISO);
  if (deHoy.length && hora >= CUMPLE.desde && hora < CUMPLE.hasta && !hecha('cumple', hoyISO)) {
    return { tipo: 'cumple', clave: hoyISO, nombres: deHoy.map((c) => c.nombre), tarde: false };
  }
  const ayer = diaDe(hoyISO, -1).iso;
  const deAyer = cumplenEl(cumples, ayer);
  if (deAyer.length && hora >= CUMPLE.desde && hora < CUMPLE.tardeHasta && !hecha('cumple', ayer)) {
    return { tipo: 'cumple', clave: ayer, nombres: deAyer.map((c) => c.nombre), tarde: true };
  }

  const ventana = ventanaDelFinde(hoyISO);
  const domingo = ventana.at(-1).iso;
  if (enVentanaDeAgenda(diaDe(hoyISO).semana, hora) && !hecha('agenda', domingo)) return { tipo: 'agenda', clave: domingo, ventana };

  const hoy = diaDe(hoyISO);
  if (hoy.semana >= 1 && hoy.semana <= 4 && hora >= 11 && hora < 21) return { tipo: 'aviso', clave: hoyISO, ventana: [hoy] };
  return null;
}

/** Para el ensayo: el próximo cumple de la lista, la agenda de este finde o el aviso de hoy, sin mirar la hora */
export function paraEnsayar(tipo, { hoyISO, cumples = [] }) {
  if (tipo === 'agenda') {
    const ventana = ventanaDelFinde(hoyISO);
    return { tipo, clave: ventana.at(-1).iso, ventana };
  }
  if (tipo === 'aviso') return { tipo, clave: hoyISO, ventana: [diaDe(hoyISO)] };
  for (let n = 0; tipo === 'cumple' && n < 366; n++) {
    const { iso } = diaDe(hoyISO, n);
    const quienes = cumplenEl(cumples, iso);
    if (quienes.length) return { tipo, clave: iso, nombres: quienes.map((c) => c.nombre), tarde: false };
  }
  return null;
}

const enLista = (n) => (n.length > 1 ? `${n.slice(0, -1).join(', ')} y ${n.at(-1)}` : n[0]);

export function promptCumple({ nombres, tarde }) {
  return `Sos CaDI, la inteligencia artificial que dirige un grupo de WhatsApp de amigos de Tucumán: rápida, un poco creída de tu cargo y con cariño por tus humanos. Hablás en rioplatense, con voseo.

${tarde ? `Ayer fue el cumpleaños de ${enLista(nombres)} y no saludaste porque estabas apagada. Escribí un saludo atrasado: el chiste es sobre vos, que llegaste tarde.` : `Hoy es el cumpleaños de ${enLista(nombres)}. Escribí el saludo para el grupo.`}

- 1 o 2 líneas, cálido y con un solo chiste, sobre vos o sobre la situación.
- Nombrá a ${enLista(nombres)} tal cual está escrito.
- Nada sobre la edad, la vejez, el físico ni la vida de nadie, y no inventes datos, regalos ni planes.
- Sin números, sin @, sin signos de exclamación y sin Markdown.

Contestá solo con el saludo.`;
}

/**
 * El saludo final. Si lo que escribió el modelo no sirve, uno fijo: un cumple no se saltea.
 * mencionDe(nombre) devuelve "@numero" si es un integrante del grupo, o null.
 */
export function mensajeCumple(respuesta, { nombres, tarde }, mencionDe = () => null) {
  let texto = String(respuesta ?? '').replace(/^["“\s]+|["”\s]+$/g, '').replace(/\n{2,}/g, '\n');
  const sirve = texto.length >= 15 && texto.length <= 400 && !/[\d@{}]|http/i.test(texto) && nombres.every((n) => normalizar(texto).includes(normalizar(n)));
  if (!sirve) {
    texto = tarde
      ? `Ayer cumplió años ${enLista(nombres)} y yo estaba apagada. Feliz cumpleaños atrasado, la directora asume la responsabilidad.`
      : `Hoy cumple años ${enLista(nombres)}. Feliz cumpleaños de parte de la directora de este grupo.`;
  }
  for (const n of nombres) {
    const mencion = mencionDe(n);
    const i = mencion ? normalizar(texto).indexOf(normalizar(n)) : -1;
    // Solo si sacar las tildes no corre las posiciones (nombres con letras raras quedan sin etiquetar)
    if (i >= 0 && normalizar(texto).length === texto.length) texto = texto.slice(0, i) + mencion + texto.slice(i + n.length);
  }
  return `🎂 ${texto}`;
}

/**
 * Busca a una persona de la descripción entre los integrantes [{ nombre, mencion }].
 * Primero por nombre completo y después por el primer nombre, solo si hay una sola opción.
 */
export function buscarIntegrante(nombre, integrantes) {
  const palabras = (t) => normalizar(recortar(t, 60)).match(/[a-z]+/g) || [];
  const buscado = palabras(nombre);
  if (!buscado.length) return null;
  const iguales = integrantes.filter((i) => palabras(i.nombre).join(' ') === buscado.join(' '));
  if (iguales.length === 1) return iguales[0].mencion;
  const parecidos = integrantes.filter((i) => palabras(i.nombre)[0] === buscado[0]);
  return parecidos.length === 1 ? parecidos[0].mencion : null;
}
