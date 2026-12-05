import nodemailer from "nodemailer";

export interface SmtpConfig {
  smtp_host?: string;
  smtp_port?: number;
  smtp_user?: string;
  smtp_pass?: string;
  smtp_from_name?: string;
}

export async function sendWelcomeEmail(
  smtp: SmtpConfig,
  params: {
    toEmail: string;
    customerName: string;
    password: string;
    planName: string;
    quotaLabel: string;
    expiresAt: string;
    appUrl: string;
  }
): Promise<{ sent: boolean; message: string }> {
  if (!smtp.smtp_user || !smtp.smtp_pass) {
    return { sent: false, message: "SMTP not configured in Payment & Email Settings." };
  }

  const appName = process.env.NEXT_PUBLIC_APP_NAME || "TeleDrive";
  const host = smtp.smtp_host || "smtp.gmail.com";
  const port = Number(smtp.smtp_port) || 587;
  const fromName = smtp.smtp_from_name || appName;

  try {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: {
        user: smtp.smtp_user,
        pass: smtp.smtp_pass,
      },
    });

    const loginUrl = `${params.appUrl.replace(/\/$/, "")}/login`;
    const expiryText = new Date(params.expiresAt).toLocaleDateString("en-IN", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });

    const html = `
      <div style="font-family: 'Segoe UI', Arial, sans-serif; background:#f8fafc; padding:32px 16px; color:#0f172a;">
        <div style="max-width:600px; margin:0 auto; background:#ffffff; border-radius:16px; border:1px solid #e2e8f0; overflow:hidden;">
          <div style="background:#2563eb; color:#ffffff; padding:28px 32px;">
            <h1 style="margin:0; font-size:22px;">Congratulations, ${params.customerName}! 🎉</h1>
            <p style="margin:6px 0 0; font-size:14px; color:#dbeafe;">
              Your ${appName} (${params.planName}) account is now active.
            </p>
          </div>

          <div style="padding:28px 32px; font-size:14px; line-height:1.6;">
            <p style="margin-top:0;">
              Thank you for choosing <strong>${appName}</strong>! Below are your private login credentials and a quick guide to get started in under 60 seconds.
            </p>

            <div style="background:#f1f5f9; border:1px solid #cbd5e1; border-radius:12px; padding:16px 20px; margin:20px 0;">
              <p style="margin:0 0 8px; font-weight:700; color:#0f172a;">Your Login Credentials</p>
              <p style="margin:4px 0;"><strong>Login URL:</strong> <a href="${loginUrl}" style="color:#2563eb;">${loginUrl}</a></p>
              <p style="margin:4px 0;"><strong>Email:</strong> <code style="background:#e2e8f0; padding:2px 6px; border-radius:4px;">${params.toEmail}</code></p>
              <p style="margin:4px 0;"><strong>Password:</strong> <code style="background:#e2e8f0; padding:2px 6px; border-radius:4px;">${params.password}</code></p>
              <p style="margin:8px 0 0; font-size:12px; color:#475569;">
                Plan: <strong>${params.planName}</strong> • Quota: <strong>${params.quotaLabel}</strong> • Valid until: <strong>${expiryText}</strong>
              </p>
            </div>

            <div style="text-align:center; margin:24px 0;">
              <a href="${loginUrl}" style="display:inline-block; background:#2563eb; color:#ffffff; text-decoration:none; font-weight:600; padding:12px 28px; border-radius:10px;">
                Open My ${appName} →
              </a>
            </div>

            <h2 style="font-size:16px; margin:24px 0 10px; color:#0f172a;">Quick Start Guide</h2>
            <ol style="padding-left:20px; margin:0; color:#334155;">
              <li style="margin-bottom:8px;"><strong>Sign In:</strong> Open the login link above and enter your email and password.</li>
              <li style="margin-bottom:8px;"><strong>Connect Telegram (One-Time):</strong> Click <em>Connect with QR Code</em>, open Telegram on your phone → <em>Settings → Devices → Link Desktop Device</em>, and scan the QR code.</li>
              <li style="margin-bottom:8px;"><strong>Create Your Private Vault:</strong> Click <em>Create Vault</em> to make a private channel on your own Telegram account (your files stay 100% under your control).</li>
              <li style="margin-bottom:8px;"><strong>Upload & Sync:</strong> Drag & drop files or entire folders, toggle <em>Vault Encryption</em> for AES-256 protection, or forward files to your channel on mobile with a <code>/FolderName</code> caption and click <em>Sync from Telegram</em>.</li>
            </ol>

            <p style="margin-top:24px; font-size:12px; color:#64748b;">
              <strong>Security Tip:</strong> You can reset or change your password anytime using the <strong>Forgot Password?</strong> option on the login page (or by contacting the administrator). Also keep your Telegram account active and enable Two-Step Verification in Telegram.
            </p>
          </div>
        </div>
      </div>
    `;

    await transporter.sendMail({
      from: `"${fromName}" <${smtp.smtp_user}>`,
      to: params.toEmail,
      subject: `Welcome to ${appName}! Your ${params.planName} Login Credentials`,
      html,
    });

    return { sent: true, message: `Welcome email sent to ${params.toEmail}` };
  } catch (err: unknown) {
    return {
      sent: false,
      message: err instanceof Error ? err.message : "Failed to send email.",
    };
  }
}

