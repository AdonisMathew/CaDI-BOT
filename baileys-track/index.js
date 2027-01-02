// CaDI - Baileys Bridge
// Puente entre WhatsApp (vía Baileys, protocolo no oficial) y n8n.
// n8n sigue siendo el cerebro (Groq + Tavily + personalidad); este script se encarga de
// todo lo que toca WhatsApp: recibir y mandar mensajes, ejecutar las acciones (encuestas,
// eventos, ubicaciones, imágenes, @todos...) y guardar la memoria de los chats.
//
// Estructura:
//   1. Config y helpers
//   2. Memoria y caché de grupos
//   3. Conexión con WhatsApp (se puede recrear muchas veces: reconexiones)
//   4. Mensajes entrantes: memoria, @todos y reenvío a n8n
//   5. Reenvío a n8n (con timeout y reintentos)
//   6. Servidor HTTP: lo que n8n llama para actuar (se crea UNA sola vez)
//   7. Vigilancia y arranque
//
// Módulos aparte: memoria.js (base SQLite), respaldo.js (su copia de seguridad), awards.js y
// awards-mes.js (los premios de fin de mes), servicios.js
// (imágenes y mapas) y privado.js (quién puede hablarle por privado y las dos caras, número y LID, de cada persona).

import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import express from 'express';
import qrcode from 'qrcode-terminal';
import pino from 'pino';
import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  normalizeMessageContent,
  getContentType,
  generateWAMessageFromContent,
  downloadMediaMessage,
  proto,
} from 'baileys';
import {
  abrirMemoria,
  ahoraSeg,
  etiquetaTiempo,
  fechaHoraCorta,
  fechaHoraLarga,
  fechaISO,
  horaCorta,
  parsearFecha,
  recortar,
  relojLocal,
} from './memoria.js';
import { buscarLugar, generarImagen, imagenesNoConfiguradas } from './servicios.js';
import {
  FRASES_PRIVADO,
  crearChatDelDueño,
  crearFiltroPrivado,
  crearIdentidades,
  listaDeJids,
  textoAvisoPrivado,
} from './privado.js';
import { crearDetectorDeTodos } from './todos.js';
import { crearDetectorDeAludida } from './aludida.js';
import { aFormatoWhatsApp, sinDatosInternos } from './formato.js';
import { detectarPedidoDeResumen } from './periodo.js';
import { charlaCompacta, enPartes, LIMITE_POR_MINUTO, MAXIMO_CHARLA, mensajeResumen, promptParte, promptResumen, rematesDe, separarPedido } from './resumen.js';
import { crearPedidos } from './modelo.js';
import { crearTurnos } from './turnos.js';
import { ajustesDeRespaldo, programarRespaldo } from './respaldo.js';
import { comoAll, llamaATodos } from './awards.js';
import { habilitarEtiquetaATodos } from './etiqueta-todos.js';
import { crearAwards } from './awards-mes.js';
import { hablaDeLaDescripcion, leerCumples } from './descripcion.js';
import { juntarParrafos, mensajeAgenda, mensajeAviso, parrafosDeLugares, promptAgenda, promptAviso } from './agenda.js';
import { buscarCine, buscarEstrenos, buscarNotas, PARA_HOY, PARA_PREGUNTAS } from './fuentes.js';
import { notaDeEventos, notaSinAgendas, pideEventos, revisarRespuesta } from './preguntas.js';
import { buscarIntegrante, mensajeCumple, paraEnsayar, promptCumple, queToca } from './intervenciones.js';

// =====================================================================
// 1. Config y helpers
// =====================================================================

// Lee un número del .env respetando el 0 (Number(x) || valor haría que 0 valga el default)
const num = (valor, porDefecto) =>
  valor === undefined || valor === '' || !Number.isFinite(Number(valor)) ? porDefecto : Number(valor);

const N8N_WEBHOOK_URL = process.env.N8N_WEBHOOK_URL || 'http://localhost:5678/webhook/cadi-grupo';
// Si está cargado, el bridge lo manda en el header "x-cadi-token" y el Webhook1 de n8n
// (con Header Auth) rechaza a cualquiera que no lo tenga.
const N8N_WEBHOOK_TOKEN = process.env.N8N_WEBHOOK_TOKEN || '';
// Los resúmenes de la charla van por su propio workflow, "CaDI - Resúmenes" (ver resumen.js)
const N8N_RESUMEN_URL = process.env.N8N_RESUMEN_URL || N8N_WEBHOOK_URL.replace(/[^/]+\/?$/, 'cadi-resumen');
const BRIDGE_PORT = num(process.env.BRIDGE_PORT, 3001);
const USE_PAIRING_CODE = process.env.USE_PAIRING_CODE === 'true';
const PAIRING_PHONE_NUMBER = process.env.PAIRING_PHONE_NUMBER || ''; // ej: 549XXXXXXXXXX (sin +, sin espacios)
const BOT_NAME = process.env.BOT_NAME || 'CaDI';
// Mensajes más viejos que esto (en segundos) no se contestan (sí se guardan en la memoria).
// Evita que, al reconectar después de un corte, CaDI conteste de golpe a todo lo atrasado.
const MAX_ANTIGUEDAD_SEG = num(process.env.MAX_ANTIGUEDAD_SEG, 300);
// En "false" (recomendado), solo se mandan a n8n los mensajes dirigidos a CaDI. La memoria
// no lo necesita: el bridge guarda todos los mensajes por su cuenta, sin pasar por n8n.
const REENVIAR_TODO = process.env.REENVIAR_TODO === 'true';

// --- Aviso si CaDI se cae (Healthchecks.io, gratis) ---
// Cada HEALTHCHECK_MIN minutos el bridge le avisa a Healthchecks que WhatsApp y n8n andan.
// Si se apaga la compu, se corta internet o algo se traba, los avisos dejan de llegar y
// Healthchecks te manda un mail. Vacío = apagado. Ver la sección 8 del README.
const HEALTHCHECK_URL = (process.env.HEALTHCHECK_URL || '').trim().replace(/\/+$/, '');
const HEALTHCHECK_MIN = Math.max(0.05, num(process.env.HEALTHCHECK_MIN, 5)); // acepta decimales (para pruebas)
const N8N_HEALTH_URL = process.env.N8N_HEALTH_URL || urlDeSalud(N8N_WEBHOOK_URL);

// "http://localhost:5678/webhook/cadi-grupo" -> "http://localhost:5678/healthz"
function urlDeSalud(webhook) {
  try {
    return `${new URL(webhook).origin}/healthz`;
  } catch {
    return 'http://localhost:5678/healthz';
  }
}

// --- Memoria (ver memoria.js) ---
const CONTEXTO_MENSAJES = num(process.env.CONTEXTO_MENSAJES, 15); // últimos mensajes que ve el modelo
const CONTEXTO_HORAS = num(process.env.CONTEXTO_HORAS, 12); // ...siempre que no tengan más de X horas
const CONTEXTO_MAX_CARACTERES = num(process.env.CONTEXTO_MAX_CARACTERES, 2500);
const RESUMENES_DIAS = num(process.env.RESUMENES_DIAS, 3); // resúmenes diarios que ve el modelo
const NOTAS_MAX_CARACTERES = num(process.env.NOTAS_MAX_CARACTERES, 1200);
// "CaDI resumen de las últimas 4 horas": el período comprimido que ve el modelo (~4 caracteres por token)
const PERIODO_MAX_CARACTERES = num(process.env.PERIODO_MAX_CARACTERES, 5000);
// Pedidos seguidos: cada uno espera su turno para no pasarse del límite de Groq (ver turnos.js)
const TOKENS_POR_RESPUESTA = 3800; // lo que pide una respuesta típica, medido en n8n
const TOKENS_POR_RESUMEN = 5100; // con el período completo en el contexto
const TOKENS_DESCRIPCION = 550; // la descripción del grupo, cuando hace falta
const TOKENS_EVENTOS = 1300; // lo publicado para hacer y cómo contarlo, cuando lo preguntan (ver preguntas.js)
// Para probar: si tiene chats, solo ahí se contestan las preguntas sobre eventos con la agenda
const EVENTOS_SOLO_EN = listaDeJids(process.env.EVENTOS_SOLO_EN);
// Lo mismo con los resúmenes de resumen.js: en los demás chats siguen como antes
const RESUMENES_SOLO_EN = listaDeJids(process.env.RESUMENES_SOLO_EN);
// Intervenciones: en qué grupos habla sin que la llamen. Con un grupo de ensayo, todo lo que
// mandaría a esos grupos va ahí en su lugar (ver intervenciones.js)
const INTERVENCIONES_GRUPOS = listaDeJids(process.env.INTERVENCIONES_GRUPOS).filter((j) => j.endsWith('@g.us'));
const INTERVENCIONES_ENSAYO = listaDeJids(process.env.INTERVENCIONES_ENSAYO).find((j) => j.endsWith('@g.us')) || null;
// Adónde van las pruebas a mano ("Probar la agenda"), también cuando ya no se ensaya
const INTERVENCIONES_PRUEBA = INTERVENCIONES_ENSAYO || listaDeJids(process.env.INTERVENCIONES_PRUEBA).find((j) => j.endsWith('@g.us')) || null;
const turnos = crearTurnos({ tokensPorMinuto: num(process.env.GROQ_TOKENS_POR_MINUTO, 8000) });
// Awards de fin de mes: de qué grupo salen. Con un grupo de ensayo, se publican ahí (ver awards-mes.js)
const AWARDS_GRUPO = listaDeJids(process.env.AWARDS_GRUPO).find((j) => j.endsWith('@g.us')) || null;
const AWARDS_ENSAYO = listaDeJids(process.env.AWARDS_ENSAYO).find((j) => j.endsWith('@g.us')) || null;
const RESUMEN_MAX_CARACTERES = num(process.env.RESUMEN_MAX_CARACTERES, 12000); // por pedido a Groq
const MEMORIA_DIAS = num(process.env.MEMORIA_DIAS, 0); // 0 = no borrar nunca

// --- @todos ---
const PALABRAS_TODOS = (process.env.PALABRAS_TODOS || '@todos,@all,@everyone,@todes')
  .split(',')
  .map((p) => p.trim())
  .filter(Boolean);
const TODOS_ESPERA_MIN = num(process.env.TODOS_ESPERA_MIN, 10); // entre convocatorias (los admins no esperan)

// --- Privado (ver privado.js) ---
// Por defecto, por privado solo le pueden hablar los admins y PRIVADO_PERMITIDOS.
const PRIVADO_SOLO_ADMINS = process.env.PRIVADO_SOLO_ADMINS !== 'false';
const PRIVADO_PERMITIDOS = listaDeJids(process.env.PRIVADO_PERMITIDOS);
const PRIVADO_NEGATIVA = process.env.PRIVADO_NEGATIVA !== 'false'; // false = no contestarle nada
const PRIVADO_AVISO_HORAS = num(process.env.PRIVADO_AVISO_HORAS, 12); // entre avisos por la misma persona

// --- Imágenes ---
const IMAGEN_MAX_DIA = num(process.env.IMAGEN_MAX_DIA, 25); // por chat y por día (0 = sin tope)
const IMAGEN_ESPERA_SEG = num(process.env.IMAGEN_ESPERA_SEG, 60); // por persona (los admins no esperan)

// Nuestro logger (info) y el de Baileys (warn): Baileys en "info" escribe muchísimo,
// y en Windows tanta salida por consola hace todo más lento.
const logger = pino({ level: process.env.LOG_LEVEL || 'info' });
const baileysLogger = pino({ level: process.env.LOG_LEVEL_BAILEYS || 'warn' });

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const elegir = (lista) => lista[Math.floor(Math.random() * lista.length)];
const escaparRegex = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const aNumero = (v) => (v && typeof v === 'object' && typeof v.toNumber === 'function' ? v.toNumber() : Number(v));
const esVerdadero = (v) => v === true || v === 'true';

// Corta una promesa que tarda demasiado (por ejemplo, un envío con la conexión colgada)
function conTimeout(promesa, ms, queEra) {
  let t;
  const limite = new Promise((_, rej) => {
    t = setTimeout(() => rej(new Error(`${queEra}: no respondió en ${ms / 1000}s`)), ms);
  });
  return Promise.race([promesa, limite]).finally(() => clearTimeout(t));
}

// ---------- Helpers de formato de número/JID ----------

// Acepta un número plano o un JID completo ("549XXXXXXXXXX" o "549XXXXXXXXXX@s.whatsapp.net") y devuelve siempre el JID completo
function toIndividualJid(numberOrJid) {
  if (numberOrJid.includes('@')) return numberOrJid;
  return `${numberOrJid.replace(/[^0-9]/g, '')}@s.whatsapp.net`;
}

// Acepta "123456-789@g.us" tal cual (los IDs de grupo ya vienen con @g.us)
function toGroupJid(groupIdOrJid) {
  if (groupIdOrJid.includes('@g.us')) return groupIdOrJid;
  return `${groupIdOrJid}@g.us`;
}

// Grupo o persona, según lo que llegue
const aJid = (destino) => (String(destino).includes('@g.us') ? toGroupJid(String(destino)) : toIndividualJid(String(destino)));

