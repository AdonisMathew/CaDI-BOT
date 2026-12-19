// Pruebas de formato.js. Correr con: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aFormatoWhatsApp, sinDatosInternos } from '../formato.js';

test('pasa la negrita de Markdown a la de WhatsApp', () => {
  assert.equal(aFormatoWhatsApp('- **28/12**: se confirmó la fecha'), '- *28/12*: se confirmó la fecha');
  assert.equal(aFormatoWhatsApp('**Resumen**'), '*Resumen*');
  assert.equal(aFormatoWhatsApp('Esto es **muy** importante.'), 'Esto es *muy* importante.');
});

test('convierte cada negrita de una lista', () => {
  assert.equal(
    aFormatoWhatsApp('Tres temas:\n1. **Karaoke** – el viernes\n2. **Asado** – sin fecha'),
    'Tres temas:\n1. *Karaoke* – el viernes\n2. *Asado* – sin fecha'
  );
});

test('un asterisco pegado al empezar el renglón, sin pareja, pasa a viñeta', () => {
  assert.equal(aFormatoWhatsApp('*Arde Luna, 21:30 h\n*Feria, 20 h'), '• Arde Luna, 21:30 h\n• Feria, 20 h');
  assert.equal(aFormatoWhatsApp('*Viernes 18*\n* Arde Luna\n*Peli Uno* y *Peli Dos*'), '*Viernes 18*\n* Arde Luna\n*Peli Uno* y *Peli Dos*');
});

test('no toca lo que ya está en formato de WhatsApp ni otros asteriscos', () => {
  for (const t of ['*ya está*', '_cursiva_ y ~tachado~', '2**3 = 8', 'quedó un ** suelto', '** con espacios **', 'una\n**negrita\npartida**']) {
    assert.equal(aFormatoWhatsApp(t), t, t);
  }
});

test('acepta textos vacíos', () => {
  assert.equal(aFormatoWhatsApp(''), '');
  assert.equal(aFormatoWhatsApp(undefined), '');
});

test('borra los datos internos que copia el modelo, con o sin la palabra SISTEMA', () => {
  assert.equal(sinDatosInternos('Solo una, Ana.\n[remitente=Ana., nivel_acceso=ADMINISTRADOR]'), 'Solo una, Ana.');
  assert.equal(sinDatosInternos('[SISTEMA - NO MOSTRAR AL USUARIO: remitente=Ana, nivel_acceso=USUARIO_REGULAR]\nHola'), 'Hola');
  assert.equal(sinDatosInternos('Dale. [nivel_acceso = USUARIO_REGULAR]'), 'Dale.');
});

test('no toca otros corchetes', () => {
  for (const t of ['El sábado [a confirmar] a las 21', '[14/12 16:51] Ana: hola', 'el remitente es Ana']) {
    assert.equal(sinDatosInternos(t), t, t);
  }
  assert.equal(sinDatosInternos(undefined), '');
});
