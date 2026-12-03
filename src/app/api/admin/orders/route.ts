import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { DEFAULT_PLANS, PlanConfig } from "@/lib/plans";
import { sendWelcomeEmail } from "@/lib/mailer";

async function requireAdmin(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  const token = authHeader?.replace("Bearer ", "").trim();
  if (!token) {
    return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }

  const supabaseAdmin = getSupabaseAdmin();
  const {
    data: { user },
    error: userError,
  } = await supabaseAdmin.auth.getUser(token);

  if (userError || !user) {
    return { error: NextResponse.json({ error: "Invalid session" }, { status: 401 }) };
  }

  const { data: profile } = await supabaseAdmin
    .from("profiles")
    .select("role, is_active")
    .eq("id", user.id)
    .single();

  if (!profile || profile.role !== "admin" || !profile.is_active) {
    return { error: NextResponse.json({ error: "Admin access required" }, { status: 403 }) };
  }

  return { supabaseAdmin };
}

export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req);
  if ("error" in auth) return auth.error;

  const [{ data: orders, error: ordErr }, { data: settings }] = await Promise.all([
    auth.supabaseAdmin.from("orders").select("*").order("created_at", { ascending: false }),
    auth.supabaseAdmin.from("app_settings").select("*").eq("id", 1).maybeSingle(),
  ]);

  if (ordErr) {
    return NextResponse.json({ error: ordErr.message }, { status: 500 });
  }

  return NextResponse.json({
    orders: orders || [],
    settings: settings
      ? {
          ...settings,
          plans_json:
            Array.isArray(settings.plans_json) && settings.plans_json.length > 0
              ? settings.plans_json
              : DEFAULT_PLANS,
        }
      : {
          id: 1,
          enable_static_upi: true,
          upi_id: "",
          upi_qr_url: "",
          enable_razorpay: false,
          razorpay_key_id: "",
          razorpay_key_secret: "",
          starter_price_inr: 199,
          pro_price_inr: 499,
          annual_discount_pct: 25,
          smtp_host: "smtp.gmail.com",
          smtp_port: 587,
          smtp_user: "",
          smtp_pass: "",
          smtp_from_name: "",
          plans_json: DEFAULT_PLANS,
        },
  });
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdmin(req);
  if ("error" in auth) return auth.error;

  const body = await req.json();
  const { error } = await auth.supabaseAdmin
    .from("app_settings")
    .upsert({ id: 1, ...body });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}

export async function POST(req: NextRequest) {
  const auth = await requireAdmin(req);
  if ("error" in auth) return auth.error;

  const { action, orderId, customDays, customQuotaGb, rejectReason } = await req.json();
  if (!orderId || !action) {
    return NextResponse.json({ error: "orderId and action required" }, { status: 400 });
  }

  const { data: order, error: fetchErr } = await auth.supabaseAdmin
    .from("orders")
    .select("*")
    .eq("id", orderId)
    .single();

  if (fetchErr || !order) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }

  if (action === "reject") {
    await auth.supabaseAdmin
      .from("orders")
      .update({ status: "rejected", reject_reason: rejectReason || "Payment not verified" })
      .eq("id", orderId);
    return NextResponse.json({ success: true });
  }

  if (action === "approve") {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$";
    let generatedPassword = "";
    for (let i = 0; i < 12; i++) {
      generatedPassword += chars.charAt(Math.floor(Math.random() * chars.length));
    }

    const days =
      typeof customDays === "number" && customDays > 0
        ? customDays
        : order.billing_cycle === "annual"
          ? 365
          : 30;
    const expiresAt = new Date(Date.now() + days * 86400 * 1000).toISOString();

    const { data: settingsRow } = await auth.supabaseAdmin
      .from("app_settings")
      .select("*")
      .eq("id", 1)
      .maybeSingle();

    const plans: PlanConfig[] =
      Array.isArray(settingsRow?.plans_json) && settingsRow.plans_json.length > 0
        ? settingsRow.plans_json
        : DEFAULT_PLANS;
    const matchedPlan = plans.find((p) => p.name === order.plan_name);

    const GB = 1024 * 1024 * 1024;
    let quotaBytes: number | null = null;
    if (typeof customQuotaGb === "number" && customQuotaGb > 0) {
      quotaBytes = Math.round(customQuotaGb * GB);
    } else if (matchedPlan?.quotaGb && matchedPlan.quotaGb > 0) {
      quotaBytes = Math.round(matchedPlan.quotaGb * GB);
    } else if (order.plan_name === "Starter") {
      quotaBytes = 50 * GB;
    }

    const { data: created, error: createErr } = await auth.supabaseAdmin.auth.admin.createUser({
      email: order.customer_email,
      password: generatedPassword,
      email_confirm: true,
    });

    if (createErr || !created.user) {
      return NextResponse.json(
        { error: createErr?.message || "Could not create user account." },
        { status: 400 }
      );
    }

    await auth.supabaseAdmin
      .from("profiles")
      .update({
        expires_at: expiresAt,
        storage_quota_bytes: quotaBytes,
        is_active: true,
      })
      .eq("id", created.user.id);

    await auth.supabaseAdmin
      .from("orders")
      .update({ status: "approved" })
      .eq("id", orderId);

    const emailResult = await sendWelcomeEmail(
      {
        smtp_host: settingsRow?.smtp_host,
        smtp_port: settingsRow?.smtp_port,
        smtp_user: settingsRow?.smtp_user,
        smtp_pass: settingsRow?.smtp_pass,
        smtp_from_name: settingsRow?.smtp_from_name,
      },
      {
        toEmail: order.customer_email,
        customerName: order.customer_name,
        password: generatedPassword,
        planName: order.plan_name,
        quotaLabel: matchedPlan?.quotaLabel || (quotaBytes ? `${Math.round(quotaBytes / GB)} GB` : "Unlimited"),
        expiresAt,
        appUrl: req.nextUrl.origin,
      }
    );

    return NextResponse.json({
      success: true,
      credentials: {
        email: order.customer_email,
        password: generatedPassword,
      },
      emailSent: emailResult.sent,
      emailStatus: emailResult.message,
    });
  }

  return NextResponse.json({ error: "Invalid action" }, { status: 400 });
}
