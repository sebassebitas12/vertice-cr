'use strict';

const nodemailer = require('nodemailer');

// Correo transaccional. Con SMTP_HOST/SMTP_USER/SMTP_PASS configurados envía real;
// sin ellos (solo desarrollo) imprime el enlace en la consola del backend.
let transporter = null;

function smtpConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

function getTransporter() {
  if (transporter) return transporter;
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 465),
    secure: Number(process.env.SMTP_PORT || 465) === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  return transporter;
}

function frontendBase() {
  const first = (process.env.FRONTEND_ORIGINS || 'http://localhost:5173').split(',')[0].trim();
  return process.env.PUBLIC_APP_URL || first;
}

async function sendMail({ to, subject, text, html, devLabel, noBcc = true }) {
  if (smtpConfigured()) {
    await getTransporter().sendMail({
      from: process.env.MAIL_FROM || `Vértice CR <${process.env.SMTP_USER}>`,
      to,
      subject,
      text,
      html,
    });
    return { delivered: true, mode: 'smtp' };
  }

  // En producción o con N8N_BASE_URL activo, despachar vía WF-01 (Gmail OAuth)
  try {
    const n8nWebhookService = require('./n8nWebhookService');
    const res = await n8nWebhookService.dispatchN8nEvent({
      workflowCode: 'WF-01',
      eventName: 'AUTH_EMAIL',
      payload: {
        customerEmail: to,
        subject,
        html,
        noBcc: Boolean(noBcc),
      },
    });
    if (res && res.deliveryState === 'SENT') {
      return { delivered: true, mode: 'n8n-wf01' };
    }
    // eslint-disable-next-line no-console
    console.error(`[mail] WF-01 no entregó el correo de cuenta: ${res?.error || res?.deliveryState || 'sin detalle'}`);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(`[mail] Error enviando correo de cuenta vía WF-01: ${err?.message || err}`);
  }

  if (process.env.NODE_ENV !== 'production') {
    // eslint-disable-next-line no-console
    console.log(`\n[mail:dev] ${devLabel || subject} → ${to}\n${text}\n`);
  }
  return { delivered: false, mode: 'console' };
}

function escHtml(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));
}