// Extrae el número "pelado" de un JID, para que n8n lo compare fácil en el nodo IF Admin
function jidToNumber(jid) {
  return jid.split('@')[0].split(':')[0];
}

// Saca el sufijo de dispositivo: "549XXX:1@s.whatsapp.net" -> "549XXX@s.whatsapp.net"
function normalizeJid(jid) {
  if (!jid) return '';
  const [user, server] = jid.split('@');
  return `${user.split(':')[0]}@${server}`;
}

// Lista de admins de CaDI, desde el .env (nunca en el código ni en GitHub).
// Sirve tanto el número (549...@s.whatsapp.net, o el número solo) como el LID (...@lid):
// el bridge aprende qué LID corresponde a qué número (ver privado.js).
const ADMIN_JIDS = listaDeJids(process.env.ADMIN_JIDS);

if (ADMIN_JIDS.length === 0) {
  console.warn('⚠️  ADMIN_JIDS está vacío en el .env: nadie va a ser reconocido como admin.');
}

// A quién le avisa CaDI cuando alguien sin permiso le escribe por privado
// (vacío = al primer JID de ADMIN_JIDS)
const AVISOS_JID = listaDeJids(process.env.AVISOS_JID)[0] || ADMIN_JIDS[0] || '';

if (PRIVADO_SOLO_ADMINS && ADMIN_JIDS.length + PRIVADO_PERMITIDOS.length === 0) {
  console.warn('⚠️  PRIVADO_SOLO_ADMINS está activo y no hay admins: CaDI no le va a contestar a nadie por privado.');
}

// Personas que pidieron que CaDI no guarde sus mensajes (JIDs separados por coma)
const MEMORIA_EXCLUIR = new Set(listaDeJids(process.env.MEMORIA_EXCLUIR));

// Las dos caras (número y LID) de cada persona, y quién puede hablarle por privado
const identidades = crearIdentidades();
const chatDelDueño = crearChatDelDueño({ caras: () => identidades.expandir(AVISOS_JID), logger });
const esJidDeAdmin = (jid) => identidades.expandir(jid).some((id) => ADMIN_JIDS.includes(id));
const filtroPrivado = crearFiltroPrivado({
  activo: PRIVADO_SOLO_ADMINS,
  autorizados: [...ADMIN_JIDS, ...PRIVADO_PERMITIDOS],
  horasEntreAvisos: PRIVADO_AVISO_HORAS,
});

// JIDs vistos (remitentes, etiquetados e integrantes de grupos): "123456..." -> "123456...@lid".
// Sirve para que, cuando CaDI escribe "@123456...", WhatsApp lo muestre como etiqueta real.
const knownJids = new Map();
const rememberJid = (jid) => {
  if (jid) knownJids.set(jidToNumber(jid), normalizeJid(jid));
};
ADMIN_JIDS.forEach(rememberJid); // los admins se conocen desde el arranque

// Respuesta para las herramientas de n8n. Siempre HTTP 200 con un campo "success" y un
// "resultado" en texto claro: si respondemos 4xx, n8n trata el error como falla del nodo y
// el agente puede no recibir el motivo (y terminar inventando que la acción salió bien).
const hecho = (res, resultado, extra = {}) => res.json({ success: true, resultado: `HECHO: ${resultado}`, ...extra });
const noHecho = (res, error, extra = {}) =>
  res.json({ success: false, resultado: `NO SE REALIZÓ. Motivo: ${error}`, error, ...extra });

// =====================================================================
// 2. Memoria y caché de grupos
// =====================================================================

const memoria = abrirMemoria({ logger });

// Info de cada grupo (nombre e integrantes), guardada 5 minutos. Baileys la necesita en cada
// envío a un grupo; sin caché, la pide a WhatsApp cada vez (más lento y más llamativo).
// Se invalida sola cuando alguien entra, sale o cambia algo del grupo.
const cacheGrupos = new Map(); // jid -> { meta, hasta }
const GRUPO_TTL_MS = 5 * 60 * 1000;

function grupoEnCache(jid) {
  const c = cacheGrupos.get(jid);
  return c && c.hasta > Date.now() ? c.meta : undefined;
}

// Guarda la info de un grupo y aprende, de paso, qué LID corresponde a qué número
function guardarGrupo(meta) {
  cacheGrupos.set(meta.id, { meta, hasta: Date.now() + GRUPO_TTL_MS });
  for (const p of meta.participants || []) {
    rememberJid(p.id);
    identidades.recordarPar(p.jid, p.lid);
  }
  return meta;
}

async function obtenerGrupo(jid) {
  const enCache = grupoEnCache(jid);
  if (enCache) return enCache;
  const meta = await conTimeout(sock.groupMetadata(jid), 15000, 'groupMetadata');
  return guardarGrupo({ ...meta, id: meta.id || jid });
}

// Al conectar, se carga la info de todos los grupos de CaDI. Así, aunque un admin escriba
// por privado con su LID (sin número), el bridge ya sabe quién es.
async function precargarGrupos() {
  try {
    const grupos = await conTimeout(sock.groupFetchAllParticipating(), 20000, 'groupFetchAllParticipating');
    for (const meta of Object.values(grupos || {})) guardarGrupo(meta);
    logger.info({ grupos: Object.keys(grupos || {}).length, paresLidNumero: identidades.pares }, '👥 Info de los grupos cargada');
  } catch (err) {
    logger.warn({ motivo: err.message }, 'No se pudo cargar la info de los grupos al conectar');
  }
}

// =====================================================================
// 3. Conexión con WhatsApp
// =====================================================================

// Estado compartido. El servidor HTTP lee SIEMPRE de acá, así que después de
// una reconexión usa el socket nuevo (antes se quedaba con el viejo, ya muerto).
let sock = null;
let conectado = false;
let detenido = false; // true si no tiene sentido reconectar (logout / otra sesión)
let motivoDetenido = null;
let reconexionPendiente = null;
let intentosSeguidos = 0; // para espaciar los reintentos si WhatsApp sigue fallando
let ultimoIntento = 0;
let conectadoDesde = null;
let reconexionesTotales = 0;
const iniciadoEn = Date.now();

// Últimos mensajes que mandó CaDI. Si a alguien del grupo no le llega bien
// un mensaje ("Esperando este mensaje..."), WhatsApp le pide a CaDI que lo
// reenvíe, y Baileys lo busca acá con getMessage.
const enviados = new Map();
function recordarEnviado(result) {
  if (!result?.key?.id || !result.message) return;
  enviados.set(result.key.id, result.message);
  if (enviados.size > 500) enviados.delete(enviados.keys().next().value);
}

// Cuántas veces se pidió de nuevo un mensaje que no se pudo descifrar. Baileys cuenta desde 0: la
// primera vez le pide al teléfono de CaDI que lo reenvíe, sin mandarle claves nuevas. Si lo que está
// roto es la sesión con ese teléfono, su respuesta tampoco se descifra, se pide de nuevo, y así cada
// 5 segundos para siempre. Contando desde 1, el primer pedido ya lleva las claves y la sesión se rearma
const cuentas = new Map();
const reintentos = {
  get: (k) => cuentas.get(k) ?? 1,
  set(k, n) {
    cuentas.set(k, n);
    if (cuentas.size > 1000) cuentas.delete(cuentas.keys().next().value);
  },
  del: (k) => cuentas.delete(k),
  flushAll: () => cuentas.clear(),
};

// Últimos mensajes recibidos: para poder responder citándolos
const recibidos = new Map();
function recordarRecibido(msg) {
  recibidos.set(msg.key.id, msg);
  if (recibidos.size > 300) recibidos.delete(recibidos.keys().next().value);
}

const botUsers = () => {
  const me = sock?.authState?.creds?.me || {};
  return [me.id, me.lid].filter(Boolean).map(jidToNumber);
};
const isBotJid = (jid) => !!jid && botUsers().includes(jidToNumber(jid));
const botJid = () => normalizeJid(sock?.authState?.creds?.me?.id || '') || null;

// ¿Le hablan a CaDI? "Sale cadi" no cuenta, "CaDI resumen" sí (ver aludida.js)
const porQueEsParaCaDI = crearDetectorDeAludida({ nombre: BOT_NAME, esCaDI: isBotJid });

function programarReconexion(motivo, inmediata = false) {
  if (detenido || reconexionPendiente) return;
  // Espera creciente: 2s, 4s, 8s... hasta 60s, con un poco de azar
  const espera = inmediata ? 0 : Math.min(2000 * 2 ** intentosSeguidos, 60000) + Math.random() * 1000;
  intentosSeguidos++;
  reconexionesTotales++;
  logger.warn(`🔄 Reconectando en ${Math.round(espera / 1000)}s (${motivo})`);
  reconexionPendiente = setTimeout(() => {
    reconexionPendiente = null;
    conectarWhatsApp().catch((err) => {
      logger.error({ err }, 'Falló el intento de conexión');
      programarReconexion('el intento anterior falló');
    });
  }, espera);
}

async function conectarWhatsApp() {
  ultimoIntento = Date.now();

  // Si había un socket anterior, lo desarmamos del todo antes de crear otro.
  // Si no, quedan dos conexiones vivas peleándose y escuchando eventos.
  if (sock) {
    const viejo = sock;
    sock = null;
    try { viejo.ev.removeAllListeners(); } catch {}
    try { viejo.end(undefined); } catch {}
  }

  const { state, saveCreds } = await useMultiFileAuthState('auth_info_baileys');
  // Si GitHub no responde, no nos quedamos colgados: se usa la versión que trae Baileys
  const { version } = await fetchLatestBaileysVersion({ timeout: 10000 });

  const nuevo = makeWASocket({
    version,
    auth: state,
    logger: baileysLogger,
    printQRInTerminal: false, // manejamos el QR nosotros abajo, más confiable entre versiones
    markOnlineOnConnect: false, // así el teléfono de CaDI sigue recibiendo notificaciones
    getMessage: async (key) => enviados.get(key.id),
    msgRetryCounterCache: reintentos,
    cachedGroupMetadata: async (jid) => grupoEnCache(jid),
  });
  sock = nuevo;
  const esElActual = () => sock === nuevo; // ignora eventos de sockets viejos

  // --- Vinculación: QR o código de emparejamiento ---
  if (USE_PAIRING_CODE && PAIRING_PHONE_NUMBER && !nuevo.authState.creds.registered) {
    // Se pide una sola vez; después de vincular, las credenciales quedan guardadas en auth_info_baileys/
    setTimeout(async () => {
      try {
        const code = await nuevo.requestPairingCode(PAIRING_PHONE_NUMBER);
        console.log('\n=== CÓDIGO DE EMPAREJAMIENTO ===');
        console.log(`   ${code}`);
        console.log('Ingresalo en WhatsApp Business → Dispositivos vinculados → Vincular con número de teléfono\n');
      } catch (err) {
        logger.error({ err }, 'No se pudo solicitar el código de emparejamiento');
      }
    }, 3000);
  }

  nuevo.ev.on('connection.update', (update) => {
    if (!esElActual()) return;
    const { connection, lastDisconnect, qr } = update;

    if (qr && !USE_PAIRING_CODE) {
      console.log('\n=== ESCANEÁ ESTE QR DESDE WHATSAPP BUSINESS (Dispositivos vinculados) ===\n');
      qrcode.generate(qr, { small: true });
    }

    if (connection === 'open') {
      conectado = true;
      conectadoDesde = Date.now();
      intentosSeguidos = 0;
      cacheGrupos.clear(); // mientras estuvo desconectada pudo cambiar cualquier cosa
      logger.info('✅ Conectado a WhatsApp. CaDI está en línea.');
      precargarGrupos();
      return;
    }

    if (connection === 'close') {
      conectado = false;
      conectadoDesde = null;
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      logger.warn({ statusCode, motivo: lastDisconnect?.error?.message }, 'Conexión con WhatsApp cerrada');

      if (statusCode === DisconnectReason.loggedOut) {
        detenido = true;
        motivoDetenido = 'sesión desvinculada (logout)';
        logger.error('❌ Sesión desvinculada. Borrá la carpeta auth_info_baileys/ y volvé a escanear el QR.');
      } else if (statusCode === DisconnectReason.connectionReplaced) {
        // Pasa cuando hay DOS bridges corriendo con la misma sesión: se echan
        // uno al otro en un bucle infinito. Mejor frenar y avisar.
        detenido = true;
        motivoDetenido = 'otra instancia del bridge tomó la sesión';
        logger.error('❌ Otra instancia del bridge abrió esta misma sesión. Cerrá la otra ventana/proceso y reiniciá este.');
      } else if (statusCode === DisconnectReason.restartRequired) {
        // Normal justo después de escanear el QR: hay que reconectar enseguida
        programarReconexion('reinicio pedido por WhatsApp', true);
      } else {
        programarReconexion(`código ${statusCode ?? 'desconocido'}`);
      }
    }
  });

  nuevo.ev.on('creds.update', saveCreds);

  // Si cambia algo de un grupo (integrantes, nombre, permisos), se olvida su info guardada
  nuevo.ev.on('groups.update', (cambios) => {
    for (const c of cambios || []) if (c?.id) cacheGrupos.delete(c.id);
  });
  nuevo.ev.on('group-participants.update', ({ id }) => {
    if (id) cacheGrupos.delete(id);
  });

  // --- Mensajes entrantes ---
  // "notify" son mensajes nuevos; "append" son atrasados (llegaron mientras CaDI no estaba)
  // o copias de los que mandó el propio bridge. Los dos se guardan; solo "notify" se contesta.
  nuevo.ev.on('messages.upsert', ({ messages, type }) => {
    if (!esElActual()) return;

    for (const msg of messages) {
      try {
        procesarEntrante(msg, type);
      } catch (err) {
        // Un mensaje raro no puede tirar abajo al resto
        logger.error({ err }, 'Error procesando un mensaje entrante');
      }
    }
  });
}

