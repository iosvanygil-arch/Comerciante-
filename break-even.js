// Cálculo del punto de equilibrio por período. Los importes se convierten a centavos enteros.
export function calculateBreakEven({ fixedCosts, sellingPrice, variableCost }) {
  const fixed = Number(fixedCosts), price = Number(sellingPrice), variable = Number(variableCost);
  if (![fixed, price, variable].every(Number.isFinite)) throw new Error('Introduce importes numéricos válidos.');
  if (fixed < 0 || variable < 0 || price <= 0) throw new Error('Los gastos fijos y costos variables no pueden ser negativos; el precio debe ser mayor que cero.');
  const fixedCents = Math.round((fixed + Number.EPSILON) * 100);
  const priceCents = Math.round((price + Number.EPSILON) * 100);
  const variableCents = Math.round((variable + Number.EPSILON) * 100);
  const contributionCents = priceCents - variableCents;
  if (contributionCents <= 0) throw new Error('El precio de venta debe ser mayor que el costo variable por unidad.');
  const exactUnits = fixedCents / contributionCents;
  const units = Math.ceil(exactUnits);
  return {
    fixedCosts: fixedCents / 100,
    sellingPrice: priceCents / 100,
    variableCost: variableCents / 100,
    contributionPerUnit: contributionCents / 100,
    contributionMarginRatio: contributionCents / priceCents,
    exactBreakEvenUnits: exactUnits,
    breakEvenUnits: units,
    breakEvenSales: units * priceCents / 100,
    exactBreakEvenSales: exactUnits * priceCents / 100
  };
}
