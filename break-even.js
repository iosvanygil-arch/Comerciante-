// Cálculo del punto de equilibrio por período, en moneda de la actividad.
export function calculateBreakEven({ fixedCosts, sellingPrice, variableCost }) {
  const fixed = Number(fixedCosts), price = Number(sellingPrice), variable = Number(variableCost);
  if (![fixed, price, variable].every(Number.isFinite)) throw new Error('Introduce importes numéricos válidos.');
  if (fixed < 0 || variable < 0 || price <= 0) throw new Error('Los gastos fijos y costos variables no pueden ser negativos; el precio debe ser mayor que cero.');
  const contribution = price - variable;
  if (contribution <= 0) throw new Error('El precio de venta debe ser mayor que el costo variable por unidad.');
  const exactUnits = fixed / contribution;
  const units = Math.ceil(exactUnits - 1e-10);
  return {
    fixedCosts: fixed,
    sellingPrice: price,
    variableCost: variable,
    contributionPerUnit: contribution,
    contributionMarginRatio: contribution / price,
    exactBreakEvenUnits: exactUnits,
    breakEvenUnits: units,
    breakEvenSales: units * price,
    exactBreakEvenSales: exactUnits * price
  };
}