function renderVerticeEmail({ badge, title, introHtml, bodyHtml = '', ctaLabel = '', ctaUrl = '', footerNote = '', accent = '#ff6a1f' }) {
  const ctaBlock = ctaLabel && ctaUrl
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:26px 0 6px"><tr><td><a class="v-btn" href="${escHtml(ctaUrl)}" style="display:inline-block;padding:15px 28px;background:${accent};font-family:Inter,'Segoe UI',Roboto,Arial,sans-serif;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:10px;text-align:center">${escHtml(ctaLabel)}</a></td></tr></table>`
    : '';
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><style>
@media only screen and (max-width:600px){
  .v-outer{padding:12px 8px !important}
  .v-card{border-radius:12px !important}
  .v-head{padding:18px 20px !important}
  .v-brand-cell,.v-badge-cell{display:block !important;width:100% !important;text-align:left !important}
  .v-badge-cell{padding-top:10px !important}
  .v-body{padding:24px 20px !important}
  .v-foot{padding:18px 20px !important}
  .v-h1{font-size:21px !important}
  .v-kv-k,.v-kv-v{display:block !important;width:100% !important;text-align:left !important;box-sizing:border-box !important}
  .v-kv-k{padding:10px 14px 2px !important;border-bottom:none !important;font-size:12px !important;text-transform:uppercase;letter-spacing:0.05em}
  .v-kv-v{padding:0 14px 12px !important;font-size:15px !important;word-break:break-word}
  .v-btn{display:block !important;width:100% !important;box-sizing:border-box !important;text-align:center !important}
}
</style></head><body style="margin:0;padding:0;background:#f3f4f6;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f3f4f6;margin:0;font-family:Inter,'Segoe UI',Roboto,Arial,sans-serif">
  <tr>
    <td class="v-outer" align="center" style="padding:32px 16px">
      <table class="v-card" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:660px;margin:0 auto;background:#ffffff;border:1px solid #e4e4e7;border-radius:14px;overflow:hidden">
        <tr>
          <td class="v-head" style="background:#161618;border-top:4px solid ${accent};padding:24px 36px">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td class="v-brand-cell" valign="middle" style="text-align:left">
                  <div style="font-size:22px;font-weight:800;letter-spacing:0.06em;color:#ffffff;line-height:1.1">VÉRTICE <span style="color:#ff6a1f">CR</span></div>
                  <div style="font-size:11px;font-weight:600;letter-spacing:0.12em;color:#a1a1aa;margin-top:4px;text-transform:uppercase">Taller de Impresión 3D · Costa Rica</div>
                </td>
                <td class="v-badge-cell" valign="middle" align="right" style="text-align:right">
                  <span style="display:inline-block;background:#25252b;border:1px solid #3f3f46;color:#f4f4f5;font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;padding:6px 12px;border-radius:999px">${escHtml(badge)}</span>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td class="v-body" style="padding:34px 36px;color:#18181b">
            <h1 class="v-h1" style="margin:0 0 16px;font-size:25px;line-height:1.25;font-weight:800;color:#161618">${escHtml(title)}</h1>
            <div style="font-size:16px;line-height:1.65;color:#27272a">${introHtml}</div>
            ${bodyHtml}
            ${ctaBlock}
          </td>
        </tr>
        <tr>
          <td class="v-foot" style="background:#f9fafb;border-top:1px solid #e4e4e7;padding:22px 36px">
            <div style="font-size:13px;font-weight:700;color:#27272a">Vértice CR · Taller de Impresión 3D</div>
            <div style="font-size:13px;color:#52525b;margin-top:3px">Desamparados, San José, Costa Rica · <a href="https://vertice-cr.up.railway.app" style="color:#ff6a1f;text-decoration:none;font-weight:600">vertice-cr.up.railway.app</a></div>
            ${footerNote ? `<div style="font-size:12px;color:#71717a;margin-top:10px;line-height:1.5">${escHtml(footerNote)}</div>` : ''}
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body></html>`;
}

async function sendPasswordResetEmail({ to, fullName, token }) {
  const link = `${frontendBase()}/acceso?reset=${encodeURIComponent(token)}`;
  const rawName = (fullName || '').split(' ')[0] || 'hola';
  const safeName = escHtml(rawName);
  const text = `Hola ${rawName},\n\nRecibimos una solicitud para restablecer tu contraseña de Vértice CR.\nUsá este enlace (vence en 15 minutos):\n${link}\n\nSi no fuiste vos, ignorá este correo; tu contraseña sigue igual.\n\nVértice CR · Taller de impresión 3D, Desamparados`;
  const html = renderVerticeEmail({
    badge: 'Seguridad de cuenta',
    title: 'Restablecé tu contraseña',
    introHtml: `<p style="margin:0 0 14px">Hola ${safeName}, recibimos una solicitud para cambiar la contraseña de tu cuenta en <strong>Vértice CR</strong>.</p><p style="margin:0">Hacé clic en el botón para crear una contraseña nueva:</p>`,
    bodyHtml: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 0;background:#fff7ed;border:1px solid #fed7aa;border-left:4px solid #ff6a1f;border-radius:10px"><tr><td style="padding:16px 18px;font-size:14px;line-height:1.55;color:#7c2d12"><strong>Vigencia:</strong> este enlace vence automáticamente en <strong>15 minutos</strong> y solo se puede usar una vez.</td></tr></table>`,
    ctaLabel: 'Crear nueva contraseña',
    ctaUrl: link,
    footerNote: 'Si vos no solicitaste este cambio, podés ignorar este correo con tranquilidad; tu contraseña actual sigue intacta.',
  });
  return sendMail({
    to,
    subject: 'Vértice CR · Restablecé tu contraseña',
    text,
    html,
    devLabel: 'Recuperación de contraseña',
    noBcc: true,
  });
}

