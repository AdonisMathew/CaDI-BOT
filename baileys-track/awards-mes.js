// CaDI - Awards: el mes, de punta a punta
//
//   - Durante el mes lee cada día terminado, de a un pedido cada tanto y con un tope diario. Un mes
//     son unos 170.000 tokens y el modelo da 200.000 por día para todo: leerlo junto el día 1
//     dejaría a CaDI sin resúmenes.
//   - Anota cuándo estuvo desconectada. Si al cerrar el mes puede faltar charla, le pide al dueño
//     el chat exportado, por privado, y suma lo que no tenía (exportado.js).
//   - Del 1 al 10 arma el borrador y se lo manda al dueño. Al grupo va solo cuando él lo dice.
//
// Todo queda en data/awards/, un archivo por mes: tiene charlas del grupo y nunca va a GitHub.

import fs from 'node:fs';
import path from 'node:path';
import { ahoraSeg, fechaHoraCorta, fechaISO, horaCorta, normalizar } from './memoria.js';
import { AJUSTES } from './resumen.js';
import { compararConLaMemoria, movimientoDe, parsearExportado, textoDelArchivo } from './exportado.js';
import {
  apodosDe,
  contar, diaSocial, escribirPremio, ejemplosDe, etiquetar, leerEdicion, leerMomentos, leerPedido, llamaATodos, mesAnterior, mesDe, mesDelTitulo,
  nombresVisibles, promptLectura, redactar, textoDelMensaje, TITULO, tramosDelDia,
} from './awards.js';

const DIA = 86400;
const HORA = 3600;
const SIN_AGENDAR = /^\+?[\d\s()-]+$/; // el exportado pone el número de quien no está en la agenda
// De un exportado de años alcanza con el final: tres meses de un grupo muy hablado no llegan a 6 MB, y
// abrirlo entero puede pasarse de la memoria que PM2 le deja al bridge
const ULTIMA_PARTE = 8_000_000;
const LECTURA = { ...AJUSTES, maxTokens: 650 };
const ESCRITURA = { ...AJUSTES, extra: { ...AJUSTES.extra, temperature: 0.8 }, maxTokens: 350 };
const miles = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, '.');
const diaMes = (iso) => `${Number(iso.slice(8, 10))}/${Number(iso.slice(5, 7))}`;

/**
 * op.memoria, op.grupo (de dónde salen), op.ensayo (si está, se publican ahí),
 * op.pedirAlModelo(prompt, ajustes), op.alDueño(texto), op.alGrupo(jid, texto, etiquetas),
 * op.conectado(), op.ocupado() (hay un resumen en curso), op.hayExcluidos (MEMORIA_EXCLUIR)
 */
