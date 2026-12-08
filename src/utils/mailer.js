import nodemailer from 'nodemailer';

const recentEmails = [];

export function isSmtpConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

function createTransporter() {
  if (!isSmtpConfigured()) return null;
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: String(process.env.SMTP_SECURE || 'false') === 'true',
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
}

function wrapHtml(title, bodyHtml) {
  return `
  <div style="font-family: 'Segoe UI', Arial, sans-serif; background:#F8FAFC; padding:24px; color:#001A4D;">
    <div style="max-width:560px; margin:0 auto; background:#FFFFFF; border:1px solid #E2E8F0; border-radius:16px; overflow:hidden;">
      <div style="background:#FF5A00; padding:18px 24px; color:#FFFFFF; font-weight:700; font-size:18px;">
        Public Says
      </div>
      <div style="padding:24px; line-height:1.6; font-size:14px;">
        <h2 style="margin:0 0 12px; font-size:20px; color:#001A4D;">${title}</h2>
        ${bodyHtml}
      </div>
      <div style="padding:14px 24px; background:#F1F5F9; font-size:12px; color:#64748B;">
        Public Says · Community Polls &amp; Journalism
      </div>
    </div>
  </div>`;
}

export async function sendMail({ to, subject, html, text }) {
  const from = process.env.SMTP_FROM || process.env.SMTP_USER || 'no-reply@publicsays.local';
  const entry = {
    to,
    from,
    subject,
    text: text || '',
    html,
    sentAt: new Date().toISOString(),
    mode: isSmtpConfigured() ? 'smtp' : 'preview',
  };

  const transporter = createTransporter();
  if (transporter) {
    const info = await transporter.sendMail({ from, to, subject, text, html });
    entry.messageId = info.messageId;
  } else {
    console.log(`[MAILER PREVIEW] To: ${to} | Subject: ${subject}`);
  }

  recentEmails.unshift(entry);
  if (recentEmails.length > 20) recentEmails.pop();
  return entry;
}

export function getRecentEmails() {
  return recentEmails;
}

export async function sendWelcomeEmail({ to, name }) {
  const html = wrapHtml(
    `Welcome to Public Says, ${name || 'Reader'}!`,
    `<p>Your account is verified and ready. Vote on live polls, track your opinion timeline, and join community discussions.</p>`
  );
  return sendMail({
    to,
    subject: 'Welcome to Public Says',
    html,
    text: `Welcome to Public Says, ${name || 'Reader'}! Your account is verified and ready.`,
  });
}

export async function sendVerificationEmail({ to, name, code }) {
  const html = wrapHtml(
    'Verify your email address',
    `<p>Hi ${name || 'there'},</p>
     <p>Use the verification code below to confirm your email address:</p>
     <p style="font-size:24px; font-weight:700; letter-spacing:4px; color:#FF5A00; margin:16px 0;">${code}</p>
     <p>This code expires in 10 minutes.</p>`
  );
  return sendMail({
    to,
    subject: 'Your Public Says verification code',
    html,
    text: `Your Public Says verification code is ${code}.`,
  });
}

export async function sendPasswordResetEmail({ to, name, resetUrl, token }) {
  const html = wrapHtml(
    'Reset your password',
    `<p>Hi ${name || 'there'},</p>
     <p>We received a request to reset your password. Use the link or token below (valid for 1 hour):</p>
     <p style="margin:16px 0;"><a href="${resetUrl}" style="display:inline-block; background:#FF5A00; color:#fff; padding:10px 18px; border-radius:8px; text-decoration:none; font-weight:600;">Reset Password</a></p>
     <p style="font-size:12px; color:#64748B;">Token: <code>${token}</code></p>`
  );
  return sendMail({
    to,
    subject: 'Reset your Public Says password',
    html,
    text: `Reset your password using token: ${token} (${resetUrl})`,
  });
}

export async function sendAdminInviteEmail({ to, name, role, tempPassword }) {
  const html = wrapHtml(
    'You have been added as a Public Says Admin',
    `<p>Hi ${name || 'Team Member'},</p>
     <p>A Super Admin has created an account for you with the role <strong>${role}</strong>.</p>
     ${tempPassword ? `<p>Temporary password: <code>${tempPassword}</code></p>` : ''}
     <p>Please sign in and update your password after your first login.</p>`
  );
  return sendMail({
    to,
    subject: 'Your Public Says Admin Studio Account',
    html,
    text: `You have been invited to Public Says Admin Studio as ${role}.`,
  });
}