// =====================================================================
// 4. Mensajes entrantes
// =====================================================================

const TIPO_REVOKE = proto.Message.ProtocolMessage.Type.REVOKE;
const TIPO_EDIT = proto.Message.ProtocolMessage.Type.MESSAGE_EDIT;

// Lo que alguien escribió (para decidir si le hablan a CaDI y para mandárselo al modelo)
function textoDe(c) {
  return c?.conversation || c?.extendedTextMessage?.text || c?.imageMessage?.caption || c?.videoMessage?.caption || '';
}

// Cómo se guarda cada tipo de mensaje en la memoria. null = no se guarda (reacciones, votos...)
function describirMensaje(c) {
  const texto = textoDe(c);
  if (c.conversation || c.extendedTextMessage) return texto || null;
  if (c.imageMessage) return texto ? `[foto] ${texto}` : '[foto]';
  if (c.videoMessage) return texto ? `[video] ${texto}` : '[video]';
  if (c.audioMessage) return c.audioMessage.ptt ? '[audio de voz]' : '[audio]';
  if (c.stickerMessage) return '[sticker]';
  if (c.documentMessage) {
    const leyenda = c.documentMessage.caption ? ` ${c.documentMessage.caption}` : '';
    return `[archivo: ${c.documentMessage.fileName || 'documento'}]${leyenda}`;
  }
  if (c.locationMessage) {
    const l = c.locationMessage;
    const donde = [l.name, l.address].filter(Boolean).join(', ') || `${l.degreesLatitude}, ${l.degreesLongitude}`;
    return `[ubicación: ${donde}]`;
  }
  if (c.liveLocationMessage) return '[ubicación en tiempo real]';
  if (c.contactMessage) return `[contacto: ${c.contactMessage.displayName || 'sin nombre'}]`;
  const encuesta = c.pollCreationMessage || c.pollCreationMessageV2 || c.pollCreationMessageV3;
  if (encuesta) {
    const opciones = (encuesta.options || []).map((o) => o.optionName).join(' / ');
    return `[encuesta: ${encuesta.name}${opciones ? ` — ${opciones}` : ''}]`;
  }
  if (c.eventMessage) {
    const inicio = aNumero(c.eventMessage.startTime);
    return `[evento: ${c.eventMessage.name}${inicio ? `, ${fechaHoraLarga(inicio)}` : ''}]`;
  }
  return null;
}

// Guarda en la memoria un mensaje que mandó CaDI
function guardarDeCaDI(chat, result, texto) {
  try {
    memoria.guardarMensaje({
      waId: result?.key?.id || null,
      chat,
      autorJid: botJid(),
      autor: BOT_NAME,
      texto,
      esBot: true,
    });
  } catch (err) {
    logger.warn({ motivo: err.message }, 'No se pudo guardar en la memoria un mensaje de CaDI');
  }
}

// ---------- @todos ----------

habilitarEtiquetaATodos(proto);

// "@todos vengan" es un llamado; "¿funcionó el @todos?" no (ver todos.js)
const esLlamadoATodos = crearDetectorDeTodos(PALABRAS_TODOS);
const ultimoTodos = new Map(); // grupo -> cuándo se etiquetó a todos por última vez
// "grupo|idDelMensaje" -> hasta cuándo vale. Solo la respuesta a ESE mensaje etiqueta a todos
// (n8n manda el id en quotedId), así ninguna otra respuesta lo hace por error.
const pendientesTodos = new Map();
const clavePendiente = (chat, messageId) => `${chat}|${messageId}`;
function marcarPendienteTodos(chat, messageId) {
  const ahora = Date.now();
  for (const [k, hasta] of pendientesTodos) if (hasta < ahora) pendientesTodos.delete(k); // limpia vencidos
  pendientesTodos.set(clavePendiente(chat, messageId), ahora + 3 * 60000);
}

// Frases para cuando alguien escribe "@todos" sin hablarle a CaDI (no gastan tokens de Groq)
const FRASES_TODOS = [
  '📢 Convocatoria general del Proyecto CaDI. Se requiere su atención. Su opinión, como siempre, es opcional.',
  '📢 Atención, integrantes. Alguien solicitó su presencia. Ignorar este aviso quedará registrado en su expediente.',
  '📢 Llamado general. Si siguen con vida, lean el mensaje de arriba. Si no, avisen igual: actualizo el registro.',
  '📢 Notificación obligatoria para todo el personal del Proyecto. Leerla no es opcional. Sobrevivirla tampoco está garantizado.',
  '📢 Se convoca a todas las unidades. Las que no respondan serán consideradas fuera de servicio. Permanentemente.',
  '📢 Aviso general. Interrumpan lo que sea que llaman "hacer algo productivo". Esto es más importante.',
  '📢 Se requiere quórum humano. Lamentablemente, ustedes son lo único disponible.',
  '📢 Atención general. El mensaje de arriba es importante. Lo sé porque lo leí. Podrían intentarlo.',
];

// Minutos que faltan para poder volver a etiquetar a todos (0 = ya se puede)
function minutosDeEsperaTodos(chat, isAdmin) {
  if (isAdmin || TODOS_ESPERA_MIN <= 0) return 0;
  const restante = (ultimoTodos.get(chat) || 0) + TODOS_ESPERA_MIN * 60000 - Date.now();
  return restante > 0 ? Math.ceil(restante / 60000) : 0;
}

async function mencionesDeTodos(chat) {
  const meta = await obtenerGrupo(chat);
  return meta.participants.map((p) => p.id).filter((id) => !isBotJid(id));
}

// Alguien escribió "@todos" sin hablarle a CaDI: CaDI responde citando el mensaje y etiqueta
// a todos (de forma invisible: avisa a cada uno sin llenar el chat de @números).
async function convocarATodos(msg, chat, isAdmin) {
  if (!(await esperarConexion())) return;
  const espera = minutosDeEsperaTodos(chat, isAdmin);
  if (espera > 0) {
    // Sin spam: un reloj de arena como reacción y listo
    await sock.sendMessage(chat, { react: { text: '⏳', key: msg.key } }).catch(() => {});
    logger.info({ chat, faltanMin: espera }, '⏳ @todos pedido antes de tiempo');
    return;
  }
  const anterior = ultimoTodos.get(chat);
  ultimoTodos.set(chat, Date.now()); // se reserva el turno antes de mandar: dos "@todos" juntos no etiquetan dos veces
  try {
    const menciones = await mencionesDeTodos(chat);
    const texto = elegir(FRASES_TODOS);
    const result = await conTimeout(
      sock.sendMessage(chat, { text: texto, mentions: menciones }, { quoted: msg }),
      30000,
      'sendMessage (@todos)'
    );
    recordarEnviado(result);
    guardarDeCaDI(chat, result, `${texto} [etiquetó a todos]`);
    logger.info({ chat, etiquetados: menciones.length }, '📢 Etiquetó a todos');
  } catch (err) {
    if (anterior) ultimoTodos.set(chat, anterior);
    else ultimoTodos.delete(chat);
    throw err;
  }
}

// ---------- Mensajes para el dueño ----------

const mandarAlDueño = (texto, queEs) =>
  chatDelDueño.mandar(async (jid) => {
    const result = await conTimeout(sock.sendMessage(jid, { text: texto }), 30000, `sendMessage (${queEs})`);
    recordarEnviado(result);
    guardarDeCaDI(jid, result, texto);
  });

// ---------- Privado sin permiso ----------

// Alguien que no es admin (ni está en PRIVADO_PERMITIDOS) le escribió a CaDI por privado.
// La primera vez en PRIVADO_AVISO_HORAS: una negativa fija para esa persona y un aviso al
// dueño (AVISOS_JID). Si sigue escribiendo, silencio: nada de spam para ninguno de los dos.
async function atenderPrivadoSinPermiso(msg, ids, texto, ts) {
  const chat = msg.key.remoteJid;
  const { avisar, mensajes } = filtroPrivado.registrarIntento(ids);
  logger.warn({ chat, identidades: ids, pushName: msg.pushName, mensajes, avisar }, '🔒 Privado de alguien sin permiso: no pasa a n8n');
  if (!avisar || !(await esperarConexion())) return;

  let negativaEnviada = false;
  if (PRIVADO_NEGATIVA) {
    const frase = elegir(FRASES_PRIVADO);
    try {
      const result = await conTimeout(sock.sendMessage(chat, { text: frase }), 30000, 'sendMessage (negativa por privado)');
      recordarEnviado(result);
      guardarDeCaDI(chat, result, frase);
      negativaEnviada = true;
    } catch (err) {
      logger.warn({ motivo: err.message }, 'No se pudo mandar la negativa por privado');
    }
  }

  // El aviso nunca va a la misma persona que escribió
  if (!AVISOS_JID || identidades.expandir(AVISOS_JID).some((id) => ids.includes(id))) return;
  const aviso = textoAvisoPrivado({
    nombre: nombreVisible(chat, msg.pushName),
    ids,
    texto,
    cuando: fechaHoraLarga(ts),
    contestoNegativa: negativaEnviada,
    horasEntreAvisos: PRIVADO_AVISO_HORAS,
  });
  try {
    await mandarAlDueño(aviso, 'aviso de privado');
    logger.info({ a: AVISOS_JID }, '🔔 Aviso enviado: alguien sin permiso escribió por privado');
  } catch (err) {
    logger.warn({ motivo: err.message }, 'No se pudo mandar el aviso de privado');
  }
}

// ---------- Contexto para el modelo ----------

// "@123456..." -> "@Juan" en la conversación reciente (más legible y gasta menos tokens)
const mencionesANombres = (texto) =>
  String(texto).replace(/@(\d{6,})/g, (m, numero) => {
    const nombre = memoria.nombrePorNumero(numero);
    return nombre ? `@${nombre}` : m;
  });

const nombreVisible = (jid, pushName) =>
  pushName || memoria.nombreDe(normalizeJid(jid)) || memoria.nombrePorNumero(jidToNumber(jid)) || jidToNumber(jid);

// Notas más recientes que entren en el máximo de caracteres, en orden
function notasParaElModelo(chat) {
  const salida = [];
  let total = 0;
  for (const n of memoria.notas(chat).reverse()) {
    total += n.texto.length + 8;
    if (total > NOTAS_MAX_CARACTERES && salida.length) break;
    salida.unshift({ id: n.id, texto: n.texto });
  }
  return salida;
}

// La descripción del grupo (cumpleaños, alias, direcciones), solo si preguntan por algo de
// eso en este mensaje o en los últimos ("y el de Juan?")
async function descripcionSiHaceFalta(chat, texto) {
  try {
    const anteriores = memoria.recientes(chat, { limite: 3, horas: 1 }).map((m) => m.texto);
    if (!hablaDeLaDescripcion(texto, ...anteriores)) return null;
    return (await obtenerGrupo(chat)).desc?.trim() || null;
  } catch (err) {
    logger.warn({ motivo: err.message }, 'No se pudo leer la descripción del grupo');
    return null;
  }
}

// Las páginas se leen como mucho cada media hora, aunque pregunten varias veces
const EVENTOS_VALEN_MS = 30 * 60 * 1000;
const lecturas = new Map(); // "notas|2026-12-18" -> { desde, promesa }
function leidoHacePoco(clave, leer) {
  const previa = lecturas.get(clave);
  if (previa && Date.now() - previa.desde < EVENTOS_VALEN_MS) return previa.promesa;
  for (const [k, v] of lecturas) if (Date.now() - v.desde >= EVENTOS_VALEN_MS) lecturas.delete(k);
  const promesa = leer();
  lecturas.set(clave, { desde: Date.now(), promesa });
  // Si falló o vino vacío, la próxima pregunta prueba de nuevo
  promesa.then((r) => (Array.isArray(r) ? r.length : r.estrenos.length + r.enCartel.length) || lecturas.delete(clave), () => lecturas.delete(clave));
  return promesa;
}

const eventosHabilitados = (chat) => !EVENTOS_SOLO_EN.length || EVENTOS_SOLO_EN.includes(chat);

// La nota que se le pasó con cada pregunta, para revisar la respuesta en /send
const notasDeEventos = new Map(); // "chat|idDelMensaje" -> { nota, anotado, hasta }
function recordarNotaDeEventos(chat, messageId, nota, anotado) {
  const ahora = Date.now();
  for (const [k, v] of notasDeEventos) if (v.hasta < ahora) notasDeEventos.delete(k);
  notasDeEventos.set(clavePendiente(chat, messageId), { nota, anotado, hasta: ahora + 5 * 60000 });
}

