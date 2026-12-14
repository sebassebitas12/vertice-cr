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

async function sendPasswordResetEmail({ to, fullName, token }) {
  const link = `${frontendBase()}/acceso?reset=${encodeURIComponent(token)}`;
  const name = (fullName || '').split(' ')[0] || 'hola';
  const text = `Hola ${name},\n\nRecibimos una solicitud para restablecer tu contraseña de Vértice CR.\nUsá este enlace (vence en 15 minutos):\n${link}\n\nSi no fuiste vos, ignorá este correo; tu contraseña sigue igual.\n\nVértice CR · Taller de impresión 3D, Desamparados`;
  const html = `<div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e4e4e7;border-top:4px solid #ff6a1f;border-radius:12px;padding:24px;color:#18181b">
<p style="margin:0 0 6px;font-size:11px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;color:#ff6a1f">Vértice CR · Seguridad</p>
<h2 style="margin:0 0 12px;font-size:20px">Restablecé tu contraseña</h2>
<p style="font-size:14px;line-height:1.6;color:#3f3f46">Hola ${name}, recibimos una solicitud para cambiar tu contraseña de <strong>Vértice CR</strong>.</p>
<p style="margin:18px 0"><a href="${link}" style="display:inline-block;background:#ff6a1f;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:700;font-size:13px">Crear nueva contraseña</a></p>
<p style="font-size:12px;color:#71717a">El enlace vence en 15 minutos. Si no fuiste vos, ignorá este correo; tu contraseña sigue igual.</p></div>`;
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
  const name = (fullName || '').split(' ')[0] || 'cliente';
  const text = `Hola ${name},\n\nConfirmamos que tu cuenta en Vértice CR fue dada de baja y anonimizada según la Ley N.° 8968 de Costa Rica.\n${legalNote || ''}\n\nVértice CR · Desamparados, San José`;
  const html = `<div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e4e4e7;border-top:4px solid #ff6a1f;border-radius:12px;padding:24px;color:#18181b">
<p style="margin:0 0 6px;font-size:11px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;color:#ff6a1f">Vértice CR · Ley N.° 8968</p>
<h2 style="margin:0 0 12px;font-size:20px">Confirmación de baja de cuenta</h2>
<p style="font-size:14px;line-height:1.6;color:#3f3f46">Hola ${name}, confirmamos que tu solicitud de eliminación fue procesada y tus datos personales fueron anonimizados.</p>
<p style="font-size:12px;color:#52525b;background:#fafafa;border-left:3px solid #ff6a1f;padding:10px 12px">${legalNote || 'Conservamos únicamente comprobantes fiscales disociados por obligación contable.'}</p>
<p style="font-size:11px;color:#71717a;margin-top:18px">Vértice CR · Desamparados, San José, Costa Rica</p></div>`;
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
  const html = `<div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e4e4e7;border-top:4px solid #ff6a1f;border-radius:12px;padding:24px;color:#18181b">
<p style="margin:0 0 6px;font-size:11px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;color:#ff6a1f">Vértice CR · Invitación de equipo</p>
<h2 style="margin:0 0 12px;font-size:20px">Te dieron acceso al panel de taller</h2>
<p style="font-size:14px;line-height:1.6;color:#3f3f46">Fuiste invitado con el rol <strong>${roleLabel}</strong>.</p>
<p style="font-size:13px;line-height:1.6;color:#52525b">Ingresá con tu cuenta de <strong>Google</strong> (${to}) en el siguiente botón para activar el acceso de inmediato (vigencia: 48 horas):</p>
<p style="margin:18px 0"><a href="${loginLink}" style="display:inline-block;background:#ff6a1f;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:700;font-size:13px">Entrar a Vértice CR</a></p>
<p style="font-size:11px;color:#71717a;margin-top:18px">Vértice CR · Desamparados, San José, Costa Rica</p></div>`;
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
