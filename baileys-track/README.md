# CaDI — Baileys Bridge

Puente entre WhatsApp (protocolo no oficial, vía Baileys) y n8n. No reemplaza
a n8n: n8n sigue siendo el cerebro (los modelos de Groq, Tavily y la
personalidad de CaDI). Este script se encarga de todo lo que toca
WhatsApp: recibir y mandar mensajes, ejecutar las acciones (encuestas,
eventos, ubicaciones, imágenes, @todos), leer las agendas de Tucumán y guardar
la **memoria** de los chats.

⚠️ Usa un protocolo no oficial. Viola los Términos de Servicio de WhatsApp y
el número puede ser baneado sin aviso. Usar solo con un número descartable,
nunca con tu número personal ni con el chip de Cloud API que ya tenés andando.

## Qué puede hacer CaDI

| Función | Quién | Cómo se pide |
|---|---|---|
| Recordar de qué se está hablando | todos | automático: ve los últimos mensajes del chat |
| Buscar lo que se dijo antes | todos | "CaDI, ¿qué dijo Ana del asado?" |
| Resumir la charla de un período | todos | "CaDI resumen de las últimas 4 horas" (ver 5.5) |
| Contar qué hay para hacer en Tucumán | todos | "CaDI, ¿qué eventos hay el sábado?" (ver 5.4) |
| Guardar un dato para siempre (nota) | todos | "CaDI, acordate que el cumple de Ana es el 12 de marzo" |
| Etiquetar a todos | todos (con espera de 10 min; los admins no esperan) | escribir `@todos` o `@all`, o "CaDI, avisales a todos que..." |
| Encuestas | todos | "CaDI, armá una encuesta: viernes o sábado" |
| Eventos de WhatsApp (con confirmación de asistencia) | todos | "CaDI, creá un evento para el asado del sábado a las 21" |
| Ubicaciones (pin del mapa) | todos | "CaDI, mandá la ubicación de la Plaza Independencia" |
| Imágenes con IA | todos (con topes diarios) | "CaDI, hacé una imagen de un robot tomando mate" |
| Datos de la descripción del grupo (cumpleaños, alias, direcciones) | todos | "CaDI, ¿cuál es el alias de Ana?" |
| Saludar cumpleaños, mandar planes para el finde y avisar entre semana si hay algo en los lugares del grupo | nadie lo pide: lo hace sola | ver 5.3 |
| Armar los CADI Awards del mes y publicarlos | nadie lo pide: el 1 le manda el borrador al dueño, que decide | ver 5.6 |
| Buscar en internet | todos | "CaDI, ¿cómo está el clima?" (asume Tucumán) |
| Sacar gente, cambiar quién escribe, borrar notas | solo admins (`ADMIN_JIDS`) | "CaDI, sacá a @Juan" |
| Hablarle por privado | solo admins y `PRIVADO_PERMITIDOS` | al resto le contesta una negativa y te avisa |

## 1. Instalar dependencias

Hace falta **Node 22.13 o más nuevo** (la memoria usa `node:sqlite`, que
viene con Node; no hay que instalar ninguna base de datos).

```bash
npm install
```

(Ya viene con `baileys@6.7.23`, fijado a propósito — es la última versión
**estable** y parcheada contra una vulnerabilidad de spoofing de mensajes que
tiene la 6.17.x. No actualizar a esa por las dudas.)

## 2. Configurar

```bash
cp .env.example .env
```

Dejá `USE_PAIRING_CODE=false` para el método más simple (QR).

Cargá en `ADMIN_JIDS` los identificadores de los administradores de CaDI,
separados por coma. Para obtenerlos, levantá el bridge, mandá un mensaje
desde cada cuenta y copiá lo que aparece en la terminal como `identidades:`
(el número termina en `@s.whatsapp.net` y el LID en `@lid`). Alcanza con una
de las dos caras de cada persona: el bridge aprende la otra con la info de los
grupos. Esto vive solo en tu `.env`, que no se sube a GitHub.

**Privado solo para admins.** Por defecto (`PRIVADO_SOLO_ADMINS=true`), por
privado solo le pueden hablar los admins y quienes pongas en
`PRIVADO_PERMITIDOS`. Si le escribe otra persona, CaDI le contesta una vez con
una negativa fija (sin pasar por n8n ni gastar Groq) y le avisa al dueño por
privado: quién fue, cuándo y qué escribió. El aviso va a `AVISOS_JID` (si lo
dejás vacío, al primer admin). Si esa persona sigue escribiendo, no hay más
respuestas ni avisos durante `PRIVADO_AVISO_HORAS` (12 por defecto). La
memoria ya estaba separada por chat (desde un privado no se puede buscar nada
del grupo); esto evita que cualquiera con el número gaste la cuota gratis de
Groq y de imágenes sin que te enteres.

Para que CaDI pueda **crear imágenes** (gratis, ~170 por día):

