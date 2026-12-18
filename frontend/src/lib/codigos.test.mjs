import { test } from "node:test";
import assert from "node:assert/strict";

// La misma regla que `src/components/codigo-visual.tsx` (allí depende de React).
function digitoControlValido(digitos) {
  if (!/^\d{2,}$/.test(digitos)) return false;
  const cuerpo = digitos.slice(0, -1);
  let suma = 0;
  for (let i = 0; i < cuerpo.length; i++) suma += Number(cuerpo[cuerpo.length - 1 - i]) * (i % 2 === 0 ? 3 : 1);
  return (10 - (suma % 10)) % 10 === Number(digitos.at(-1));
}

test("dígito de control GS1", () => {
  assert.equal(digitoControlValido("4006381333931"), true);
  assert.equal(digitoControlValido("2000000000015"), true);
  assert.equal(digitoControlValido("036000291452"), true);
  assert.equal(digitoControlValido("7790001234567"), false);
  assert.equal(digitoControlValido("HS-1"), false);
});