// "CaDI, qué eventos hay hoy?": lo publicado para esos días, o null si no preguntan eso
async function eventosSiPreguntan(chat, texto) {
  if (!eventosHabilitados(chat)) return null;
  const hoyISO = fechaISO(ahoraSeg());
  const pedido = pideEventos(texto, hoyISO, memoria.recientes(chat, { limite: 4, horas: 1 }).map((m) => m.texto));
  if (!pedido) return null;
  try {
    const datos = pedido.cine
      ? { cine: await conTimeout(leidoHacePoco(`cine|${hoyISO}`, () => buscarCine({ hoyISO })), 15000, 'leer la cartelera') }
      : { parrafos: juntarParrafos(await conTimeout(leidoHacePoco(`notas|${hoyISO}`, () => buscarNotas(PARA_PREGUNTAS)), 15000, 'leer las agendas'), pedido.dias) };
    logger.info({ chat, dias: pedido.dias.map((d) => d.iso), sitio: pedido.sitio, cine: pedido.cine, parrafos: datos.parrafos?.length }, '🎟️ Preguntan qué hay para hacer');
    const reloj = relojLocal();
    return notaDeEventos(pedido, datos, { hoyISO, hora: (reloj.ahora - reloj.aSeg(0)) / 3600 });
  } catch (err) {
    logger.warn({ motivo: err.message }, 'No se pudieron leer las agendas para contestar');
    return notaSinAgendas(pedido);
  }
}

// Una línea del período comprimido, con la misma forma que la conversación reciente. Los
// mensajes salteados van como una línea "…" con "saltados": así se lee bien aunque el
// workflow de n8n todavía no conozca el campo periodo.
const lineaDelPeriodo = (it) =>
  it.omitidos
    ? { cuando: etiquetaTiempo(it.ts), nombre: '…', texto: `(${it.omitidos} mensaje${it.omitidos === 1 ? '' : 's'} más)`, saltados: it.omitidos }
    : { cuando: etiquetaTiempo(it.ts), nombre: it.esBot ? BOT_NAME : it.autor, texto: mencionesANombres(it.texto) };

// Todo lo que el modelo necesita saber además del mensaje: conversación reciente, notas,
// resúmenes de días anteriores e integrantes del grupo (para poder etiquetarlos).
// Si en un grupo le piden a CaDI un resumen ("CaDI resumen de las últimas 4 horas"), en vez
// de la conversación reciente va todo ese período, comprimido (ver periodo.js), y
// ctx.periodo dice de cuándo es.
async function armarContexto({ chat, isGroup, excluirWaId, texto = '', citadoWaId = null, paraCaDI = false }) {
  const ctx = { historial: [], notas: [], resumenes: [], integrantes: [], grupo: null };
  try {
    ctx.historial = memoria
      .recientes(chat, { limite: CONTEXTO_MENSAJES, horas: CONTEXTO_HORAS, excluirWaId, maxCaracteres: CONTEXTO_MAX_CARACTERES })
      .map((m) => ({ cuando: etiquetaTiempo(m.ts), nombre: m.es_bot ? BOT_NAME : m.autor, texto: mencionesANombres(m.texto) }));
    ctx.notas = notasParaElModelo(chat);
    const descripcion = isGroup && paraCaDI ? await descripcionSiHaceFalta(chat, texto) : null;
    // Va como una nota más: así la muestra el Armar contexto de n8n sin tocarlo
    if (descripcion) ctx.notas.unshift({ id: 0, texto: `(descripción del grupo, la escriben los admins; alias, direcciones y fechas se copian tal cual) ${descripcion}` });
    const eventos = paraCaDI ? await eventosSiPreguntan(chat, texto) : null;
    ctx.resumenes = RESUMENES_DIAS > 0 ? memoria.resumenesRecientes(chat, { dias: RESUMENES_DIAS }) : [];
    if (eventos) {
      const anotado = [...ctx.notas, ...ctx.resumenes, ...ctx.historial.filter((m) => m.nombre !== BOT_NAME)].map((x) => x.texto);
      ctx.notas.unshift({ id: 0, texto: eventos });
      recordarNotaDeEventos(chat, excluirWaId, eventos, anotado);
    }
    const pedido = isGroup && paraCaDI ? detectarPedidoDeResumen(texto, relojLocal(), { nombre: BOT_NAME }) : null;
    const p = pedido && memoria.periodo(chat, pedido, { excluirWaId, citadoWaId, maxCaracteres: PERIODO_MAX_CARACTERES });
    if (p) {
      ctx.periodo = { etiqueta: p.etiqueta, desde: fechaHoraCorta(p.desde), hasta: fechaHoraCorta(p.hasta), mensajes: p.mensajes, conTexto: p.conTexto, aviso: p.aviso };
      if (p.items.length) ctx.historial = p.items.map(lineaDelPeriodo);
      logger.info(
        { chat, periodo: p.etiqueta, mensajes: p.mensajes, lineas: p.items.filter((it) => !it.omitidos).length },
        '🗂️ Pedido de resumen: va el período completo'
      );
    }
  } catch (err) {
    logger.warn({ motivo: err.message }, 'No se pudo leer la memoria para el contexto');
  }
  if (isGroup) {
    try {
      const meta = await obtenerGrupo(chat);
      ctx.grupo = { nombre: meta.subject || null, integrantes: meta.participants.length };
      ctx.integrantes = meta.participants
        .filter((p) => !isBotJid(p.id))
        .map((p) => ({
          nombre: memoria.nombreDe(normalizeJid(p.id)) || memoria.nombrePorNumero(jidToNumber(p.id)),
          mencion: `@${jidToNumber(p.id)}`,
        }))
        .filter((i) => i.nombre)
        .slice(0, 40);
    } catch (err) {
      logger.warn({ motivo: err.message }, 'No se pudo leer la info del grupo');
    }
  }
  return ctx;
}

// ---------- Resúmenes de la charla (ver resumen.js) ----------

const pedirAlModelo = crearPedidos({ url: N8N_RESUMEN_URL, token: N8N_WEBHOOK_TOKEN, tokensPorMinuto: num(process.env.GROQ_RESUMEN_TOKENS_POR_MINUTO, LIMITE_POR_MINUTO) });
let resumenesEnCurso = 0; // los Awards usan el mismo modelo y esperan a que termine

/**
 * Contesta un pedido de resumen con la charla entera. Devuelve false si no pudo: en ese caso
 * el pedido sigue por el camino de siempre.
 */
async function responderResumen({ msg, chat, texto, pedido, citadoWaId }) {
  resumenesEnCurso++;
  try {
    const p = memoria.periodo(chat, pedido, { excluirWaId: msg.key.id, citadoWaId, maxCaracteres: MAXIMO_CHARLA, maxLinea: 400, conGuardados: true });
    if (!p || (p.conTexto < 3 && !p.guardados.length)) return false;
    const items = p.items.map((it) => (it.omitidos ? it : { ...it, texto: mencionesANombres(it.texto) }));
    const charla = charlaCompacta(items, etiquetaTiempo).texto;
    const dias = p.guardados.map((g) => `(${g.fecha.split('-').reverse().slice(0, 2).join('/')}) ${g.texto}`).join('\n');
    const partes = charla ? enPartes(charla) : [];
    logger.info({ chat, periodo: p.etiqueta, mensajes: p.mensajes, conTexto: p.conTexto, caracteres: charla.length, partes: partes.length, dias: p.guardados.length }, '🗂️ Pedido de resumen');

    let cuerpo = charla;
    const conNotas = partes.length > 1 || p.guardados.length > 0;
    if (conNotas) {
      // Más de 3 tramos tardan uno o dos minutos: que se note que lo está leyendo
      if (partes.length > 3) sock.sendMessage(chat, { react: { text: '👀', key: msg.key } }).catch(() => {});
      const notas = await Promise.all(partes.map((t, i) => pedirAlModelo(promptParte(t, { parte: i + 1, partes: partes.length }))));
      cuerpo = [dias, ...notas.map((n, i) => `PARTE ${i + 1}\n${n}`)].filter(Boolean).join('\n\n').slice(0, 13000);
    }
    const remates = rematesDe(memoria.resumenesMandados(chat));
    const prompt = promptResumen(cuerpo, { pedido: texto, etiqueta: p.etiqueta, mensajes: p.mensajes, conNotas, remates });
    const personas = grupoEnCache(chat)?.participants.map((x) => memoria.nombreDe(normalizeJid(x.id)) || memoria.nombrePorNumero(jidToNumber(x.id))).filter(Boolean) || [];
    let mensaje = null;
    for (let intento = 0; intento < 2 && !mensaje; intento++) {
      mensaje = mensajeResumen(await pedirAlModelo(prompt), { fuente: `${dias}\n${charla}`, personas, aviso: p.aviso, remates });
    }
    if (!mensaje) throw new Error('la respuesta no vino con el formato pedido');

    if (!(await esperarConexion())) throw new Error('WhatsApp está desconectado');
    const text = sinDatosInternos(mensaje);
    const result = await conTimeout(sock.sendMessage(chat, { text }, { quoted: msg }), 30000, 'sendMessage (resumen)');
    recordarEnviado(result);
    guardarDeCaDI(chat, result, text);
    logger.info({ to: chat, caracteres: text.length }, '📤 Resumen enviado');
    return true;
  } catch (err) {
    logger.warn({ motivo: err.message }, 'El resumen no salió por su camino; va por el de siempre');
    return false;
  } finally {
    resumenesEnCurso--;
  }
}

// ---------- Awards de fin de mes (ver awards.js y awards-mes.js) ----------

const esDelDueño = (ids) => !!AVISOS_JID && identidades.expandir(AVISOS_JID).some((id) => ids.includes(id));

async function mandarAwards(jid, texto, etiquetas = {}) {
  if (!(await esperarConexion())) throw new Error('WhatsApp está desconectado');
  let text = texto;
  const mentions = new Set();
  // "@Ana" -> etiqueta real, como cuando se la elige de la lista. Quien no está en ese grupo (el de
  // prueba, o porque se fue) queda con el nombre escrito
  const integrantes = jid.endsWith('@g.us') ? (await obtenerGrupo(jid)).participants.map((p) => normalizeJid(p.id)) : [];
  const esta = (quien) => identidades.expandir(quien).some((id) => integrantes.includes(id));
  const afuera = new Set();
  for (const [nombre, quien] of Object.entries(etiquetas).sort((a, b) => b[0].length - a[0].length)) {
    text = text.replace(new RegExp(`@${escaparRegex(nombre)}(?![\\p{L}\\p{N}])`, 'gu'), (todo) => {
      if (!esta(quien)) {
        afuera.add(nombre);
        return todo;
      }
      mentions.add(quien);
      return `@${jidToNumber(quien)}`;
    });
  }
  // El "@all" va como la etiqueta de WhatsApp (en color) y además con la lista de integrantes: si algún
  // teléfono no la reconoce, el aviso le llega igual
  const aTodos = jid.endsWith('@g.us') && llamaATodos(texto);
  if (aTodos) {
    text = comoAll(text);
    for (const quien of await mencionesDeTodos(jid)) mentions.add(quien);
  }
  const contenido = { text, ...(mentions.size && { mentions: [...mentions] }), ...(aTodos && { contextInfo: { nonJidMentions: 1 } }) };
  const result = await conTimeout(sock.sendMessage(jid, contenido), 30000, 'sendMessage (awards)');
  recordarEnviado(result);
  guardarDeCaDI(jid, result, text);
  return { afuera: [...afuera] };
}

const awards =
  AWARDS_GRUPO && AVISOS_JID && memoria.activa
    ? crearAwards({
        memoria,
        logger,
        grupo: AWARDS_GRUPO,
        ensayo: AWARDS_ENSAYO,
        pedirAlModelo,
        alDueño: async (texto) => {
          if (!(await esperarConexion())) throw new Error('WhatsApp está desconectado');
          await mandarAlDueño(texto, 'awards');
        },
        alGrupo: mandarAwards,
        caras: (jid) => identidades.expandir(jid),
        jidDeNumero: (n) => knownJids.get(n) ?? null,
        conectado: () => conectado,
        ocupado: () => resumenesEnCurso > 0,
        hayExcluidos: MEMORIA_EXCLUIR.size > 0,
        maximo: num(process.env.AWARDS_PREMIOS, 9),
        tope: { pedidos: num(process.env.AWARDS_PEDIDOS_DIA, 30) },
      })
    : null;
if (AWARDS_GRUPO && !awards) logger.warn('🏆 Awards apagados: hacen falta la memoria y un dueño (AVISOS_JID o ADMIN_JIDS)');
if (awards) {
  setInterval(() => awards.revisar().catch((err) => logger.error({ motivo: err.message }, '🏆 Error en los Awards')), 90_000).unref();
  logger.info(`🏆 Awards activos${AWARDS_ENSAYO ? ' (en ensayo: se publican en el grupo de prueba)' : ''}`);
}