export async function sendAdminOrderNotificationEmail(
  smtp: SmtpConfig & { admin_notify_email?: string },
  params: {
    customerName: string;
    customerEmail: string;
    planName: string;
    billingCycle: string;
    amountInr: number;
    paymentRef: string;
    appUrl: string;
  }
): Promise<void> {
  const toAdmin = smtp.admin_notify_email || smtp.smtp_user;
  if (!smtp.smtp_user || !smtp.smtp_pass || !toAdmin) return;

  const appName = process.env.NEXT_PUBLIC_APP_NAME || "TeleDrive";
  const host = smtp.smtp_host || "smtp.gmail.com";
  const port = Number(smtp.smtp_port) || 587;
  const fromName = smtp.smtp_from_name || appName;

  try {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: {
        user: smtp.smtp_user,
        pass: smtp.smtp_pass,
      },
    });

    const adminUrl = `${params.appUrl.replace(/\/$/, "")}/admin`;
    await transporter.sendMail({
      from: `"${fromName}" <${smtp.smtp_user}>`,
      to: toAdmin,
      subject: `[New Order] ₹${params.amountInr} - ${params.customerName} (${params.planName})`,
      html: `
        <div style="font-family:'Segoe UI',Arial,sans-serif;padding:24px;background:#f8fafc;color:#0f172a;">
          <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:14px;border:1px solid #e2e8f0;padding:24px;">
            <h2 style="margin:0 0 12px;color:#2563eb;">New Order Received!</h2>
            <p style="margin:4px 0;"><strong>Customer:</strong> ${params.customerName} (${params.customerEmail})</p>
            <p style="margin:4px 0;"><strong>Plan:</strong> ${params.planName} (${params.billingCycle})</p>
            <p style="margin:4px 0;"><strong>Amount:</strong> ₹${params.amountInr}</p>
            <p style="margin:4px 0;"><strong>UTR / Ref:</strong> <code>${params.paymentRef || "N/A"}</code></p>
            <div style="margin-top:20px;">
              <a href="${adminUrl}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:600;padding:10px 20px;border-radius:8px;">
                Review & Approve in Admin Panel →
              </a>
            </div>
          </div>
        </div>
      `,
    });
  } catch {
    // ignore admin email notification errors so customer order still succeeds
  }
}

export async function sendOtpEmail(
  smtp: SmtpConfig,
  params: { toEmail: string; otp: string }
): Promise<{ sent: boolean; message: string }> {
  if (!smtp.smtp_user || !smtp.smtp_pass) {
    return { sent: false, message: "SMTP not configured in Admin Settings." };
  }
  const appName = process.env.NEXT_PUBLIC_APP_NAME || "TeleDrive";
  const host = smtp.smtp_host || "smtp.gmail.com";
  const port = Number(smtp.smtp_port) || 587;
  const fromName = smtp.smtp_from_name || appName;

  try {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user: smtp.smtp_user, pass: smtp.smtp_pass },
    });

    await transporter.sendMail({
      from: `"${fromName}" <${smtp.smtp_user}>`,
      replyTo: smtp.smtp_user,
      to: params.toEmail,
      subject: `${appName} Password Reset Code: ${params.otp}`,
      text: `Your ${appName} password reset code is: ${params.otp}\n\nThis code expires in 10 minutes. If you did not request this, you can safely ignore this email.`,
      html: `
        <div style="font-family:'Segoe UI',Arial,sans-serif;background:#f8fafc;padding:28px 16px;color:#0f172a;">
          <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:16px;border:1px solid #e2e8f0;padding:28px;">
            <h2 style="margin:0 0 8px;font-size:20px;color:#0f172a;">${appName} Password Reset</h2>
            <p style="margin:0 0 20px;font-size:14px;color:#475569;">Use the 6-digit verification code below to reset your password. It expires in 10 minutes.</p>
            <div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:12px;padding:18px;text-align:center;font-size:30px;font-weight:800;letter-spacing:8px;color:#1d4ed8;">
              ${params.otp}
            </div>
            <p style="margin:20px 0 0;font-size:12px;color:#64748b;">If you did not request a password reset, you can safely ignore this email.</p>
          </div>
        </div>
      `,
    });

    return { sent: true, message: "OTP sent to your email." };
  } catch (err: unknown) {
    return {
      sent: false,
      message: err instanceof Error ? err.message : "Failed to send OTP email.",
    };
  }
}
