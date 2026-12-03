import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export async function GET() {
  try {
    const supabaseAdmin = getSupabaseAdmin();
    const { data, error } = await supabaseAdmin
      .from("feedbacks")
      .select("id, name, role, rating, message, created_at")
      .eq("is_approved", true)
      .order("created_at", { ascending: false })
      .limit(20);

    if (error) {
      return NextResponse.json({ feedbacks: [] });
    }
    return NextResponse.json({ feedbacks: data || [] });
  } catch {
    return NextResponse.json({ feedbacks: [] });
  }
}

export async function POST(req: NextRequest) {
  try {
    const { name, role, rating, message } = await req.json();
    if (!name?.trim() || !message?.trim()) {
      return NextResponse.json({ error: "Name and feedback message are required." }, { status: 400 });
    }

    const safeRating = Math.min(5, Math.max(1, Number(rating) || 5));
    const supabaseAdmin = getSupabaseAdmin();

    const { error } = await supabaseAdmin.from("feedbacks").insert({
      name: name.trim(),
      role: role?.trim() || "Verified User",
      rating: safeRating,
      message: message.trim(),
      is_approved: false,
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Failed to submit feedback." }, { status: 500 });
  }
}
