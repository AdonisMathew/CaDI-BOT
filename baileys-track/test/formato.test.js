// Pruebas de formato.js. Correr con: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aFormatoWhatsApp } from '../formato.js';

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

test('no toca lo que ya está en formato de WhatsApp ni otros asteriscos', () => {
  for (const t of ['*ya está*', '_cursiva_ y ~tachado~', '2**3 = 8', 'quedó un ** suelto', '** con espacios **', 'una\n**negrita\npartida**']) {
    assert.equal(aFormatoWhatsApp(t), t, t);
  }
});

test('acepta textos vacíos', () => {
  assert.equal(aFormatoWhatsApp(''), '');
  assert.equal(aFormatoWhatsApp(undefined), '');
});
