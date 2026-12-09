const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');

const { WorkshopSetting } = require('../models');

const LOGO_CANDIDATES = [
  path.resolve(__dirname, '../../../frontend/public/brand/vertice-logo-light.png'),
  path.resolve(__dirname, '../../../frontend/dist/brand/vertice-logo-light.png'),
  path.resolve(__dirname, '../../../assets/brand/vertice-logo-light.png'),
];

function resolveLogoPath() {
  return LOGO_CANDIDATES.find((p) => fs.existsSync(p)) || null;
}

function safePdfText(value) {
  return String(value ?? '')
    .replace(/\u20A1/g, 'CRC ')
    .replace(/[\u2014\u2013]/g, '-')
    .replace(/[\u2022\u00B7]/g, '|')
    .replace(/\u00D7/g, 'x')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
}

function formatCrc(amount) {
  const num = Math.round(Number(amount || 0));
  return `CRC ${num.toLocaleString('en-US')}`;
}

async function generateOrderInvoicePdf(order) {
  const publicBase = (
    process.env.PUBLIC_APP_URL ||
    (process.env.FRONTEND_ORIGINS || 'https://vertice-cr.up.railway.app').split(',')[0]
  )
    .trim()
    .replace(/\/+$/, '');

  let sinpePhoneLabel = '8845-2190';
  try {
    const ws = await WorkshopSetting.findByPk(1, { attributes: ['sinpe_phone'] });
    const digits = String(ws?.sinpe_phone || '').replace(/\D/g, '');
    if (digits.length === 8) {
      sinpePhoneLabel = `${digits.slice(0, 4)}-${digits.slice(4)}`;
    }
  } catch {
    // Mantiene teléfono por defecto
  }

  const qrBuffer = await QRCode.toBuffer(`${publicBase}/mis-pedidos`, {
    width: 96,
    margin: 1,
  });

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'LETTER', margin: 46 });
    const chunks = [];

    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const logoPath = resolveLogoPath();
    if (logoPath) {
      try {
        doc.image(logoPath, 46, 38, { width: 128 });
      } catch {
        doc.font('Helvetica-Bold').fontSize(20).fillColor('#ff6a1f').text('VÉRTICE CR', 46, 44);
      }
    } else {
      doc.font('Helvetica-Bold').fontSize(20).fillColor('#ff6a1f').text('VÉRTICE CR', 46, 44);
    }

    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor('#444444')
      .text(safePdfText('Vértice CR | Taller de Impresión 3D e Insumos'), 46, 84)
      .text(safePdfText(`Desamparados, San José, Costa Rica | SINPE ${sinpePhoneLabel}`), 46, 97)
      .text(safePdfText('Comprobante Electrónico Interno de Pedido'), 46, 110);

    doc.image(qrBuffer, 480, 38, { width: 84 });
    const pedidoTitle = safePdfText(`Pedido ${order.order_code}`);
    doc.font('Helvetica-Bold').fontSize(11).fillColor('#111111');
    const pedidoHeight = doc.heightOfString(pedidoTitle, { width: 210 });
    doc
      .text(pedidoTitle, 260, 42, { width: 210, align: 'right' })
      .font('Helvetica')
      .fontSize(9)
      .fillColor('#555555')
      .text(
        safePdfText(`Fecha: ${new Date(order.created_at).toISOString().slice(0, 10)}`),
        260,
        42 + pedidoHeight + 6,
        { width: 210, align: 'right' }
      )
      .text(safePdfText(`Estado: ${order.status}`), 260, 42 + pedidoHeight + 20, {
        width: 210,
        align: 'right',
      });

    doc.moveTo(46, 134).lineTo(566, 134).strokeColor('#dddddd').stroke();

    const sortedPays = (order.payments || [])
      .slice()
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    const latestPay =
      sortedPays.find((p) => ['CAPTURADO', 'VERIFICADO'].includes(p.status)) || sortedPays[0];
    const customerName = safePdfText(order.user?.full_name || 'Cliente Vértice CR');
    const customerEmail = safePdfText(order.user?.email || '');
    const deliveryLabel = safePdfText(
      order.delivery_method === 'RETIRO_TALLER'
        ? 'Retiro en taller Desamparados'
        : `Correos de Costa Rica (${order.shipping_address?.province || ''}, ${order.shipping_address?.canton || ''})`
    );

    doc
      .font('Helvetica-Bold')
      .fontSize(10)
      .fillColor('#111111')
      .text('Datos del cliente', 46, 146)
      .font('Helvetica')
      .fontSize(9)
      .fillColor('#333333')
      .text(`Nombre: ${customerName}`, 46, 162, { width: 265 })
      .text(`Correo: ${customerEmail}`, 46, 176, { width: 265 })
      .text(`Entrega: ${deliveryLabel}`, 46, 190, { width: 265 });

    const deliveryHeight = doc.heightOfString(`Entrega: ${deliveryLabel}`, { width: 265 });

    doc
      .font('Helvetica-Bold')
      .fontSize(10)
      .fillColor('#111111')
      .text('Pago y referencia', 330, 146)
      .font('Helvetica')
      .fontSize(9)
      .fillColor('#333333')
      .text(safePdfText(`Método: ${latestPay ? latestPay.method : 'PENDIENTE'}`), 330, 162, {
        width: 236,
      })
      .text(safePdfText(`Estado pago: ${latestPay ? latestPay.status : 'PENDIENTE'}`), 330, 176, {
        width: 236,
      })
      .text(
        safePdfText(`Ref / Auth: ${latestPay?.external_ref || order.tracking_code || 'N/A'}`),
        330,
        190,
        { width: 236 }
      );

    let y = Math.max(226, 198 + deliveryHeight + 14);
    doc.rect(46, y, 520, 22).fill('#1e1e22');
    doc
      .font('Helvetica-Bold')
      .fontSize(9)
      .fillColor('#ffffff')
      .text('Descripción / SKU', 54, y + 6, { width: 270 })
      .text('Cant.', 334, y + 6, { width: 45, align: 'right' })
      .text('Unitario', 388, y + 6, { width: 82, align: 'right' })
      .text('Importe', 478, y + 6, { width: 80, align: 'right' });

    y += 28;
    const items = order.items || [];
    for (const item of items) {
      const label = safePdfText(item.item_label);
      const lineTotal = Number(item.qty) * Number(item.unit_price_crc);
      doc.font('Helvetica').fontSize(9).fillColor('#111111');
      const textHeight = doc.heightOfString(label, { width: 270 });
      const rowHeight = Math.max(20, textHeight + 8);

      if (y + rowHeight > 630) {
        doc.addPage();
        y = 50;
      }

      doc
        .text(label, 54, y, { width: 270 })
        .text(String(item.qty), 334, y, { width: 45, align: 'right' })
        .text(formatCrc(item.unit_price_crc), 388, y, { width: 82, align: 'right' })
        .text(formatCrc(lineTotal), 478, y, { width: 80, align: 'right' });

      y += rowHeight;
      doc.moveTo(46, y - 4).lineTo(566, y - 4).strokeColor('#eeeeee').stroke();
    }

    y += 14;
    if (y > 610) {
      doc.addPage();
      y = 50;
    }

    const totalsRows = [
      ['Subtotal', formatCrc(order.subtotal_crc)],
      ['Descuento', `- ${formatCrc(order.discount_crc)}`],
      ['Envío', formatCrc(order.shipping_crc)],
      ['IVA 13 % incluido', formatCrc(order.tax_iva_crc)],
    ];

    doc.font('Helvetica').fontSize(9).fillColor('#444444');
    for (const [label, val] of totalsRows) {
      doc
        .text(safePdfText(label), 340, y, { width: 130, align: 'right' })
        .text(val, 478, y, { width: 80, align: 'right' });
      y += 16;
    }

    doc.moveTo(340, y).lineTo(566, y).strokeColor('#ff6a1f').stroke();
    y += 8;
    doc
      .font('Helvetica-Bold')
      .fontSize(11)
      .fillColor('#111111')
      .text('TOTAL', 340, y, { width: 130, align: 'right' })
      .text(formatCrc(order.total_crc), 478, y, { width: 80, align: 'right' });

    y += 18;
    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor('#555555')
      .text(
        safePdfText(`Referencia USD (Hacienda CR): $${Number(order.total_usd).toFixed(2)}`),
        320,
        y,
        { width: 238, align: 'right' }
      );

    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor('#666666')
      .text(
        safePdfText(
          'Garantía legal de 30 días hábiles según Ley N.° 7472 (MEIC). Insumos sellados cuentan con 8 días de retracto; piezas 3D a medida se fabrican bajo especificación aprobada.'
        ),
        46,
        686,
        { width: 520, align: 'center' }
      );

    doc.end();
  });
}

module.exports = { generateOrderInvoicePdf, safePdfText };
