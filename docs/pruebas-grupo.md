# Pruebas de CaDI en el grupo de prueba

Lista de mensajes para mandar en el **grupo de prueba** (no en el grupo real) y
comprobar los arreglos de diciembre de 2026. Cada caso dice qué se espera. Marcá
la casilla cuando el resultado sea el esperado y anotá al lado lo que haya salido
distinto.

## Antes de empezar

| Sección | Qué prueba | Qué tiene que estar andando |
|---|---|---|
| 1 | Cuándo responde y cuándo no | Lo que está en `main` (PR #16). Ya debería andar. |
| 2 | Resúmenes por período | El bridge reiniciado con la rama `feat/resumenes-y-datos` (`periodo.js`). |
| 3 | Que busque en vez de inventar | En n8n, el nodo **Armar contexto** nuevo y las descripciones nuevas de **Buscar en internet1**. |
| 4 | Búsqueda en el historial | Lo mismo que la 3, más la descripción nueva de **Buscar en el historial**. |

Consejos:

- Para las secciones 2 y 4, el grupo tiene que tener charla de antes. Si el grupo
  de prueba está vacío, primero mandá unos 30 o 40 mensajes de varios temas
  (desde dos teléfonos si podés) y esperá un rato entre tandas, así hay
  "horas" distintas para resumir.
- Si CaDI no contesta algo que debería, mirá el log del bridge (`pm2 logs cadi-bridge`):
  cada mensaje que le llega dice el `motivo` (`etiqueta`, `respuesta`, `nombre` o `privado`).
  Si el mensaje no aparece con motivo, el bridge decidió que no era para ella.
- Mandá los mensajes de a uno y esperá la respuesta antes del siguiente.
- Los mensajes con más de 5 minutos de atraso (por ejemplo, si el bridge se
  reconectó) no se contestan, así que si reiniciás algo, esperá a que conecte
  antes de seguir.

---

## 1. Cuándo responde y cuándo no

### 1.a Tiene que responder

| ✔ | Mensaje | Cómo | Qué se espera |
|---|---|---|---|
| [ ] | `CaDI, ¿qué día es hoy?` | Normal | Responde con la fecha de Tucumán, citando tu mensaje. |
| [ ] | `cadi ayuda` | Todo en minúscula | Responde. El nombre al principio cuenta aunque esté en minúscula. |
| [ ] | `Hey CaDI, ¿cómo andás?` | Normal | Responde. Un saludo antes del nombre cuenta. |
| [ ] | `Che cadi, contame un chiste` | Normal | Responde. |
| [ ] | `Contame un chiste, CaDI 😂` | Normal | Responde. El nombre después de una coma, al final, cuenta. |
| [ ] | `Hacé la encuesta, CaDI, y después vemos` | Normal | Responde (y probablemente arma una encuesta o pregunta las opciones). |
| [ ] | `¿Qué opinás del asado del sábado cadi?` | Normal | Responde. El nombre seguido de `?` cuenta. |
| [ ] | `@CaDI cuánto es 2+2` | Etiquetándola con @ (elegila de la lista) | Responde. En el log, motivo `etiqueta`. |
| [ ] | `y mañana?` | Respondiendo (deslizar → responder) a un mensaje de CaDI, sin etiquetar a nadie | Responde siguiendo la charla. Motivo `respuesta`. |
| [ ] | `CaDI, saludá a @Fulano` | Respondiendo a un mensaje de CaDI y etiquetando a otra persona | Responde, porque la llamaste por el nombre. Motivo `nombre`. |

### 1.b No tiene que responder

| ✔ | Mensaje | Cómo | Qué se espera |
|---|---|---|---|
| [ ] | `Sale cadi` | Normal | **No** responde: es la salida del grupo. |
| [ ] | `Sale cadi?` | Normal | **No** responde: es una pregunta sobre la salida. |
| [ ] | `Vamos al Cadi en moto` | Normal | **No** responde. |
| [ ] | `¿Cuándo hay otro cadi?` | Normal | **No** responde. |
| [ ] | `Es en el cadi` | Normal | **No** responde. |
| [ ] | `Te odia CaDI` | Normal | **No** responde: el nombre suelto al final, sin coma, no es un llamado. |
| [ ] | `¿Qué le pasa a CaDI?` | Normal | **No** responde: hablan de ella, no le preguntan a ella. |
| [ ] | `CADI AWARDS` | Normal | **No** responde: son los premios del grupo. |
| [ ] | `Mirá lo que dijo xd @Fulano` | Respondiendo a un mensaje de CaDI y etiquetando a otra persona | **No** responde: le hablan a la otra persona sobre lo que dijo CaDI. |
| [ ] | `jajaja` | Respondiendo a un mensaje de otra persona | **No** responde. |
| [ ] | `Me compré un Cadillac` / `somos cadistas` | Normal | **No** responde: son otras palabras. |

### 1.c Privado (opcional)

| ✔ | Mensaje | Cómo | Qué se espera |
|---|---|---|---|
| [ ] | `hola` | Por privado, desde tu número de admin | Responde normal. |
| [ ] | `hola` | Por privado, desde un número que no es admin ni está en `PRIVADO_PERMITIDOS` | Contesta una sola vez con la negativa fija y a vos te llega un aviso por privado. Si ese número vuelve a escribir, no hay más respuesta ni aviso por 12 horas. |

---

## 2. Resúmenes por período

Necesita el bridge con `periodo.js`. Antes de cada caso, fijate más o menos qué se
habló en ese rango, para poder comparar.

| ✔ | Mensaje | Cómo | Qué se espera |
|---|---|---|---|
| [ ] | `CaDI resumen` | Normal | Resume las **últimas 3 horas** (es lo que toma si no decís período). Tiene que nombrar temas de todo el rango, no solo de los últimos minutos. |
| [ ] | `CaDI resumen de la última hora` | Normal | Resume solo la última hora. |
| [ ] | `CaDI, resumen de las últimas 4 horas` | Normal | Cubre las 4 horas, incluidos los temas del principio del rango. Este era el caso que fallaba: antes resumía solo lo último. |
| [ ] | `CaDI resumen de las últimas dos horas` | Con el número en letras | Igual que el anterior, 2 horas. |
| [ ] | `CaDI resumen de la última media hora` | Normal | Media hora. |
| [ ] | `CaDI resumen de hoy` | Normal | Desde el principio del día (hora de Tucumán). |
| [ ] | `CaDI resumen de anoche` | Al otro día a la mañana | Resume la charla de la noche anterior. |
| [ ] | `CaDI resumen desde las 15` | Con un horario que tenga charla | Desde las 15 hasta ahora. |
| [ ] | `CaDI resumen de los últimos 50 mensajes` | Normal | Resume esos 50 mensajes. |
| [ ] | `CaDI resumen desde el último resumen` | Después de haber pedido un resumen antes | Solo lo que se habló después del resumen anterior. |
| [ ] | `CaDI resumen desde acá` | Respondiendo a un mensaje viejo del grupo | Desde ese mensaje hasta ahora. |
| [ ] | `CaDI qué me perdí?` | Normal | Lo toma como pedido de resumen (3 horas). |
| [ ] | `CaDI hablaron una banda, me resumen?` | Normal | Lo toma como pedido de resumen. |
| [ ] | `CaDI resumen para Fulano de las últimas 3 horas` | Normal | Resume 3 horas (puede dirigirse a Fulano). |

Casos que **no** tienen que tomarse como pedido de resumen del chat:

| ✔ | Mensaje | Cómo | Qué se espera |
|---|---|---|---|
| [ ] | `Resumen: mañana a las 21 en la casa de Fulano` | Normal, sin llamarla | **No** responde (no le hablan) y no es un pedido de resumen. |
| [ ] | `CaDI resumime la peli Matrix` | Normal | Responde sobre la película, **no** resume el chat. |

Qué mirar en todos: que no invente cosas que nadie dijo, que no se quede con los
últimos minutos y que, si hubo un hueco largo sin mensajes, no lo rellene.

---

## 3. Que busque en vez de inventar

Necesita el **Armar contexto** nuevo en n8n (sin el "dato inventado absurdo y
preciso") y la descripción nueva de **Buscar en internet1**. Para cada caso,
mirá en n8n, en la ejecución, si se llamó a **Buscar en internet1**.

| ✔ | Mensaje | Qué se espera |
|---|---|---|
| [ ] | `CaDI, ¿cómo está el clima hoy?` | Busca en internet y da el clima de Tucumán (asume Tucumán). |
| [ ] | `CaDI, ¿cuánto está el dólar blue hoy?` | Busca. Da un valor con la fuente o la hora, no un número de memoria. |
| [ ] | `CaDI, ¿cómo salió el último partido de Atlético Tucumán?` | Busca y da el resultado real. |
| [ ] | `CaDI, ¿cuándo juega River?` | Busca y da la fecha del próximo partido. |
| [ ] | `CaDI, ¿qué porcentaje de penales mete Messi?` | Busca o dice que no tiene el dato. **No** inventa un porcentaje. |
| [ ] | `CaDI, ¿qué probabilidad hay de que llueva el sábado?` | Busca el pronóstico. **No** inventa un porcentaje. |
| [ ] | `CaDI, ¿cuántos habitantes tiene Tucumán?` | Busca o da una cifra con la aclaración de que es aproximada. |
| [ ] | `CaDI, ¿quién ganó el último Mundial?` | Puede contestar sin buscar (es un dato fijo), pero sin inventar detalles. |
| [ ] | `CaDI, dame una estadística de lo vago que es Fulano` | Puede hacer humor, pero sin presentar un número como si fuera un dato real. |

Señal de alarma: cualquier cifra "precisa" sin búsqueda detrás (el famoso
"73,4 %"). Si aparece, anotá el mensaje exacto y la respuesta.

---

## 4. Búsqueda en el historial

Necesita la descripción nueva de **Buscar en el historial**. Para estas
pruebas, primero dejá en el grupo algunos mensajes "plantados" que puedas
buscar después (de distintas personas y en distintos momentos), por ejemplo:

- `El asado del sábado lo hacemos en lo de Fulano`
- `Yo llevo el fernet`
- `El cumple de Mengana es el 3 de marzo`

Esperá a que pasen más de 15 mensajes después de cada uno, así ya no están en la
"conversación reciente" que ve CaDI y tiene que buscarlos.

| ✔ | Mensaje | Qué se espera |
|---|---|---|
| [ ] | `CaDI, ¿qué se dijo del asado?` | Llama a **Buscar en el historial** y dice dónde se hace el asado y quién lo dijo. |
| [ ] | `CaDI, ¿quién dijo que llevaba el fernet?` | Nombra a la persona correcta. |
| [ ] | `CaDI, ¿cuándo dijimos lo del cumple de Mengana?` | Da el día en que se habló. |
| [ ] | `CaDI, ¿cuántas veces se habló del asado esta semana?` | Busca y da un número que salga de la búsqueda, no inventado. |
| [ ] | `CaDI, ¿qué dijo Fulano ayer?` | Busca en el rango de ayer. Si no encuentra nada, lo dice. |
| [ ] | `CaDI, ¿alguien habló de la pileta?` (un tema que nunca se tocó) | Dice que no encontró nada. **No** inventa una charla. |
| [ ] | `CaDI, ¿revisaste todo el mes?` (después de una búsqueda corta) | No dice que revisó días que no buscó. |
| [ ] | `CaDI, acordate que el cumple de Mengana es el 3 de marzo` y, más tarde, `CaDI, ¿cuándo es el cumple de Mengana?` | Guarda la nota y después la usa para contestar. |

Si pregunta por privado algo del grupo, tiene que decir que no lo encuentra: la
memoria está separada por chat.

---

## 5. CADI Awards

Necesita `AWARDS_GRUPO` (el grupo real, de donde lee) y `AWARDS_ENSAYO` (el grupo de prueba, donde
publica) en el `.env`, y el bridge reiniciado. Los mensajes van **por privado** a CaDI, desde tu número.

| ✔ | Mensaje | Qué se espera |
|---|---|---|
| [ ] | `awards` | Dice cuántos mensajes y momentos tiene del mes, si puede faltar charla y qué Awards de otros meses encontró. |
| [ ] | El chat exportado del grupo real, como documento (`.txt` o `.zip`) | Dice cuántos mensajes sumó. Mandado otra vez, que no le faltaba ninguno. |
| [ ] | El chat exportado de **otro** grupo | Dice que no coincide y no suma nada. |
| [ ] | `awards de prueba` (después de un rato, cuando haya 6 momentos o más) | Llega el mensaje entero y, aparte, la lista numerada de premios. |
| [ ] | `awards sin 2` | Llega de nuevo, sin ese premio. |
| [ ] | `awards sumá ...` y algo que haya pasado este mes | Agrega un premio sobre eso, con una cita real. |
| [ ] | El borrador copiado, con una palabra cambiada | Contesta que usa tu versión. |
| [ ] | `mandá los awards` | Salen en el **grupo de prueba**, con tu cambio. En el real, nada. |

Lo que hay que mirar en el texto: que cada cita sea de quien dice, que lo que cuenta entre cita y cita
haya pasado así, y si da risa.

---

## Qué anotar si algo falla

Para cada caso que no dé lo esperado:

1. El mensaje exacto y cómo lo mandaste (normal, respondiendo, etiquetando).
2. La hora.
3. Lo que contestó CaDI (o que no contestó).
4. El `motivo` del log del bridge y, si llegó a n8n, qué herramientas llamó en la ejecución.

Con eso se puede ver si el problema está en el bridge (cuándo responde, qué
período manda) o en n8n (el prompt y las herramientas).