export function crearAwards(op) {
  const { memoria, grupo, ensayo = null, pedirAlModelo, alDueño, alGrupo, logger, carpeta = 'data/awards' } = op;
  const conectado = op.conectado ?? (() => true);
  const ocupado = op.ocupado ?? (() => false);
  const ahora = op.ahora ?? ahoraSeg;
  const caras = op.caras ?? ((jid) => [jid]); // el número y el LID de una misma persona
  const jidDeNumero = op.jidDeNumero ?? (() => null);
  const tope = { pedidos: 30, tokens: 90000, ...op.tope };
  const minimo = op.minimo ?? 200; // con menos mensajes que esto no hay mes que premiar
  fs.mkdirSync(carpeta, { recursive: true });

  // ---------- Lo guardado ----------

  const leerArchivo = (nombre, vacio) => {
    try {
      return { ...vacio, ...JSON.parse(fs.readFileSync(path.join(carpeta, nombre), 'utf8')) };
    } catch (err) {
      if (err.code !== 'ENOENT') logger.warn({ nombre, motivo: err.message }, '🏆 No se pudo leer un archivo de los Awards: empieza de nuevo');
      return vacio;
    }
  };
  // Primero a un archivo aparte: si se apaga la compu en el medio, queda el anterior
  const guardarArchivo = (nombre, datos) => {
    const ruta = path.join(carpeta, nombre);
    fs.writeFileSync(`${ruta}.tmp`, JSON.stringify(datos, null, 1));
    fs.renameSync(`${ruta}.tmp`, ruta);
  };
  const estado = leerArchivo('estado.json', { registroDesde: null, ultimaConexion: null, gasto: {}, agenda: {}, apodos: {} });
  estado.apodos ??= {}; // nombre que usa el dueño -> jid
  estado.registroDesde ??= ahora();
  const guardarEstado = () => guardarArchivo('estado.json', estado);
  const meses = new Map();
  const mesGuardado = (clave) => {
    if (!meses.has(clave)) meses.set(clave, leerArchivo(`${clave}.json`, { dias: {}, movimientos: [], cortes: [], exportado: null, pedido: null, borrador: null, publicado: null }));
    return meses.get(clave);
  };
  const guardarMes = (clave) => guardarArchivo(`${clave}.json`, mesGuardado(clave));

  // ---------- Los mensajes, con los nombres que usa el dueño ----------

  const numeroDe = (jid) => String(jid).split('@')[0].split(':')[0];
  const quienEs = (f) => (f.esBot ? 'bot' : f.jid || f.autor); // no cambia aunque cambie el nombre
  const nombreDe = (f) => (f.esBot ? 'CaDI' : (f.jid && (estado.agenda[f.jid] || memoria.nombreDe(f.jid))) || f.autor);
  function filasEntre(desde, hasta, antes = 0) {
    const crudas = memoria.mensajesEntre(grupo, desde - antes, hasta).filter((f) => !esDeAwards(f.texto));
    const visibles = nombresVisibles(crudas.map(nombreDe));
    const porNumero = new Map(crudas.filter((f) => f.jid).map((f) => [numeroDe(f.jid), visibles.get(nombreDe(f))]));
    const conNombres = (t) => t.replace(/@(\d{6,})/g, (m, n) => { const quien = porNumero.get(n) || memoria.nombrePorNumero(n); return quien ? `@${quien}` : m; });
    const filas = crudas.map((f) => ({ ...f, nombre: visibles.get(nombreDe(f)), texto: conNombres(f.texto) }));
    return { filas: filas.filter((f) => f.ts >= desde), antes: filas.filter((f) => f.ts < desde), conNombres };
  }
  // El mensaje de Awards de otro mes no es charla: no se cita ni se cuenta en las palabras
  const esDeAwards = (t) => t.length > 600 && t.slice(0, 200).includes(TITULO);
  const ediciones = (conNombres = (t) => t) => {
    const porMes = new Map();
    for (const e of memoria.edicionesDe(grupo, TITULO).map((f) => leerEdicion(conNombres(f.texto))).filter(Boolean)) porMes.set(e.mes, e);
    return [...porMes.values()].sort((a, b) => (a.mes < b.mes ? -1 : 1));
  };

  // ---------- Cuándo estuvo desconectada ----------

  function latido() {
    if (!conectado()) return;
    const t = ahora();
    const { ultimaConexion: ultima } = estado;
    if (ultima && t - ultima > 15 * 60) {
      for (const clave of new Set([fechaISO(ultima).slice(0, 7), fechaISO(t).slice(0, 7)])) {
        mesGuardado(clave).cortes.push([ultima, t]);
        guardarMes(clave);
      }
    }
    if (ultima && t - ultima < 5 * 60) return;
    estado.ultimaConexion = t;
    guardarEstado();
  }

  /** Ratos del mes en los que puede faltar charla: [{ desde, hasta }] */
  function huecos(clave) {
    const m = mesDe(clave);
    const e = mesGuardado(clave);
    const fin = Math.min(m.hasta, ahora());
    const registro = estado.registroDesde;
    const salida = e.cortes.filter(([a, b]) => b - a >= 30 * 60).map(([desde, hasta]) => ({ desde: Math.max(desde, m.desde), hasta: Math.min(hasta, fin) }));
    // De antes de que existiera el registro solo queda mirar los silencios largos
    if (registro > m.desde) {
      const hasta = Math.min(registro, fin);
      const marcas = [m.desde, ...memoria.mensajesEntre(grupo, m.desde, hasta).map((f) => f.ts), hasta];
      for (let i = 1; i < marcas.length; i++) if (marcas[i] - marcas[i - 1] >= 12 * HORA) salida.push({ desde: marcas[i - 1], hasta: marcas[i] });
    }
    const [a, b] = e.exportado || [Infinity, 0];
    return salida.filter((h) => h.hasta > h.desde && !(h.desde >= a - DIA && h.hasta <= b + 60)).sort((x, y) => x.desde - y.desde);
  }
  const huecosATexto = (lista) => {
    const horas = Math.round(lista.reduce((n, h) => n + h.hasta - h.desde, 0) / HORA);
    const mayores = [...lista].sort((x, y) => y.hasta - y.desde - (x.hasta - x.desde)).slice(0, 3).sort((x, y) => x.desde - y.desde);
    return `${mayores.map((h) => `del ${fechaHoraCorta(h.desde)} al ${fechaHoraCorta(h.hasta)}`).join(', ')}${lista.length > 3 ? ` y ${lista.length - 3} más` : ''} (${horas} horas en total)`;
  };

  // ---------- Leer de a poco ----------

  function gastar(prompt) {
    const hoy = fechaISO(ahora());
    if (estado.gasto.dia !== hoy) estado.gasto = { dia: hoy, pedidos: 0, tokens: 0 };
    estado.gasto.pedidos++;
    estado.gasto.tokens += Math.ceil(prompt.length / 3.3) + 300;
    guardarEstado();
  }
  const hayCupo = () => estado.gasto.dia !== fechaISO(ahora()) || (estado.gasto.pedidos < tope.pedidos && estado.gasto.tokens < tope.tokens);

  // Los días terminados de un mes que falta leer. Uno ya leído se relee si después aparecieron
  // muchos mensajes (llegaron atrasados, o vinieron en el chat exportado)
  function pendientes(clave) {
    const m = mesDe(clave);
    const hoy = diaSocial(ahora());
    const e = mesGuardado(clave);
    const porDia = Map.groupBy(filasEntre(m.leerDesde, Math.min(m.leerHasta, ahora())).filas, (f) => diaSocial(f.ts));
    const salida = [];
    for (const [dia, filas] of porDia) {
      if (dia >= hoy) continue;
      const d = e.dias[dia];
      if (d && d.hechas >= d.partes && filas.length <= d.n * 1.1 + 10) continue;
      const tramos = tramosDelDia(filas);
      if (d && d.partes === tramos.length && filas.length <= d.n * 1.1 + 10) salida.push({ dia, filas, tramos, d });
      else salida.push({ dia, filas, tramos, d: { n: filas.length, partes: tramos.length, hechas: 0, momentos: [] } });
    }
    return salida.sort((a, b) => (a.dia < b.dia ? -1 : 1));
  }
  const tramosQueFaltan = (clave) => pendientes(clave).reduce((n, p) => n + p.d.partes - p.d.hechas, 0);

  let pausaHasta = 0;
  let alDiaHasta = 0; // no falta leer nada: se vuelve a mirar en un rato
  /** Lee un tramo de un día. Devuelve true si le pidió algo al modelo */
  async function leerUnTramo() {
    if (ocupado() || !hayCupo() || ahora() < Math.max(pausaHasta, alDiaHasta)) return false;
    const actual = fechaISO(ahora()).slice(0, 7);
    // El mes pasado primero, mientras no haya salido
    const previo = mesAnterior(actual);
    const claves = Number(fechaISO(ahora()).slice(8)) <= 20 && !mesGuardado(previo).publicado ? [previo, actual] : [actual];
    for (const clave of claves) {
      // El mes en que se activó cuenta; los de antes no
      if (mesDe(clave).hasta <= estado.registroDesde) continue;
      const e = mesGuardado(clave);
      for (const { dia, filas, tramos, d } of pendientes(clave)) {
        e.dias[dia] = d;
        if (!tramos.length) {
          guardarMes(clave);
          continue;
        }
        const prompt = promptLectura(tramos[d.hechas], { dia, parte: d.hechas + 1, partes: tramos.length });
        gastar(prompt);
        try {
          const nuevos = leerMomentos(await pedirAlModelo(prompt, LECTURA), { dia, filas });
          d.momentos.push(...nuevos);
          d.quienes = { ...d.quienes, ...Object.fromEntries(filas.map((f) => [f.nombre, quienEs(f)])) };
          d.hechas++;
          guardarMes(clave);
          logger.info({ dia, parte: d.hechas, partes: d.partes, momentos: nuevos.length }, '🏆 Awards: un tramo leído');
        } catch (err) {
          pausaHasta = ahora() + 15 * 60;
          logger.warn({ motivo: err.message }, '🏆 Awards: no se pudo leer un tramo (se prueba en un rato)');
        }
        return true;
      }
    }
    alDiaHasta = ahora() + 3600;
    return false;
  }

  // ---------- El borrador ----------

  const pedir = (prompt, clase) => {
    gastar(prompt);
    return pedirAlModelo(prompt, clase === 'marco' ? { ...ESCRITURA, extra: AJUSTES.extra } : ESCRITURA);
  };

  // Todo lo que hace falta para escribir. Las citas se comprueban otra vez: si alguien borró su
  // mensaje después de que se anotó, no se usa
  function reunir(clave) {
    const m = mesDe(clave);
    const e = mesGuardado(clave);
    const { filas: leidas, antes, conNombres } = filasEntre(m.leerDesde, m.leerHasta, 120 * DIA);
    const { filas } = filasEntre(m.desde, m.hasta);
    // Entre que se leyó y ahora los nombres pudieron cambiar (con el exportado se aprenden los de la
    // agenda): se pasan todos a los de hoy, también adentro de lo que se contó
    const hoySeLlama = new Map([...antes, ...leidas].map((f) => [quienEs(f), f.nombre]));
    const dichos = new Set(leidas.map((f) => `${f.nombre}|${f.ts}`));
    const momentos = Object.values(e.dias).flatMap((d) => {
      const ahoraEs = (n) => hoySeLlama.get(d.quienes?.[n]) ?? n;
      const enTexto = (t) => t.replace(/[\p{L}\p{N}]+/gu, (p) => (d.quienes && Object.hasOwn(d.quienes, p) ? ahoraEs(p) : p));
      return d.momentos.map((x) => ({
        ...x,
        que: enTexto(x.que),
        gente: x.gente.map(ahoraEs),
        citas: x.citas.map((c) => ({ ...c, nombre: ahoraEs(c.nombre) })).filter((c) => dichos.has(`${c.nombre}|${c.ts}`)),
      }));
    });
    const anteriores = ediciones(conNombres).filter((x) => x.mes < clave);
    const visibles = nombresVisibles([...antes, ...leidas].map(nombreDe));
    const movimientos = e.movimientos.map((x) => ({ ...x, quien: x.quien && (SIN_AGENDAR.test(x.quien) ? 'alguien sin agendar' : visibles.get(estado.agenda[x.quien] || x.quien) || nombresVisibles([memoria.nombreDe(x.quien) || x.quien]).values().next().value) }));
    const cuentas = contar(filas, { antes: antes.filter((f) => f.ts < m.desde), movimientos });
    const previa = mesAnterior(clave);
    const publicada = anteriores.find((x) => x.mes === previa)?.mensajes;
    const contada = mesGuardado(previa).exportado && !huecos(previa).length ? memoria.mensajesEntre(grupo, mesDe(previa).desde, m.desde).length : null;
    const etiquetas = Object.fromEntries(leidas.filter((f) => f.jid).map((f) => [f.nombre, f.jid]));
    return { clave, momentos, filas, cuentas, ediciones: anteriores, anterior: publicada ?? contada, etiquetas };
  }

  async function armar(clave, { prueba = false } = {}) {
    const datos = reunir(clave);
    const borrador = await redactar({ ...datos, pedir, maximo: op.maximo });
    const e = mesGuardado(clave);
    e.borrador = { ...borrador, texto: textoDelMensaje(borrador), etiquetas: datos.etiquetas, prueba, editado: false, puesto: ahora() };
    guardarMes(clave);
    logger.info({ mes: clave, premios: borrador.premios.length, caracteres: e.borrador.texto.length }, '🏆 Awards: borrador listo');
    await mostrar(clave);
  }

  async function mostrar(clave) {
    const { borrador: b } = mesGuardado(clave);
    await alDueño(b.texto);
    const faltan = huecos(clave);
    await alDueño([
      b.prueba
        ? `🏆 Ese es un ensayo de los Awards de ${mesDe(clave).nombre} con lo que leí hasta ahora${ensayo ? '. Si me decís *mandá los awards*, va al grupo de prueba' : ''}.`
        : `🏆 Ese es el borrador de los Awards de ${mesDe(clave).nombre}. ${ensayo ? 'Estoy en modo ensayo: si lo mandás, va al grupo de prueba' : 'Al grupo no va hasta que me lo digas'}.`,
      b.premios.map((p, i) => `${i + 1}. ${p.titulo}${p.personas.length ? ` (${p.personas.join(' y ')})` : ''}`).join('\n'),
      [
        '• *mandá los awards*: lo publico, con cada uno etiquetado',
        '• *awards sin 3*: saco ese premio (o varios: *sin 3 y 5*)',
        '• *awards sumá la fiesta del 31*: escribo algo que falta',
        '• *awards de nuevo*: lo escribo otra vez',
        '• Para corregirlo a mano, copialo, cambiá lo que quieras y mandámelo entero',
      ].join('\n'),
      b.fuera.length && `Dejé afuera, por delicado: ${b.fuera.map((f) => `${f.gente.join(' y ')} el ${f.dia} (${f.motivo})`).join('; ')}. Si alguno va, pedímelo con *awards sumá*.`,
      !b.prueba && faltan.length && `Ojo que puede faltar charla: ${huecosATexto(faltan)}.`,
      'Las citas y los números están comprobados con el chat. Lo que cuento entre cita y cita, revisalo vos.',
    ].filter(Boolean).join('\n\n'));
  }

  /** Del 1 al 10, a partir de las 10: pide lo que falta o arma el borrador. true si trabajó */
  async function cerrarMes() {
    const hoy = fechaISO(ahora());
    const dia = Number(hoy.slice(8));
    const hora = Number(horaCorta(ahora()).slice(0, 2));
    const clave = mesAnterior(hoy.slice(0, 7));
    const e = mesGuardado(clave);
    if (dia > (e.pedido ? 20 : 10) || hora < 10 || hora >= 22 || e.publicado || (e.borrador && !e.borrador.prueba) || (e.fallas || 0) >= 3) return false;
    const m = mesDe(clave);
    if (m.hasta <= estado.registroDesde) return false; // se activó después: ese mes no es suyo
    if (memoria.mensajesEntre(grupo, m.desde, m.hasta).length < minimo) return false;
    if (ediciones().some((x) => x.mes === clave)) {
      e.publicado = ahora(); // ya los mandó él
      guardarMes(clave);
      return false;
    }
    const faltan = huecos(clave);
    if (faltan.length && !e.cerrarIgual) {
      if (!e.pedido) {
        const tengo = memoria.mensajesEntre(grupo, m.desde, m.hasta).length;
        await alDueño(
          `🏆 Toca armar los Awards de ${m.nombre}. Tengo ${miles(tengo)} mensajes, pero estuve apagada un rato y puede faltarme charla: ${huecosATexto(faltan)}.\n\n` +
            'Para que salgan con el mes entero, mandame por acá el chat exportado del grupo: *Exportar chat → Sin archivos*, y me pasás ese archivo como documento.\n\n' +
            'Si preferís que los haga así, decime *awards con lo que hay*. Si no me decís nada, en 3 días los armo igual.'
        );
        e.pedido = ahora();
        guardarMes(clave);
        return false;
      }
      if (ahora() - e.pedido < 3 * DIA) return false;
    }
    if (pendientes(clave).length) return false; // primero, terminar de leer
    if (ocupado() || ahora() < pausaHasta) return false;
    try {
      await armar(clave);
      e.fallas = 0;
    } catch (err) {
      e.fallas = (e.fallas || 0) + 1;
      pausaHasta = ahora() + 30 * 60;
      logger.warn({ motivo: err.message, fallas: e.fallas }, '🏆 Awards: no se pudo armar el borrador');
      if (e.fallas >= 3) await alDueño(`🏆 No pude armar los Awards de ${m.nombre}: ${err.message}. Cuando quieras que pruebe otra vez, decime *awards de nuevo*.`).catch(() => {});
    }
    guardarMes(clave);
    return true;
  }

  // ---------- Lo que pide el dueño ----------

  const yaSalieron = (clave) => !!mesGuardado(clave).publicado || ediciones().some((x) => x.mes === clave);
  const ultimoBorrador = () => {
    const actual = fechaISO(ahora()).slice(0, 7);
    // El de prueba del mes en curso solo cuenta si no hay uno de verdad esperando
    const previo = mesAnterior(actual);
    const e = mesGuardado(previo);
    const deEste = mesGuardado(actual).borrador;
    // Si lo último fue un mensaje escrito por él, es ese, sea de este mes o del pasado
    const [ultimo, b] = (deEste?.puesto || 0) > (e.borrador?.puesto || 0) ? [actual, deEste] : [previo, e.borrador];
    if (b?.editado && !mesGuardado(ultimo).publicado) return ultimo;
    if (e.borrador && !e.publicado && !yaSalieron(previo)) return previo;
    if (deEste) return actual;
    return e.borrador ? previo : null;
  };

  async function publicar(clave) {
    const e = mesGuardado(clave);
    const b = e.borrador;
    if (!ensayo && b.prueba) return alDueño('Ese es un ensayo: el mes todavía no terminó. Al grupo mando solo el definitivo.');
    // También si los mandó él: después de probar con los del mes pasado, ese texto sigue siendo el último
    if (!ensayo && yaSalieron(clave)) return alDueño(`Los Awards de ${mesDe(clave).nombre} ya salieron${e.publicado ? ` el ${fechaHoraCorta(e.publicado)}` : ''}, así que no los mandé de nuevo. Si querés mandar otros, pegámelos enteros por acá.`);
    if (!ensayo) {
      // Se anota antes de mandar: si WhatsApp tarda en confirmar, no salen dos veces
      e.publicado = ahora();
      guardarMes(clave);
    }
    let afuera = [];
    try {
      afuera = (await alGrupo(ensayo || grupo, b.texto, b.etiquetas))?.afuera ?? [];
    } catch (err) {
      e.publicado = null;
      guardarMes(clave);
      return alDueño(`No me confirmaron el envío (${err.message}). Fijate en el grupo si salieron; si no, decime otra vez *mandá los awards*.`);
    }
    const sinEtiqueta = afuera.length ? ` Quedaron sin etiquetar, porque no están en ese grupo: ${afuera.join(', ')}.` : '';
    return alDueño(`🏆 Listo, ${ensayo ? 'los mandé al grupo de prueba' : 'ya están en el grupo'}.${sinEtiqueta}`);
  }

  /** El mensaje que escribió él, haya o no un borrador: va tal cual, con las etiquetas que se puedan */
  async function usarElSuyo(texto, clave) {
    const actual = fechaISO(ahora()).slice(0, 7);
    const cual = mesDelTitulo(texto) ?? clave ?? actual;
    if (![actual, mesAnterior(actual)].includes(cual)) return alDueño(`Esos son los Awards de ${mesDe(cual).nombre}. Solo puedo mandar los de este mes o los del mes pasado.`);
    const e = mesGuardado(cual);
    if (!ensayo && yaSalieron(cual)) return alDueño(`Los Awards de ${mesDe(cual).nombre} ya están en el grupo.`);
    const gente = conocidos();
    const { etiquetas, texto: listo, si, no } = etiquetar(texto, gente.porNombre);
    e.borrador = { premios: [], fuera: [], ...e.borrador, texto: listo, etiquetas, editado: true, prueba: false, puesto: ahora() };
    guardarMes(cual);
    const nombrados = new Set(Object.values(etiquetas).map(persona));
    const otros = no.length ? gente.personas.filter((p) => !nombrados.has(p.persona)).slice(0, 40) : [];
    estado.opciones = otros.map((p) => p.jid);
    guardarEstado();
    return alDueño([
      `Uso tu versión de los Awards de ${mesDe(cual).nombre}. Cuando quieras: *mandá los awards*${ensayo ? ', y van al grupo de prueba' : ''}.`,
      si.length && `Voy a etiquetar a ${si.join(', ')}${ensayo ? ' (en el grupo de prueba, solo a quienes estén ahí)' : ''}.`,
      llamaATodos(listo) && 'Con el @all le aviso a todo el grupo.',
      no.length && `No sé quién es ${no.map((n) => `@${n}`).join(', ')}: si lo dejás así, queda el nombre escrito.`,
      otros.length && `Decime quién es cada uno y lo recuerdo para siempre, por ejemplo *awards ${no[0]} es 1*:\n${otros.map((p, i) => `${i + 1}. ${p.nombre}`).join('\n')}`,
    ].filter(Boolean).join('\n\n'));
  }

  const persona = (jid) => [...caras(jid)].sort()[0];

  // A quién se puede etiquetar. porNombre: cada forma de nombrarlo -> su jid (el nombre corto, el
  // entero de la agenda y cómo le dice el dueño); personas: una vez cada una, de más a menos mensajes
  function conocidos() {
    const porNombre = {};
    const personas = new Map();
    const porNumero = new Map();
    for (const f of filasEntre(ahora() - 150 * DIA, ahora() + 60).filas) {
      if (!f.jid || f.esBot) continue;
      const entero = nombreDe(f).normalize('NFKC').replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
      porNombre[f.nombre] = f.jid;
      if (entero) porNombre[entero] ??= f.jid;
      porNumero.set(numeroDe(f.jid), f.jid);
      const p = personas.get(persona(f.jid)) ?? { persona: persona(f.jid), n: 0 };
      personas.set(p.persona, { ...p, jid: f.jid, nombre: entero || f.nombre, n: p.n + 1 });
    }
    // Lo que se aprende de un mes que él escribió y después salió con las etiquetas puestas
    const publicados = memoria.edicionesDe(grupo, TITULO);
    for (const clave of fs.readdirSync(carpeta).map((a) => /^(\d{4}-\d{2})\.json$/.exec(a)?.[1]).filter(Boolean)) {
      const suyo = mesGuardado(clave).borrador;
      if (!suyo?.editado) continue;
      for (const f of publicados.filter((x) => mesDelTitulo(x.texto) === clave)) {
        for (const [numero, nombre] of apodosDe(f.texto, suyo.texto)) {
          const jid = porNumero.get(numero) ?? jidDeNumero(numero);
          if (jid && estado.apodos[nombre] !== jid) { estado.apodos[nombre] = jid; guardarEstado(); }
        }
      }
    }
    Object.assign(porNombre, estado.apodos);
    return { porNombre, personas: [...personas.values()].sort((a, b) => b.n - a.n) };
  }

  /** "awards Vale es 3" (el número de la lista) o "awards Vale es Valentina" */
  function anotarApodo({ nombre, quien }, clave) {
    const gente = conocidos();
    const jid = /^\d{1,2}$/.test(quien) ? estado.opciones?.[Number(quien) - 1] : Object.values(etiquetar(`@${quien}`, gente.porNombre).etiquetas)[0];
    if (!jid) return alDueño(`No encuentro a "${quien}" en el grupo. Mandame los Awards de nuevo y te paso la lista numerada.`);
    estado.apodos[nombre] = jid;
    guardarEstado();
    const b = clave && mesGuardado(clave).borrador;
    if (b?.editado && (ensayo || !yaSalieron(clave))) return usarElSuyo(b.texto, clave);
    return alDueño(`Anotado: @${nombre} es ${gente.personas.find((p) => p.persona === persona(jid))?.nombre ?? quien}.`);
  }

  const RAIZ = (t) => (normalizar(t).match(/[a-z0-9]+/g) || []).filter((p) => p.length >= 4).map((p) => p.slice(0, 5));
  async function sumar(clave, que) {
    const e = mesGuardado(clave);
    const datos = reunir(clave);
    const fecha = /\b(\d{1,2})(?:\/|\b)/.exec(que)?.[1];
    const buscadas = new Set(RAIZ(que));
    const puntaje = (m) => RAIZ(`${m.que} ${m.gente.join(' ')} ${m.citas.map((c) => c.texto).join(' ')}`).filter((r) => buscadas.has(r)).length + (fecha && Number(m.dia.slice(8)) === Number(fecha) ? 2 : 0);
    let elegidos = datos.momentos.map((m) => ({ m, p: puntaje(m) })).filter((x) => x.p >= (fecha ? 3 : 1)).sort((a, b) => b.p - a.p).slice(0, 5).map((x) => x.m);
    if (!elegidos.length) {
      // No lo había anotado: se busca en la charla del mes y se lee ese rato
      const m = mesDe(clave);
      const { filas } = filasEntre(m.leerDesde, m.leerHasta);
      const hits = filas.map((f, i) => ({ i, dia: diaSocial(f.ts), n: RAIZ(f.texto).filter((r) => buscadas.has(r)).length })).filter((x) => x.n || (fecha && Number(x.dia.slice(8)) === Number(fecha)));
      const mejor = [...Map.groupBy(hits, (h) => h.dia)].sort((a, b) => b[1].reduce((n, h) => n + h.n, 0) - a[1].reduce((n, h) => n + h.n, 0))[0];
      if (mejor && mejor[1].some((h) => h.n)) {
        const centro = mejor[1].filter((h) => h.n)[0].i;
        const rato = filas.slice(Math.max(0, centro - 40), centro + 160).filter((f) => diaSocial(f.ts) === mejor[0]);
        const tramo = tramosDelDia(rato)[0];
        if (tramo) elegidos = leerMomentos(await pedir(promptLectura(tramo, { dia: mejor[0], parte: 1, partes: 1 }), 'marco'), { dia: mejor[0], filas: rato });
      }
    }
    if (!elegidos.length) return alDueño(`No encontré nada en ${mesDe(clave).nombre} sobre "${que}". Probá con otras palabras o con el día.`);
    const usadas = new Set([...e.borrador.premios.map((p) => p.cierre?.texto), ...[...e.borrador.texto.matchAll(/_"(.+?)"_/g)].map((x) => x[1])].filter(Boolean));
    const premio = await escribirPremio({ clase: 'pedido', personas: [], pedido: que, momentos: elegidos }, {
      mes: mesDe(clave), cuentas: datos.cuentas, usadas, ejemplos: ejemplosDe(datos.ediciones), titulos: e.borrador.premios.map((p) => p.titulo), nombres: [...datos.cuentas.personas.keys()], pedir,
    });
    if (!premio) return alDueño('Lo encontré, pero no me salió bien escrito. Probá pedírmelo otra vez.');
    if (e.borrador.editado) return alDueño(`Como el borrador lo corregiste vos, te paso el premio para que lo pegues donde quieras:\n\n${premio.emoji} *${premio.titulo}*\n${premio.texto}${premio.cierre ? `\n_"${premio.cierre.texto}"_ — ${premio.cierre.nombre}` : ''}`);
    const lugar = e.borrador.premios.findIndex((p) => p.clase === 'corresponsal');
    e.borrador.premios.splice(lugar < 0 ? e.borrador.premios.length : lugar, 0, premio);
    e.borrador.texto = textoDelMensaje(e.borrador);
    guardarMes(clave);
    return mostrar(clave);
  }

  function estadoATexto() {
    const actual = fechaISO(ahora()).slice(0, 7);
    const linea = (clave) => {
      const m = mesDe(clave);
      const e = mesGuardado(clave);
      const momentos = Object.values(e.dias).reduce((n, d) => n + d.momentos.length, 0);
      const falta = tramosQueFaltan(clave);
      const hay = huecos(clave);
      return [
        `*${m.nombre[0].toUpperCase()}${m.nombre.slice(1)}*: ${miles(memoria.mensajesEntre(grupo, m.desde, Math.min(m.hasta, ahora())).length)} mensajes y ${momentos} momentos anotados${falta ? `; me ${falta === 1 ? 'falta leer 1 tramo' : `faltan leer ${falta} tramos`}` : ''}.`,
        hay.length && `Puede faltar charla ${huecosATexto(hay)}. Se arregla mandándome el chat exportado.`,
      ].filter(Boolean).join('\n');
    };
    const previo = mesAnterior(actual);
    const e = mesGuardado(previo);
    const esperando = mesDe(previo).hasta > estado.registroDesde && !e.publicado && Number(fechaISO(ahora()).slice(8)) <= 20;
    const otros = ediciones().map((x) => mesDe(x.mes).nombre);
    const tono = otros.length
      ? `Los Awards de otros meses que tengo para seguir el tono y las rachas: ${otros.join(', ')}.`
      : 'No tengo ninguno de los Awards de otros meses, y los uso para seguir el tono y las rachas. Se arregla mandándome el chat exportado.';
    return ['🏆 *CADI Awards*', esperando && linea(previo), linea(actual), tono, 'Para ver un ensayo con lo que hay: *awards de prueba*.'].filter(Boolean).join('\n\n');
  }

  async function atender(p) {
    const actual = fechaISO(ahora()).slice(0, 7);
    const clave = ultimoBorrador();
    if (['publicar', 'sacar', 'sumar'].includes(p.tipo) && !clave) return alDueño('Todavía no hay un borrador de los Awards. Con *awards de prueba* te armo uno con lo que leí del mes, o mandame el tuyo entero por acá.');
    const e = clave && mesGuardado(clave);
    switch (p.tipo) {
      case 'publicar':
        return publicar(clave);
      case 'texto':
        return usarElSuyo(p.texto, clave);
      case 'apodo':
        return anotarApodo(p, clave);
      case 'sacar': {
        if (e.borrador.editado) return alDueño('Ese borrador lo corregiste vos: sacá el premio del texto y mandámelo de nuevo.');
        const quedan = e.borrador.premios.filter((_, i) => !p.numeros.includes(i + 1));
        if (quedan.length === e.borrador.premios.length) return alDueño(`No hay un premio con ese número: van del 1 al ${quedan.length}.`);
        e.borrador.premios = quedan;
        e.borrador.texto = textoDelMensaje(e.borrador);
        guardarMes(clave);
        return mostrar(clave);
      }
      case 'sumar':
        await alDueño('Lo busco y lo escribo. Dame un minuto.');
        return sumar(clave, p.que);
      case 'rehacer': {
        const cual = clave ?? mesAnterior(actual);
        if (!Object.values(mesGuardado(cual).dias).some((d) => d.momentos.length)) return alDueño(estadoATexto());
        mesGuardado(cual).fallas = 0;
        await alDueño('Los escribo de nuevo. Tardo unos minutos.');
        return armar(cual, { prueba: mesDe(cual).hasta > ahora() });
      }
      case 'prueba': {
        const n = Object.values(mesGuardado(actual).dias).reduce((s, d) => s + d.momentos.length, 0);
        if (n < 6) return alDueño(`Todavía leí poco del mes para un ensayo (${n} momentos anotados). Voy leyendo de a poco mientras estoy prendida: probá en un rato.`);
        await alDueño('Armo un ensayo con lo que leí hasta ahora. Tardo unos minutos.');
        return armar(actual, { prueba: true });
      }
      case 'cerrar': {
        const previo = mesGuardado(mesAnterior(actual));
        if (previo.borrador || previo.publicado || !previo.pedido) return alDueño(estadoATexto());
        previo.cerrarIgual = true;
        guardarMes(mesAnterior(actual));
        return alDueño(`Dale, los armo con lo que hay.${pendientes(mesAnterior(actual)).length ? ' Antes termino de leer el mes.' : ' Te llegan en unos minutos.'}`);
      }
      case 'estado':
        return alDueño(estadoATexto());
      default:
        return alDueño('Sobre los Awards me podés pedir: *awards* (cómo vienen), *awards de prueba*, *awards sin 3*, *awards sumá ...*, *awards de nuevo* o *mandá los awards*.');
    }
  }

  /** El chat exportado que mandó el dueño. Suma lo que falta desde hace dos meses */
  async function recibirExportado(buffer) {
    const actual = fechaISO(ahora()).slice(0, 7);
    const desdeMes = mesAnterior(mesAnterior(actual));
    const { filas, avisos } = parsearExportado(textoDelArchivo(buffer).slice(-ULTIMA_PARTE), undefined, { desdeMes });
    if (!filas.length) return alDueño('En ese archivo no encontré mensajes recientes. Tiene que ser el que da *Exportar chat → Sin archivos*, hecho ahora.');
    const primero = Math.max(mesDe(desdeMes).desde, memoria.primerMensajeVivo(grupo) ?? 0);
    const recientes = filas.filter((f) => f.ts >= primero - 60);
    const guardadas = memoria.mensajesEntre(grupo, primero, ahora() + 60);
    const { nuevas, iguales, personas } = compararConLaMemoria(recientes, guardadas);
    if (iguales < Math.min(20, Math.max(1, guardadas.length * 0.2))) return alDueño('Ese chat no coincide con lo que tengo del grupo, así que no sumé nada. ¿Es el del grupo de los Awards?');
    for (const [nombre, p] of personas) if (p.jid && !SIN_AGENDAR.test(nombre)) estado.agenda[p.jid] = nombre;
    guardarEstado();
    // Con alguien en MEMORIA_EXCLUIR, un autor que nunca aparece en la memoria puede ser esa persona
    const sirven = op.hayExcluidos ? nuevas.filter((n) => personas.has(n.deLaAgenda)) : nuevas;
    const sumados = memoria.completar(grupo, sirven);
    alDiaHasta = 0;
    const ultimo = filas.at(-1).ts;
    const movimientos = avisos.map((a) => ({ ts: a.ts, ...movimientoDe(a.texto) })).filter((a) => a.que);
    for (const clave of new Set(recientes.map((f) => fechaISO(f.ts).slice(0, 7)))) {
      const m = mesDe(clave);
      const e = mesGuardado(clave);
      const tramo = [Math.max(recientes[0].ts, m.desde), Math.min(ultimo, m.hasta)];
      e.movimientos = [...e.movimientos.filter((x) => x.ts > tramo[1] + 60), ...movimientos.filter((x) => x.ts >= m.desde && x.ts < m.hasta)];
      // Entre el primer mensaje del archivo y el comienzo del mes no falta nada: es el chat entero
      // Si lo último es de la noche del 31, llega hasta el final: después nadie escribió
      e.exportado = [m.desde, m.hasta - ultimo < 12 * HORA ? m.hasta : tramo[1]];
      guardarMes(clave);
    }
    logger.info({ iguales, sumados, sinSumar: nuevas.length - sirven.length }, '🏆 Awards: chat exportado recibido');
    const previo = mesAnterior(actual);
    const cierra = Number(fechaISO(ahora()).slice(8)) <= 20 && !mesGuardado(previo).publicado && mesDe(previo).hasta > estado.registroDesde;
    const clave = cierra ? previo : actual;
    const falta = tramosQueFaltan(clave);
    const total = memoria.mensajesEntre(grupo, mesDe(clave).desde, Math.min(mesDe(clave).hasta, ahora())).length;
    const dias = Math.ceil(falta / tope.pedidos);
    return alDueño(
      `${sumados ? `Sumé ${miles(sumados)} mensajes que no tenía` : 'No me faltaba ningún mensaje'}: ${mesDe(clave).nombre} queda con ${miles(total)}.` +
        (cierra && falta ? `\n\nMe falta leer ${falta === 1 ? 'un tramo' : `${falta} tramos`}. El borrador te llega ${dias <= 1 ? 'cuando termine, si sigo prendida' : `en unos ${dias} días, para no gastar todo el cupo gratis junto`}.` : cierra && !mesGuardado(previo).borrador ? '\n\nEn unos minutos te mando el borrador.' : '')
    );
  }

  // ---------- De a una cosa por vez ----------

  let cola = Promise.resolve();
  let enCola = 0;
  const enTurno = (hacer) => {
    enCola++;
    const r = cola.then(hacer).finally(() => enCola--);
    cola = r.catch(() => {});
    return r;
  };

  const avisarEspera = () => alDueño('Te leí. Termino algo que estaba haciendo y sigo con esto.').catch(() => {});

  return {
    /** Lo llama index.js cada minuto y medio */
    async revisar() {
      latido();
      if (enCola || !conectado()) return false;
      return enTurno(async () => (await cerrarMes()) || (await leerUnTramo()));
    },
    /** Un privado del dueño. Devuelve false si no habla de los Awards */
    pedido(texto) {
      const p = leerPedido(texto, { hayBorrador: !!ultimoBorrador() });
      if (!p) return false;
      // Cómo vienen se contesta al toque; lo demás espera su turno, y si hay algo antes, se avisa
      if (p.tipo === 'estado') {
        (async () => alDueño(estadoATexto()))().catch((err) => logger.error({ motivo: err.message }, '🏆 Awards: no se pudo contestar cómo vienen'));
        return true;
      }
      if (enCola) avisarEspera();
      enTurno(() => atender(p)).catch((err) => {
        logger.error({ motivo: err.message, pedido: p.tipo }, '🏆 Awards: falló un pedido');
        alDueño(`No pude: ${err.message}. Probá de nuevo en un rato.`).catch(() => {});
      });
      return true;
    },
    exportado(bajar) {
      if (enCola) avisarEspera();
      return enTurno(async () => recibirExportado(await bajar())).catch((err) => {
        logger.warn({ motivo: err.message }, '🏆 Awards: no se pudo leer el chat exportado');
        return alDueño(`No pude leer ese archivo: ${err.message}.`).catch(() => {});
      });
    },
    /** Alguien entró, salió, lo sacaron, o cerraron el grupo. quien es el jid */
    movimiento({ ts, que, quien = null, por = null }) {
      const clave = fechaISO(ts).slice(0, 7);
      const e = mesGuardado(clave);
      if (e.movimientos.some((m) => m.que === que && m.quien === quien && Math.abs(m.ts - ts) < 120)) return;
      e.movimientos.push({ ts, que, quien, por });
      guardarMes(clave);
    },
    estado: estadoATexto,
    esperar: () => cola,
  };
}
