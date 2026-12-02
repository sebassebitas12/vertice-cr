const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');

const LOGO_PATH = path.resolve(__dirname, '../../../assets/brand/vertice-logo-flat.png');

function formatCrc(amount) {
  const num = Math.round(Number(amount || 0));
  return `CRC ${num.toLocaleString('en-US')}`;
}

async function generateOrderInvoicePdf(order) {
  const qrBuffer = await QRCode.toBuffer(
    `https://verticecr.app/cuenta/pedidos/${order.order_code}`,
    { width: 96, margin: 1 }
  );

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'LETTER', margin: 46 });
    const chunks = [];

    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Encabezado estilo estándar Vértice CR / Pritonic
    if (fs.existsSync(LOGO_PATH)) {
      try {
        doc.image(LOGO_PATH, 46, 40, { width: 130 });
      } catch {
        doc.fontSize(20).fillColor('#ff6a1f').text('VÉRTICE CR', 46, 44);
      }
    } else {
      doc.fontSize(20).fillColor('#ff6a1f').text('VÉRTICE CR', 46, 44);
    }

    doc
      .fontSize(9)
      .fillColor('#444444')
      .text('Vértice CR · Taller de Impresión 3D e Insumos', 46, 86)
      .text('Desamparados, San José, Costa Rica · SINPE 8845-2190', 46, 99)
      .text('Comprobante Electrónico Interno de Pedido', 46, 112);

    doc.image(qrBuffer, 476, 40, { width: 88 });
    doc
      .fontSize(12)
      .fillColor('#111111')
      .text(`Pedido ${order.order_code}`, 340, 44, { width: 128, align: 'right' })
      .fontSize(9)
      .fillColor('#555555')
      .text(
        `Fecha: ${new Date(order.created_at).toISOString().slice(0, 10)}`,
        340,
        62,
        { width: 128, align: 'right' }
      )
      .text(`Estado: ${order.status}`, 340, 76, { width: 128, align: 'right' });

    doc.moveTo(46, 136).lineTo(566, 136).strokeColor('#dddddd').stroke();

    // Datos de cliente y pago
    const latestPay = (order.payments || [])[0];
    const customerName = order.user?.full_name || 'Cliente Vértice CR';
    const customerEmail = order.user?.email || '';
    const deliveryLabel =
      order.delivery_method === 'RETIRO_TALLER'
        ? 'Retiro en taller Desamparados'
        : `Correos de Costa Rica (${order.shipping_address?.province || ''}, ${order.shipping_address?.canton || ''})`;

    doc
      .fontSize(10)
      .fillColor('#111111')
      .text('Datos del cliente', 46, 148)
      .fontSize(9)
      .fillColor('#333333')
      .text(`Nombre: ${customerName}`, 46, 164)
      .text(`Correo: ${customerEmail}`, 46, 178)
      .text(`Entrega: ${deliveryLabel}`, 46, 192);

    doc
      .fontSize(10)
      .fillColor('#111111')
      .text('Pago y referencia', 330, 148)
      .fontSize(9)
      .fillColor('#333333')
      .text(
        `Método: ${latestPay ? latestPay.method : 'PENDIENTE'}`,
        330,
        164
      )
      .text(
        `Estado pago: ${latestPay ? latestPay.status : 'PENDIENTE'}`,
        330,
        178
      )
      .text(
        `Ref / Auth: ${latestPay?.external_ref || order.tracking_code || 'N/A'}`,
        330,
        192
      );

    // Tabla de ítems
    let y = 230;
    doc.rect(46, y, 520, 22).fill('#1e1e22');
    doc
      .fontSize(9)
      .fillColor('#ffffff')
      .text('Descripción / SKU', 54, y + 6, { width: 280 })
      .text('Cant.', 340, y + 6, { width: 45, align: 'right' })
      .text('Unitario', 395, y + 6, { width: 75, align: 'right' })
      .text('Importe', 480, y + 6, { width: 78, align: 'right' });

    y += 26;
    const items = order.items || [];
    for (const item of items) {
      const lineTotal = Number(item.qty) * Number(item.unit_price_crc);
      doc
        .fontSize(9)
        .fillColor('#111111')
        .text(item.item_label, 54, y, { width: 280 })
        .text(String(item.qty), 340, y, { width: 45, align: 'right' })
        .text(formatCrc(item.unit_price_crc), 395, y, { width: 75, align: 'right' })
        .text(formatCrc(lineTotal), 480, y, { width: 78, align: 'right' });
      y += 20;
      doc.moveTo(46, y - 4).lineTo(566, y - 4).strokeColor('#eeeeee').stroke();
    }

    // Totales contables
    y += 14;
    const totalsRows = [
      ['Subtotal', formatCrc(order.subtotal_crc)],
      ['Descuento', `- ${formatCrc(order.discount_crc)}`],
      ['Envío', formatCrc(order.shipping_crc)],
      ['IVA 13 % incluido', formatCrc(order.tax_iva_crc)],
    ];

    for (const [label, val] of totalsRows) {
      doc
        .fontSize(9)
        .fillColor('#444444')
        .text(label, 350, y, { width: 120, align: 'right' })
        .text(val, 478, y, { width: 80, align: 'right' });
      y += 16;
    }

    doc.moveTo(350, y).lineTo(566, y).strokeColor('#ff6a1f').stroke();
    y += 8;
    doc
      .fontSize(11)
      .fillColor('#111111')
      .text('TOTAL', 350, y, { width: 120, align: 'right' })
      .text(formatCrc(order.total_crc), 478, y, { width: 80, align: 'right' });

    y += 18;
    doc
      .fontSize(9)
      .fillColor('#555555')
      .text(
        `Referencia USD (Hacienda CR): $${Number(order.total_usd).toFixed(2)}`,
        330,
        y,
        { width: 228, align: 'right' }
      );

    // Pie legal Ley 7472
    doc
      .fontSize(8)
      .fillColor('#666666')
      .text(
        'Garantía legal de 30 días hábiles según Ley N.° 7472 (MEIC). Insumos sellados cuentan con 8 días de retracto; piezas 3D a medida se fabrican bajo especificación aprobada.',
        46,
        700,
        { width: 520, align: 'center' }
      );

    doc.end();
  });
}

module.exports = { generateOrderInvoicePdf };
