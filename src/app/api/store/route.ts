import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export async function GET() {
  try {
    const supabaseAdmin = getSupabaseAdmin();
    const { data, error } = await supabaseAdmin
      .from("app_settings")
      .select(
        "enable_static_upi, upi_id, upi_qr_url, enable_razorpay, razorpay_key_id, starter_price_inr, pro_price_inr, annual_discount_pct"
      )
      .eq("id", 1)
      .maybeSingle();

    if (error) {
      return NextResponse.json({
        settings: {
          enable_static_upi: true,
          upi_id: "",
          upi_qr_url: "",
          enable_razorpay: false,
          razorpay_key_id: "",
          starter_price_inr: 199,
          pro_price_inr: 499,
          annual_discount_pct: 25,
        },
      });
    }

    return NextResponse.json({
      settings: data || {
        enable_static_upi: true,
        upi_id: "",
        upi_qr_url: "",
        enable_razorpay: false,
        razorpay_key_id: "",
        starter_price_inr: 199,
        pro_price_inr: 499,
        annual_discount_pct: 25,
      },
    });
  } catch {
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      customer_name,
      customer_email,
      plan_name,
      billing_cycle,
      amount_inr,
      payment_method,
      payment_ref,
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
    } = body;

    if (!customer_name?.trim() || !customer_email?.trim() || !plan_name) {
      return NextResponse.json(
        { error: "Name, email, and plan are required." },
        { status: 400 }
      );
    }

    const supabaseAdmin = getSupabaseAdmin();

    if (payment_method === "static_upi" && !payment_ref?.trim()) {
      return NextResponse.json(
        { error: "Please enter your UPI UTR / Transaction Reference number." },
        { status: 400 }
      );
    }

    if (payment_method === "razorpay") {
      const { data: settings } = await supabaseAdmin
        .from("app_settings")
        .select("razorpay_key_secret")
        .eq("id", 1)
        .single();

      if (settings?.razorpay_key_secret && razorpay_order_id && razorpay_payment_id && razorpay_signature) {
        const expected = crypto
          .createHmac("sha256", settings.razorpay_key_secret)
          .update(`${razorpay_order_id}|${razorpay_payment_id}`)
          .digest("hex");
        if (expected !== razorpay_signature) {
          return NextResponse.json({ error: "Invalid Razorpay signature." }, { status: 400 });
        }
      }
    }

    const { data: order, error } = await supabaseAdmin
      .from("orders")
      .insert({
        customer_name: customer_name.trim(),
        customer_email: customer_email.trim(),
        plan_name,
        billing_cycle: billing_cycle || "monthly",
        amount_inr: Number(amount_inr) || 0,
        payment_method: payment_method || "static_upi",
        payment_ref: payment_ref?.trim() || razorpay_payment_id || "",
        status: "pending",
      })
      .select()
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ order }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Failed to create order." }, { status: 500 });
  }
}
