const { buildDeterministicEstimate } = require('../src/services/aiQuoteEstimatorService');

describe('AG-03 Tomás · Calculador de Cotizaciones (determinístico)', () => {
  test('sugiere PETG y cargo CAD cuando solo hay fotos de una tapa a presión', () => {
    const est = buildDeterministicEstimate(
      {
        code: 'COT-2026-TEST',
        description: 'Quiero una tapa a presión para un estuche de escritorio',
        desired_polymer: null,
        quantity: 1,
        dimensions_cm: { ancho: 12, alto: 4, fondo: 8 },
        attachments: [{ file_kind: 'IMAGE', original_filename: 'estuche.jpg', parsed_meta: {} }],
      },
      { default_waste_pct: 8, default_margin_pct: 55, quote_validity_days: 7 }
    );

    expect(est.suggestedPolymer).toBe('PETG');
    expect(est.cadFixedCrc).toBeGreaterThan(0);
    expect(est.weightGrams).toBeGreaterThanOrEqual(12);
    expect(est.printHours).toBeGreaterThanOrEqual(0.5);
    expect(est.rationale).toContain('PETG');
  });

  test('sugiere ASA y CAD en 0 cuando adjuntan archivo 3D para exterior/carro', () => {
    const est = buildDeterministicEstimate(
      {
        code: 'COT-2026-AUTO',
        description: 'Soporte para celular en el tablero del carro al sol',
        desired_polymer: null,
        quantity: 2,
        dimensions_cm: {},
        attachments: [
          {
            file_kind: 'MODEL_3D',
            original_filename: 'soporte.3mf',
            parsed_meta: { volumeCm3: 92.5, triangleCount: 4800 },
          },
        ],
      },
      { default_waste_pct: 10, default_margin_pct: 50, quote_validity_days: 7 }
    );

    expect(est.suggestedPolymer).toBe('ASA');
    expect(est.cadFixedCrc).toBe(0);
    expect(est.weightGrams).toBeGreaterThan(30);
    expect(est.printHours).toBeGreaterThan(1);
    expect(est.rationale).toContain('92.5 cm³');
  });
});
