const recentEmails = [];

const RESEND_ENDPOINT = 'https://api.resend.com/emails';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isResendConfigured() {
  return Boolean((process.env.RESEND_API_KEY || '').trim());
}

export function isEmailConfigured() {
  return isResendConfigured();
}

// Kept as alias for backwards compatibility
export const isSmtpConfigured = isEmailConfigured;

function getFromAddress() {
  return (
    (process.env.RESEND_FROM || '').trim() ||
    (process.env.SMTP_FROM || '').trim() ||
    'Public Says <onboarding@resend.dev>'
  );
}

function wrapHtml(title, bodyHtml) {
  const safeTitle = escapeHtml(title);
  return `
  <!doctype html>
  <html>
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    </head>
    <body style="margin:0; padding:0; background:#F7F8FC; font-family:'DM Sans','Segoe UI',Arial,sans-serif; color:#001A4D;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#F7F8FC; padding:28px 16px;">
        <tr>
          <td align="center">
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px; background:#FFFFFF; border:1px solid #E4E8F2; border-radius:20px; overflow:hidden;">
              <tr>
                <td style="background:#FD4040; background-image:linear-gradient(90deg, #FF2F75 0%, #FD4040 100%); padding:20px 28px; color:#FFFFFF; font-weight:700; font-size:20px; letter-spacing:-0.01em;">
                  Public Says
                </td>
              </tr>
              <tr>
                <td style="padding:28px; line-height:1.6; font-size:15px; color:#334770;">
                  <h2 style="margin:0 0 14px; font-size:22px; line-height:1.3; color:#001A4D; font-weight:700;">${safeTitle}</h2>
                  ${bodyHtml}
                </td>
              </tr>
              <tr>
                <td style="padding:16px 28px; background:#F7F8FC; border-top:1px solid #E4E8F2; font-size:12px; color:#5C6D91;">
                  Public Says &middot; Community Polls &amp; Journalism
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </body>
  </html>`;
}

export async function sendMail({ to, subject, html, text }) {
  const from = getFromAddress();
  const recipients = Array.isArray(to) ? to : [to];
  const configured = isResendConfigured();

  const entry = {
    to,
    from,
    subject,
    text: text || '',
    html,
    sentAt: new Date().toISOString(),
    mode: configured ? 'resend' : 'preview',
  };

  if (configured) {
    const res = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY.trim()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: recipients,
        subject,
        html,
        ...(text ? { text } : {}),
      }),
    });

    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      const errMsg = payload?.message || payload?.error?.message || `Resend API error (${res.status})`;
      throw new Error(errMsg);
    }
    entry.messageId = payload.id;
  } else {
    console.log(`[MAILER PREVIEW] To: ${recipients.join(', ')} | Subject: ${subject}`);
  }

  recentEmails.unshift(entry);
  if (recentEmails.length > 20) recentEmails.pop();
  return entry;
}

export function getRecentEmails() {
  return recentEmails;
}

export async function sendWelcomeEmail({ to, name }) {
  const safeName = escapeHtml(name || 'Reader');
  const html = wrapHtml(
    `Welcome to Public Says, ${name || 'Reader'}!`,
    `<p style="margin:0 0 12px;">Hi <strong style="color:#001A4D;">${safeName}</strong>,</p>
     <p style="margin:0 0 12px;">Your account is verified and ready. Vote on live polls, track your opinion timeline, and join community discussions.</p>`
  );
  return sendMail({
    to,
    subject: 'Welcome to Public Says',
    html,
    text: `Welcome to Public Says, ${name || 'Reader'}! Your account is verified and ready.`,
  });
}

export async function sendVerificationEmail({ to, name, code }) {
  const safeName = escapeHtml(name || 'there');
  const safeCode = escapeHtml(code);
  const html = wrapHtml(
    'Verify your email address',
    `<p style="margin:0 0 12px;">Hi <strong style="color:#001A4D;">${safeName}</strong>,</p>
     <p style="margin:0 0 16px;">Use the verification code below to confirm your email address:</p>
     <div style="background:#FFF0F5; border:1px solid #FFC2D8; border-radius:14px; padding:18px 20px; text-align:center; margin:16px 0 20px;">
       <span style="font-size:30px; font-weight:700; letter-spacing:8px; color:#FD4040; font-family:'Courier New',monospace;">${safeCode}</span>
     </div>
     <p style="margin:0; font-size:13px; color:#5C6D91;">This code expires in 10 minutes. If you didn&rsquo;t request this code, you can safely ignore this email.</p>`
  );
  return sendMail({
    to,
    subject: 'Your Public Says verification code',
    html,
    text: `Your Public Says verification code is ${code}. This code expires in 10 minutes.`,
  });
}

export async function sendPasswordResetEmail({ to, name, resetUrl, token }) {
  const safeName = escapeHtml(name || 'there');
  const safeUrl = escapeHtml(resetUrl);
  const safeToken = escapeHtml(token);
  const html = wrapHtml(
    'Reset your password',
    `<p style="margin:0 0 12px;">Hi <strong style="color:#001A4D;">${safeName}</strong>,</p>
     <p style="margin:0 0 16px;">We received a request to reset your password. Use the button or token below (valid for 1 hour):</p>
     <p style="margin:20px 0;">
       <a href="${safeUrl}" style="display:inline-block; background:#FD4040; background-image:linear-gradient(90deg, #FF2F75 0%, #FD4040 100%); color:#FFFFFF; padding:12px 24px; border-radius:10px; text-decoration:none; font-weight:600; font-size:14px;">Reset Password</a>
     </p>
     <p style="margin:0; font-size:12px; color:#5C6D91;">Token: <code style="background:#FFF0F5; color:#D91B5C; padding:2px 6px; border-radius:4px;">${safeToken}</code></p>`
  );
  return sendMail({
    to,
    subject: 'Reset your Public Says password',
    html,
    text: `Reset your password using token: ${token} (${resetUrl})`,
  });
}

export async function sendAdminInviteEmail({ to, name, role, tempPassword }) {
  const safeName = escapeHtml(name || 'Team Member');
  const safeRole = escapeHtml(role);
  const safeTempPassword = tempPassword ? escapeHtml(tempPassword) : '';
  const html = wrapHtml(
    'You have been added as a Public Says Admin',
    `<p style="margin:0 0 12px;">Hi <strong style="color:#001A4D;">${safeName}</strong>,</p>
     <p style="margin:0 0 12px;">A Super Admin has created an account for you with the role <strong style="color:#D91B5C;">${safeRole}</strong>.</p>
     ${safeTempPassword ? `<p style="margin:0 0 12px;">Temporary password: <code style="background:#FFF0F5; color:#D91B5C; padding:2px 6px; border-radius:4px;">${safeTempPassword}</code></p>` : ''}
     <p style="margin:0;">Please sign in and update your password after your first login.</p>`
  );
  return sendMail({
    to,
    subject: 'Your Public Says Admin Studio Account',
    html,
    text: `You have been invited to Public Says Admin Studio as ${role}.`,
  });
}
