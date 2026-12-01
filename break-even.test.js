import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculateBreakEven } from './break-even.js';

test('calcula el punto de equilibrio y redondea unidades hacia arriba', () => {
  const r = calculateBreakEven({ fixedCosts: 1000, sellingPrice: 50, variableCost: 30 });
  assert.equal(r.contributionPerUnit, 20);
  assert.equal(r.exactBreakEvenUnits, 50);
  assert.equal(r.breakEvenUnits, 50);
  assert.equal(r.breakEvenSales, 2500);
});

test('no permite vender a precio inferior o igual al costo variable', () => {
  assert.throws(() => calculateBreakEven({ fixedCosts: 100, sellingPrice: 10, variableCost: 10 }), /mayor que el costo variable/);
  assert.throws(() => calculateBreakEven({ fixedCosts: 100, sellingPrice: 9, variableCost: 10 }), /mayor que el costo variable/);
});

test('valida importes negativos y no numéricos', () => {
  assert.throws(() => calculateBreakEven({ fixedCosts: -1, sellingPrice: 10, variableCost: 2 }), /no pueden ser negativos/);
  assert.throws(() => calculateBreakEven({ fixedCosts: 1, sellingPrice: 0, variableCost: 0 }), /precio debe ser mayor que cero/);
  assert.throws(() => calculateBreakEven({ fixedCosts: 'x', sellingPrice: 10, variableCost: 2 }), /numéricos válidos/);
});

test('redondea de forma segura importes expresados con centavos', () => {\n  const r = calculateBreakEven({ fixedCosts: 100, sellingPrice: 0.3, variableCost: 0.1 });\n  assert.equal(r.contributionPerUnit, 0.2);\n  assert.equal(r.breakEvenUnits, 500);\n});\n\ntest('permite un período sin gastos fijos', () => {
  const r = calculateBreakEven({ fixedCosts: 0, sellingPrice: 20, variableCost: 12 });
  assert.equal(r.breakEvenUnits, 0);
  assert.equal(r.breakEvenSales, 0);
});