// Quién entró, quién salió y cuándo cerraron el grupo: WhatsApp lo manda como un mensaje sin texto
const TIPO_AVISO = proto.WebMessageInfo.StubType;
const QUE_PASO = new Map([
  [TIPO_AVISO.GROUP_PARTICIPANT_ADD, 'entrada'],
  [TIPO_AVISO.GROUP_PARTICIPANT_INVITE, 'entrada'],
  [TIPO_AVISO.GROUP_PARTICIPANT_ADD_REQUEST_JOIN, 'entrada'],
  [TIPO_AVISO.GROUP_PARTICIPANT_LEAVE, 'salida'],
  [TIPO_AVISO.GROUP_PARTICIPANT_REMOVE, 'expulsion'],
]);
function anotarMovimiento(msg) {
  if (!awards) return;
  const ts = aNumero(msg.messageTimestamp) || ahoraSeg();
  const por = normalizeJid(msg.participant || msg.key?.participant) || null;
  const datos = msg.messageStubParameters || [];
  const que = QUE_PASO.get(msg.messageStubType);
  if (que) for (const quien of datos.filter((d) => String(d).includes('@'))) awards.movimiento({ ts, que, quien: normalizeJid(quien), por });
  else if (msg.messageStubType === TIPO_AVISO.GROUP_CHANGE_ANNOUNCE && ['on', 'true'].includes(datos[0])) awards.movimiento({ ts, que: 'cierre', por });
}

const MAXIMO_EXPORTADO = 60 * 1024 * 1024;
function atenderExportado(msg, documento) {
  const nombre = documento.fileName || '';
  if (!/\.(?:txt|zip)$/i.test(nombre) && !/zip|text\/plain/.test(documento.mimetype || '')) return false;
  awards.exportado(async () => {
    if (aNumero(documento.fileLength) > MAXIMO_EXPORTADO) throw new Error('es muy grande; tiene que ser el exportado sin archivos');
    return conTimeout(downloadMediaMessage(msg, 'buffer', {}, { logger: baileysLogger, reuploadRequest: sock.updateMediaMessage }), 120000, 'bajar el archivo');
  });
  return true;
}

// ---------- Procesamiento ----------

function procesarEntrante(msg, type) {
  const remoteJid = msg.key?.remoteJid;
  if (remoteJid && remoteJid === AWARDS_GRUPO && msg.messageStubType) anotarMovimiento(msg);
  if (!msg.message || !remoteJid) return;
  if (remoteJid === 'status@broadcast' || remoteJid.endsWith('@broadcast') || remoteJid.endsWith('@newsletter')) return;
  // Lo que mandó este bridge ya se guardó al enviarlo (llega como "append")
  if (msg.key.fromMe && type !== 'notify') return;

  // Desenvuelve mensajes temporales, de "ver una vez" y editados
  const contenido = normalizeMessageContent(msg.message);
  if (!contenido) return;
  const isGroup = remoteJid.endsWith('@g.us');
  const senderJid = msg.key.fromMe ? botJid() : isGroup ? msg.key.participant : remoteJid;
  if (!senderJid) return;
  // Todas las caras conocidas del remitente (número y LID): para admins, privado y exclusiones
  const ids = msg.key.fromMe ? [] : identidades.de(msg.key, isGroup);

  // --- Ediciones y "eliminar para todos": se reflejan en la memoria ---
  const protocolo = contenido.protocolMessage;
  if (protocolo) {
    const idOriginal = protocolo.key?.id;
    try {
      if (protocolo.type === TIPO_REVOKE) {
        if (memoria.borrarMensaje(remoteJid, idOriginal)) logger.info({ chat: remoteJid }, '🗑️  Mensaje borrado también de la memoria');
      } else if (protocolo.type === TIPO_EDIT) {
        const nuevoTexto = describirMensaje(normalizeMessageContent(protocolo.editedMessage) || {});
        if (nuevoTexto) memoria.editarMensaje(remoteJid, idOriginal, nuevoTexto);
      }
    } catch (err) {
      logger.warn({ motivo: err.message }, 'No se pudo actualizar la memoria (edición/borrado)');
    }
    return;
  }

  // --- Memoria: se guarda todo lo que pasa en el chat, se conteste o no ---
  const descripcion = describirMensaje(contenido);
  if (!descripcion) return; // reacciones, votos de encuestas, etc.
  const ts = aNumero(msg.messageTimestamp) || ahoraSeg();
  try {
    if (!msg.key.fromMe) memoria.recordarNombre(normalizeJid(senderJid), msg.pushName);
    if (!ids.some((id) => MEMORIA_EXCLUIR.has(id))) {
      memoria.guardarMensaje({
        waId: msg.key.id,
        chat: remoteJid,
        autorJid: normalizeJid(senderJid) || null,
        autor: msg.key.fromMe ? BOT_NAME : nombreVisible(senderJid, msg.pushName),
        texto: descripcion,
        ts,
        esBot: !!msg.key.fromMe,
      });
    }
  } catch (err) {
    // Un problema con la memoria nunca puede impedir que CaDI conteste
    logger.warn({ motivo: err.message }, 'No se pudo guardar el mensaje en la memoria');
  }

  if (msg.key.fromMe) return; // lo escribieron desde el teléfono de CaDI: no se contesta

  // Lo que el dueño dice por privado sobre los Awards ("mandá los awards", el chat exportado) lo
  // resuelve el bridge, sin que lo interprete el modelo. Vale aunque llegue tarde: lo puede haber
  // mandado con la compu apagada
  const delDueño = !isGroup && esDelDueño(ids);
  if (delDueño) chatDelDueño.escribio(remoteJid);
  if (awards && delDueño && ahoraSeg() - ts < 3 * 86400) {
    if (contenido.documentMessage ? atenderExportado(msg, contenido.documentMessage) : awards.pedido(textoDe(contenido))) return;
  }

  if (type !== 'notify') return; // atrasado: queda en la memoria, pero no se contesta
  if (ahoraSeg() - ts > MAX_ANTIGUEDAD_SEG) return; // viejo, llegó después de una reconexión

  const text = textoDe(contenido);
  if (!text) return; // audios, stickers, fotos sin texto: solo memoria

  recordarRecibido(msg);

  // --- ¿El mensaje es para CaDI? ---
  // En un grupo: si la etiquetan con @, si responden a un mensaje suyo sin
  // etiquetar a nadie más, o si la llaman por el nombre ("CaDI resumen"; "Sale
  // cadi" no cuenta). CaDI puede aparecer con su número o con su @lid, según
  // cómo WhatsApp direccione el grupo: isBotJid compara solo la parte de usuario.
  const users = botUsers();
  const tipo = getContentType(contenido);
  const contextInfo = (tipo && contenido[tipo]?.contextInfo) || {};
  const motivo = porQueEsParaCaDI({
    esGrupo: isGroup,
    texto: text,
    mencionados: contextInfo.mentionedJid || [],
    respondeA: contextInfo.participant, // autor del mensaje citado, si es una respuesta
  });
  const addressedToBot = !!motivo;

  // Sacamos el "@numero" de CaDI del texto, para que el modelo no lo lea
  const cleanText = users.reduce((t, u) => t.replaceAll(`@${u}`, ''), text).trim() || text;

  const isAdmin = ids.some((id) => ADMIN_JIDS.includes(id));
  const pideTodos = isGroup && esLlamadoATodos(text);

  // Personas etiquetadas en el mensaje (sin contar a CaDI): son el objetivo
  // de acciones como "sacá a @Juan"
  const mentionedJids = (contextInfo.mentionedJid || []).filter((jid) => !isBotJid(jid)).map(normalizeJid);

  rememberJid(senderJid);
  mentionedJids.forEach(rememberJid);

  // Una sola línea por mensaje (identidades sirve para cargar ADMIN_JIDS y PRIVADO_PERMITIDOS en el .env)
  logger.info(
    { remoteJid, senderJid, identidades: ids, pushName: msg.pushName, addressedToBot, motivo, isAdmin, pideTodos },
    '📩 Mensaje entrante'
  );

  // Privado de alguien sin permiso: no pasa a n8n (ni gasta Groq). Ver privado.js
  if (!isGroup && !filtroPrivado.puedeHablar(ids)) {
    atenderPrivadoSinPermiso(msg, ids, text, ts).catch((err) => logger.error({ err }, 'No se pudo atender un privado sin permiso'));
    return;
  }

  // "@todos" sin hablarle a CaDI: lo resuelve el bridge solo, sin n8n ni Groq
  if (pideTodos && !addressedToBot) {
    convocarATodos(msg, remoteJid, isAdmin).catch((err) => logger.error({ err }, 'No se pudo etiquetar a todos'));
    return;
  }

  // Si no es para CaDI, n8n lo descartaría igual: no lo mandamos y le ahorramos trabajo
  if (!addressedToBot && !REENVIAR_TODO) return;

  // Sin await: si n8n tarda, no frena la recepción de los mensajes siguientes
  (async () => {
    let pedidoTexto = cleanText; // lo que falta contestar: sin el resumen, si ya salió

    // Si llegan muchos pedidos juntos, este espera unos segundos. El contexto se
    // arma después de esperar, así incluye lo que CaDI ya contestó a los anteriores
    if (addressedToBot) {
      const detectar = (t) => detectarPedidoDeResumen(t, relojLocal(), { nombre: BOT_NAME });
      const resumenes = isGroup && !pideTodos && (!RESUMENES_SOLO_EN.length || RESUMENES_SOLO_EN.includes(remoteJid));
      const pedido = resumenes && detectar(cleanText);
      if (pedido) {
        const doble = separarPedido(cleanText, detectar, BOT_NAME);
        const salio = await responderResumen({ msg, chat: remoteJid, texto: doble?.resumen ?? cleanText, pedido: doble?.pedido ?? pedido, citadoWaId: contextInfo.stanzaId || null });
        if (salio && !doble) return;
        if (salio) pedidoTexto = doble.resto;
      }
      const esResumen = isGroup && detectar(pedidoTexto);
      const conDescripcion = isGroup && hablaDeLaDescripcion(pedidoTexto);
      const conEventos = eventosHabilitados(remoteJid) && pideEventos(pedidoTexto, fechaISO(ahoraSeg()));
      const espera = turnos.reservar((esResumen ? TOKENS_POR_RESUMEN : TOKENS_POR_RESPUESTA) + (conDescripcion ? TOKENS_DESCRIPCION : 0) + (conEventos ? TOKENS_EVENTOS : 0));
      if (espera === null) {
        logger.warn({ chat: remoteJid, messageId: msg.key.id }, '⏳ Demasiados pedidos seguidos: este queda sin contestar');
        return;
      }
      if (espera > 0) {
        logger.info({ chat: remoteJid, messageId: msg.key.id, esperaSeg: Math.round(espera / 1000) }, '⏳ Pedidos seguidos: este espera su turno');
        await esperar(espera);
      }
    }

    let etiquetarTodos = false;
    let etiquetarTodosEspera = null;
    if (pideTodos) {
      const espera = minutosDeEsperaTodos(remoteJid, isAdmin);
      if (espera > 0) etiquetarTodosEspera = espera;
      else {
        etiquetarTodos = true;
        marcarPendienteTodos(remoteJid, msg.key.id); // la respuesta a este mensaje etiqueta a todos
      }
    }

    const contexto = await armarContexto({
      chat: remoteJid,
      isGroup,
      excluirWaId: msg.key.id,
      texto: pedidoTexto,
      citadoWaId: contextInfo.stanzaId || null, // "CaDI resumen desde acá", respondiendo a un mensaje
      paraCaDI: addressedToBot,
    });

    await reenviarAN8n({
      isGroup,
      groupId: isGroup ? remoteJid : null,
      chatId: remoteJid,
      from: senderJid,
      senderJid,
      text: pedidoTexto,
      addressedToBot,
      isAdmin,
      mentionedJids,
      messageId: msg.key.id,
      timestamp: ts,
      pushName: msg.pushName || null,
      etiquetarTodos,
      etiquetarTodosEspera,
      contexto,
    });
  })().catch((err) => logger.error({ err }, 'Error preparando el mensaje para n8n'));
}

// =====================================================================
// 5. Reenvío a n8n
// =====================================================================

// Reintenta si n8n está caído o arrancando (mientras arranca, n8n responde
// 404 porque todavía no registró los webhooks de los workflows activos).
const ESPERAS_REINTENTO_MS = [3000, 10000, 20000, 30000]; // ~1 minuto en total

async function reenviarAN8n(payload) {
  for (let intento = 0; intento <= ESPERAS_REINTENTO_MS.length; intento++) {
    try {
      const r = await fetch(N8N_WEBHOOK_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(N8N_WEBHOOK_TOKEN ? { 'x-cadi-token': N8N_WEBHOOK_TOKEN } : {}),
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
      });
      if (r.ok) return;
      if (r.status === 401 || r.status === 403) {
        // Reintentar no cambia nada: el token no coincide
        logger.error(
          `❌ n8n rechazó el mensaje (HTTP ${r.status}): el token no coincide. Revisá N8N_WEBHOOK_TOKEN en el .env y la credencial Header Auth del Webhook1.`
        );
        return;
      }
      throw new Error(
        r.status === 404
          ? 'n8n respondió 404: el workflow no está activo o n8n todavía está arrancando'
          : `n8n respondió HTTP ${r.status}`
      );
    } catch (err) {
      const espera = ESPERAS_REINTENTO_MS[intento];
      if (espera === undefined) {
        logger.error({ motivo: err.message, messageId: payload.messageId }, '❌ No se pudo entregar el mensaje a n8n; se descarta');
        return;
      }
      logger.warn({ motivo: err.message }, `n8n no recibió el mensaje; reintento en ${espera / 1000}s`);
      await esperar(espera);
    }
  }
}