async function sendAccountDeletionEmail({ to, fullName, legalNote }) {
  const rawName = (fullName || '').split(' ')[0] || 'cliente';
  const safeName = escHtml(rawName);
  const note = legalNote || 'Conservamos únicamente comprobantes fiscales disociados por obligación contable.';
  const text = `Hola ${rawName},\n\nConfirmamos que tu cuenta en Vértice CR fue dada de baja y anonimizada según la Ley N.° 8968 de Costa Rica.\n${note}\n\nVértice CR · Desamparados, San José`;
  const html = renderVerticeEmail({
    badge: 'Privacidad · Ley 8968',
    title: 'Confirmación de baja de cuenta',
    introHtml: `<p style="margin:0">Hola ${safeName}, confirmamos que tu solicitud de eliminación fue procesada y tus datos personales quedaron anonimizados conforme a la <strong>Ley N.° 8968</strong> de protección de datos de Costa Rica.</p>`,
    bodyHtml: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 0;background:#f9fafb;border:1px solid #e4e4e7;border-left:4px solid #ff6a1f;border-radius:10px"><tr><td style="padding:16px 18px;font-size:14px;line-height:1.6;color:#3f3f46">${escHtml(note)}</td></tr></table>`,
    footerNote: 'Este comprobante confirma el cierre definitivo de tu cuenta en Vértice CR.',
  });
  return sendMail({
    to,
    subject: 'Vértice CR · Confirmación de baja y anonimización de cuenta',
    text,
    html,
    devLabel: 'Confirmación baja de cuenta (Ley 8968)',
    noBcc: true,
  });
}

async function sendTeamInvitationEmail({ to, roleCode }) {
  const roleLabel =
    roleCode === 'admin'
      ? 'Administrador'
      : roleCode === 'auditor'
      ? 'Auditor de Privacidad y Cumplimiento'
      : 'Operador de Taller';
  const loginLink = `${frontendBase()}/acceso?next=${encodeURIComponent('/panel')}`;
  const text = `Hola,\n\nTe invitaron a formar parte del equipo de Vértice CR con el rol "${roleLabel}".\nEntrá usando Google con este mismo correo (${to}) en:\n${loginLink}\n\nEsta invitación vence en 48 horas.\n\nVértice CR · Desamparados, San José`;
  const html = renderVerticeEmail({
    badge: 'Invitación de equipo',
    title: 'Te dieron acceso al panel de taller',
    introHtml: `<p style="margin:0 0 14px">Fuiste invitado a formar parte del equipo operativo de <strong>Vértice CR</strong>.</p><p style="margin:0">Ingresá con tu cuenta de <strong>Google</strong> usando este mismo correo para activar tu acceso de inmediato.</p>`,
    bodyHtml: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 0;border:1px solid #e4e4e7;border-radius:10px">
      <tr><td class="v-kv-k" style="padding:13px 18px;border-bottom:1px solid #e4e4e7;font-size:14px;color:#52525b">Rol asignado</td><td class="v-kv-v" align="right" style="padding:13px 18px;border-bottom:1px solid #e4e4e7;font-size:15px;font-weight:700;color:#161618">${escHtml(roleLabel)}</td></tr>
      <tr><td class="v-kv-k" style="padding:13px 18px;border-bottom:1px solid #e4e4e7;font-size:14px;color:#52525b">Correo autorizado</td><td class="v-kv-v" align="right" style="padding:13px 18px;border-bottom:1px solid #e4e4e7;font-size:15px;font-weight:600;color:#161618;word-break:break-word">${escHtml(to)}</td></tr>
      <tr><td class="v-kv-k" style="padding:13px 18px;font-size:14px;color:#52525b">Vigencia de la invitación</td><td class="v-kv-v" align="right" style="padding:13px 18px;font-size:15px;font-weight:600;color:#161618">48 horas</td></tr>
    </table>`,
    ctaLabel: 'Entrar al panel de Vértice CR',
    ctaUrl: loginLink,
    footerNote: 'Si no esperabas esta invitación, podés ignorar este correo.',
  });
  return sendMail({
    to,
    subject: `Vértice CR · Invitación al equipo (${roleLabel})`,
    text,
    html,
    devLabel: `Invitación de equipo (${roleLabel})`,
    noBcc: true,
  });
}

module.exports = {
  sendMail,
  sendPasswordResetEmail,
  sendAccountDeletionEmail,
  sendTeamInvitationEmail,
  smtpConfigured,
};
