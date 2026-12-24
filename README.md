# CaDI 🤖

CaDI es una integrante más de un grupo de WhatsApp de amigos, solo que es una
IA: contesta cuando le hablan, se acuerda de lo que se dijo, arma encuestas y
eventos, resume la charla del día y avisa qué hay para hacer en Tucumán. Tiene
personalidad propia (rápida, un poco creída, nacida como homenaje a **GLaDOS**,
de Portal), pero si le preguntan algo en serio, contesta en serio.

Es un proyecto personal y académico de [Matías Amarilla](https://github.com/AdonisMathew),
estudiante de la Tecnicatura Universitaria en Programación (UTN FRT, Tucumán,
Argentina), construido enteramente con herramientas de capa gratuita.

**En pocas palabras:** Node.js + [n8n](https://n8n.io/) + modelos de lenguaje
(Groq) + SQLite, con más de 170 pruebas automáticas y en uso en un grupo real.

## Qué hace

| Le escriben... | Y CaDI... |
|---|---|
| "CaDI resumen de las últimas 4 horas" | lee toda esa charla y cuenta lo general, los temas y lo que quedó abierto |
| "CaDI, ¿qué hay para hacer el sábado?" | busca en las agendas de Tucumán y contesta con el enlace de cada plan |
| "CaDI, ¿quién dijo que llevaba el carbón?" | lo busca en el historial del grupo |
| "CaDI, creá un evento para el asado del sábado a las 21" | crea el evento de WhatsApp, con confirmación de asistencia |
| "CaDI, ¿cómo está el dólar?" | busca en internet antes de contestar |
| nada, pero es viernes | manda planes para el finde por su cuenta |
| nada, pero empezó el mes | arma los premios del mes anterior y le pide el visto bueno a su dueño |

La lista completa está en [Funcionalidades](#funcionalidades).

## Cómo funciona

```mermaid
flowchart LR
    WA["Grupo de WhatsApp"] <--> B["Bridge<br/>Node.js + Baileys + Express"]
    B <--> M[("Memoria<br/>SQLite, en la compu")]
    B -- "mensaje + contexto" --> N["n8n<br/>agentes y workflows"]
    N <--> G["Groq<br/>gpt-oss y Qwen"]
    N <--> T["Tavily<br/>búsqueda web"]
    N -- "respuestas y acciones" --> B
    B --> S["Agendas de Tucumán,<br/>mapas e imágenes"]
```

El **bridge** toca WhatsApp, guarda la memoria y decide quién tiene permiso.
**n8n** orquesta los modelos y sus herramientas. El modelo redacta y elige qué
herramienta usar, pero nunca decide los permisos ni a quién sacar del grupo.

## Lo más interesante por dentro

- **Los permisos no los decide el modelo.** El bridge marca quién es admin y n8n
  manda a cada uno a un agente distinto. El agente común no tiene conectadas las
  herramientas de administración: aunque alguien lo engañe, no hay con qué
  ejecutar la acción.
- **Los planes que manda sola se comprueban.** El modelo elige y acorta, y el
  bridge busca en la nota original el párrafo que respalda el día, la hora, el
  nombre y el lugar de cada plan. Lo que no coincide se descarta.
- **Las citas de los premios no las escribe el modelo.** Pone un número y el bridge
  pega el mensaje original, con quien lo dijo de verdad. Los conteos salen del código.
- **Vive dentro de los límites gratis.** Los pedidos seguidos esperan su turno
  para no pasarse de los tokens por minuto, hay un modelo de respaldo y los
  resúmenes van por otro modelo, con cupo propio.
- **Memoria local.** Los mensajes se guardan en SQLite con búsqueda de texto
  completo, separados por chat: desde un privado no se puede leer el grupo. La
  base nunca se sube a GitHub; a Groq viaja solo lo necesario para cada respuesta.
- **Se levanta sola.** Reconexión con espera creciente, PM2, arranque automático
  en Windows y un mail si se cae.

El detalle de cada problema, con su causa y su solución, está en
[`docs/LEARNINGS.md`](./docs/LEARNINGS.md).

## La historia corta

Este repo documenta **dos intentos de arquitectura**, no uno solo, y el motivo
por el que existe el segundo es en sí mismo la parte más interesante del
proyecto.

La primera versión se construyó sobre la **WhatsApp Business Cloud API**
oficial de Meta, orquestada con n8n. Funcionaba perfecto: respondía, distinguía
administradores de no-administradores, buscaba información actualizada en la
web. El problema apareció recién al final: **la Cloud API no permite que un
bot sea agregado como participante de un grupo de WhatsApp ya existente**.
Es una limitación de diseño de la plataforma, no un bug ni algo que se rompió.
Ni siquiera la Groups API que Meta lanzó en 2026 lo resuelve, porque exige
una cuenta de negocio verificada y solo sirve para grupos creados desde cero
vía API, no para meterse en uno que ya existe.

Como el objetivo del proyecto siempre fue que CaDI viva *adentro* del grupo
real, no al lado, la segunda versión reconstruye la capa de mensajería con
**Baileys**, una librería que implementa el protocolo de WhatsApp Web de
forma no oficial. Así el bot es un participante real del grupo, con todos los
permisos que eso implica (más info y advertencias sobre esto en
[`baileys-track/README.md`](./baileys-track/README.md)).

| Track | Estado |
|---|---|
| Baileys | ✅ En uso dentro del grupo real. Corre en mi notebook, así que está en línea mientras la compu está prendida |
| Cloud API | ⏸️ En pausa. Funcionaba 1 a 1; para volver a usarlo hay que cambiar el modelo, que Groq dio de baja |

## Funcionalidades

Todo esto es del track Baileys, el que está en uso.

**Conversación**
- En el grupo responde solo cuando la etiquetan, le responden un mensaje o la
  llaman por el nombre ("CaDI resumen"; "Sale cadi" no cuenta)
- Búsqueda web en tiempo real, solo cuando la pregunta lo necesita
- Sabe que está en Tucumán: fecha y hora local, búsquedas y lugares con
  prioridad en la provincia
- Contesta qué hay para hacer, quién toca y qué se estrena, con lo publicado en
  las agendas y los cines de Tucumán

**Memoria**
- Conversación reciente, notas y búsqueda en el historial; se puede importar el
  chat exportado
- Resúmenes de la charla por período ("de hoy", "de anoche", "los últimos 400
  mensajes"), escritos por un workflow propio con Qwen
- Resumen diario automático, que se pone al día solo si la compu estuvo apagada
- Copia de seguridad semanal, que no borra una copia vieja sin comprobar que todo lo
  suyo está en una más nueva
- Lee la descripción del grupo (cumpleaños, alias, direcciones) cuando le
  preguntan por algo de eso

**Habla sin que la llamen** (como mucho una vez por día, y nunca de noche)
- Saluda los cumpleaños
- Manda planes para el finde y los estrenos de cine
- De lunes a jueves, avisa si ese día hay algo en los lugares a los que va el
  grupo

**Herramientas**
- Para cualquier integrante: encuestas, eventos, ubicaciones, imágenes con IA y
  @todos
- Solo para admins: sacar participantes, cambiar quién puede escribir y borrar
  notas

**Seguridad y estabilidad**
- Por privado solo le hablan los admins; al resto, una negativa fija y un aviso
  al dueño
- Reconexión automática, reintentos y turnos para los pedidos seguidos
- Arranca sola al iniciar sesión en Windows y avisa por mail si se cae

## Stack técnico

- **Bridge**: Node.js 22, [Baileys](https://baileys.wiki/), Express y SQLite
  (`node:sqlite`)
- **Orquestación**: [n8n](https://n8n.io/) (self-hosted), con cuatro workflows
- **Modelos de lenguaje** (vía Groq API):
  - Respuestas: `openai/gpt-oss-120b`, con `openai/gpt-oss-20b` de respaldo
  - Resúmenes de la charla: `qwen/qwen3.8-27b`
  - Resumen diario: `openai/gpt-oss-20b`
- **Servicios**: Tavily (búsqueda web), Cloudflare Workers AI con FLUX.1 schnell
  (imágenes) y OpenStreetMap / Nominatim (mapas)
- **Operación**: PM2, Programador de tareas de Windows y Healthchecks.io
- **Pruebas**: el test runner de Node (`node --test`)
- **Track 1**: WhatsApp Business Cloud API (Meta), n8n y ngrok, con LLaMA 3.3 70B,
  que Groq dio de baja el 16/08/2026 (su reemplazo es `openai/gpt-oss-120b`)

## Estructura del repo

```
CaDI/
├── baileys-track/          → Versión 2: Baileys + n8n (en uso, dentro del grupo)
│   ├── index.js            → El bridge: WhatsApp, endpoints y reenvío a n8n
│   ├── *.js                → Un módulo por tema: memoria, resúmenes, agenda, permisos...
│   ├── workflow*.json      → Los cuatro workflows de n8n, sin claves
│   └── test/               → Pruebas automáticas
├── cloud-api-track/        → Versión 1: WhatsApp Business Cloud API + n8n (en pausa)
└── docs/
    ├── LEARNINGS.md        → Problemas encontrados y cómo se resolvieron, de ambos tracks
    └── pruebas-grupo.md    → Pruebas a mano para el grupo de prueba
```

## Para probarlo

Las pruebas corren sin WhatsApp, sin claves y sin instalar nada más que Node
22.13 o más nuevo:

```bash
git clone https://github.com/AdonisMathew/CaDI-BOT.git
cd CaDI-BOT/baileys-track
npm test
```

Para levantar el bot entero hacen falta un número de WhatsApp descartable, n8n
y claves gratis de Groq y Tavily. El paso a paso está en
[`baileys-track/README.md`](./baileys-track/README.md).

## Nota honesta sobre el track de Baileys

Baileys usa un protocolo no oficial: no es la vía que WhatsApp/Meta
sanciona para este tipo de uso, y el número que se use corre riesgo real de
ser suspendido. Se documenta acá de forma transparente, como parte del
proceso de evaluar trade-offs de ingeniería (cumplimiento vs. funcionalidad),
no como una recomendación de uso en producción o a gran escala.
