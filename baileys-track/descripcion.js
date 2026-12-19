// CaDI - Descripción del grupo
//
// Los admins anotan en la descripción del grupo los cumpleaños, los alias para transferir
// y las direcciones útiles. Acá se lee: los cumpleaños, para que CaDI salude sola, y todo
// el texto cuando alguien pregunta por algo que suele estar ahí (son hasta 2.048
// caracteres, unos 550 tokens: demasiado para mandarlo en cada mensaje).

import { normalizar } from './memoria.js';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MES = '(ene(?:ro)?|feb(?:rero)?|mar(?:zo)?|abr(?:il)?|may(?:o)?|jun(?:io)?|jul(?:io)?|ago(?:sto)?|sep(?:tiembre)?|set(?:iembre)?|oct(?:ubre)?|nov(?:iembre)?|dic(?:iembre)?)';
const numeroDeMes = (t) => (t.startsWith('set') ? 9 : MESES.findIndex((m) => m.startsWith(t.slice(0, 3))) + 1);

const DIAS_DEL_MES = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const esFecha = (dia, mes) => mes >= 1 && mes <= 12 && dia >= 1 && dia <= DIAS_DEL_MES[mes - 1];

// "12/3", "12-03-2001", "12 de marzo", "12 marzo". Trabaja sobre texto ya normalizado.
const FECHA = new RegExp(`(?<![\\d/.-])(\\d{1,2})(?:\\s*[/-]\\s*(\\d{1,2})(?:\\s*[/-]\\s*\\d{2,4})?|\\s*(?:de\\s+)?${MES}(?![a-z]))(?![\\d/-])`, 'g');
const SOLO_MES = new RegExp(`^[^a-z0-9]*${MES}[^a-z0-9]*$`);
const MES_Y_LISTA = new RegExp(`^[^a-z0-9]*${MES}\\s*[:\\-–]\\s*(.+)$`);

// Normaliza sin cambiar el largo, para que las posiciones sirvan en el texto original
const parejo = (t) => Array.from(t, (c) => { const n = normalizar(c); return n.length === c.length ? n : c; }).join('');

function fechasEn(linea) {
  return [...parejo(linea).matchAll(FECHA)]
    .map((m) => ({ dia: +m[1], mes: m[2] ? +m[2] : numeroDeMes(m[3]), desde: m.index, hasta: m.index + m[0].length }))
    .filter((f) => esFecha(f.dia, f.mes));
}

function nombresEn(texto) {
  return texto
    .replace(/cumple(?:años|anos|s)?(?:\s+de)?/giu, ' ')
    .split(/[,;|/+&•·\n]|\s+[ye]\s+|\s[-–—]\s/u)
    .map((n) => n.replace(/[^\p{L}\p{M}' .]/gu, ' ').replace(/\s+/g, ' ').replace(/^(?:[. ]|(?:el|la|los|las|de)\s)+|[. ]+$/giu, '').trim())
    .filter((n) => n.replace(/[^\p{L}]/gu, '').length >= 2 && n.length <= 30);
}

function cumplesDeLinea(linea) {
  const fechas = fechasEn(linea);
  if (!fechas.length) return [];
  // ¿"12/3 Ana" o "Ana 12/3"? Si hay un nombre antes de la primera fecha, va nombre y después fecha
  const primeroElNombre = nombresEn(linea.slice(0, fechas[0].desde)).length > 0;
  return fechas.flatMap((f, i) => {
    const texto = primeroElNombre
      ? linea.slice(i ? fechas[i - 1].hasta : 0, f.desde)
      : linea.slice(f.hasta, fechas[i + 1]?.desde ?? linea.length);
    return nombresEn(texto).map((nombre) => ({ nombre, dia: f.dia, mes: f.mes }));
  });
}

// "12 Ana", "Ana 12" debajo de "Marzo", o "Marzo: Ana 12, Beto 20"
function cumplesConMes(texto, mes) {
  return texto.split(/[,;|•·]/).flatMap((t) => {
    const m = /(?<!\d)(\d{1,2})(?!\d)/.exec(t);
    return m && esFecha(+m[1], mes) ? nombresEn(t.replace(m[0], ' ')).map((nombre) => ({ nombre, dia: +m[1], mes })) : [];
  });
}

/**
 * Cumpleaños anotados en la descripción: [{ nombre, dia, mes }].
 * Si hay un título con "cumple", toma lo que sigue hasta la próxima sección; si no, solo
 * los renglones que hablan de un cumple. Otra fecha suelta (una juntada) no cuenta.
 */
export function leerCumples(descripcion) {
  const salida = [];
  let enSeccion = false;
  let mes = 0;
  let leidos = 0;
  for (const linea of String(descripcion ?? '').split(/\r?\n/)) {
    if (!linea.trim()) continue;
    const n = normalizar(linea);
    const tieneFecha = fechasEn(linea).length > 0;
    const deCumple = /cumple|🎂|🎉|🎈|🥳/u.test(n);
    if (deCumple && !tieneFecha) {
      enSeccion = true;
      mes = 0;
      leidos = 0;
      continue;
    }
    if (!enSeccion && !deCumple) continue;

    const titulo = SOLO_MES.exec(n);
    if (titulo) {
      mes = numeroDeMes(titulo[1]);
      continue;
    }
    const lista = MES_Y_LISTA.exec(parejo(linea));
    let nuevos = [];
    if (tieneFecha) nuevos = cumplesDeLinea(linea);
    else if (lista) nuevos = cumplesConMes(linea.slice(linea.length - lista[2].length), numeroDeMes(lista[1]));
    else if (mes) nuevos = cumplesConMes(linea, mes);
    if (!nuevos.length && leidos) enSeccion = false; // empezó otra sección (alias, direcciones...)
    leidos += nuevos.length;
    salida.push(...nuevos);
  }
  const vistos = new Set();
  return salida.filter((c) => {
    const clave = `${normalizar(c.nombre)}|${c.dia}|${c.mes}`;
    return !vistos.has(clave) && vistos.add(clave);
  });
}

const TEMAS =
  /\b(cumple\w*|nacio|alias|cbu|cvu|transfer\w*|transfier\w*|mercado ?pago|plata|pagar\w*|pago|debo|debe\w*|direccion\w*|domicilio|casa|vive\w*|ubicacion|llegar|calle|descripcion|reglas?|telefono|contacto|link|donde (?:queda|es|era|vive))\b/;

/** ¿Alguno de estos textos pregunta por algo que suele estar en la descripción? */
export const hablaDeLaDescripcion = (...textos) => textos.some((t) => TEMAS.test(normalizar(t)));
