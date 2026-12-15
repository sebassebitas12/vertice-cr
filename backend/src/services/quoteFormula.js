const { DEFAULT_POLYMER_RATES, normalizePolymer } = require('../constants/polymers');

function resolveQuoteRates(settings, polymer) {
  const key = normalizePolymer(polymer) || polymer;
  return {
    polymerRateCrcG:
      Number(settings?.polymer_rates_crc?.[key]) ||
      Number(settings?.polymer_rates_crc?.[polymer]) ||
      DEFAULT_POLYMER_RATES[key] ||
      DEFAULT_POLYMER_RATES[polymer] ||
      20,
    machineRateCrcHour: Number(settings?.machine_rate_crc_hour) || 1800,
  };
}

function ceilTo100(amount) {
  return Math.ceil(Number(amount) / 100) * 100;
}

function round2(amount) {
  return Math.round(Number(amount) * 100) / 100;
}

/**
 * Fórmula contable oficial de SPEC-FUNCIONAL-COTIZACIONES.md (sección 4)
 * Frontend y Backend producen exactamente el mismo monto al colón.
 */
function calculateQuoteTotals({
  weightGrams,
  polymerRateCrcG,
  wastePct = 10,
  printHours,
  machineRateCrcHour = 1800,
  quantity = 1,
  cadFixedCrc = 0,
  marginPct = 35,
  exchangeRateSell = 512,
  manualTotalCrc = null,
}) {
  const qty = Math.max(1, Math.min(999, Number.parseInt(quantity, 10) || 1));
  const materialUnitCrc =
    Number(weightGrams) * (1 + Number(wastePct) / 100) * Number(polymerRateCrcG);
  const machineUnitCrc = Number(printHours) * Number(machineRateCrcHour);
  const variableLotCrc = Math.round((materialUnitCrc + machineUnitCrc) * qty);
  const realCostCrc = variableLotCrc + Number(cadFixedCrc);
  const targetSubtotalCrc = realCostCrc * (1 + Number(marginPct) / 100);
  const grossBeforeRoundingCrc = targetSubtotalCrc * 1.13;
  const parsedManual = Number(manualTotalCrc);
  const totalClientCrc =
    Number.isFinite(parsedManual) && parsedManual >= 500
      ? Math.round(parsedManual)
      : ceilTo100(grossBeforeRoundingCrc);
  const taxableBaseCrc = Math.round(totalClientCrc / 1.13);
  const taxIvaCrc = totalClientCrc - taxableBaseCrc;
  const netProfitCrc = taxableBaseCrc - realCostCrc;
  const refUsd = round2(totalClientCrc / Number(exchangeRateSell));

  return {
    quantity: qty,
    materialUnitCrc: round2(materialUnitCrc),
    machineUnitCrc: round2(machineUnitCrc),
    materialLotCrc: Math.round(materialUnitCrc * qty),
    laborLotCrc: Math.round(machineUnitCrc * qty) + Number(cadFixedCrc),
    realCostCrc,
    taxableBaseCrc,
    taxIvaCrc,
    totalClientCrc,
    netProfitCrc,
    refUsd,
  };
}

module.exports = {
  ceilTo100,
  round2,
  calculateQuoteTotals,
  resolveQuoteRates,
};
