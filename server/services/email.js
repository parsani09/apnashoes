import nodemailer from 'nodemailer';

let transporter;
function mailer() {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASSWORD) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT) || 587,
      secure: Number(process.env.SMTP_PORT) === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
    });
  }
  return transporter;
}

const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

export async function sendEmail({ to, subject, title, message, details = '' }) {
  const client = mailer();
  if (!client) return false;
  const html = `<!doctype html><html><body style="margin:0;background:#f5f4f0;color:#171717;font-family:Arial,sans-serif"><main style="max-width:600px;margin:32px auto;padding:36px;background:#fff"><p style="font-weight:bold;letter-spacing:3px">APNASHOES®</p><h1 style="font-size:32px">${escapeHTML(title)}</h1><p style="line-height:1.7">${escapeHTML(message)}</p><div style="padding:16px;background:#f5f4f0">${escapeHTML(details)}</div><p style="margin-top:28px;font-size:12px">STEP INTO YOUR WORLD.</p></main></body></html>`;
  try {
    await client.sendMail({ from: process.env.EMAIL_FROM || 'APNASHOES <orders@example.com>', to, subject, html });
    return true;
  } catch (error) {
    console.error('Email delivery failed:', error.message);
    return false;
  }
}
