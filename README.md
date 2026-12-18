# CaDI 🤖

Un bot/asistente de WhatsApp pensado para vivir dentro de un grupo de amigos:
una IA rápida y un poco creída (inspirada en un principio en **GLaDOS**, de
Portal) que se toma muy en serio su cargo de directora del "Proyecto CaDI":
humor absurdo en la charla y respuestas directas cuando le preguntan en serio,
con información útil real de fondo: búsqueda web, memoria del grupo, encuestas,
eventos, ubicaciones e imágenes.

Proyecto personal/académico de [Matías Amarilla](https://github.com/AdonisMathew),
estudiante de la Tecnicatura Universitaria en Programación (UTN FRT, Tucumán,
Argentina), construido enteramente con herramientas de capa gratuita.

## La historia corta

Este repo documenta **dos intentos de arquitectura**, no uno solo — y el
motivo por el que existe el segundo es en sí mismo la parte más interesante
del proyecto.

La primera versión se construyó sobre la **WhatsApp Business Cloud API**
oficial de Meta, orquestada con n8n. Funciona perfecto: responde, distingue
administradores de no-administradores, busca información actualizada en la
web. El problema apareció recién al final: **la Cloud API no permite que un
bot sea agregado como participante de un grupo de WhatsApp ya existente** —
una limitación de diseño de la plataforma, no un bug ni algo que se rompió.
Ni siquiera la Groups API que Meta lanzó en 2026 lo resuelve, porque exige
una cuenta de negocio verificada y solo sirve para grupos creados desde cero
vía API, no para meterse en uno que ya existe.

Como el objetivo del proyecto siempre fue que CaDI viva *adentro* del grupo
real, no al lado — la segunda versión reconstruye la capa de mensajería con
**Baileys**, una librería que implementa el protocolo de WhatsApp Web de
forma no oficial, permitiendo que el bot sea un participante real del grupo
con todos los permisos que eso implica (más info y advertencias sobre esto
en [`baileys-track/README.md`](./baileys-track/README.md)).

## Estructura del repo

```
CaDI/
├── cloud-api-track/     → Versión 1: WhatsApp Business Cloud API + n8n (operativa, 1 a 1)
├── baileys-track/       → Versión 2: Baileys + n8n (operativa, dentro del grupo)
└── docs/
    └── LEARNINGS.md      → Problemas encontrados y cómo se resolvieron, de ambos tracks
```

## Stack técnico

- **Orquestación**: [n8n](https://n8n.io/) (self-hosted)
- **Modelo de lenguaje** (vía Groq API):
  - Track 1 (Cloud API): LLaMA 3.3 70B Versatile, que Groq dio de baja el 16/08/2026
    (su reemplazo es `openai/gpt-oss-120b`)
  - Track 2 (Baileys): `openai/gpt-oss-120b`, con `openai/gpt-oss-20b` de respaldo
- **Búsqueda web en tiempo real**: Tavily API
- **Track 1**: WhatsApp Business Cloud API (Meta) + ngrok
- **Track 2**: [Baileys](https://baileys.wiki/) + Express, con memoria en SQLite (`node:sqlite`),
  imágenes con Cloudflare Workers AI (FLUX.1 schnell), mapas de OpenStreetMap (Nominatim),
  PM2 para que siga corriendo y Healthchecks.io para avisar por mail si se cae

## Estado actual

| Track | Estado |
|---|---|
| Cloud API | ⏸️ En pausa — funcionaba 1 a 1, distinguía admin/no-admin y buscaba en la web; para volver a usarlo hay que cambiar el modelo, que Groq dio de baja |
| Baileys | ✅ En uso dentro del grupo real — con memoria, herramientas de WhatsApp, privado solo para admins y aviso por mail si se cae |

### Funcionalidades

**Implementadas**
- Recepción y procesamiento de mensajes de WhatsApp
- Respuestas generadas por IA con la personalidad de CaDI (nació inspirada en GLaDOS; hoy tiene identidad propia: el "Proyecto CaDI")
- System prompt configurable
- Búsqueda web en tiempo real (Tavily), solo cuando la pregunta lo necesita (track Baileys)
- Filtro de eventos de status
- Webhook verificado y activo con Meta Cloud API
- Filtro de permisos admin vs. usuario regular (en el track Baileys, por número o por LID)
- Por privado solo le hablan los admins: al resto, una negativa fija y un aviso al dueño (track Baileys)
- Aviso por mail si CaDI se cae: compu apagada, sin internet, WhatsApp o n8n caídos (track Baileys)
- En grupos, CaDI responde solo cuando la etiquetan, le responden un mensaje o la llaman por el nombre ("CaDI resumen"; "Sale cadi" no cuenta) (track Baileys)
- Acciones de administrador sobre el grupo, solo para admins: sacar participantes, cambiar quién escribe, borrar notas (track Baileys)
- Memoria del grupo: conversación reciente, resúmenes diarios, notas y búsqueda en el historial; importación del chat exportado (track Baileys)
- Herramientas para cualquier integrante: encuestas, eventos de WhatsApp, ubicaciones, imágenes con IA y @todos (track Baileys)
- Lee la descripción del grupo (cumpleaños, alias, direcciones) cuando le preguntan por algo de eso (track Baileys)
- Intervenciones: saluda los cumpleaños y manda planes reales para el finde sin que la llamen, como mucho una por día (track Baileys)
- Sabe que está en Tucumán: fecha y hora local, búsquedas y lugares con prioridad en Tucumán (track Baileys)

## Nota honesta sobre el track de Baileys

Baileys usa un protocolo no oficial — no es la vía que WhatsApp/Meta
sanciona para este tipo de uso, y el número que se use corre riesgo real de
ser suspendido. Se documenta acá de forma transparente, como parte del
proceso de evaluar trade-offs de ingeniería (cumplimiento vs. funcionalidad),
no como una recomendación de uso en producción o a gran escala.
