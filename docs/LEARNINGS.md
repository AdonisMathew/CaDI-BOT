# Aprendizajes y problemas resueltos

Registro honesto de los problemas encontrados durante el desarrollo, cómo
se diagnosticaron y cómo se resolvieron. Se deja documentado porque el
proceso de debugging es tan parte del proyecto como el resultado final.

## Track 1 — Cloud API / Meta / n8n

**Mensajes que no llegaban al webhook, sin error visible**
Síntoma: el mensaje figuraba como "entregado" en WhatsApp, pero no
generaba ninguna ejecución en n8n — silencio total, sin logs ni errores.
Causa: la WABA no estaba suscripta a la app (`subscribed_apps` vacío).
Se confirma con `GET /{WABA_ID}/subscribed_apps` vía Graph API Explorer, y
se soluciona con el mismo endpoint en `POST`. Es un paso fácil de saltear
porque no aparece como obligatorio en ningún lado del flujo guiado de
Meta.

**Mensajes entrantes de números no registrados**
Comprobado empíricamente: los mensajes que *inicia* el usuario (customer-
initiated) no requieren que el número esté precargado en ninguna lista de
destinatarios, incluso con la app en modo Development — solo aplica esa
restricción a mensajes que inicia el negocio primero.

**Restricción de cuenta de Meta Business (#2655121)**
Se resolvió cambiando la URL del Business Profile.

**Dashboard de Meta reorganizado (2026)**
La configuración de webhooks dejó de estar en un menú directo
"WhatsApp → Configuration" y pasó a `Use Cases → Customize → Step 2
Production Setup → Configure Webhooks`.

**Nodos duplicados en n8n tras reimportaciones**
Cada reimportación del workflow generaba copias con nombres incrementados
(`Webhook1 1`, `Webhook2`, etc.), la mayoría quedando desactivadas. Causó
confusión sobre cuál era la cadena realmente activa — se identificó
comparando qué nodos no tenían la etiqueta "(Deactivated)" y coincidían
con los nombres de la arquitectura documentada.

**La URL de ngrok cambia en cada reinicio**
Hay que actualizar el Callback URL en Meta al empezar cada sesión de
trabajo si no se paga un dominio fijo de ngrok.

**El modelo del Track 1 dejó de existir**
Groq dio de baja `llama-3.3-70b-versatile` el 16/08/2026 y recomienda
`openai/gpt-oss-120b` en su lugar. El workflow de la Cloud API sigue
pidiendo el modelo viejo, así que para volver a correrlo hay que cambiarlo en
el nodo del modelo. Lección: un modelo gratis tiene fecha de vencimiento, y
conviene revisar de vez en cuando la página de deprecaciones del proveedor.

## Decisión de arquitectura: por qué se pasó a Baileys

La limitación central: un número de la Cloud API no puede ser agregado
como participante de un grupo de WhatsApp ya existente — ni la app en
modo Live ni la Groups API de 2026 lo resuelven para este caso de uso
(grupo ya creado, no uno nuevo vía API). Se evaluaron tres alternativas:

1. Usar un link `wa.me` para que la gente le hable a CaDI 1 a 1 desde el
   grupo (descartada — no es "vivir en el grupo").
2. Groups API oficial de Meta (descartada — requiere cuenta de negocio
   verificada y grupos creados desde cero, no el grupo real existente).
3. Baileys, protocolo no oficial (elegida — con el trade-off de riesgo
   de ban asumido conscientemente, ver `baileys-track/README.md`).

## Track 2 — Baileys

**Vulnerabilidad de seguridad en una versión de la librería**
La versión más reciente al momento de instalar (`6.17.16`) tenía una
vulnerabilidad conocida que permite falsificar el remitente de un
mensaje — relevante porque el proyecto depende de verificar el remitente
para el chequeo de administrador. Se fijó la versión en `6.7.23`
(estable y parcheada) en vez de instalar la última disponible sin
chequear.

**Registro del número sin depender de un segundo teléfono físico**
WhatsApp Business puede instalarse como segunda app en el mismo
teléfono que ya tiene WhatsApp personal (números distintos, apps
distintas, sin conflicto). Permite usar el propio celular para el
registro inicial del número nuevo, insertando la SIM solo durante esos
minutos.

**El remitente ya no llega como número de teléfono (`@lid`)**
Síntoma: el nodo IF Admin nunca reconocía al administrador. El campo
`from` traía un número largo que no era el teléfono de nadie.
Causa: WhatsApp identifica cada vez más a las personas con un *Linked ID*
(`123456789012345@lid`) en lugar de `549...@s.whatsapp.net`, sobre todo
en grupos y por privacidad. En Baileys `6.7.23` no hay una forma confiable
de traducir un `@lid` al número real.
Solución: no traducirlo. Se comprobó que el `@lid` de cada persona es el
mismo en el grupo y en privado, así que se usa directamente como
identificador. La lista de admins vive en `ADMIN_JIDS` del `.env` (fuera de
GitHub), y para obtener cada valor alcanza con mirar el `senderJid:` que
imprime el bridge.
Actualización (noviembre 2026): sí había forma de unir las dos caras de cada
persona; ver *Las dos caras de cada persona: número y LID*, más abajo.

**Expresiones de n8n sin `{{ }}`: se comparan como texto literal**
Síntoma: las condiciones del IF Admin daban siempre `false`, por más que
el número fuera el correcto.
Causa: la condición estaba escrita como `=$('Webhook1').item.json...`,
sin llaves. Sin `{{ }}`, n8n no evalúa nada: compara el *texto*
`"$('Webhook1')..."` contra el número. Además, las dos salidas del IF iban
al mismo nodo, así que el nodo no decidía nada.
Regla: en un campo en modo expresión, todo lo que se quiere evaluar va
entre `{{ }}`. Lo que queda afuera es texto fijo.

**El nodo Webhook de n8n envuelve el JSON bajo `body`**
El payload del bridge (`text`, `from`, etc.) se lee como
`$json.body.text`, no `$json.text`. Varias expresiones daban `undefined` en
silencio: el modelo recibía el mensaje vacío y solo los resultados de la
búsqueda, y por eso respondía mezclando la personalidad con información
que nadie había pedido.

**Búsqueda web en cada mensaje**
Síntoma: CaDI buscaba en internet hasta para responder un "hola".
Causa: la cadena era lineal (IF Admin → Tavily → modelo), así que la
búsqueda corría siempre.
Solución: pasar a un nodo **AI Agent** con Tavily conectado como
*herramienta* (HTTP Request Tool). El modelo decide si buscar, guiado por
la *Tool Description*, y arma la consulta con `$fromAI()`. Un saludo ya no
dispara ninguna búsqueda; una pregunta por el clima, sí.

**Markdown en WhatsApp**
`openai/gpt-oss-120b` escribe en Markdown (`**negrita**`), pero WhatsApp
usa un solo asterisco (`*negrita*`), así que se veían asteriscos sueltos.
Se resolvió con una regla de formato en el prompt del sistema. Una regla en
el prompt baja el problema, pero no lo elimina: en diciembre de 2026 todavía
se colaba en resúmenes y listas (4 de 227 respuestas), así que el bridge
convierte `**` en `*` antes de enviar (`formato.js`).

**CaDI respondía todos los mensajes del grupo**
El bridge reenviaba a n8n cualquier mensaje. Ahora calcula
`addressedToBot`: en grupos solo vale `true` si la etiquetan con @ (se
compara tanto su número como su `@lid`), si responden a un mensaje suyo o
si la nombran. Para el nombre se usa un límite de palabra (`\bCaDI\b`),
así "cadista" no la activa. En privado siempre responde (desde noviembre de
2026, solo a quien tiene permiso: ver *El privado era un riesgo*). Desde
diciembre de 2026 el nombre cuenta solo como llamado: ver *"Sale cadi" no
es hablarle a CaDI*.

**Los permisos los decide el sistema, no el modelo**
Al principio el nivel de acceso era una etiqueta dentro del prompt, y el
modelo "decidía" si obedecer. Para charlar alcanza, pero no para acciones
reales: un modelo se puede convencer con un "soy Adonis desde otro número".
Diseño final, en capas:
1. El bridge marca `isAdmin` según `ADMIN_JIDS`.
2. Un IF en n8n manda a los admins a un agente con herramientas de
   administración, y al resto a otro agente que no las tiene. Aunque
   alguien engañe al modelo, no hay con qué ejecutar la acción.
3. El modelo no elige a quién sacar: se usa la lista de personas
   etiquetadas en el mensaje, que viene de WhatsApp.
4. El bridge nunca saca a un admin ni a CaDI, aunque se lo pidan.
En las pruebas, la capa 4 frenó dos expulsiones de administradores.

**`localhost` en Windows apunta a IPv6**
Síntoma: después de hacer que el bridge escuchara solo en `127.0.0.1`
(para no exponerlo a la red), n8n devolvía *"The service refused the
connection"*.
Causa: en Windows con Node moderno, `localhost` se resuelve primero a `::1`
(IPv6), y el bridge solo atendía IPv4.
Solución: escuchar en las dos direcciones locales, `127.0.0.1` y `::1`.

**El agente decía "listo" aunque la acción hubiera fallado**
Síntoma: al pedirle sacar a un administrador, CaDI respondía que lo había
hecho. Nadie salió del grupo (la protección funcionó), pero la respuesta
era falsa.
Causa: el bridge respondía con errores HTTP (400). n8n trata eso como una
falla del nodo, y el agente probablemente no recibía el motivo, así que
inventaba el resultado.
Solución: los endpoints de grupo responden siempre HTTP 200 con
`success` y un `resultado` explícito (`HECHO: ...` / `NO SE REALIZÓ.
Motivo: ...`), y el prompt prohíbe afirmar una acción sin un `HECHO`
recibido en ese mismo mensaje. Lección general: en un agente, lo que
devuelve una herramienta tiene que ser imposible de malinterpretar.

**Etiquetas que se veían como números**
Para que una etiqueta se muestre con el nombre de la persona, no alcanza
con escribir `@123456` en el texto: el mensaje tiene que incluir también
la lista `mentions` con el JID. Sin eso, WhatsApp muestra el número crudo.
El bridge ahora recuerda los JIDs que ve pasar (remitentes, etiquetados y
admins) y arma `mentions` en `/send` a partir de cada `@número` del texto.

**El workflow exportado de n8n tiene secretos**
Un `workflow.json` exportado desde n8n incluye la API key de Tavily y otros
datos reales. La versión del repo los tiene reemplazados por `XXX`. Antes
de actualizar el repo local hay que revisar `git status`, y si el workflow
aparece modificado, respaldarlo fuera de la carpeta del repo y descartar el
cambio con `git restore`. Nunca commitearlo.

**El bridge "se trababa" después de cualquier microcorte**
Síntoma: CaDI dejaba de contestar de golpe y había que reiniciar el bridge
a mano. Causa: al reconectar, la función de arranque creaba un socket de
WhatsApp nuevo *y* intentaba levantar otro servidor Express en el mismo
puerto. Ese segundo servidor fallaba en silencio (`EADDRINUSE`, que Express
5 le pasa al callback de `listen` en lugar de lanzarlo), así que seguía
atendiendo el primero, cuyas rutas apuntaban al socket **viejo, ya cerrado**.
Resultado: después de la primera reconexión, `/send` intentaba mandar por una
conexión muerta. Se resolvió creando el servidor HTTP una sola vez y haciendo
que siempre use el socket actual, más reconexión con espera creciente,
watchdog y reintentos hacia n8n.

**Ventanas de consola en Windows que congelan procesos**
Si hacés clic dentro de una ventana de PowerShell/CMD con "Edición rápida"
activada, la consola entra en modo selección y **pausa** al proceso que
escribe en ella hasta que apretás Enter o Esc. Con n8n o el bridge corriendo
en esa ventana, parece que "se perdió la conexión". Correr ambos con PM2
(sin ventana) elimina el problema.

## Memoria y herramientas (octubre 2026)

**La memoria no entra "pegando el chat" en el prompt**
Groq gratis permite 8.000 tokens por minuto con `gpt-oss-120b`, y un chat de
meses son cientos de miles. Como CaDI ya está en el grupo, el bridge guarda
cada mensaje en una base SQLite local (`node:sqlite`, incluido en Node 22.13+,
sin dependencias) y le pasa al modelo solo lo útil: los últimos mensajes, las
notas, los resúmenes de días anteriores y, cuando hace falta, una búsqueda en
el historial (FTS5, sin distinguir tildes ni mayúsculas). La exportación del
chat se usa una sola vez, para cargar lo que pasó antes de que CaDI entrara.

**Los tokens cacheados no cuentan para el límite de Groq**
Groq cachea el comienzo de cada pedido en `gpt-oss` y esos tokens no cuentan
para el límite por minuto. Por eso el prompt se partió en dos: la personalidad
y las reglas van fijas en el *system message* (y las definiciones de las
herramientas, que van justo después, también quedan fijas), y todo lo que
cambia — fecha, conversación reciente, notas — va en el mensaje del usuario.
Si la hora estuviera al principio del prompt, cada pedido invalidaría el caché.

**`reasoning_effort` en un modelo que n8n no reconoce**
El nodo de OpenAI de n8n solo muestra "Reasoning Effort" para modelos de OpenAI
(o1, o3, gpt-5). Para `openai/gpt-oss-120b` se pasa igual con *Options → Extra
Body*: `{ "reasoning_effort": "low" }`. Menos razonamiento = menos tokens y
respuestas más rápidas; para que no se equivoque con "el sábado", el contexto
trae la fecha de los próximos 7 días ya calculada.

**n8n le cambia el nombre a las herramientas con tildes**
El modelo ve cada herramienta con el nombre del nodo, pero n8n reemplaza todo
lo que no sea `a-z`, `0-9`, `_` o `-` por `_`: "Enviar ubicación" llegaría como
`Enviar_ubicaci_n`. Por eso el nodo se llama "Enviar ubicacion".

**Una herramienta conectada a dos agentes**
En n8n un mismo nodo de herramienta (o de modelo) se puede conectar a varios
agentes. Las herramientas comunes quedan en una sola copia; las de admin siguen
conectadas solo al agente de admins, que es la barrera de seguridad real.

**Eventos con una versión de Baileys que no los trae**
Baileys 6.7.23 no sabe armar eventos de WhatsApp (los agregó la 7, todavía en
release candidate), pero su `WAProto` sí tiene `EventMessage`. Se arma igual
que en Baileys 7: el mensaje con una `messageSecret` de 32 bytes (con la que
WhatsApp cifra las confirmaciones de asistencia) y `relayMessage` con el
atributo `type: event` y el nodo `<meta event_type="creation">`.

**El `@all` nativo de WhatsApp (agosto 2026)**
WhatsApp agregó su propia mención a todos (`contextInfo.nonJidMentions`), pero
ese campo no existe en el `WAProto` de Baileys 6.7.23, así que no se puede
detectar ni mandar. CaDI etiqueta a todos a la vieja usanza: la lista de
integrantes del grupo en `mentions`, sin escribir los @ en el texto.

**Probar n8n de verdad sin gastar cuota**
Para validar el workflow se levantó un n8n 2.43 local con un "Groq" simulado
(un servidor compatible con la API de OpenAI que decide qué herramienta llamar)
y el bridge real con un WhatsApp simulado que usa las funciones de Baileys para
armar los mensajes. Así se probó la cadena completa — mensaje, contexto,
agente, herramienta, respuesta — incluido el modelo de respaldo ante un 429.

**"Online" en PM2 no quiere decir conectado a WhatsApp**
Después de 13 días sin correr el bridge, la sesión de CaDI apareció
desvinculada: cada arranque terminaba con `statusCode: 401` ("Sesión
desvinculada") y el bridge dejaba de reintentar, a propósito. PM2 lo seguía
mostrando `online` porque el proceso estaba vivo, pero no entraba ningún
mensaje. Se resolvió borrando `auth_info_baileys/` y volviendo a escanear el QR.
El síntoma que lo delató sin abrir los logs: la memoria (`data/cadi.db`) no
había guardado ni un mensaje.

**`pm2 resurrect` levanta lo último guardado con `pm2 save`**
Después de cambiar `ecosystem.config.cjs`, n8n volvió a arrancar con la
configuración vieja porque `resurrect` restaura la lista de procesos (con sus
variables de entorno) tal como estaba en el último `pm2 save`. Cada cambio de
configuración: `pm2 delete all`, `pm2 start ecosystem.config.cjs`, `pm2 save`.

**Importar el historial: dos años en un minuto**
El chat exportado del grupo (129.417 mensajes, desde junio de 2024) se importó
de una vez con `importar-chat.js`: 125.342 guardados. Los salteados son los
que el bridge ya había visto en vivo y los mensajes idénticos de la misma
persona en el mismo minuto (por ejemplo, varias fotos seguidas), porque el
export de Android no trae segundos. La búsqueda sigue siendo instantánea
gracias al índice FTS5.

## Seguridad y estabilidad (noviembre 2026)

**Quince días caída sin que nadie se enterara**
Síntoma: CaDI no contestaba y se sospechaba que había vencido el QR. No era
eso: el bridge estuvo apagado del 20/10 al 4/11. Ningún archivo de la sesión
cambió en ese lapso y, al volver, reconectó sola, sin pedir QR.
Causa: en Windows, PM2 no arranca solo al prender la compu, y nadie se entera
de una caída si para saberlo hay que mirar `pm2 status` o `/health`.
Solución: un aviso que funcione aunque nadie mire. El bridge le avisa a
Healthchecks.io (gratis) cada 5 minutos que WhatsApp y n8n andan; si deja de
avisar, llega un mail. Un monitor que consulta desde afuera (tipo UptimeRobot)
no sirve acá, porque el bridge solo escucha en la compu: con este modelo el
aviso sale de adentro hacia afuera y funciona detrás del router. Para no
alarmar por un corte de un minuto, el motivo de la falla se manda recién a la
tercera falla seguida, salvo que haya que escanear el QR, que no se arregla
solo. Al volver entraron unos 2.500 mensajes atrasados: quedaron en la memoria
y no se contestaron, tal como estaba previsto (`MAX_ANTIGUEDAD_SEG`).

**El privado era un riesgo, pero no el que parecía**
La idea era cerrar el privado para que nadie pudiera sacarle a CaDI lo que se
habló en el grupo. Al revisar el código apareció que eso ya era imposible: la
memoria está separada por chat, y el `chatId` de las herramientas sale del
mensaje, no del modelo. El riesgo real era otro: cualquiera con el número de
CaDI podía gastar la cuota gratis de Groq (1.000 pedidos y 200.000 tokens por
día) y la de imágenes, sin que nadie se enterara. Solución: el bridge frena el
privado de quien no es admin **antes** de n8n, así que no gasta ni un token.
Le contesta una negativa fija una sola vez, le avisa al dueño quién fue y qué
escribió, y si la persona insiste no pasa nada más durante 12 horas. Lección:
antes de levantar una barrera, conviene ver qué está protegiendo de verdad,
porque eso define dónde ponerla.

**Las dos caras de cada persona: número y LID**
En septiembre se dio por hecho que Baileys 6.7.23 no podía unir un `@lid` con
un número de teléfono. Revisando su código apareció que sí trae pistas: la
clave de cada mensaje incluye `senderPn`/`participantPn` cuando WhatsApp los
manda, y la info de cada grupo trae el `jid` (número) y el `lid` de cada
integrante. El bridge junta esos pares (carga la info de los grupos apenas
conecta) y `ADMIN_JIDS` acepta cualquiera de las dos caras. Lo usan el chequeo
de admin, la protección de *Sacar del grupo* y `MEMORIA_EXCLUIR`. En los grupos
de CaDI aparecieron 16 pares: WhatsApp no muestra el número de todos, así que
sigue siendo más seguro cargar la cara con la que cada admin llega (el log la
muestra en `identidades`).

**Probar el bridge sin WhatsApp: cambiar un import**
`index.js` arranca y se conecta apenas se carga, así que no se puede probar
por partes sin tocarlo. Lo que se hizo: un *hook* de módulos de Node
(`module.register`) que, solo para `index.js`, cambia `import 'baileys'` por un
archivo que reexporta la Baileys real (para armar mensajes de verdad) pero con
un socket falso, más un n8n y un Healthchecks falsos. Así se probaron 20
escenarios del bridge entero, sin un solo cambio en el código de producción.
La lógica nueva quedó además en un módulo aparte (`privado.js`) con pruebas
propias (`npm test`).

**Probar dos PR juntos antes de mergear**
Los PR del privado y del aviso de caídas apuntaban a la misma rama. Para no
mergear a ciegas, se probaron juntos en una rama local de prueba
(`git switch -c prueba origin/...`, un `git merge --no-edit` por cada PR) y
se mergearon en GitHub recién cuando anduvieron. El `--no-edit` evita que Git
abra el editor para el mensaje del merge.

## Uso real (diciembre 2026)

**"Sale cadi" no es hablarle a CaDI**
Síntoma: CaDI se metía en charlas que no eran para ella. El 8/12 contestó 22
veces en 9 minutos y el grupo se quejó ("Desactiven esta acá q se mete en
todo", "No era para ti"). Del 3 al 8 de diciembre, 21 de sus 62 respuestas
fueron a mensajes que no le hablaban.
Causa: en el grupo, "cadi" también es la salida ("Sale cadi", "vamos al
Cadi", "CADI AWARDS"), y alcanzaba con que la palabra apareciera en
cualquier parte. Además, responder a un mensaje suyo la activaba aunque la
respuesta etiquetara a otra persona.
Datos que definieron la regla: de 101 mensajes en vivo que empezaban con el
nombre, casi todos eran pedidos ("CaDI resumen"); de los 83 que la nombraban
en otra posición, casi ninguno lo era. Una pregunta que termina en "cadi?"
sí suele ser para ella, salvo después de un artículo ("¿vamos al cadi?").
Solución (`aludida.js`, con pruebas): en un grupo cuenta la @mención, la
respuesta a un mensaje suyo sin etiquetar a nadie más, y el nombre como
llamado: al principio, después de una coma al final o en una pregunta.
Aplicada a las 80 respuestas que guardaba n8n, la regla corta 17: 14 a
mensajes que no le hablaban y 3 chicanas dirigidas a ella ("Te odio
cadi"); ningún pedido real. El nombre suelto al final ("Resumen CaDI") deja
de contar, porque no se distingue de "Te odia CaDI" sin entender la frase.
El log de cada mensaje guarda ahora el `motivo` (etiqueta, respuesta,
nombre o privado), para medir la regla con datos.

**"Resumen de las últimas 4 horas" resumía los últimos minutos**
Síntoma: a "CaDI resumen de las últimas 4 horas", CaDI contestaba con lo
último que se había dicho. Pedidos así son lo que más le piden: 22 en el
historial, casi todos "CaDI resumen" o "de las últimas N horas".
Causa: en 85 respuestas (del 3 al 12 de diciembre) el modelo no llamó nunca a
Buscar en el historial, aunque el prompt se lo pedía: resumía con los 15
mensajes que viajan en el contexto. Y cuando la herramienta se usaba sin
palabras clave, traía los últimos 150 mensajes del rango recortados desde el
final: de 4 horas quedaban los últimos minutos.
Solución (`periodo.js`, con pruebas): el bridge reconoce el pedido y su
período ("de hoy", "de anoche", "desde las 15", "los últimos 200 mensajes",
"desde el último resumen"; sin período, 3 horas) y manda **todo** ese lapso
en lugar de la conversación reciente, comprimido: sin stickers ni risas,
juntando los mensajes seguidos de cada persona y repartiendo el espacio por
tramos de tiempo, para que no falte ninguno. Reconoce los 22 pedidos reales,
y no frases como "Resumen: Fulana sale a bailar" (alguien que resume) o
"resumime la peli". Un período real de 3 horas con 700 mensajes queda en
unos 4.500 caracteres (~1.100 tokens), comprimido en 6 ms. Buscar en el
historial sin palabras clave usa la misma compresión.
Lección: si el modelo no usa una herramienta para algo que se pide siempre
igual, conviene que el bridge le alcance el dato en vez de insistir en el
prompt.

**Un chiste de datos inventados termina inventando datos**
Síntoma: a "¿qué equipo argentino tiene más penales a favor desde el 2000?",
CaDI contestó con un porcentaje inventado: 73,4 %. Repitió la misma cifra en
otra pregunta de verdad.
Causa: la personalidad tenía como recurso de humor "un dato inventado
absurdo y preciso (73,4 %)". El modelo no distingue cuándo una cifra es
chiste, y copió el ejemplo tal cual. Además, Buscar en internet decía "NO la
uses para preguntas generales": justo las que terminaba inventando.
Solución: se sacó ese recurso, el prompt prohíbe inventar cifras y
resultados "ni siquiera en broma", y la búsqueda en internet se pide para
cualquier dato del mundo que no sepa con certeza o que pueda haber cambiado.

**"Apagar" no apaga: cierra la sesión, y PM2 se va con ella**
Síntoma: CaDI estuvo caída del 12/12 a las 03:34 al 14/12 a las 15:01, sin un
error en ningún log. Parecía que PM2 se había muerto solo.
Causa: la notebook se apagó desde el menú Inicio. Con el inicio rápido de
Windows, "Apagar" cierra la sesión del usuario (y todo lo que corre en ella:
PM2, el bridge y n8n) e hiberna el resto, así que la hora de arranque del
sistema no cambia y parece que la compu nunca se reinició. Al prenderla, nada
volvía a levantar a CaDI. Los eventos de Windows (Kernel-Power 42 justo
después de un User32 1074) lo muestran. Del 1 al 14 de diciembre la notebook
estuvo prendida el 23 % del tiempo, y CaDI corrió solo en una quinta parte de
ese rato.
Solución: la tarea **CaDI** del Programador de tareas corre `arrancar.cjs` al
iniciar sesión, que arranca con PM2 lo que falte (lee `ecosystem.config.cjs`,
no depende de `pm2 save`). Así CaDI está siempre que la notebook esté prendida.
Para que esté siempre, la compu tiene que quedar prendida (o CaDI tiene que
correr en otra máquina).

**Una ventana vacía que no hay que cerrar: "n8n task-runner"**
Síntoma: desde que CaDI arranca con la tarea, queda abierta una ventana de
terminal vacía llamada "n8n task-runner".
Causa: n8n corre los nodos Code (como Armar contexto) en un proceso aparte, el
task runner, y lo lanza sin `windowsHide`. Antes PM2 se arrancaba desde una
terminal y nadie lo notaba. Ahora arranca desde la tarea y n8n queda sin
consola, así que Windows le abre al runner una ventana propia. Cerrarla corta
el runner.
Solución: `ocultar-ventanas.cjs`, que PM2 carga antes que n8n (`node_args`),
hace que todo proceso que lance n8n arranque sin ventana. Probado con un
proceso armado igual que PM2: la consola queda oculta y no aparece ninguna
ventana.

**Un resumen diario a las 4 de la mañana en una compu que se apaga a la noche**
Síntoma: CaDI no tenía resúmenes de ningún día desde el 29/11. Faltaban 14
días del grupo (28 bloques).
Causa: el workflow corría a las 4 AM, y a esa hora la notebook casi siempre
está apagada; en un mes corrió dos veces. n8n no recupera las corridas que se
perdieron con la compu apagada. Además, un día ya contaba como resumido con
que tuviera la primera parte: si una tanda se cortaba a mitad de un día largo,
el resto de ese día no se resumía nunca.
Solución: corre cada hora, mira 30 días para atrás y hace hasta 6 bloques por
vez; el bridge entrega solo las partes que faltan de cada día. Si no hay nada
pendiente, la corrida no llama a Groq.

**Diez pedidos en un minuto agotan los dos modelos**
Síntoma: en una ráfaga del 17/12, CaDI contestó dos veces "Mis circuitos no
lograron completar el procesamiento".
Causa: Groq acepta 8.000 tokens por minuto en cada modelo y una respuesta pide
unos 3.600 (3.800 con la personalidad del 18/12). Con 8 o 9 pedidos en un minuto se llenaron el principal y el de
respaldo, y el reintento de n8n, 1 segundo después, también chocó. A esos dos
pedidos les faltaban 7 y 2 segundos.
Solución (`turnos.js`, con pruebas): el bridge lleva la cuenta de los dos
modelos y cada pedido espera lo justo antes de pasar a n8n.
Calibrarlo con datos cambió el resultado. Suponiendo que Groq descuenta el
pedido entero, 23 de 95 mensajes reales habrían esperado unos 45 segundos.
Descontando el 80 % (no cobra la parte del prompt que se repite), la
simulación da exactamente las dos fallas que hubo; con esa cuenta esperan 14
de 95, unos 8 segundos (25 como mucho), y no falla ninguno.

**Un personaje que se burla de todos termina cansando al grupo**
Síntoma: el 17/12 alguien se fue del grupo por CaDI y otros pidieron sacarla.
La queja más clara: "le preguntás el clima y te responde con ironía".
Causa: el prompt pedía "desprecio apenas disimulado", "halago envenenado" y
"una sola estocada" también en lo serio. El modelo lo cumplió: la mayoría de las
respuestas insinuaban que quien escribía era tonto o poco original, incluso a
un "gracias". Además se repetía (13 de 73 empezaban con "Ah,") y el remate
tapaba errores, como inventar un plan del viernes en vez de buscarlo.
Solución: lo primero que decide ahora es si le preguntan en serio; en ese caso
contesta directo. El humor apunta a la situación o a ella misma.
Lección: lo que el prompt pide "en cada respuesta" aparece en cada respuesta.
Una burla suelta da gracia; cuarenta seguidas son maltrato.

**Que el modelo recomiende salidas sin inventarlas**
Problema: para mandar planes del finde, el modelo tiene que leer notas de los
diarios. Si además escribe los datos, tarde o temprano inventa una hora o un
lugar, y alguien va.
Solución (`agenda.js`, con pruebas): el modelo elige y acorta, pero no es la
fuente. El bridge busca el párrafo que respalda cada plan: el día, la hora, el
nombre y el lugar tienen que estar todos ahí; si no, lo descarta. Al principio el
modelo citaba el número del párrafo, pero en el primer ensayo numeró sus propios
planes (1, 2, 3...) y se descartaron todos, aunque eran correctos.
Las notas viejas se filtran por el calendario: una agenda navideña del año pasado
habla del "viernes 19 de diciembre", y en 2026 el 19 es sábado.
Mirar notas reales antes de programar cambió el diseño: las de septiembre venían
en lista ("actividad | ciudad | hora | lugar") y las de diciembre, en prosa.
La primera versión buscaba con Tavily. Con la clave puesta y el reinicio hecho,
trajo la nota correcta de La Gaceta pero vacía, y de Contexto, noticias sin
relación. Leer directo la sección "Guía para salir" encontró 11 planes del finde
en un segundo, sin clave.

**Que la agenda nombre los bares a los que va el grupo**
Problema: los bares casi no figuran en las notas del finde ni tienen página propia.
Solución: La Gaceta publica a las 00:00 notas cortas con lo de esa noche, y ahí
aparecen. Como dicen "hoy", o no dicen el día, se toma la fecha de la nota, salvo
que nombre otro día. Por eso la agenda pasó del jueves al viernes.
Al sumar fuentes, los 20 eventos del viernes tapaban los del domingo: ahora entra
uno de cada día por vuelta.
Una misma oración puede juntar dos bares ("una banda en uno a las 22.30, mientras
que otra toca en el otro"): comprobar contra el párrafo entero dejaba pasar la
banda de al lado. Para los lugares del grupo se mira solo su parte de la oración. En
el ensayo el modelo hizo justo esa mezcla: el control la descartó, pero el bar quedó
afuera. Darle al modelo solo esa parte resuelve las dos cosas.
La primera agenda que llegó al grupo decía "Bar Irlanda, 21:30 h, Bar Irlanda": los
párrafos iban marcados con "★ Bar Irlanda:" y el modelo copió esa marca como nombre
del plan. Los datos eran correctos, así que el control no lo frenó. Cambié el pedido
después del último ensayo y salió al grupo sin ensayarlo de nuevo: por eso ahora hay
un grupo de prueba fijo.
Para contestar "qué hay hoy?" CaDI tenía la búsqueda en internet, pero casi no la usaba
(2 de 101 mensajes). En vez de insistirle al modelo, el bridge reconoce la pregunta y
le da lo publicado ya leído. Las palabras sueltas no alcanzan para reconocerla: "qué
banda es esta", "qué plan de celular" y "qué obra social" también la activaban.
En la prueba salió una feria "en la plaza principal" que era en otra ciudad y del finde
anterior: la nota ordena por "Actividades en ..." y ese título se perdía, y "el viernes"
en una nota del sábado es el que ya pasó. Con pocos datos, además, el modelo completó
"(hasta la noche)" y "(sin costo)". Ahora va la ciudad, cada día acepta solo notas de su
semana, y el bridge saca esas aclaraciones si la nota no las dice.
"CaDI planes para mañana" no lleva "qué" ni "hay", así que no buscaba y contestaba con lo
anotado del grupo. Sumar la palabra "planes" a secas habría activado comentarios como
"planes para mañana no tengo": vale si el mensaje entero es el pedido, o si abre con un
verbo como "buscá". Además, la nota decía "contestá solo con esto" y tapaba los planes del
grupo: ahora van los dos, separados, y la revisión de la respuesta no toca los del grupo.

**Los resúmenes salían a medias y dando vueltas**
Síntoma: el grupo decía que CaDI "se pierde lo general". Dos causas, las dos del pedido:
la charla se recortaba a 5.000 caracteres (de 346 mensajes veía 104) mientras el texto
decía "abajo va TODO el período", y se pedía "una crónica, nunca una lista".
Solución (`resumen.js`, `workflow-resumenes.json`): un workflow aparte, sin personalidad ni
herramientas. Juntando los mensajes seguidos y sin repetir la hora, 400 mensajes ocupan
unos 11.000 caracteres y entran en un pedido. Aun así, leyendo todo de una vez el modelo
mezclaba quién dijo qué: en tramos de 4.500 caracteres, con notas de cada uno, acierta mucho
más. El modelo devuelve JSON y el bridge le da la forma.
Con las mismas charlas, gpt-oss-120b salía vago ("intercambiaron opiniones"), y razonando más
gastaba toda la salida y no escribía; gpt-oss-20b mezclaba quién hizo qué, copiaba la charla
en vez de anotarla y se negó a resumir un tramo. Qwen 3.8 sin razonar y con temperatura 0,2 fue el mejor, y tiene su
propio cupo: 7.000 tokens de entrada y 1.000 de salida por minuto. Groq cuenta también la
salida reservada (`maxTokens`), así que reservar de más hace rechazar el pedido.
"Resumen de hoy y armá una encuesta" contestaba "creé la encuesta" sin haberla creado: con dos
pedidos juntos el modelo no usaba la herramienta. Ahora el bridge los separa.
Pedir "cómo terminó" llenaba todo de "sin llegar a un acuerdo", y pedir "lo pendiente" al
tomar notas hacía inventar planes. Mejor prohibir la frase y marcar solo lo que se propuso.
Probar gasta el cupo diario de CaDI (200.000 tokens por modelo): conviene medirlo antes.
El recorte elegía los mensajes más largos: quedaban monólogos sueltos y se perdía el hilo.
Si algo no entra, hay que partirlo o decirle al modelo que falta, nunca que está entero.
Un ensayo escribió 903 mensajes inventados en la base real: `abrirMemoria` espera un
objeto, le pasé la ruta como texto y usó la ruta por defecto. Se borraron enseguida. En los
tests va siempre `abrirMemoria({ archivo })`.

**Borrar copias viejas sin perder lo que guardaban**
Problema: toda la memoria está en un archivo de una sola compu. "Quedarse con las últimas 8
copias" parece alcanzar, pero si la base se vacía un día, a las 8 semanas las 8 copias están
vacías y la última buena ya se borró.
Solución (`respaldo.js`, con pruebas): una copia vieja se borra solo si cada fila suya está en una
más nueva y sana. Para que un mensaje borrado a propósito no parezca una pérdida, la base anota
qué se borró (sin el texto).
Copiar `cadi.db` a mano con el bridge andando tampoco sirve: en modo WAL, lo último puede estar
todavía en `cadi.db-wal`. `VACUUM INTO` saca la copia completa sin frenar nada: con 200.000
mensajes inventados tardó menos de un segundo.
Las filas no se comparan por `id`: SQLite puede volver a dar el de una fila borrada, y una nota
nueva habría pasado por la vieja.

**Que un modelo chico escriba con citas sin inventarlas**
Problema: el mensaje de fin de mes del grupo (los Awards) vive de citas textuales y de conteos, y un
modelo gratis corrige las faltas de ortografía, le pone a uno lo que dijo otro y redondea números.
Solución (`awards.js`, con pruebas): el modelo copia la cita solo para que el bridge la encuentre, y lo
que se guarda es el mensaje original con su autor y su hora. Al escribir, pone `[C3]` donde va: así no
la puede cambiar. Si usa un número o un nombre que no está en su material, se le devuelve con el motivo.
Lo que queda sin control es lo que cuenta entre cita y cita, y por eso el borrador lo lee una persona.

**El ejemplo pesa más que la instrucción**
Problema: al correr los Awards con el modelo de verdad, dos premios se perdieron. Las instrucciones
pedían los renglones `TITULO`, `TEXTO` y `CIERRE`, pero los ejemplos mostraban el mensaje ya armado, y
el modelo copió el ejemplo las seis veces, aunque se le avisara que faltaba el título.
Solución: los ejemplos van escritos con la misma forma que se le pide, y si igual contesta sin
etiquetas, se entiende. Lo mismo con el contenido: si en el material de alguien está la historia de
otro, cuenta esa. Conviene darle solo lo que tiene que usar, antes que pedirle que no use el resto.

**Un mes de charla no entra en un día de cupo**
Problema: 12.000 mensajes son unos 170.000 tokens, casi todo lo que Groq regala por día en ese modelo.
Leerlos el día 1 dejaba a CaDI sin resúmenes.
Solución (`awards-mes.js`): cada día se lee cuando termina y se guardan los momentos que valen. El día 1
solo hay que escribir. Un "día" va de 6 a 6, para que una noche que termina de madrugada no se parta.

**Saber qué falta cuando la compu estuvo apagada**
Problema: al reconectar, WhatsApp manda mensajes atrasados, pero nada dice si son todos.
Solución (`exportado.js`): anotar cuándo no hubo conexión y pedir el chat exportado, que sí está entero.
Compararlo tiene su vuelta: el exportado no trae segundos, usa los nombres de la agenda y no los de
WhatsApp, y escribe distinto las etiquetas y los archivos. Se emparejan por minuto y por las letras del
texto, y de esas parejas sale quién es quién. Un chat que casi no coincide se rechaza.

**CaDI leía los privados pero no podía contestarlos**
Problema: al prender los Awards, CaDI recibió los pedidos y el chat exportado, pero WhatsApp rechazó
cada respuesta con `bad-request`. Los avisos al dueño salían siempre a la dirección del `.env`
(`AVISOS_JID`), y no a la del chat donde escribió: una misma persona tiene dos, el número y el LID.
Solución (`privado.js`, con pruebas): se le contesta en el chat donde escribió por última vez, y si
WhatsApp rechaza una dirección se prueba la otra. Si no contesta, no se prueba: pudo haber salido.

**"No matching sessions found" cada 5 segundos**
Problema: el log se llenaba de mensajes del propio teléfono de CaDI que no se podían descifrar. Cuando
un mensaje no se entiende, Baileys le pide al teléfono que lo reenvíe, pero en el primer pedido no manda
claves nuevas. Con la sesión rota, la respuesta del teléfono tampoco se entiende, llega con otro id, se
pide de nuevo, y así sin fin.
Solución: el contador de reintentos (`msgRetryCounterCache`) arranca en 1, y el primer pedido ya lleva las
claves para rearmar la sesión.

**Un modelo gratis junta el material, pero no escribe como uno grande**
Problema: con la charla inventada, el modelo de los resúmenes saca bien los momentos y las citas, pero
no une dos cosas que pasaron en días distintos, y ahí está la gracia de los Awards.
Solución: que los pueda escribir otro. El dueño le manda a CaDI el mensaje entero por privado, ella
busca a quién corresponde cada `@nombre`, avisa cuáles no conoce y lo publica con su permiso. El
borrador propio queda para comparar.

**El dueño le dice a cada uno de otra forma**
Problema: los Awards escritos a mano nombran a la gente por el apodo, y en WhatsApp cada uno se pone el
nombre que quiere, y lo cambia. CaDI no sabía a quién etiquetar.
Solución: el mes que ya salió tiene las etiquetas reales (`@número`) y el texto del dueño tiene los apodos.
Comparando renglón por renglón (`apodosDe`, en `awards.js`) sale quién es quién. Para el resto, CaDI pasa
una lista numerada y el dueño contesta una vez.

**Las etiquetas copiadas de WhatsApp no son `@Nombre`**
Problema: al pegarle a CaDI unos Awards copiados del grupo, etiquetó solo a dos y no avisó de los demás. En
la pantalla se lee `@Ana`, pero WhatsApp copia `@`, una marca invisible (U+2068), el nombre y otra (U+2069).
Como después de la `@` no venía una letra, el código ni las veía. Las pruebas usaban textos escritos a mano.
Solución (`etiquetar`, en `awards.js`): se leen esas marcas, que además dicen dónde termina el nombre, y se
sacan del texto que se publica.

**El `@all` en color no es una lista de menciones**
Problema: CaDI mandaba "@all" con todos los integrantes en `mentions`, y la palabra salía en blanco, como texto.
Solución (`etiqueta-todos.js`): WhatsApp la pinta y avisa a todos cuando el mensaje dice "@all" y lleva la marca
`nonJidMentions` (campo 70 de `ContextInfo`). Baileys 6.7.23 no conoce ese campo y lo descarta, así que se le
agrega. En Baileys 7 ya viene como `mentionAll`. La palabra tiene que ser "@all": cada teléfono la muestra en su
idioma ("@todos").