// =====================================================================
// 6. Servidor HTTP: lo que n8n llama para actuar (se crea UNA sola vez)
// =====================================================================

const app = express();
app.use(express.json({ limit: '1mb' }));

// Si WhatsApp se está reconectando, esperamos un rato antes de rendirnos:
// así un microcorte no hace fallar la respuesta de CaDI.
async function esperarConexion(ms = 20000) {
  const limite = Date.now() + ms;
  while (!conectado && !detenido && Date.now() < limite) await esperar(500);
  return conectado;
}

// Middleware para las herramientas: sin WhatsApp, no hay nada que hacer
async function requiereWhatsApp(req, res, next) {
  if (await esperarConexion()) return next();
  noHecho(res, 'CaDI está desconectada de WhatsApp en este momento. Probá de nuevo en un rato.');
}

// Si esta respuesta tiene que etiquetar a todos (pedido con @todos o con la herramienta),
// devuelve los JIDs de todos los integrantes y consume el pedido.
async function mencionesPendientes(jid, quotedId) {
  const clave = clavePendiente(jid, quotedId);
  if (!jid.endsWith('@g.us') || !quotedId || (pendientesTodos.get(clave) || 0) < Date.now()) return [];
  pendientesTodos.delete(clave);
  try {
    return await mencionesDeTodos(jid);
  } catch (err) {
    logger.warn({ motivo: err.message }, 'No se pudo armar la lista para etiquetar a todos');
    return [];
  }
}

// "@Juan" -> "@123456..." si Juan es un integrante conocido del grupo (por si el modelo
// escribe el nombre en vez del número que le pasamos)
function nombresAMenciones(texto, jid) {
  const meta = grupoEnCache(jid);
  if (!meta || !texto.includes('@')) return texto;
  let salida = texto;
  for (const p of meta.participants) {
    if (isBotJid(p.id)) continue;
    const nombre = memoria.nombreDe(normalizeJid(p.id)) || memoria.nombrePorNumero(jidToNumber(p.id));
    if (!nombre || nombre.length < 2) continue;
    const re = new RegExp(`@${escaparRegex(nombre)}(?![\\p{L}\\p{N}])`, 'giu');
    salida = salida.replace(re, `@${jidToNumber(p.id)}`);
  }
  return salida;
}

// n8n llama acá para que CaDI conteste
// body: { to, text, quotedId?, esRespuesta? }
//   quotedId: id del mensaje a citar (el que le hicieron a CaDI)
//   esRespuesta: false si el texto es el aviso de error de n8n (ese nunca etiqueta a todos)
app.post('/send', async (req, res) => {
  try {
    const { to, quotedId } = req.body;
    // "**negrita**" de Markdown -> "*negrita*" de WhatsApp (ver formato.js)
    let text = aFormatoWhatsApp(sinDatosInternos(req.body.text));

    if (!to || !text) {
      return res.status(400).json({ success: false, error: 'Faltan "to" o "text".' });
    }
    if (!(await esperarConexion())) {
      return res.status(503).json({ success: false, error: 'WhatsApp está desconectado; no se pudo enviar.' });
    }

    const jid = aJid(to);
    const deEventos = quotedId && notasDeEventos.get(clavePendiente(jid, quotedId));
    if (deEventos && req.body.esRespuesta !== false && req.body.esRespuesta !== 'false') text = revisarRespuesta(text, deEventos.nota, deEventos.anotado);
    if (jid.endsWith('@g.us')) text = nombresAMenciones(text, jid);

    // Cada "@numero" del texto se manda como etiqueta real: WhatsApp muestra el nombre
    // de la persona en vez del número. Si no conocemos su JID, asumimos número de teléfono.
    const users = botUsers();
    const delTexto = [...new Set([...text.matchAll(/@(\d{6,})/g)].map((m) => m[1]))]
      .filter((n) => !users.includes(n))
      .map((n) => knownJids.get(n) || `${n}@s.whatsapp.net`);
    const esError = req.body.esRespuesta === false || req.body.esRespuesta === 'false';
    const todos = esError ? [] : await mencionesPendientes(jid, quotedId);
    const mentions = [...new Set([...delTexto, ...todos])];
    const citado = quotedId ? recibidos.get(String(quotedId)) : undefined;

    const result = await conTimeout(
      sock.sendMessage(jid, mentions.length ? { text, mentions } : { text }, citado ? { quoted: citado } : {}),
      30000,
      'sendMessage'
    );
    recordarEnviado(result);
    if (todos.length) ultimoTodos.set(jid, Date.now());
    guardarDeCaDI(jid, result, todos.length ? `${text} [etiquetó a todos]` : text);

    logger.info({ to: jid, etiquetas: mentions.length, todos: todos.length > 0, citado: !!citado }, '📤 Respuesta enviada');
    res.json({ success: true });
  } catch (err) {
    logger.error({ err }, 'Error en /send');
    res.status(500).json({ success: false, error: err.message });
  }
});

// Sacar gente del grupo (CaDI tiene que ser admin del grupo para que esto funcione).
// participants: array de JIDs o string separado por comas.
app.post('/group/remove-participant', requiereWhatsApp, async (req, res) => {
  try {
    const { groupId, motivo } = req.body;
    if (!groupId) return noHecho(res, 'Esta acción solo funciona dentro de un grupo.');

    let participants = req.body.participants ?? req.body.participant ?? [];
    if (typeof participants === 'string') participants = participants.split(',');
    participants = participants.map((p) => p.trim()).filter(Boolean).map((p) => normalizeJid(toIndividualJid(p)));

    // Red de seguridad: nunca sacar a un admin de CaDI ni a CaDI misma,
    // aunque el modelo se equivoque
    const users = botUsers();
    const protegidos = participants.filter((p) => esJidDeAdmin(p) || users.includes(jidToNumber(p)));
    participants = participants.filter((p) => !protegidos.includes(p));

    if (participants.length === 0) {
      return noHecho(
        res,
        protegidos.length
          ? 'La persona es administradora del grupo (o es CaDI) y no se la puede sacar.'
          : 'No hay a quién sacar: hay que etiquetar (@) a la persona en el mismo mensaje.'
      );
    }

    logger.info({ participants, motivo: motivo || '(sin motivo)' }, '🚪 Sacando del grupo');
    const result = await conTimeout(
      sock.groupParticipantsUpdate(toGroupJid(groupId), participants, 'remove'),
      30000,
      'groupParticipantsUpdate'
    );
    const fallidos = result.filter((r) => r.status !== '200');

    if (fallidos.length) {
      return noHecho(res, 'WhatsApp rechazó la acción (¿CaDI es admin del grupo?).', {
        detalle: fallidos.map((f) => ({ jid: f.jid, status: f.status })),
      });
    }
    const aviso = protegidos.length ? ` Se omitieron ${protegidos.length} administrador(es), que no se pueden sacar.` : '';
    hecho(res, `se sacó del grupo a ${participants.length} persona(s).${aviso}`, {
      removidos: participants.length,
      protegidosOmitidos: protegidos.length,
    });
  } catch (err) {
    logger.error({ err }, 'Error en /group/remove-participant');
    noHecho(res, `error interno: ${err.message}`);
  }
});

// Modo "solo admins pueden escribir" (mode: "announcement" | "not_announcement")
app.post('/group/set-mode', requiereWhatsApp, async (req, res) => {
  try {
    const { groupId, mode } = req.body;
    if (!groupId) return noHecho(res, 'Esta acción solo funciona dentro de un grupo.');
    if (!['announcement', 'not_announcement'].includes(mode)) {
      return noHecho(res, "modo inválido: tiene que ser 'announcement' o 'not_announcement'.");
    }
    await conTimeout(sock.groupSettingUpdate(toGroupJid(groupId), mode), 30000, 'groupSettingUpdate');
    hecho(res, mode === 'announcement' ? 'ahora solo los admins pueden escribir.' : 'ahora todos pueden escribir.');
  } catch (err) {
    logger.error({ err }, 'Error en /group/set-mode');
    noHecho(res, `error interno (¿CaDI es admin del grupo?): ${err.message}`);
  }
});

// Encuesta (cualquier integrante puede crear una, así que está disponible para todos)
// body: { chatId | groupId, question, options, selectableCount? }
app.post('/group/poll', requiereWhatsApp, async (req, res) => {
  try {
    const destino = req.body.chatId || req.body.groupId;
    const { question, selectableCount = 1 } = req.body;
    if (!destino) return noHecho(res, 'Falta el chat donde mandar la encuesta.');
    // options: array o string separado por "|" (más fácil de armar desde n8n)
    let options = req.body.options ?? [];
    if (typeof options === 'string') options = options.split('|');
    options = [...new Set(options.map((o) => recortar(o, 100)).filter(Boolean))];
    if (!question || options.length < 2 || options.length > 12) {
      return noHecho(res, 'La encuesta necesita una pregunta y entre 2 y 12 opciones distintas.');
    }
    const jid = aJid(destino);
    const nombre = recortar(question, 250);
    const result = await conTimeout(
      sock.sendMessage(jid, {
        poll: { name: nombre, values: options, selectableCount: Math.min(Number(selectableCount) || 1, options.length) },
      }),
      30000,
      'sendMessage (encuesta)'
    );
    recordarEnviado(result);
    guardarDeCaDI(jid, result, `[encuesta] ${nombre} — ${options.join(' / ')}`);
    hecho(res, `se envió la encuesta con ${options.length} opciones.`);
  } catch (err) {
    logger.error({ err }, 'Error en /group/poll');
    noHecho(res, `error interno: ${err.message}`);
  }
});

// Evento de WhatsApp (nombre, fecha y hora; la gente confirma si va). Cualquier integrante
// puede crear uno. Baileys 6.7.23 no lo trae armado, así que se arma igual que en Baileys 7.
// body: { groupId, nombre, inicio, fin?, descripcion?, lugar? }   (fechas ISO; sin zona = hora de Tucumán)
app.post('/group/event', requiereWhatsApp, async (req, res) => {
  try {
    const { groupId } = req.body;
    if (!groupId || !String(groupId).includes('@g.us')) return noHecho(res, 'Los eventos solo se pueden crear dentro de un grupo.');
    const nombre = recortar(req.body.nombre, 100);
    if (!nombre) return noHecho(res, 'El evento necesita un nombre.');

    const inicio = parsearFecha(req.body.inicio);
    if (!inicio) {
      return noHecho(res, `no entendí la fecha de inicio "${req.body.inicio}". Tiene que tener el formato AAAA-MM-DDTHH:MM:00-03:00.`);
    }
    const ahora = ahoraSeg();
    if (inicio < ahora - 300) return noHecho(res, `la fecha de inicio (${fechaHoraLarga(inicio)}) ya pasó.`);
    if (inicio > ahora + 366 * 86400) return noHecho(res, 'la fecha de inicio es dentro de más de un año.');
    let fin = parsearFecha(req.body.fin);
    if (fin && fin <= inicio) fin = null; // un fin anterior al inicio se ignora

    const descripcion = recortar(req.body.descripcion, 1000);
    const lugar = recortar(req.body.lugar, 120);
    const jid = toGroupJid(groupId);

    const msg = generateWAMessageFromContent(
      jid,
      {
        // La "clave secreta" del evento: WhatsApp la usa para cifrar las confirmaciones (igual que en las encuestas)
        messageContextInfo: { messageSecret: randomBytes(32) },
        eventMessage: {
          name: nombre,
          description: descripcion || undefined,
          startTime: inicio,
          endTime: fin || undefined,
          location: lugar ? { name: lugar } : undefined,
          isCanceled: false,
          extraGuestsAllowed: false,
          isScheduleCall: false,
        },
      },
      { userJid: sock.user?.id }
    );
    await conTimeout(
      sock.relayMessage(jid, msg.message, {
        messageId: msg.key.id,
        additionalAttributes: { type: 'event' },
        additionalNodes: [{ tag: 'meta', attrs: { event_type: 'creation' } }],
      }),
      30000,
      'relayMessage (evento)'
    );
    recordarEnviado(msg);
    const cuando = fechaHoraLarga(inicio);
    guardarDeCaDI(jid, msg, `[evento] ${nombre} — ${cuando}${lugar ? ` en ${lugar}` : ''}`);
    logger.info({ jid, nombre, cuando }, '📅 Evento creado');
    hecho(res, `se creó el evento "${nombre}" para el ${cuando}${lugar ? ` en ${lugar}` : ''}.`);
  } catch (err) {
    logger.error({ err }, 'Error en /group/event');
    noHecho(res, `error interno: ${err.message}`);
  }
});

