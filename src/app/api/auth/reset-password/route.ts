import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { sendOtpEmail } from "@/lib/mailer";

function getSigningSecret(): string {
  return process.env.SUPABASE_SERVICE_ROLE_KEY || "teledrive-otp-fallback-secret";
}

function signOtp(email: string, otp: string, expiresAt: number): string {
  return crypto
    .createHmac("sha256", getSigningSecret())
    .update(`${email.toLowerCase()}|${otp}|${expiresAt}`)
    .digest("hex");
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const action = String(body.action || "");
    const email = String(body.email || "").trim().toLowerCase();

    if (!email) {
      return NextResponse.json({ error: "Email is required." }, { status: 400 });
    }

    const supabaseAdmin = getSupabaseAdmin();

    if (action === "send_otp") {
      const { data: profile } = await supabaseAdmin
        .from("profiles")
        .select("id, email, is_active")
        .eq("email", email)
        .maybeSingle();

      if (!profile) {
        return NextResponse.json({ error: "No account found with that email." }, { status: 404 });
      }
      if (!profile.is_active) {
        return NextResponse.json({ error: "Account is suspended or inactive." }, { status: 403 });
      }

      const { data: smtp } = await supabaseAdmin
        .from("store_settings")
        .select("smtp_host, smtp_port, smtp_user, smtp_pass, smtp_from_name")
        .eq("id", 1)
        .maybeSingle();

      const otp = String(crypto.randomInt(100000, 1000000));
      const expiresAt = Date.now() + 10 * 60 * 1000;
      const sig = signOtp(email, otp, expiresAt);
      const otpToken = `${expiresAt}.${sig}`;

      const mailRes = await sendOtpEmail(smtp || {}, { toEmail: email, otp });
      if (!mailRes.sent) {
        return NextResponse.json({ error: mailRes.message }, { status: 500 });
      }

      return NextResponse.json({ ok: true, otpToken });
    }

    if (action === "verify_otp") {
      const otp = String(body.otp || "").trim();
      const newPassword = String(body.newPassword || "");
      const otpToken = String(body.otpToken || "");

      if (!otp || !otpToken || newPassword.length < 6) {
        return NextResponse.json(
          { error: "Valid 6-digit OTP and password (min 6 chars) are required." },
          { status: 400 }
        );
      }

      const [expStr, sig] = otpToken.split(".");
      const expiresAt = Number(expStr);
      if (!expiresAt || !sig || Date.now() > expiresAt) {
        return NextResponse.json({ error: "OTP expired. Please request a new code." }, { status: 400 });
      }

      const expected = signOtp(email, otp, expiresAt);
      if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
        return NextResponse.json({ error: "Invalid OTP code." }, { status: 400 });
      }

      const { data: profile } = await supabaseAdmin
        .from("profiles")
        .select("id")
        .eq("email", email)
        .maybeSingle();

      if (!profile) {
        return NextResponse.json({ error: "User not found." }, { status: 404 });
      }

      const { error: updErr } = await supabaseAdmin.auth.admin.updateUserById(profile.id, {
        password: newPassword,
      });
      if (updErr) {
        return NextResponse.json({ error: updErr.message }, { status: 400 });
      }

      return NextResponse.json({ ok: true });
    }

    if (action === "change_with_old") {
      const oldPassword = String(body.oldPassword || "");
      const newPassword = String(body.newPassword || "");

      if (!oldPassword || newPassword.length < 6) {
        return NextResponse.json(
          { error: "Current password and new password (min 6 chars) are required." },
          { status: 400 }
        );
      }

      const tempClient = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
      );

      const { data: authData, error: signErr } = await tempClient.auth.signInWithPassword({
        email,
        password: oldPassword,
      });
      if (signErr || !authData.user) {
        return NextResponse.json({ error: "Current password is incorrect." }, { status: 401 });
      }

      const { error: updErr } = await supabaseAdmin.auth.admin.updateUserById(authData.user.id, {
        password: newPassword,
      });
      if (updErr) {
        return NextResponse.json({ error: updErr.message }, { status: 400 });
      }

      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Password reset failed." },
      { status: 500 }
    );
  }
}
