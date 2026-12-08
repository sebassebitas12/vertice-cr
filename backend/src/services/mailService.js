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

async function sendMail({ to, subject, text, html, devLabel }) {
  if (!smtpConfigured()) {
    try {
      const n8nWebhookService = require('./n8nWebhookService');
      if (n8nWebhookService.resolveWebhookUrl('WF-01')) {
        const res = await n8nWebhookService.dispatchN8nEvent({
          workflowCode: 'WF-01',
          eventName: 'AUTH_EMAIL',
          payload: {
            customerEmail: to,
            subject,
            html,
          },
        });
        if (res.deliveryState === 'SENT') {
          return { delivered: true, mode: 'n8n-wf01' };
        }
      }
    } catch {
      // Continúa al fallback de consola en desarrollo.
    }
    if (process.env.NODE_ENV !== 'production') {
      // eslint-disable-next-line no-console
      console.log(`\n[mail:dev] ${devLabel || subject} → ${to}\n${text}\n`);
    }
    return { delivered: false, mode: 'console' };
  }
  await getTransporter().sendMail({
    from: process.env.MAIL_FROM || `Vértice CR <${process.env.SMTP_USER}>`,
    to,
    subject,
    text,
    html,
  });
  return { delivered: true, mode: 'smtp' };
}

async function sendPasswordResetEmail({ to, fullName, token }) {
  const link = `${frontendBase()}/acceso?reset=${encodeURIComponent(token)}`;
  const name = (fullName || '').split(' ')[0] || 'hola';
  const text = `Hola ${name},\n\nRecibimos una solicitud para restablecer tu contraseña de Vértice CR.\nUsá este enlace (vence en 15 minutos):\n${link}\n\nSi no fuiste vos, ignorá este correo; tu contraseña sigue igual.\n\nVértice CR · Taller de impresión 3D, Desamparados`;
  const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#18181b">
<h2 style="margin:0 0 12px">Restablecé tu contraseña</h2>
<p>Hola ${name}, recibimos una solicitud para cambiar tu contraseña de <b>Vértice CR</b>.</p>
<p><a href="${link}" style="display:inline-block;background:#ff6a1f;color:#fff;text-decoration:none;padding:12px 22px;border-radius:999px;font-weight:700">Crear nueva contraseña</a></p>
<p style="font-size:12px;color:#52525b">El enlace vence en 15 minutos. Si no fuiste vos, ignorá este correo; tu contraseña sigue igual.</p></div>`;
  return sendMail({
    to,
    subject: 'Restablecé tu contraseña de Vértice CR',
    text,
    html,
    devLabel: 'Recuperación de contraseña',
  });
}

module.exports = { sendMail, sendPasswordResetEmail, smtpConfigured };