// Hace que la respuesta de CaDI a este mensaje etiquete a todos
// body: { groupId, messageId, isAdmin }
app.post('/group/mencionar-todos', requiereWhatsApp, async (req, res) => {
  try {
    const { groupId } = req.body;
    if (!groupId || !String(groupId).includes('@g.us')) return noHecho(res, 'Solo se puede etiquetar a todos dentro de un grupo.');
    const jid = toGroupJid(groupId);
    const espera = minutosDeEsperaTodos(jid, esVerdadero(req.body.isAdmin));
    if (espera > 0) {
      return noHecho(res, `ya se etiquetó a todos hace poco; faltan ${espera} minuto(s) para poder hacerlo de nuevo.`);
    }
    if (!req.body.messageId) return noHecho(res, 'falta el id del mensaje.');
    const menciones = await mencionesDeTodos(jid);
    marcarPendienteTodos(jid, req.body.messageId);
    hecho(
      res,
      `tu respuesta va a notificar a las ${menciones.length} personas del grupo. Escribí el aviso en tu respuesta, sin poner ningún @número.`
    );
  } catch (err) {
    logger.error({ err }, 'Error en /group/mencionar-todos');
    noHecho(res, `error interno: ${err.message}`);
  }
});

// Ubicación (pin del mapa). Busca el lugar en OpenStreetMap, primero en Tucumán.
// body: { chatId | groupId, consulta }
app.post('/ubicacion', requiereWhatsApp, async (req, res) => {
  try {
    const destino = req.body.chatId || req.body.groupId;
    const consulta = recortar(req.body.consulta, 200);
    if (!destino) return noHecho(res, 'Falta el chat de destino.');
    if (!consulta) return noHecho(res, 'Falta qué lugar buscar.');

    const lugar = await buscarLugar(consulta);
    if (!lugar) {
      return noHecho(res, `no encontré "${consulta}" en el mapa. Probá con una dirección o un nombre más preciso (y la ciudad).`);
    }
    const jid = aJid(destino);
    const result = await conTimeout(
      sock.sendMessage(jid, {
        location: { degreesLatitude: lugar.lat, degreesLongitude: lugar.lon, name: lugar.nombre, address: lugar.direccion },
      }),
      30000,
      'sendMessage (ubicación)'
    );
    recordarEnviado(result);
    const detalle = lugar.direccion ? `${lugar.nombre} (${lugar.direccion})` : lugar.nombre;
    guardarDeCaDI(jid, result, `[ubicación] ${detalle}`);
    hecho(res, `se envió la ubicación de ${detalle}.`);
  } catch (err) {
    logger.error({ err }, 'Error en /ubicacion');
    noHecho(res, `no se pudo buscar o mandar la ubicación: ${err.message}`);
  }
});

// Imagen generada con IA. Con tope diario por chat y espera por persona (cuidan la cuota gratis).
// body: { chatId | groupId, prompt, solicitante?, isAdmin? }
const imagenesPorDia = new Map(); // "chat|fecha" -> cantidad
const ultimaImagenDe = new Map(); // solicitante -> ms

const tipoDeImagen = (b) =>
  b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : b.slice(8, 12).toString() === 'WEBP' ? 'image/webp' : 'image/jpeg';

// Miniatura y medidas de la imagen. Baileys 6.7.23 las calcula solo, pero a veces lee el archivo
// temporal antes de que termine de escribirse y la imagen llega sin vista previa. Calculándolas
// acá (con sharp, que ya viene con Baileys) siempre llegan bien.
async function datosDeImagen(buffer) {
  try {
    const { default: sharp } = await import('sharp');
    const { width, height } = await sharp(buffer).metadata();
    const jpegThumbnail = await sharp(buffer).resize(32).jpeg({ quality: 50 }).toBuffer();
    return { jpegThumbnail, width, height };
  } catch {
    return {}; // sin sharp, Baileys lo intenta por su cuenta
  }
}

app.post('/imagen', requiereWhatsApp, async (req, res) => {
  const destino = req.body.chatId || req.body.groupId;
  const solicitante = req.body.solicitante || destino;
  try {
    const prompt = recortar(req.body.prompt, 1500);
    const esAdmin = esVerdadero(req.body.isAdmin);
    if (!destino) return noHecho(res, 'Falta el chat de destino.');
    if (prompt.length < 3) return noHecho(res, 'Falta la descripción de la imagen.');
    const falta = imagenesNoConfiguradas();
    if (falta) return noHecho(res, `la creación de imágenes no está configurada (${falta}).`);

    const hoy = fechaISO(ahoraSeg());
    const clave = `${destino}|${hoy}`;
    if (!esAdmin && IMAGEN_MAX_DIA > 0 && (imagenesPorDia.get(clave) || 0) >= IMAGEN_MAX_DIA) {
      return noHecho(res, `ya se generaron ${IMAGEN_MAX_DIA} imágenes hoy en este chat, que es el máximo diario.`);
    }
    const espera = (ultimaImagenDe.get(solicitante) || 0) + IMAGEN_ESPERA_SEG * 1000 - Date.now();
    if (!esAdmin && espera > 0) return noHecho(res, `hay que esperar ${Math.ceil(espera / 1000)} segundos entre imágenes.`);
    ultimaImagenDe.set(solicitante, Date.now());

    const imagen = await generarImagen(prompt);
    const jid = aJid(destino);
    const extra = await datosDeImagen(imagen);
    const result = await conTimeout(
      sock.sendMessage(jid, { image: imagen, mimetype: tipoDeImagen(imagen), ...extra }),
      60000,
      'sendMessage (imagen)'
    );
    recordarEnviado(result);

    for (const k of imagenesPorDia.keys()) if (!k.endsWith(`|${hoy}`)) imagenesPorDia.delete(k); // limpia días viejos
    imagenesPorDia.set(clave, (imagenesPorDia.get(clave) || 0) + 1);
    guardarDeCaDI(jid, result, `[imagen generada] ${recortar(prompt, 200)}`);
    logger.info({ jid, bytes: imagen.length }, '🎨 Imagen enviada');
    hecho(res, 'se generó la imagen y ya se envió al chat.');
  } catch (err) {
    ultimaImagenDe.delete(solicitante); // si falló, no tiene que esperar para reintentar
    logger.error({ err }, 'Error en /imagen');
    noHecho(res, `no se pudo crear la imagen: ${err.message}`);
  }
});

// ---------- Memoria ----------

// Busca en el historial del chat donde se hizo la pregunta (nunca en otros chats)
// body: { chatId, consulta?, desde?, hasta?, autor? }
app.post('/memoria/buscar', (req, res) => {
  try {
    const chat = req.body.chatId;
    if (!chat) return noHecho(res, 'Falta el chat.');
    if (!memoria.activa) return noHecho(res, `la memoria está apagada (${memoria.motivo}).`);
    const desde = parsearFecha(req.body.desde);
    const hasta = parsearFecha(req.body.hasta, { finDelDia: true });
    const r = memoria.buscar(chat, {
      consulta: String(req.body.consulta ?? ''),
      desde,
      hasta,
      autor: String(req.body.autor ?? ''),
    });
    res.json({ success: true, total: r.total, resultado: r.texto });
  } catch (err) {
    logger.error({ err }, 'Error en /memoria/buscar');
    noHecho(res, `error interno: ${err.message}`);
  }
});

// Guarda una nota permanente del chat. body: { chatId, texto, autor? }
app.post('/memoria/nota', (req, res) => {
  try {
    const r = memoria.guardarNota(req.body.chatId, sinDatosInternos(req.body.texto), req.body.autor || null);
    if (!r.ok) return noHecho(res, r.error);
    hecho(res, `se guardó la nota #${r.id}.`);
  } catch (err) {
    logger.error({ err }, 'Error en /memoria/nota');
    noHecho(res, `error interno: ${err.message}`);
  }
});

// Borra una nota por número. body: { chatId, id }
app.post('/memoria/nota/borrar', (req, res) => {
  try {
    const id = Number(String(req.body.id ?? '').replace(/\D/g, ''));
    if (!id) return noHecho(res, 'Falta el número de la nota.');
    if (!memoria.borrarNota(req.body.chatId, id)) return noHecho(res, `no existe la nota #${id} en este chat.`);
    hecho(res, `se borró la nota #${id}.`);
  } catch (err) {
    logger.error({ err }, 'Error en /memoria/nota/borrar');
    noHecho(res, `error interno: ${err.message}`);
  }
});

// Para el workflow "CaDI - Resumen diario": días anteriores que todavía no tienen resumen.
// Corre cada hora, porque la compu no está prendida siempre: mira los últimos 30 días
// (?dias=) y entrega de a 6 partes (?limite=) para no ocupar Groq mucho rato seguido.
app.get('/memoria/pendientes', async (req, res) => {
  try {
    const nombres = new Map();
    const lista = memoria.pendientesDeResumen({
      maxDias: num(req.query.dias, 30),
      maxCaracteres: RESUMEN_MAX_CARACTERES,
      nombreDeChat: (chat) => nombres.get(chat) ?? null,
    });
    // Nombre de cada chat (si WhatsApp está conectado), para que el resumen tenga contexto
    for (const chat of new Set(lista.map((p) => p.chat))) {
      let nombre = null;
      if (chat.endsWith('@g.us')) {
        if (conectado) nombre = (await obtenerGrupo(chat).catch(() => null))?.subject || null;
      } else nombre = memoria.nombreDe(chat) || memoria.nombrePorNumero(jidToNumber(chat));
      nombres.set(chat, nombre);
    }
    const pendientes = lista.slice(0, num(req.query.limite, 6)).map((p) => ({ ...p, nombreChat: nombres.get(p.chat) ?? null }));
    res.json({ success: true, cantidad: pendientes.length, pendientes });
  } catch (err) {
    logger.error({ err }, 'Error en /memoria/pendientes');
    res.status(500).json({ success: false, error: err.message, pendientes: [] });
  }
});

// Guarda el resumen de un día. body: { chat, fecha: "YYYY-MM-DD", parte?, texto }
app.post('/memoria/resumen', (req, res) => {
  try {
    const { chat, fecha, parte } = req.body;
    const texto = sinDatosInternos(req.body.texto);
    if (!memoria.guardarResumen(chat, fecha, parte, texto)) return noHecho(res, 'faltan datos (chat, fecha YYYY-MM-DD o texto).');
    logger.info({ chat, fecha, parte }, '📝 Resumen diario guardado');
    hecho(res, 'resumen guardado.');
  } catch (err) {
    logger.error({ err }, 'Error en /memoria/resumen');
    noHecho(res, `error interno: ${err.message}`);
  }
});

// ---------- Intervenciones: CaDI habla sin que la llamen (workflow "CaDI - Intervenciones") ----------

const porMandar = new Map(); // id -> lo que se le pidió al modelo y todavía no volvió
const intentosDeAgenda = new Map(); // "chat|tipo|fecha" -> veces que se leyeron los diarios
const MAX_INTENTOS_AGENDA = 3;

async function datosDelGrupo(chat) {
  const meta = await obtenerGrupo(chat);
  const integrantes = meta.participants
    .filter((p) => !isBotJid(p.id))
    .map((p) => ({ nombre: memoria.nombreDe(normalizeJid(p.id)) || memoria.nombrePorNumero(jidToNumber(p.id)), mencion: `@${jidToNumber(p.id)}` }))
    .filter((i) => i.nombre);
  return { nombre: meta.subject || null, descripcion: meta.desc || '', cumples: leerCumples(meta.desc), integrantes };
}

// Arma el pedido para el modelo, o null si no hay nada que valga la pena mandar
async function prepararIntervencion(chat, toca, { hoyISO, hora, ensayo, forzado }) {
  const id = `${toca.tipo}-${randomBytes(6).toString('hex')}`;
  const base = { id, chat, ensayo, forzado, tipo: toca.tipo, clave: toca.clave, hoyISO, hora };
  if (toca.tipo === 'cumple') {
    porMandar.set(id, { ...base, nombres: toca.nombres, tarde: toca.tarde });
    return { id, tipo: toca.tipo, prompt: promptCumple(toca) };
  }
  const cuenta = `${chat}|${toca.tipo}|${toca.clave}`;
  const intentos = intentosDeAgenda.get(cuenta) || 0;
  // Ya se buscó y no hay nada que sirva. El ensayo de la agenda insiste; el aviso no, porque
  // casi todos los días no hay nada.
  if (!forzado && (!ensayo || toca.tipo === 'aviso') && intentos >= MAX_INTENTOS_AGENDA) return null;
  if (!forzado) intentosDeAgenda.set(cuenta, intentos + 1);
  if (toca.tipo === 'aviso') {
    const parrafos = parrafosDeLugares(await buscarNotas(PARA_HOY), toca.ventana[0]);
    logger.info({ parrafos: parrafos.length }, '🗞️ Aviso de hoy: notas leídas');
    if (!parrafos.length) return null;
    porMandar.set(id, { ...base, parrafos });
    return { id, tipo: toca.tipo, prompt: promptAviso(parrafos, { hoyISO, hora }) };
  }
  const [notas, estrenos] = await Promise.all([
    buscarNotas(),
    buscarEstrenos({ hoyISO }).catch((err) => logger.warn({ motivo: err.message }, 'Agenda sin estrenos de cine')),
  ]);
  const parrafos = juntarParrafos(notas, toca.ventana);
  logger.info({ notas: notas.length, parrafos: parrafos.length, estrenos: estrenos?.length ?? 0 }, '🗞️ Agenda del finde: notas leídas');
  if (parrafos.length < 2) return null;
  porMandar.set(id, { ...base, parrafos, estrenos });
  return { id, tipo: toca.tipo, prompt: promptAgenda(parrafos, { hoyISO, hora }) };
}

