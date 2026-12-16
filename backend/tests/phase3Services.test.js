const { parseHaciendaXml } = require('../src/services/supplierInvoiceService');

describe('AG-04 Elena · Parser Factura Electrónica Hacienda CR v4.4', () => {
  test('extrae emisor, cédula, moneda USD, líneas y totales de un XML Hacienda', () => {
    const sampleXml = `<?xml version="1.0" encoding="utf-8"?>
    <FacturaElectronica>
      <NumeroConsecutivo>00100001010000004082</NumeroConsecutivo>
      <FechaEmision>2026-11-27T10:15:00-06:00</FechaEmision>
      <Emisor>
        <Nombre>Nanow SRL (Pritonic)</Nombre>
        <Identificacion><Numero>3102750319</Numero></Identificacion>
      </Emisor>
      <DetalleServicio>
        <LineaDetalle>
          <Codigo>PF01002</Codigo>
          <Cantidad>2</Cantidad>
          <Detalle>Polymaker ASA 1 kg Blanco</Detalle>
          <PrecioUnitario>32.30</PrecioUnitario>
          <MontoTotalLinea>64.60</MontoTotalLinea>
        </LineaDetalle>
      </DetalleServicio>
      <ResumenFactura>
        <CodigoTipoMoneda>
          <CodigoMoneda>USD</CodigoMoneda>
          <TipoCambio>512.40</TipoCambio>
        </CodigoTipoMoneda>
        <TotalVenta>64.60</TotalVenta>
        <TotalDescuentos>0</TotalDescuentos>
        <TotalImpuesto>8.40</TotalImpuesto>
        <TotalComprobante>73.00</TotalComprobante>
      </ResumenFactura>
    </FacturaElectronica>`;

    const parsed = parseHaciendaXml(sampleXml);
    expect(parsed.supplierName).toBe('Nanow SRL (Pritonic)');
    expect(parsed.supplierTaxId).toBe('3102750319');
    expect(parsed.currency).toBe('USD');
    expect(parsed.xmlRate).toBe(512.4);
    expect(parsed.lines).toHaveLength(1);
    expect(parsed.lines[0].qty).toBe(2);
    expect(parsed.totalOrig).toBe(73);
  });
});
