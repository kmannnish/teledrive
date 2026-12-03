import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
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
    return {
      error: NextResponse.json(
        { error: `Invalid session: ${userError?.message || "no user"}` },
        { status: 401 }
      ),
    };
  }

  const { data: profile, error: profileError } = await supabaseAdmin
    .from("profiles")
    .select("role, is_active")
    .eq("id", user.id)
    .single();

  if (profileError || !profile || profile.role !== "admin" || !profile.is_active) {
    return {
      error: NextResponse.json(
        {
          error: `Admin access required (${profileError?.message || `role=${profile?.role}, active=${profile?.is_active}`})`,
        },
        { status: 403 }
      ),
    };
  }

  return { supabaseAdmin, adminId: user.id };
}

export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req);
  if ("error" in auth) return auth.error;

  const [{ data, error }, { data: fileStats }] = await Promise.all([
    auth.supabaseAdmin
      .from("profiles")
      .select("id, email, role, is_active, expires_at, storage_quota_bytes, telegram_channel_id, created_at")
      .order("created_at", { ascending: false }),
    auth.supabaseAdmin.from("files").select("user_id, size_bytes"),
  ]);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const usageMap = new Map<string, { used_bytes: number; file_count: number }>();
  for (const row of fileStats || []) {
    const cur = usageMap.get(row.user_id) || { used_bytes: 0, file_count: 0 };
    cur.used_bytes += Number(row.size_bytes) || 0;
    cur.file_count += 1;
    usageMap.set(row.user_id, cur);
  }

  const enriched = (data || []).map((u) => {
    const stats = usageMap.get(u.id) || { used_bytes: 0, file_count: 0 };
    return { ...u, used_bytes: stats.used_bytes, file_count: stats.file_count };
  });

  return NextResponse.json({ users: enriched });
}

export async function POST(req: NextRequest) {
  const auth = await requireAdmin(req);
  if ("error" in auth) return auth.error;

  const { email, password, expires_at, storage_quota_bytes } = await req.json();
  if (!email || !password || password.length < 6) {
    return NextResponse.json(
      { error: "Valid email and password (min 6 chars) are required." },
      { status: 400 }
    );
  }

  const { data, error } = await auth.supabaseAdmin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });

  if (error || !data.user) {
    return NextResponse.json({ error: error?.message || "Failed to create user." }, { status: 400 });
  }

  await auth.supabaseAdmin
    .from("profiles")
    .update({
      expires_at: expires_at || null,
      storage_quota_bytes:
        typeof storage_quota_bytes === "number" ? storage_quota_bytes : null,
    })
    .eq("id", data.user.id);

  return NextResponse.json({ user: data.user }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdmin(req);
  if ("error" in auth) return auth.error;

  const {
    userId,
    is_active,
    expires_at,
    storage_quota_bytes,
    new_password,
    revoke_telegram,
    resend_email,
  } = await req.json();
  if (!userId) {
    return NextResponse.json({ error: "userId required." }, { status: 400 });
  }

  if (userId === auth.adminId && is_active === false) {
    return NextResponse.json({ error: "Cannot suspend your own admin account." }, { status: 400 });
  }

  let effectivePassword = typeof new_password === "string" ? new_password.trim() : "";
  if (resend_email && !effectivePassword) {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$";
    for (let i = 0; i < 12; i++) {
      effectivePassword += chars.charAt(Math.floor(Math.random() * chars.length));
    }
  }

  if (effectivePassword) {
    if (effectivePassword.length < 6) {
      return NextResponse.json({ error: "Password must be at least 6 characters." }, { status: 400 });
    }
    const { error: pwErr } = await auth.supabaseAdmin.auth.admin.updateUserById(userId, {
      password: effectivePassword,
    });
    if (pwErr) {
      return NextResponse.json({ error: pwErr.message }, { status: 400 });
    }
  }

  const updates: Record<string, unknown> = {};
  if (typeof is_active === "boolean") updates.is_active = is_active;
  if (expires_at !== undefined) updates.expires_at = expires_at;
  if (storage_quota_bytes !== undefined) updates.storage_quota_bytes = storage_quota_bytes;
  if (revoke_telegram === true) {
    updates.telegram_session = null;
    updates.telegram_channel_id = null;
  }

  if (Object.keys(updates).length > 0) {
    const { error } = await auth.supabaseAdmin
      .from("profiles")
      .update(updates)
      .eq("id", userId);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
  }

  let emailStatus = "";
  if (resend_email) {
    const [{ data: userProfile }, { data: smtp }] = await Promise.all([
      auth.supabaseAdmin
        .from("profiles")
        .select("email, expires_at, storage_quota_bytes")
        .eq("id", userId)
        .single(),
      auth.supabaseAdmin
        .from("app_settings")
        .select("smtp_host, smtp_port, smtp_user, smtp_pass, smtp_from_name")
        .eq("id", 1)
        .maybeSingle(),
    ]);

    if (userProfile && smtp) {
      const GB = 1024 * 1024 * 1024;
      const quotaLabel =
        userProfile.storage_quota_bytes != null
          ? `${Math.round(userProfile.storage_quota_bytes / GB)} GB`
          : "Unlimited";
      const res = await sendWelcomeEmail(smtp, {
        toEmail: userProfile.email,
        customerName: userProfile.email.split("@")[0],
        password: effectivePassword,
        planName: "Cloud Drive Plan",
        quotaLabel,
        expiresAt:
          userProfile.expires_at ||
          new Date(Date.now() + 365 * 86400 * 1000).toISOString(),
        appUrl: req.nextUrl.origin,
      });
      emailStatus = res.message;
    }
  }

  return NextResponse.json({
    success: true,
    generatedPassword: resend_email ? effectivePassword : undefined,
    emailStatus,
  });
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdmin(req);
  if ("error" in auth) return auth.error;

  const { userId } = await req.json();
  if (!userId) {
    return NextResponse.json({ error: "userId required." }, { status: 400 });
  }

  if (userId === auth.adminId) {
    return NextResponse.json({ error: "Cannot delete your own admin account." }, { status: 400 });
  }

  const { error } = await auth.supabaseAdmin.auth.admin.deleteUser(userId);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