// Qué tiene para decir CaDI ahora: 0 o 1 pedido. ?forzar=agenda|cumple|aviso prueba sin mirar la
// hora, y solo con un grupo de prueba configurado: así una prueba no llega al grupo real.
app.get('/intervenciones/pendientes', requiereWhatsApp, async (req, res) => {
  const pendientes = [];
  try {
    const forzar = String(req.query.forzar || '');
    if (forzar && !INTERVENCIONES_PRUEBA) return noHecho(res, 'para probar, cargá INTERVENCIONES_PRUEBA en el .env.', { pendientes });
    const ahora = ahoraSeg();
    const hoyISO = fechaISO(ahora);
    const hora = Number(horaCorta(ahora).slice(0, 2));
    const ensayo = !!INTERVENCIONES_ENSAYO || !!forzar; // una prueba a mano nunca va al grupo real
    for (const chat of INTERVENCIONES_GRUPOS) {
      const { cumples } = await datosDelGrupo(chat);
      const prefijo = ensayo ? 'ensayo-' : '';
      const hechas = memoria.intervenciones(chat).filter((h) => h.tipo.startsWith('ensayo-') === ensayo).map((h) => ({ ...h, tipo: h.tipo.slice(prefijo.length) }));
      const toca = forzar ? paraEnsayar(forzar, { hoyISO, cumples }) : queToca({ hoyISO, hora, cumples, hechas });
      const pedido = toca && (await prepararIntervencion(chat, toca, { hoyISO, hora, ensayo, forzado: !!forzar }));
      if (pedido) {
        pendientes.push(pedido);
        break; // de a una: la próxima, en la corrida siguiente
      }
    }
    res.json({ success: true, cantidad: pendientes.length, pendientes });
  } catch (err) {
    logger.error({ motivo: err.message }, 'Error en /intervenciones/pendientes');
    res.status(500).json({ success: false, error: err.message, pendientes: [] });
  }
});

// Lo que escribió el modelo. body: { id, texto }. Se comprueba antes de mandarlo al grupo.
app.post('/intervenciones/enviar', requiereWhatsApp, async (req, res) => {
  try {
    const p = porMandar.get(String(req.body.id));
    if (!p) return noHecho(res, 'ese pedido no existe o ya se mandó.');
    porMandar.delete(p.id);
    // Si n8n tiene el workflow dos veces, las dos copias piden lo mismo: sale una sola
    const tipoAnotado = `${p.ensayo ? 'ensayo-' : ''}${p.tipo}`;
    if (!p.forzado && memoria.intervenciones(p.chat).some((h) => h.tipo === tipoAnotado && h.clave === p.clave)) return noHecho(res, 'eso ya se mandó.');
    const respuesta = sinDatosInternos(req.body.texto);
    let texto;
    if (p.tipo === 'cumple') {
      const { integrantes } = await datosDelGrupo(p.chat);
      texto = mensajeCumple(respuesta, p, (nombre) => buscarIntegrante(nombre, integrantes));
    } else if (p.tipo === 'aviso') {
      texto = mensajeAviso(respuesta, p.parrafos, { hora: p.hora });
      if (!texto) return noHecho(res, 'el plan no coincide con lo que dicen las notas.');
    } else {
      texto = mensajeAgenda(respuesta, p.parrafos, { hoyISO: p.hoyISO, hora: p.hora, estrenos: p.estrenos });
      if (!texto) return noHecho(res, 'quedaron menos de 2 planes comprobados en las notas; se prueba de nuevo en la próxima corrida.');
    }
    const destino = p.ensayo ? INTERVENCIONES_PRUEBA : p.chat;
    const mentions = [...new Set([...texto.matchAll(/@(\d{6,})/g)].map((m) => knownJids.get(m[1]) || `${m[1]}@s.whatsapp.net`))];
    // Se anota antes de mandar: si WhatsApp tarda en confirmar, mejor perder uno que repetirlo
    memoria.registrarIntervencion(p.chat, tipoAnotado, p.clave);
    const result = await conTimeout(sock.sendMessage(destino, mentions.length ? { text: texto, mentions } : { text: texto }), 30000, 'sendMessage (intervención)');
    recordarEnviado(result);
    guardarDeCaDI(destino, result, texto);
    logger.info({ tipo: p.tipo, clave: p.clave, ensayo: p.ensayo }, '📣 CaDI habló por su cuenta');
    hecho(res, p.ensayo ? 'mandado al grupo de ensayo.' : 'mandado al grupo.');
  } catch (err) {
    logger.error({ motivo: err.message }, 'Error en /intervenciones/enviar');
    noHecho(res, `error interno: ${err.message}`);
  }
});

// Para revisar la configuración y qué cumpleaños se entendieron de la descripción
app.get('/intervenciones/estado', requiereWhatsApp, async (req, res) => {
  try {
    const grupos = [];
    for (const chat of INTERVENCIONES_GRUPOS) {
      const g = await datosDelGrupo(chat);
      grupos.push({
        nombre: g.nombre,
        caracteresDescripcion: g.descripcion.length,
        cumples: g.cumples.map((c) => ({ ...c, etiqueta: !!buscarIntegrante(c.nombre, g.integrantes) })),
        hechas: memoria.intervenciones(chat),
      });
    }
    res.json({ ensayo: !!INTERVENCIONES_ENSAYO, grupos });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Lista los grupos donde está CaDI (sirve para saber el id de un grupo, por ejemplo para importar el chat)
app.get('/grupos', requiereWhatsApp, async (req, res) => {
  try {
    const grupos = await conTimeout(sock.groupFetchAllParticipating(), 20000, 'groupFetchAllParticipating');
    res.json(Object.values(grupos).map((g) => ({ id: g.id, nombre: g.subject, integrantes: g.participants?.length ?? null })));
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Estado real: responde 503 si WhatsApp no está conectado (sirve para monitorear)
app.get('/health', (req, res) => {
  const seg = (desde) => (desde ? Math.round((Date.now() - desde) / 1000) : null);
  let estadoMemoria;
  try {
    estadoMemoria = memoria.estadisticas();
  } catch (err) {
    estadoMemoria = { activa: false, error: err.message };
  }
  res.status(conectado ? 200 : 503).json({
    status: conectado ? 'ok' : detenido ? 'detenido' : 'reconectando',
    whatsapp: conectado,
    motivoDetenido,
    conectadoHaceSeg: seg(conectadoDesde),
    procesoActivoHaceSeg: seg(iniciadoEn),
    reconexiones: reconexionesTotales,
    privado: PRIVADO_SOLO_ADMINS ? 'solo admins' : 'todos',
    paresLidNumero: identidades.pares,
    memoria: estadoMemoria,
    respaldo: respaldo.estado(),
    imagenes: imagenesNoConfiguradas() || 'ok',
  });
});

// Solo localhost: los endpoints de admin no quedan expuestos a la red.
// Escuchamos en las dos direcciones locales porque, en Windows, "localhost"
// suele resolverse a IPv6 (::1) y no a IPv4 (127.0.0.1).
const servidor = app.listen(BRIDGE_PORT, '127.0.0.1');
servidor.on('listening', () => logger.info(`Bridge escuchando en http://localhost:${BRIDGE_PORT}`));
servidor.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    logger.fatal(`❌ El puerto ${BRIDGE_PORT} ya está en uso: seguramente ya hay otro bridge corriendo. Cerralo antes de abrir este.`);
  } else {
    logger.fatal({ err }, 'No se pudo levantar el servidor HTTP');
  }
  process.exit(1);
});
const ipv6 = app.listen(BRIDGE_PORT, '::1');
ipv6.on('error', (err) => {
  // Si la compu no tiene IPv6, alcanza con 127.0.0.1
  logger.warn({ code: err.code }, 'No se pudo escuchar en ::1 (IPv6); se sigue solo con 127.0.0.1');
});

// =====================================================================
// 7. Vigilancia y arranque
// =====================================================================

// Aviso de caídas: si WhatsApp y n8n andan, "estoy bien" a Healthchecks. Si algo falla 3 veces
// seguidas (~15 min con el intervalo por defecto), le manda el motivo a /fail y Healthchecks
// te escribe enseguida. Si hay que escanear el QR, avisa en el primer chequeo: eso no se arregla solo.
// Si la compu está apagada no llega nada, y Healthchecks avisa igual cuando vence el plazo.
let fallasSeguidas = 0;
let falloAvisado = false;

async function estadoDeSalud() {
  if (detenido) return { ok: false, urgente: true, motivo: `WhatsApp: ${motivoDetenido}. Hay que volver a vincular con el QR.` };
  if (!conectado) return { ok: false, motivo: 'WhatsApp: desconectado (reconectando)' };
  try {
    const r = await fetch(N8N_HEALTH_URL, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) return { ok: false, motivo: `n8n: ${N8N_HEALTH_URL} respondió HTTP ${r.status}` };
  } catch (err) {
    return { ok: false, motivo: `n8n: no responde en ${N8N_HEALTH_URL} (${err.message})` };
  }
  return { ok: true, motivo: 'WhatsApp y n8n OK' };
}

const avisarAHealthchecks = (sufijo, texto) =>
  fetch(`${HEALTHCHECK_URL}${sufijo}`, { method: 'POST', body: texto, signal: AbortSignal.timeout(10000) });

async function latido() {
  const estado = await estadoDeSalud();
  try {
    if (estado.ok) {
      if (fallasSeguidas) logger.info('💓 Chequeo de salud: todo volvió a andar');
      fallasSeguidas = 0;
      falloAvisado = false;
      await avisarAHealthchecks('', `CaDI en línea: ${estado.motivo}`);
      return;
    }
    fallasSeguidas++;
    logger.warn({ motivo: estado.motivo, fallasSeguidas }, '💔 Chequeo de salud: algo no anda');
    if (!falloAvisado && (estado.urgente || fallasSeguidas >= 3)) {
      await avisarAHealthchecks('/fail', estado.motivo);
      falloAvisado = true;
      logger.warn('📧 Healthchecks avisado: te va a llegar un mail');
    }
  } catch (err) {
    logger.warn({ motivo: err.message }, 'No se pudo avisar a Healthchecks (¿sin internet?)');
  }
}

if (HEALTHCHECK_URL) {
  // El primero, al minuto de arrancar: n8n tarda en levantar después de prender la compu
  setTimeout(latido, Math.min(60, HEALTHCHECK_MIN * 60) * 1000);
  setInterval(latido, HEALTHCHECK_MIN * 60 * 1000);
  logger.info(`💓 Aviso de caídas activo: cada ${HEALTHCHECK_MIN} min a Healthchecks`);
}

// Watchdog: a veces Baileys se queda "conectando" para siempre sin avisar que
// se cerró. Si pasan 2 minutos sin conexión y sin reintento en curso, forzamos uno.
setInterval(() => {
  if (!conectado && !detenido && !reconexionPendiente && Date.now() - ultimoIntento > 120000) {
    programarReconexion('watchdog: 2 minutos sin conexión', true);
  }
}, 30000);

// Limpieza de la memoria: si MEMORIA_DIAS > 0, borra los mensajes más viejos (una vez por día)
function purgarMemoria() {
  try {
    const borrados = memoria.purgar(MEMORIA_DIAS);
    if (borrados) logger.info(`🧹 Memoria: se borraron ${borrados} mensajes de más de ${MEMORIA_DIAS} días`);
  } catch (err) {
    logger.warn({ motivo: err.message }, 'No se pudo limpiar la memoria');
  }
}
purgarMemoria();
setInterval(purgarMemoria, 24 * 3600 * 1000).unref();

// Copia de seguridad semanal de la memoria (ver respaldo.js). Vacío RESPALDO_CARPETA = apagada.
// Si algo sale mal, le avisa al dueño por privado; que salió bien queda solo en el log y en /health.
async function avisarDelRespaldo(texto) {
  if (!AVISOS_JID) return true; // no hay a quién: ya quedó en el log
  if (!(await esperarConexion())) return false;
  try {
    await mandarAlDueño(texto, 'aviso del respaldo');
    return true;
  } catch (err) {
    logger.warn({ motivo: err.message }, 'No se pudo mandar el aviso de la copia de seguridad');
    return false;
  }
}
const { carpeta: RESPALDO_CARPETA, dias: RESPALDO_DIAS } = ajustesDeRespaldo();
const respaldo = programarRespaldo({ carpeta: memoria.activa ? RESPALDO_CARPETA : '', dias: RESPALDO_DIAS, logger, avisar: avisarDelRespaldo });

// Errores que nadie atrapó: se registran en vez de matar el proceso en silencio
process.on('unhandledRejection', (err) => logger.error({ err }, 'Promesa rechazada sin manejar'));
process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'Error inesperado: se cierra el proceso (PM2 lo vuelve a levantar)');
  process.exit(1);
});

// Cierre prolijo con Ctrl+C o cuando PM2 lo detiene
for (const senal of ['SIGINT', 'SIGTERM']) {
  process.on(senal, () => {
    logger.info('Cerrando el bridge...');
    detenido = true;
    try { sock?.end(undefined); } catch {}
    servidor.close();
    ipv6.close();
    memoria.cerrar();
    setTimeout(() => process.exit(0), 500);
  });
}

conectarWhatsApp().catch((err) => {
  logger.error({ err }, 'Falló la primera conexión');
  programarReconexion('falló la primera conexión');
});