1. Creá una cuenta gratis en [Cloudflare](https://dash.cloudflare.com/sign-up).
2. En el panel: **Workers AI → Use REST API → Create a Workers AI API Token**
   → **Create API Token** → copiá el token.
3. En esa misma página, copiá el **Account ID**.
4. Pegalos en el `.env`: `CF_API_TOKEN=...` y `CF_ACCOUNT_ID=...`.

Sin esto, todo lo demás funciona igual: CaDI solo va a avisar que las
imágenes no están configuradas.

El resto de las opciones del `.env` (memoria, @todos, topes de imágenes)
tienen valores por defecto que andan bien; cada una está explicada en
[`.env.example`](./.env.example).

## 3. Preparar el número nuevo (cuando tengas el chip)

1. Metés el chip nuevo en un teléfono (temporalmente, puede ser el tuyo).
2. Instalás **WhatsApp Business** (app gratuita normal — no confundir con
   Cloud API) como segunda app, al lado de tu WhatsApp personal.
3. Lo registrás con el número nuevo (código por SMS).
4. Dejalo ahí abierto, listo para escanear un QR en el paso siguiente.

## 4. Levantar el bridge

```bash
npm start
```

Va a aparecer un QR en la terminal. Desde WhatsApp Business (la app que
instalaste en el paso anterior): **Configuración → Dispositivos vinculados
→ Vincular un dispositivo**, y escaneá ese QR.

Si conecta bien, vas a ver en la terminal:
```
🧠 Memoria activa (data/cadi.db)
✅ Conectado a WhatsApp. CaDI está en línea.
```

Las credenciales quedan guardadas en la carpeta `auth_info_baileys/` — no
hace falta volver a escanear el QR en los próximos arranques, salvo que
borres esa carpeta o cierres la sesión desde el teléfono.

Después de este paso, ya podés volver a poner tu SIM personal en el
teléfono — el chip nuevo no necesita seguir insertado físicamente.

## 5. Conectar con n8n

Hay cuatro workflows:

- [`workflow.json`](./workflow.json): **BOT WhatsApp - Baileys (AI Agent)**, el que contesta.
- [`workflow-resumen-diario.json`](./workflow-resumen-diario.json): **CaDI - Resumen diario**, opcional (ver 5.2).
- [`workflow-intervenciones.json`](./workflow-intervenciones.json): **CaDI - Intervenciones**, opcional (ver 5.3).
- [`workflow-resumenes.json`](./workflow-resumenes.json): **CaDI - Resúmenes**, los resúmenes de la charla (ver 5.5).

### 5.1 Workflow principal

En n8n: **Create workflow → ⋯ → Import from File** → elegí `workflow.json`.
Después:

1. En **Buscar en internet**, reemplazá `XXXXXXXXXXXXXXXXXXXXXXXXX` por tu API key de Tavily (es un solo nodo, lo usan los dos agentes).
2. En **Groq Chat Model** y **Groq Chat Model (respaldo)**, elegí tu credencial de Groq (si importás en la misma instancia de n8n, ya queda elegida sola).
3. Desactivá el workflow viejo y activá este (los dos usan el mismo webhook `cadi-grupo`).

La cadena es:

```
Webhook1 → If (texto y es para CaDI) → Armar contexto → IF Admin ─┬─ true  → AI Agent Admin ─┐
                                                                  └─ false → AI Agent ───────┴→ HTTP Request1 (/send)

Los dos agentes comparten: Groq Chat Model (gpt-oss-120b) + Groq Chat Model (respaldo, gpt-oss-20b)
  Buscar en internet · Crear encuesta · Crear evento · Enviar ubicacion · Crear imagen
  Etiquetar a todos · Buscar en el historial · Guardar nota
Solo AI Agent Admin: Sacar del grupo · Cambiar modo del grupo · Borrar nota
```

- **Webhook1** recibe el POST que hace este bridge en `/webhook/cadi-grupo`
  (o el path que hayas puesto en `N8N_WEBHOOK_URL` del `.env`). n8n envuelve
  el JSON bajo `body`, así que los campos se leen como `$json.body.text`.
- El bridge ya filtra: solo manda a n8n los mensajes dirigidos a CaDI
  (salvo que pongas `REENVIAR_TODO=true` en el `.env`). La memoria no
  necesita que n8n vea todo: el bridge guarda cada mensaje por su cuenta.
- **If** deja pasar solo los mensajes con texto que son para CaDI
  (`addressedToBot`). En grupos, eso es cuando la etiquetan con @, cuando
  responden a un mensaje suyo sin etiquetar a nadie más, o cuando la llaman
  por el nombre (`BOT_NAME`): al principio del mensaje ("CaDI resumen",
  "Hey CaDI, ..."), después de una coma al final ("Hacé un evento, CaDI") o
  en una pregunta ("¿Qué opinás cadi?"). El nombre suelto no cuenta, porque
  en el grupo "cadi" también es la salida ("Sale cadi", "vamos al Cadi").
  Ver [`aludida.js`](./aludida.js). En privado, siempre, si quien escribe
  tiene permiso (los privados sin permiso los frena el bridge y nunca llegan
  a n8n). El log de cada mensaje dice por qué fue para CaDI (`motivo`:
  `etiqueta`, `respuesta`, `nombre` o `privado`).
- **Armar contexto** (nodo Code) arma lo que lee el modelo. Acá está la
  **personalidad** de CaDI (es la única copia: editala acá). Lo que más pesa
  en cómo suena es la parte *Que no suenes a robot*: muletillas prohibidas,
  reaccionar a un detalle del mensaje y no repetir la forma de las últimas
  respuestas. Lo que más pesa en si cae bien es *Primero mirá qué te piden*:
  a lo que preguntan en serio contesta directo, sin ironía, y los chistes son
  sobre la situación o sobre ella misma. Separa dos cosas a propósito:
  - `systemPrompt`: personalidad y reglas. **No cambia** entre mensajes,
    porque Groq guarda en caché el comienzo de cada pedido y los tokens
    cacheados **no cuentan** para el límite de 8.000 por minuto.
  - `userPrompt`: todo lo que cambia — fecha y hora de Tucumán, los próximos
    7 días (para que no se equivoque con "el sábado"), integrantes, notas,
    resúmenes, conversación reciente — más el mensaje y los datos de permisos.
    Si piden un resumen, en vez de la conversación reciente va todo el período
    pedido (`contexto.periodo` dice de cuándo; ver 6. Memoria).
- **IF Admin** separa a los admins (`isAdmin`) del resto. Es la barrera de
  seguridad: las herramientas de administración están conectadas **solo** al
  **AI Agent Admin**. El **AI Agent** de usuarios comunes no las tiene, así
  que aunque alguien engañe al modelo, no hay con qué ejecutar la acción.
- Los agentes usan `reasoning_effort: low` (en *Options → Extra Body* del
  modelo): gpt-oss piensa menos, gasta menos tokens y contesta más rápido.
  Si Groq rechaza un pedido por límite, responde el **modelo de respaldo**
  (gpt-oss-20b, que tiene su propio límite por minuto).
- Las herramientas llaman a los endpoints del bridge. El chat (`chatId`),
  el grupo (`groupId`) y las personas a sacar (`mentionedJids`, los
  etiquetados con @) salen del mensaje, no del modelo: CaDI no puede inventar
  a quién sacar ni buscar en el historial de otro chat.
- **HTTP Request1** manda la respuesta del agente (`$json.output`) a
  `http://localhost:3001/send`. En grupos, la respuesta **cita** el mensaje
  que le hicieron a CaDI, para que se entienda a quién le contesta.

El nivel de acceso no lo decide el modelo: el bridge marca `isAdmin` según
`ADMIN_JIDS`, y el prompt solo lee ese dato. Así nadie puede convencer a CaDI
de que es admin escribiéndolo en el chat (ni poniéndoselo de nombre).

**Opcional (recomendado):** para que nadie más pueda mandarle mensajes falsos
al webhook, cargá una clave en `N8N_WEBHOOK_TOKEN` del `.env` y en
**Webhook1 → Authentication → Header Auth** creá una credencial con
**Name** `x-cadi-token` y **Value** la misma clave.

### 5.2 Resumen diario (opcional)

Importá `workflow-resumen-diario.json` igual que el anterior, elegí la
credencial de Groq en **Groq (resúmenes)** y activalo. Cada hora, en punto:

1. Le pide al bridge los días anteriores que todavía no tienen resumen
   (`GET /memoria/pendientes`), partidos en bloques que entran en un pedido.
   Mira los últimos 30 días (`?dias=`) y entrega hasta 6 bloques por vez
   (`?limite=`); si quedan más, siguen en la hora siguiente.
2. Resume cada bloque con `gpt-oss-20b` (no gasta la cuota del modelo
   principal) y lo guarda (`POST /memoria/resumen`).
3. Espera 1 minuto entre bloques para no pasarse del límite por minuto.

Corre cada hora y no una vez por día porque la compu no está prendida
siempre: lo que se perdió mientras estaba apagada se pone al día en la
primera hora en que esté prendida. Si una tanda se corta a mitad de un día
largo, la siguiente hace solo los bloques que faltan. Si no hay nada
pendiente, la corrida termina enseguida y no llama a Groq.

CaDI ve los resúmenes de los últimos 3 días (`RESUMENES_DIAS`), así puede
seguir una charla de ayer sin que nadie se la cuente. Con **Probar ahora**
lo podés correr en el momento, sin esperar a la hora siguiente.

### 5.3 Intervenciones: CaDI habla sin que la llamen (opcional)

- **Cumpleaños:** los lee de la descripción del grupo y saluda ese día, entre
  las 10 y las 22. Si la compu estuvo apagada, saluda tarde, hasta las 14 del
  día siguiente.
- **Agenda del finde:** una vez por semana, entre el viernes a las 10 y el
  sábado a las 15, manda de 2 a 8 planes, cada uno con su enlace, y los
  estrenos de cine.
  No sale el jueves porque los bares de cada noche recién aparecen en el diario
  de ese día.
- **Aviso de entre semana:** de lunes a jueves, de 11 a 21, solo si hay algo ese
  día en los lugares del grupo (`LUGARES`). Si no hay nada, no manda nada.

Como mucho una por día en cada grupo, y nunca de noche. Para activarlas:

1. En el `.env`, poné en `INTERVENCIONES_GRUPOS` el id del grupo (sale de
   <http://localhost:3001/grupos>) y en `INTERVENCIONES_ENSAYO` el de un grupo
   de prueba. Mientras haya ensayo, nada llega al grupo real.
2. Reiniciá el bridge.
3. Importá `workflow-intervenciones.json`, elegí la credencial de Groq en
   **Groq (intervenciones)** y activalo. Pregunta cada hora, a los 30 minutos,
   para no pisarse con el resumen diario.
4. Revisá en <http://localhost:3001/intervenciones/estado> qué cumpleaños
   entendió. Con **Probar la agenda** mandás una al grupo de ensayo.
5. Cuando te guste, pasá ese id a `INTERVENCIONES_PRUEBA`, borrá el valor de
   `INTERVENCIONES_ENSAYO` y reiniciá. **Probar la agenda** sigue yendo al grupo
   de prueba, y lo demás, al real.

Cómo evita inventar planes ([`agenda.js`](./agenda.js)): el modelo elige y
acorta, y el bridge busca en las notas el párrafo que respalda cada plan: el día,
la hora, el nombre y el lugar tienen que estar todos ahí. Lo que no coincide se
descarta, y con menos de 2 planes no manda nada. Las notas de otra semana se
descartan por la fecha ("viernes 19" tiene que ser viernes de verdad).
Si una nota junta varios lugares, vale solo la parte que habla del que se nombra.

De dónde saca los datos ([`fuentes.js`](./fuentes.js)), sin clave ni créditos:

| Qué | De dónde |
| --- | --- |
| Bares, ferias, paseos y recitales | La Gaceta y Contexto Tucumán |
| Fiestas, museos y teatro | Agenda de El Tucumano |
| Teatros San Martín y Caviglia | Boletería del Ente Cultural |
| Recitales | Elevenflow |
| Estrenos de cine | Carteleras de Cinemacenter y Sunstar; cuenta como estreno si lo confirma una nota de La Gaceta de esa semana, que también cubre Atlas y Solar |

Los lugares del grupo (`LUGARES`, en `agenda.js`) van primero: si una página los
nombra, el modelo tiene que incluirlos. Lo que un lugar publica solo en Instagram
no se puede leer.

En la descripción, los cumpleaños van debajo de un título que diga "cumple", uno
por renglón: `Ana 12/3`, `12 de marzo - Ana` o agrupados por mes.

### 5.4 Preguntas sobre qué hay para hacer

"CaDI, qué eventos hay hoy?", "CaDI planes para mañana", "buscá planes para el sábado",
"quién toca en tal bar?", "qué se estrena en el cine?": el bridge reconoce la pregunta (`preguntas.js`), lee en el momento
las mismas páginas que la agenda del finde y le pasa a CaDI lo publicado para esos días,
con el enlace de cada nota. No hay que tocar n8n: viaja como una nota más del contexto.

- Si no dicen el día, mira hoy y los dos días que siguen. "Y el sábado?" también vale si
  venían hablando de eso.
- Después de lo publicado, y aparte, cuenta lo que el chat ya tiene anotado de hoy en
  adelante: sale de las notas, los resúmenes de los últimos días (`RESUMENES_DIAS`) y la
  charla reciente. Un plan de hace más días solo aparece si alguien le pidió que lo guarde
  como nota. Si preguntan por un lugar o por el cine, va solo lo publicado.
- Si no hay nada publicado, o no se pudieron leer las páginas, CaDI lo dice y cuenta igual lo
  anotado.
- Una fecha suelta ("planes para el 20/3") no dispara la búsqueda: contesta con lo anotado.
- Lo leído sirve por media hora, así varias preguntas seguidas no vuelven a bajar todo.
- No nombra lo de hoy que ya empezó (las ferias quedan hasta 2 horas después).
- La respuesta no se comprueba entera, como la agenda: el bridge solo saca un "(gratis)" o
  "(hasta ...)" que la nota no diga, y agrega el enlace si preguntaron por un lugar y falta.
- Para probarlo primero en un grupo, poné su id en `EVENTOS_SOLO_EN`. Vacío vale para todos.

### 5.5 Resúmenes de la charla

"CaDI resumen", "resumime las últimas 4 horas", "resumen de los últimos 400 mensajes": el
bridge arma el pedido con la charla entera (`resumen.js`) y un workflow aparte se lo pasa a
Groq, sin la personalidad ni las herramientas, que le sacaban lugar a la charla.

1. En n8n, creá un workflow nuevo e importá `workflow-resumenes.json`.
2. Elegí la credencial de Groq en los dos nodos **Groq (resumen...)**.
3. Activalo. El principal no se toca.

- Siempre sale igual: lo general, hasta 5 puntos por tema, lo que quedó abierto y un remate
  de CaDI. Si la charla fue seria, va sin remate.
- La charla se lee en tramos cortos (hasta 5), se toman notas de cada uno y con eso se escribe
  el resumen. 400 mensajes tardan entre 5 y 30 segundos; un día entero, uno o dos minutos, y
  CaDI reacciona con 👀 mientras lee. De los días anteriores que ya tienen su resumen diario
  (5.2) usa ese resumen.
- Los escribe `qwen/qwen3.8-27b`, que en Groq tiene cupo aparte: no le sacan lugar a las
  respuestas. Es un modelo "preview": si Groq lo retira, se cambia en `AJUSTES` (`resumen.js`),
  sin tocar n8n.
- No filtra temas: cuenta lo que se habló. Sí descarta las horas, los precios y los nombres
  que no estén en la charla.
- Si piden algo más ("resumen de hoy y armá una encuesta"), primero sale el resumen y después
  lo otro va al principal, solo.
- Si el workflow no está activo o la respuesta no sirve, el pedido va al principal, como antes.
- Para probarlo primero en un grupo, poné su id en `RESUMENES_SOLO_EN`. Vacío vale para todos.
- El bridge lo llama en la misma dirección que el principal, con `cadi-resumen` al final. Si lo
  tenés en otra, cargala en `N8N_RESUMEN_URL`. Si usás `N8N_WEBHOOK_TOKEN`, también lo manda acá:
  podés poner la misma credencial Header Auth en **Pedido del bridge**.

### 5.6 CADI Awards: los premios de fin de mes

Del 1 al 10 de cada mes, CaDI le manda al dueño (`AVISOS_JID`) por privado el borrador de los
Awards del mes que terminó. Al grupo van solo cuando él contesta *mandá los awards*, con cada
premiado etiquetado. No hay que importar nada en n8n: usa el workflow de los resúmenes (5.5).

**Activarlo:**

1. En el `.env`, poné en `AWARDS_GRUPO` el id del grupo (sale de <http://localhost:3001/grupos>) y en
   `AWARDS_ENSAYO` el del grupo de prueba. Mientras haya ensayo, nada llega al grupo real.
2. Reiniciá el bridge: `pm2 restart cadi-bridge`.
3. Escribile a CaDI por privado `awards`: te dice cuántos mensajes tiene, cuánto leyó, si falta charla
   y qué Awards de otros meses encontró en su memoria.
4. Cuando te guste cómo salen, borrá el valor de `AWARDS_ENSAYO` y reiniciá.

**Si los escribís vos** (o con otro modelo): mandáselos enteros por privado, empezando por el título
`CADI AWARDS — DICIEMBRE 2026`, con cada persona como `@Nombre`. Después, *mandá los awards*.

CaDI reconoce a cada uno por el nombre de WhatsApp, el de tu agenda o el apodo que usaste en un mes que ya
salió con etiquetas. Si no conoce a alguien, te pasa una lista numerada: contestale `awards Vale es 3` y
no se lo olvida.

**Lo que le podés contestar por privado:**

| Mensaje | Qué hace |
|---|---|
| `mandá los awards` | Los publica. Una sola vez por mes |
| `awards` | Cómo viene el mes |
| `awards de prueba` | Un ensayo con lo que leyó hasta hoy. Nunca va al grupo real |
| `awards sin 3` (o `sin 3 y 5`) | Saca esos premios |
| `awards sumá la fiesta del 31/10` | Busca eso en la charla del mes y escribe un premio |
| `awards de nuevo` | Los escribe otra vez |
| `awards Vale es 3` (o `es Valentina`) | Aprende a quién le decís `@Vale` |
| `awards con lo que hay` | No espera el chat exportado |
| los Awards enteros, escritos o corregidos por vos | Usa ese texto tal cual, aunque no haya borrador, y te dice a quién va a poder etiquetar. Sirve también copiado de un mensaje de WhatsApp. Un `@all` (o `@todos`) solo en su renglón sale como la etiqueta de WhatsApp para todo el grupo. Si son más de 32, CaDI tiene que ser administradora |

**El mes completo.** CaDI no ve lo que se escribe con la compu apagada: al volver, WhatsApp le manda
los mensajes atrasados, pero no hay forma de saber si son todos. Por eso anota cuándo estuvo
desconectada y, si al cerrar el mes puede faltar algo, te lo dice y te pide el chat exportado. En el
teléfono: el grupo → **Exportar chat → Sin archivos**, y le mandás ese archivo (`.txt` o `.zip`) por
privado, como documento. Suma solo lo que no tenía. Si no se lo mandás, a los 3 días los arma igual
y te avisa qué falta.

**Cómo evita inventar** ([`awards.js`](./awards.js)):

- Los números los cuenta el código: mensajes, récords, muletilla, palabra del mes, quién entró y salió.
- El modelo no escribe las citas: pone un número, y el bridge pega el mensaje original con quien lo
  dijo de verdad. Una cita que no está en la charla se descarta.
- Un número, una fecha o un nombre que no estén en el material hacen que se reescriba el premio.
- Si un premio repite con sus palabras lo que ya dice la cita, o habla de otro, se pide una versión más
  y queda la mejor.
- Lo que cuenta **entre** cita y cita no se puede comprobar así: hay que leerlo antes de mandarlo.
- Lo delicado (muertes, salud, familia) queda afuera y te avisa qué fue. Las puteadas no se tocan.

**El tono y las rachas** ("tricampeona") salen de los Awards de otros meses que están en la memoria
del grupo: en el código no hay nombres ni premios. Lo que va anotando queda en `data/awards/`, en tu
compu. No entra en la copia de seguridad: si se pierde, se vuelve a leer del mes.

**El cupo.** Leer un mes entero son unos 170.000 tokens, y Groq regala 200.000 por día en ese modelo.
Por eso lee cada día cuando termina (2 o 3 pedidos) y, si tiene que ponerse al día, no pasa de
`AWARDS_PEDIDOS_DIA` (30). Si alguien pide un resumen, los Awards esperan.

**Para ver cómo escribe el modelo sin usar la charla del grupo**, con n8n andando:

```bash
node probar-awards.js
```

Usa un mes inventado, no manda nada y no toca la memoria. Tarda unos 10 minutos, y deja en
`data/prueba-awards.txt` cada pedido con lo que contestó el modelo.

## 6. Memoria

El bridge guarda **todos** los mensajes de los chats donde está CaDI (no solo
los que le hablan a ella) en `data/cadi.db`, una base SQLite en tu compu.
Nunca se sube a GitHub (`data/` está en el `.gitignore`).

- **Corto plazo:** con cada mensaje para CaDI viajan los últimos 15 mensajes
  del chat (de hasta 12 horas atrás). Así sabe de qué se está hablando.
- **Resúmenes de un período:** si en un grupo le piden "CaDI resumen de las
  últimas 4 horas" (o "de hoy", "de anoche", "desde las 15", "de los últimos
  200 mensajes", "desde el último resumen", o "resumen desde acá"
  respondiendo a un mensaje; sin período, las últimas 3 horas), en vez de los
  últimos 15 mensajes viaja **todo ese período**, comprimido: sin stickers ni
  risas, con los mensajes seguidos de cada uno juntos y el espacio repartido
  para que no falte ningún tramo. Hasta `PERIODO_MAX_CARACTERES` (5.000,
  unos 1.200 tokens) y como mucho 7 días. Ver [`periodo.js`](./periodo.js). Con el
  workflow de resúmenes (5.5) va la charla entera, sin ese recorte.
- **Mediano plazo:** los resúmenes diarios (5.2).
- **Largo plazo:** las **notas** que el grupo le pide guardar y la herramienta
  **Buscar en el historial** (busca sin importar tildes ni mayúsculas; sin
  palabras clave trae todo lo que se habló en el rango, comprimido igual que
  los resúmenes de un período).
- Si alguien **edita** o **borra para todos** un mensaje, la memoria también
  lo cambia o lo borra.
- Quien no quiera que CaDI guarde sus mensajes: su JID en `MEMORIA_EXCLUIR`.
  Para que la memoria se limpie sola, `MEMORIA_DIAS` (por ejemplo, 180).

Conviene avisarle al grupo: lo que CaDI recuerda viaja a Groq (Estados
Unidos) cuando arma una respuesta, y la copia de seguridad (si la activás)
queda en tu Drive.

### Copia de seguridad semanal

Toda la memoria está en un solo archivo de esta compu. Con la copia activada,
el bridge guarda una vez por semana una **copia entera** en una carpeta que
Google Drive para escritorio sube solo. CaDI sigue andando mientras tanto, y si
la compu estuvo apagada el día que tocaba, la hace a los 2 minutos de arrancar.

**Activarla (una sola vez):**

1. Instalá [Google Drive para escritorio](https://support.google.com/drive/answer/10838124?hl=es-419)
   y entrá con tu cuenta. Es el que sube los archivos: CaDI solo los deja en
   una carpeta, así no hay que darle una clave de tu Drive.
2. Creá la carpeta `Copias de CaDI` en Documentos y, en las preferencias de
   Drive para escritorio, agregala para que se sincronice con Google Drive. No la
   compartas con nadie: ahí van los mensajes del grupo.
3. En el `.env`, poné la ruta de esa carpeta, sin comillas:

   ```
   RESPALDO_CARPETA=C:\Users\TuUsuario\Documents\Copias de CaDI
   ```

4. Reiniciá el bridge (`pm2 restart cadi-bridge`) y hacé la primera a mano, para
   no esperar y ver que todo anda:

   ```bash
   node respaldar.js
   ```

5. Entrá a [drive.google.com](https://drive.google.com), a **Computadoras**, y
   fijate que la copia esté ahí. Eso CaDI no lo puede comprobar: sabe que dejó
   el archivo en la carpeta, no que Drive lo haya subido.

**Qué pasa con las copias viejas.** Quedan las últimas 8 (`RESPALDO_COPIAS`).
Una más vieja se borra solo después de comprobar que **todo** lo que tiene está
en una más nueva: cada mensaje, nota, resumen y nombre. Si un día la base se
daña o se vacía, las copias siguientes no tienen lo de antes, así que la última
buena no se borra nunca, por más semanas que pasen. Lo que alguien borró a
propósito (un mensaje "para todos", una nota, o lo que limpia `MEMORIA_DIAS`)
no cuenta como perdido y desaparece de las copias con el tiempo.

- Lo que se borra de la carpeta también se borra de Drive, y queda 30 días en su
  papelera.
- Si la copia falla 3 veces seguidas, o si a la nueva le falta algo que la
  anterior tenía, CaDI te avisa por privado (`AVISOS_JID`). Cuándo fue la última
  se ve en <http://localhost:3001/health>, en `respaldo`.

### Volver a una copia

Sirve si se dañó la memoria o si mudás a CaDI a otra compu (en ese caso, primero
los pasos 1 y 2, y copiá el `.env`).

1. Apagá el bridge, para que no escriba mientras tanto: `pm2 stop cadi-bridge`.
2. Mirá qué copias hay. Si una vieja tiene algo que la más nueva no, lo dice:

   ```bash
   node restaurar-copia.js
   ```

3. Volvé a la que elijas, por su número (o con la ruta de un archivo bajado de
   Drive, entre comillas):

   ```bash
   node restaurar-copia.js 1
   ```

   Si la memoria actual tiene algo que esa copia no (por ejemplo, los mensajes
   de esta semana), no toca nada y te pregunta: con `--sumar` quedan las dos
   cosas juntas; con `--reemplazar`, la copia tal cual.
4. Prendé a CaDI: `pm2 start cadi-bridge`.

La memoria que había no se borra: queda en `data/antes-de-restaurar-<fecha>/`.
Cuando veas que todo anda, podés borrar esa carpeta.

### Cargar el historial de antes de que CaDI entrara

Lo que pasa desde que CaDI está en el grupo ya queda guardado solo. Para lo
anterior, se importa **una sola vez** el chat exportado:

1. En tu teléfono: el grupo → **⋮ → Más → Exportar chat → Sin archivos**.
   Guardá el archivo en la compu (si viene en un `.zip`, va así).
2. Con el bridge corriendo, desde esta carpeta:

   ```bash
   node importar-chat.js "C:\ruta\Chat de WhatsApp con Mi Grupo.txt" --grupo "Mi Grupo" --prueba
   ```

   `--prueba` muestra qué se importaría sin guardar nada. Si se ve bien,
   corré lo mismo sin `--prueba`.

Se puede repetir sin duplicar mensajes, y saltea lo que el bridge ya vio en
vivo. Si los nombres del archivo no coinciden con los de WhatsApp (el
export usa los nombres de tu agenda), la búsqueda por autor usa esos.

## 7. @todos

- Alguien escribe `@todos` (o `@all`) **sin hablarle a CaDI**: el bridge
  responde solo, citando el mensaje, con una frase de CaDI y una etiqueta
  invisible a todos (a cada uno le llega la notificación, sin llenar el chat
  de @). No pasa por n8n ni gasta Groq.
- Alguien le pide a CaDI un aviso con `@todos` o "avisales a todos": CaDI
  escribe el aviso y su respuesta etiqueta a todos.
- Entre dos convocatorias tienen que pasar 10 minutos (`TODOS_ESPERA_MIN`);
  si alguien lo intenta antes, CaDI reacciona con ⏳. Los admins no esperan.
- Si hablan **del** @todos ("¿funcionó el @todos?", "por usar el @all"), no
  cuenta como llamado: el bridge no etiqueta a nadie cuando la palabra viene
  justo después de un artículo o posesivo (el, del, al, un, ese, este, lo, tu,
  su, mi). Ver [`todos.js`](./todos.js).

Desde agosto de 2026 WhatsApp tiene su propio `@all` (en grupos de hasta 32
personas cualquiera lo puede usar; en grupos más grandes, solo admins).
Baileys 6.7.23 no reconoce esa mención nativa. Si en el grupo la usan y CaDI
también etiqueta (dos notificaciones), dejá en `PALABRAS_TODOS` solo `@todos`.

## Endpoints disponibles

| Endpoint | Body | Qué hace |
|---|---|---|
| `POST /send` | `{ to, text, quotedId?, esRespuesta? }` | Manda un mensaje (a un grupo o a una persona). `quotedId` cita ese mensaje. `esRespuesta: false` marca el aviso de error de n8n, que nunca etiqueta a todos. Cada `@número` (o `@Nombre` de un integrante conocido) se manda como etiqueta real, y la negrita de Markdown (`**así**`) se pasa a la de WhatsApp (`*así*`) |
| `POST /group/remove-participant` | `{ groupId, participants, motivo? }` | Saca gente del grupo (CaDI debe ser admin). Nunca saca a alguien de `ADMIN_JIDS` ni a CaDI |
| `POST /group/set-mode` | `{ groupId, mode }` | `mode: "announcement"` (solo admins escriben) o `"not_announcement"` |
| `POST /group/poll` | `{ chatId \| groupId, question, options, selectableCount? }` | Encuesta. `options`: array o string separado por `\|`, entre 2 y 12. `selectableCount`: cuántas se pueden elegir (1 si no se dice) |
| `POST /group/event` | `{ groupId, nombre, inicio, fin?, descripcion?, lugar? }` | Evento de WhatsApp. Fechas ISO; sin zona horaria, se asume la de Tucumán |
| `POST /group/mencionar-todos` | `{ groupId, messageId, isAdmin? }` | La respuesta de CaDI a ese mensaje etiqueta a todos |
| `POST /ubicacion` | `{ chatId, consulta }` | Busca el lugar en OpenStreetMap (primero en Tucumán) y manda el pin |
| `POST /imagen` | `{ chatId, prompt, solicitante?, isAdmin? }` | Genera una imagen (Cloudflare o Pollinations) y la manda |
| `POST /memoria/buscar` | `{ chatId, consulta?, desde?, hasta?, autor? }` | Busca en el historial de ese chat |
| `POST /memoria/nota` | `{ chatId, texto, autor? }` | Guarda una nota del chat |
| `POST /memoria/nota/borrar` | `{ chatId, id }` | Borra una nota |
| `GET /memoria/pendientes` | `?dias=30&limite=6` | Días sin resumir (para el workflow **CaDI - Resumen diario**) |
| `POST /memoria/resumen` | `{ chat, fecha, parte?, texto }` | Guarda el resumen de un día |
| `GET /intervenciones/pendientes` | `?forzar=agenda\|cumple\|aviso` | Qué tiene para decir CaDI ahora por su cuenta. `forzar` es para probar: no mira la hora y va al grupo de prueba |
| `POST /intervenciones/enviar` | `{ id, texto }` | Comprueba lo que escribió el modelo y, si está bien, lo manda |
| `GET /intervenciones/estado` | — | Qué cumpleaños entendió de la descripción y qué mandó |
| `GET /grupos` | — | Grupos donde está CaDI (id y nombre) |
| `GET /health` | — | `200` si WhatsApp está conectado; `503` si no. Incluye el estado de la memoria y de las imágenes |

El bridge escucha solo en tu compu (`127.0.0.1` y `::1`): los endpoints no
quedan expuestos a otras máquinas de tu red.

Las herramientas siempre responden HTTP 200 con `success` (true/false) y un
`resultado` en texto (`HECHO: ...` o `NO SE REALIZÓ. Motivo: ...`). Es a
propósito: si respondieran con un error HTTP, n8n lo trataría como una falla
del nodo y el agente podría no enterarse del motivo, y terminar diciendo que
la acción salió bien.

El payload que manda este bridge a n8n tiene esta forma (`from` es el JID
completo del remitente; dentro de grupos puede llegar como `...@lid`):

```json
{
  "isGroup": true,
  "groupId": "120363...@g.us",
  "chatId": "120363...@g.us",
  "from": "123456789012345@lid",
  "senderJid": "123456789012345@lid",
  "text": "CaDI, ¿quién trae el carbón?",
  "addressedToBot": true,
  "isAdmin": false,
  "mentionedJids": [],
  "messageId": "...",
  "timestamp": 1792450000,
  "pushName": "Ana",
  "etiquetarTodos": false,
  "etiquetarTodosEspera": null,
  "contexto": {
    "grupo": { "nombre": "Mi Grupo", "integrantes": 12 },
    "integrantes": [{ "nombre": "Juan", "mencion": "@123456789012345" }],
    "notas": [{ "id": 3, "texto": "El cumpleaños de Ana es el 12 de marzo" }],
    "resumenes": [{ "fecha": "2026-10-18", "texto": "Organizaron un asado..." }],
    "historial": [{ "cuando": "20:15", "nombre": "Juan", "texto": "El sábado asado en lo de Ana" }]
  }
}
```

## 8. Dejarlo corriendo sin interrupciones (PM2)

[PM2](https://pm2.keymetrics.io/) mantiene al bridge **y** a n8n corriendo en
segundo plano, sin ventanas de PowerShell abiertas, y los vuelve a levantar
solos si se caen. La configuración está en
[`ecosystem.config.cjs`](./ecosystem.config.cjs) (incluye la zona horaria de
Tucumán para n8n y que n8n solo atienda a esta compu).

Una sola vez:

```bash
npm install -g pm2
npm install -g n8n        # si hoy arrancás n8n con "npx n8n", esto lo reemplaza
```

Cada vez que quieras arrancar todo (desde esta carpeta):

```bash
pm2 start ecosystem.config.cjs
pm2 save
```

`pm2 save` guarda la lista de procesos **con su configuración**. `pm2 resurrect`
levanta lo último que guardaste, así que cada vez que cambies
`ecosystem.config.cjs` hacé `pm2 delete all`, `pm2 start ecosystem.config.cjs`
y `pm2 save`; si no, `resurrect` vuelve a la configuración vieja. El arranque
automático de abajo no usa `resurrect`: lee `ecosystem.config.cjs` cada vez.

### Que arranque sola al iniciar sesión en Windows

En Windows, PM2 no arranca solo. Y "Apagar" desde el menú Inicio, con el
inicio rápido de Windows (viene prendido), cierra la sesión: PM2, el bridge y
n8n se cortan aunque la compu "despierte" enseguida. La tarea **CaDI** del
Programador de tareas corre [`arrancar.cjs`](./arrancar.cjs) cada vez que
iniciás sesión: arranca con PM2 lo que no esté corriendo, sin abrir ventanas,
y anota qué hizo en `data/arranque.log`. Si ya estaba todo andando, no toca
nada.

Una sola vez, desde esta carpeta, en PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File .\instalar-arranque.ps1
Start-ScheduledTask -TaskName CaDI   # la arranca ya, sin cerrar sesión
```

Para sacarla: `Unregister-ScheduledTask -TaskName CaDI -Confirm:$false`.

| Para... | Comando (en PowerShell) |
|---|---|
| Apagar CaDI hasta la próxima vez que inicies sesión | `pm2 stop all` |
| Volver a prenderla sin cerrar sesión | `Start-ScheduledTask -TaskName CaDI` |
| Reiniciarla (por ejemplo, después de cambiar el `.env`) | `pm2 restart all` (o solo `pm2 restart cadi-bridge`) |
| Que deje de arrancar sola | `Disable-ScheduledTask -TaskName CaDI` (y `pm2 stop all` si está prendida) |
| Que vuelva a arrancar sola | `Enable-ScheduledTask -TaskName CaDI` |
| Ver si está andando | `pm2 status`; qué hizo la tarea, en `data/arranque.log` |

Para prenderla conviene `Start-ScheduledTask` antes que `pm2 start`: así PM2
queda colgado de la tarea y no de la terminal desde la que lo corriste.

Arrancada así, CaDI tampoco depende de la terminal (ni de la app) desde la
que se corrió `pm2 start`: si la cerrás, sigue andando. Lo que no cubre es la
compu apagada o suspendida: mientras esté así, CaDI no contesta (y
Healthchecks avisa).

Comandos útiles:

| Comando | Qué hace |
|---|---|
| `pm2 status` | Muestra si `cadi-bridge` y `n8n` están `online`, cuánta RAM usan y cuántas veces se reiniciaron |
| `pm2 logs cadi-bridge` | Ver los logs del bridge en vivo (Ctrl+C para salir; el bridge sigue corriendo) |
| `pm2 restart cadi-bridge` | Reiniciar el bridge (por ejemplo, después de cambiar el `.env`) |
| `pm2 stop all` | Apagar todo |

> Si es la primera vez y hay que escanear el QR, hacelo con `npm start`
> (en la terminal se ve mejor), cortá con Ctrl+C y recién ahí usá PM2.
> Nunca dejes `npm start` abierto **y** PM2 a la vez: serían dos bridges con
> la misma sesión y WhatsApp los echa a los dos (el bridge lo detecta y frena).

### Aviso por mail si CaDI se cae (Healthchecks.io)

PM2 levanta lo que se cae, pero no se entera si la compu se apaga, si se corta
internet o si hay que volver a escanear el QR. Para eso, el bridge le avisa a
[Healthchecks.io](https://healthchecks.io) (plan Hobbyist, gratis) cada 5
minutos que WhatsApp y n8n andan. Si los avisos dejan de llegar, te llega un mail.

1. Creá una cuenta gratis en Healthchecks.io.
2. **Add Check** → **Period** 5 minutos, **Grace** 10 minutos → copiá la
   **ping URL** (`https://hc-ping.com/...`).
3. En **Integrations**, fijate que esté tu mail (viene el de la cuenta).
4. Pegá la URL en el `.env`: `HEALTHCHECK_URL=https://hc-ping.com/...` y hacé
   `pm2 restart cadi-bridge`. Al minuto, el check pasa a **up**.

Cómo avisa:
- **Compu apagada, sin internet o bridge caído:** no llegan avisos y, vencido
  el plazo (5 + 10 minutos), Healthchecks te escribe.
- **WhatsApp desconectado o n8n sin responder:** el bridge no dice "estoy bien".
  Si sigue así 3 chequeos seguidos (~15 min), manda el motivo y te llega el mail
  enseguida. Un corte corto no avisa.
- **Hay que volver a escanear el QR** (`/health` dice `detenido`): avisa en el
  primer chequeo, porque eso no se arregla solo.
- Cuando todo vuelve a andar, Healthchecks te avisa que CaDI volvió. Su panel
  guarda el historial de caídas, que sirve para contar los días seguidos sin
  cortes.

### Qué hace el bridge cuando algo falla

- **Se corta WhatsApp:** reconecta solo, esperando 2s, 4s, 8s... hasta 60s
  entre intentos. Si queda trabado "conectando" más de 2 minutos, un
  vigilante (watchdog) fuerza un intento nuevo.
- **n8n pide responder mientras WhatsApp reconecta:** `/send` espera hasta
  20s a que vuelva la conexión antes de dar error.
- **n8n está caído o arrancando:** el mensaje se reintenta durante ~1 minuto
  (a los 3s, 10s, 20s y 30s) antes de descartarlo.
- **Le escriben muchas veces seguidas:** Groq acepta 8.000 tokens por minuto en
  cada modelo (`GROQ_TOKENS_POR_MINUTO`) y una respuesta pide unos 3.800. Cada
  pedido reserva su turno ([`turnos.js`](./turnos.js)): los primeros cuatro salen
  enseguida y los demás esperan unos segundos, en orden. Si un pedido tuviera
  que esperar más de 2 minutos, no se contesta y queda anotado en el log.
- **Mensajes viejos tras un corte:** no se contestan los de más de 5 minutos
  (`MAX_ANTIGUEDAD_SEG`), pero sí se guardan en la memoria.
- **Logout o sesión abierta en otro lado:** no reintenta (no tiene sentido);
  `/health` responde `"detenido"` con el motivo. PM2 lo sigue mostrando
  `online` (el proceso está vivo), pero CaDI no recibe nada: si no contesta,
  mirá `pm2 logs cadi-bridge` antes que nada.

## 9. Pruebas automáticas

```bash
npm test
```

Corren con el test runner de Node, sin WhatsApp, sin n8n, sin claves y sin
`npm install`. Cubren la lógica que está en módulos aparte: cuándo le hablan a
CaDI, permisos del privado, períodos y resúmenes, agenda e intervenciones,
turnos, formato, copia de seguridad y arranque. Lo que depende de WhatsApp de verdad se prueba a
mano en un grupo de prueba, con la lista de
[`docs/pruebas-grupo.md`](../docs/pruebas-grupo.md).

## Recordatorios importantes

- **CaDI tiene que ser admin del grupo** para que `remove-participant` y
  `set-mode` funcionen — lo promovés vos manualmente desde la app, una vez
  que el número ya esté agregado como miembro normal.
- Para sacar a alguien, el admin tiene que **etiquetarlo con @** en el mismo
  mensaje (por ejemplo: `@CaDI sacá a @Juan`).
- Los **eventos** se arman a mano (Baileys 6.7.23 no los trae), copiando el
  formato de Baileys 7. Probalo primero en el grupo de prueba.
- Si te desloguean (en el log: `statusCode: 401` y "Sesión desvinculada"),
  hay que borrar `auth_info_baileys/` y volver a escanear el QR desde cero:
  `pm2 delete all`, borrar la carpeta (`rm -rf auth_info_baileys` en Git Bash,
  `Remove-Item -Recurse -Force auth_info_baileys` en PowerShell), `npm start`,
  escanear, Ctrl+C, `pm2 start ecosystem.config.cjs` y `pm2 save`. La memoria
  (`data/`) no se toca.
- WhatsApp desvincula los dispositivos si el teléfono principal de CaDI pasa
  mucho tiempo sin conectarse: abrí WhatsApp Business de CaDI cada tanto.
