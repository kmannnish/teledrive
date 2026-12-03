"use client";

import Link from "next/link";
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Copy,
  CreditCard,
  Folder,
  FolderSync,
  HardDrive,
  Loader2,
  Lock,
  MessageSquarePlus,
  Moon,
  QrCode,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Star,
  Sun,
  UploadCloud,
  X,
  Zap,
} from "lucide-react";
import { useEffect, useState } from "react";
import { DEFAULT_PLANS, PlanConfig } from "@/lib/plans";

interface StoreSettings {
  enable_static_upi: boolean;
  upi_id: string;
  upi_qr_url: string;
  enable_razorpay: boolean;
  razorpay_key_id: string;
  starter_price_inr: number;
  pro_price_inr: number;
  annual_discount_pct: number;
  plans_json?: PlanConfig[];
}

interface FeedbackItem {
  id: string;
  name: string;
  role: string;
  rating: number;
  message: string;
}

const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME || "TeleDrive";

const SLIDES = [
  {
    step: "Step 01 • Instant Connect",
    title: "Scan QR Code to Link Your Private Telegram",
    desc: "No API setup or bot tokens needed. Scan once from Telegram → Settings → Devices and your personal cloud stays connected across sessions.",
    badge: "Zero Server Storage",
    mockupTitle: "QR Code Device Link",
    mockupItems: [
      "Direct Browser ↔ Telegram WebSocket",
      "Auto-creates Private Vault Channel",
      "Persistent session across browser restarts",
    ],
  },
  {
    step: "Step 02 • Google Drive Experience",
    title: "Drag & Drop Folders with Live MB/s Speed & ETA",
    desc: "Upload entire nested folders, move files between folders with drag-and-drop, select with Shift/Ctrl/box drag, or export any folder as .zip.",
    badge: "2 GB+ Auto-Split",
    mockupTitle: "Uploading MyProjects (14 of 18 files)",
    mockupItems: [
      "4.8 MB/s • ~12s left • 78% Complete",
      "Nested subfolders preserved automatically",
      "Instant 10 KB photo thumbnails in Grid View",
    ],
  },
  {
    step: "Step 03 • Zero-Knowledge Privacy",
    title: "Optional Browser-Side AES-256-GCM Vault",
    desc: "Lock your workspace with a Vault Password. Files are encrypted in your browser before touching Telegram—only you hold the decryption key.",
    badge: "Military-Grade AES-256",
    mockupTitle: "Vault Encryption: ON",
    mockupItems: [
      "PBKDF2 100,000-round key derivation",
      "Random 16-byte salt + 12-byte IV per file",
      "Automatic decryption on preview & download",
    ],
  },
  {
    step: "Step 04 • Mobile & Lightbox",
    title: "Forward from Mobile Telegram & Preview in Fullscreen",
    desc: "Send photos from your phone with a /Photos/2026 caption and click Sync from Telegram. Preview images with 500% zoom, PDFs, videos, audio, and code.",
    badge: "Cross-Device Sync",
    mockupTitle: "Fullscreen Lightbox & Sync",
    mockupItems: [
      "Mouse wheel & two-finger pinch zoom",
      "Video, Audio, PDF, and Code/Text viewer",
      "Caption-to-folder routing from Telegram app",
    ],
  },
];

const WHY_CARDS = [
  {
    icon: HardDrive,
    title: "No 15 GB Paywall",
    desc: "Traditional clouds charge monthly for every 100 GB. Your Telegram channel gives you unlimited storage.",
  },
  {
    icon: ShieldCheck,
    title: "100% Data Ownership",
    desc: "Your files live inside your own private Telegram channel—never trapped on someone else's server.",
  },
  {
    icon: Lock,
    title: "AES-256 Vault Mode",
    desc: "Encrypt sensitive documents client-side in your browser before they ever leave your device.",
  },
  {
    icon: Zap,
    title: "Direct Transfer Speed",
    desc: "Browser-direct MTProto streams files straight to Telegram with zero middleman server bottlenecks.",
  },
];

export default function LandingPage() {
  const [darkMode, setDarkMode] = useState(false);
  const [billingCycle, setBillingCycle] = useState<"monthly" | "annual">("monthly");
  const [activeSlide, setActiveSlide] = useState(0);
  const [whyIndex, setWhyIndex] = useState(0);

  const [storeSettings, setStoreSettings] = useState<StoreSettings>({
    enable_static_upi: true,
    upi_id: "",
    upi_qr_url: "",
    enable_razorpay: false,
    razorpay_key_id: "",
    starter_price_inr: 199,
    pro_price_inr: 499,
    annual_discount_pct: 25,
    plans_json: DEFAULT_PLANS,
  });

  const [feedbacks, setFeedbacks] = useState<FeedbackItem[]>([]);
  const [showFeedbackModal, setShowFeedbackModal] = useState(false);
  const [fbName, setFbName] = useState("");
  const [fbRole, setFbRole] = useState("");
  const [fbRating, setFbRating] = useState(5);
  const [fbMessage, setFbMessage] = useState("");
  const [fbSubmitting, setFbSubmitting] = useState(false);
  const [fbSuccess, setFbSuccess] = useState(false);

  const [checkoutPlan, setCheckoutPlan] = useState<{
    name: string;
    amountInr: number;
  } | null>(null);
  const [custName, setCustName] = useState("");
  const [custEmail, setCustEmail] = useState("");
  const [paymentRef, setPaymentRef] = useState("");
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [orderError, setOrderError] = useState("");
  const [orderSuccess, setOrderSuccess] = useState(false);
  const [copiedUpi, setCopiedUpi] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem("teledrive_theme");
    if (saved === "dark") {
      document.documentElement.classList.add("dark");
      setDarkMode(true);
    }
    fetch("/api/store")
      .then((r) => r.json())
      .then((d) => {
        if (d?.settings) setStoreSettings(d.settings);
      })
      .catch(() => {});
    fetch("/api/feedback")
      .then((r) => r.json())
      .then((d) => {
        if (d?.feedbacks) setFeedbacks(d.feedbacks);
      })
      .catch(() => {});
  }, []);

  // Smooth auto-advance slider
  useEffect(() => {
    const timer = setInterval(() => {
      setActiveSlide((prev) => (prev + 1) % SLIDES.length);
    }, 5500);
    return () => clearInterval(timer);
  }, []);

  function toggleTheme() {
    const next = !darkMode;
    setDarkMode(next);
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("teledrive_theme", next ? "dark" : "light");
  }

  function calcPrice(monthlyInr: number) {
    if (billingCycle === "monthly") return monthlyInr;
    const annual = monthlyInr * 12 * (1 - (storeSettings.annual_discount_pct || 0) / 100);
    return Math.round(annual);
  }

  async function handleSubmitOrder(e: React.FormEvent) {
    e.preventDefault();
    if (!checkoutPlan) return;
    setOrderError("");
    setSubmittingOrder(true);

    try {
      const res = await fetch("/api/store", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer_name: custName,
          customer_email: custEmail,
          plan_name: checkoutPlan.name,
          billing_cycle: billingCycle,
          amount_inr: checkoutPlan.amountInr,
          payment_method: "static_upi",
          payment_ref: paymentRef,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setOrderError(data.error || "Could not submit order.");
      } else {
        setOrderSuccess(true);
        setCustName("");
        setCustEmail("");
        setPaymentRef("");
      }
    } catch {
      setOrderError("Network error while submitting order.");
    } finally {
      setSubmittingOrder(false);
    }
  }

  async function handleSubmitFeedback(e: React.FormEvent) {
    e.preventDefault();
    setFbSubmitting(true);
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: fbName,
          role: fbRole || "Verified User",
          rating: fbRating,
          message: fbMessage,
        }),
      });
      if (res.ok) {
        setFbSuccess(true);
        setFbName("");
        setFbRole("");
        setFbMessage("");
      }
    } finally {
      setFbSubmitting(false);
    }
  }

  const plans =
    storeSettings.plans_json && storeSettings.plans_json.length > 0
      ? storeSettings.plans_json
      : DEFAULT_PLANS;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-x-hidden">
      {/* Ambient Background Glows */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden -z-0">
        <div className="absolute -top-40 left-1/4 w-96 h-96 bg-blue-500/15 dark:bg-blue-500/10 rounded-full blur-3xl animate-pulse" />
        <div className="absolute top-1/3 -right-24 w-80 h-80 bg-indigo-500/15 dark:bg-indigo-500/10 rounded-full blur-3xl" />
      </div>

      {/* Navbar */}
      <header className="sticky top-0 z-30 bg-white/80 dark:bg-slate-900/80 backdrop-blur-lg border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-blue-600/20">
              <Cloud className="w-5 h-5" />
            </div>
            <span className="font-bold text-lg tracking-tight">{APP_NAME}</span>
          </div>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a href="#showcase" className="hover:text-blue-600 dark:hover:text-blue-400 transition">
              How It Works
            </a>
            <a href="#why-us" className="hover:text-blue-600 dark:hover:text-blue-400 transition">
              Why {APP_NAME}
            </a>
            <a href="#plans" className="hover:text-blue-600 dark:hover:text-blue-400 transition">
              Plan
            </a>
            <a href="#feedback" className="hover:text-blue-600 dark:hover:text-blue-400 transition">
              Reviews
            </a>
          </nav>

          <div className="flex items-center gap-3">
            <button
              onClick={toggleTheme}
              title="Toggle theme"
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer transition"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <Link
              href="/login"
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium inline-flex items-center gap-1.5 shadow-sm transition"
            >
              Sign In
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative z-10 max-w-6xl mx-auto px-6 pt-16 pb-16 text-center">
        <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 text-xs font-semibold mb-6">
          <Sparkles className="w-3.5 h-3.5" />
          Unlimited Telegram Cloud Storage • Google Drive Experience
        </div>

        <h1 className="text-4xl sm:text-6xl font-extrabold tracking-tight max-w-4xl mx-auto leading-tight">
          Turn Your Private Telegram Into an{" "}
          <span className="bg-gradient-to-r from-blue-600 to-indigo-500 bg-clip-text text-transparent">
            Unlimited Cloud Drive
          </span>
        </h1>

        <p className="mt-6 text-base sm:text-lg text-slate-600 dark:text-slate-300 max-w-2xl mx-auto leading-relaxed">
          Stop paying monthly fees for 15 GB limits. {APP_NAME} gives you a fast, encrypted,
          Google Drive–style web workspace backed directly by your own private Telegram channel.
        </p>

        <div className="mt-9 flex flex-col sm:flex-row items-center justify-center gap-4">
          <a
            href="#plans"
            className="w-full sm:w-auto px-7 py-3.5 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:opacity-95 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 shadow-lg shadow-blue-600/25 transition hover:-translate-y-0.5"
          >
            Get Unlimited Access
            <ArrowRight className="w-4 h-4" />
          </a>
          <Link
            href="/login"
            className="w-full sm:w-auto px-7 py-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold text-sm inline-flex items-center justify-center transition"
          >
            Sign In to My Drive
          </Link>
        </div>

        <div className="mt-14 grid grid-cols-2 md:grid-cols-4 gap-4 max-w-4xl mx-auto">
          {[
            { label: "Storage Limit", value: "Unlimited" },
            { label: "Client Encryption", value: "AES-256-GCM" },
            { label: "Max File Support", value: "2 GB+ Auto-Split" },
            { label: "Data Ownership", value: "100% Yours" },
          ].map((stat) => (
            <div
              key={stat.label}
              className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-sm border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm hover:-translate-y-0.5 transition"
            >
              <p className="text-lg sm:text-xl font-bold text-blue-600 dark:text-blue-400">
                {stat.value}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{stat.label}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Interactive Walkthrough & Feature Slider */}
      <section id="showcase" className="relative z-10 max-w-6xl mx-auto px-6 py-16">
        <div className="text-center mb-10">
          <h2 className="text-2xl sm:text-3xl font-bold">See How {APP_NAME} Works</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-2">
            Swipe through the 4-step workflow and interactive workspace preview.
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-10 shadow-xl overflow-hidden">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-center">
            {/* Left Slide Description */}
            <div className="space-y-4 transition-all duration-300">
              <span className="inline-block px-3 py-1 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 text-xs font-semibold">
                {SLIDES[activeSlide].step}
              </span>
              <h3 className="text-2xl sm:text-3xl font-bold leading-snug">
                {SLIDES[activeSlide].title}
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {SLIDES[activeSlide].desc}
              </p>

              <div className="flex items-center gap-3 pt-4">
                <button
                  onClick={() =>
                    setActiveSlide((prev) => (prev - 1 + SLIDES.length) % SLIDES.length)
                  }
                  className="w-10 h-10 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer transition"
                  aria-label="Previous slide"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  onClick={() => setActiveSlide((prev) => (prev + 1) % SLIDES.length)}
                  className="w-10 h-10 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer transition"
                  aria-label="Next slide"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
                <div className="flex items-center gap-1.5 ml-2">
                  {SLIDES.map((_, idx) => (
                    <button
                      key={idx}
                      onClick={() => setActiveSlide(idx)}
                      className={`h-2 rounded-full transition-all cursor-pointer ${
                        activeSlide === idx
                          ? "w-7 bg-blue-600"
                          : "w-2 bg-slate-300 dark:bg-slate-700"
                      }`}
                      aria-label={`Slide ${idx + 1}`}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Right Visual Mockup Card */}
            <div className="bg-gradient-to-br from-slate-900 to-slate-800 text-white rounded-2xl p-6 border border-slate-700 shadow-2xl space-y-5">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-red-400" />
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                  <span className="ml-2 text-xs font-medium text-slate-300">
                    {SLIDES[activeSlide].mockupTitle}
                  </span>
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-blue-500/20 text-blue-300 text-[11px] font-semibold">
                  {SLIDES[activeSlide].badge}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-xl bg-white/5 border border-white/10 flex items-center gap-2.5">
                  <Folder className="w-5 h-5 text-amber-400 fill-amber-400/20" />
                  <span className="text-xs font-medium truncate">Projects 2026</span>
                </div>
                <div className="p-3 rounded-xl bg-white/5 border border-white/10 flex items-center gap-2.5">
                  <UploadCloud className="w-5 h-5 text-blue-400" />
                  <span className="text-xs font-medium truncate">Private Vault</span>
                </div>
              </div>

              <ul className="space-y-2.5">
                {SLIDES[activeSlide].mockupItems.map((item) => (
                  <li
                    key={item}
                    className="flex items-center gap-2.5 text-xs text-slate-200 bg-white/5 rounded-xl px-3.5 py-2.5 border border-white/5"
                  >
                    <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* Smooth "Why Choose Us" Interactive Slider */}
      <section id="why-us" className="relative z-10 max-w-6xl mx-auto px-6 py-16">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <div className="flex items-center gap-2 text-blue-600 dark:text-blue-400 text-xs font-semibold uppercase tracking-wider mb-1">
              <FolderSync className="w-4 h-4" />
              Why Choose {APP_NAME}
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold">
              Built Better Than Traditional Cloud Drives
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() =>
                setWhyIndex((prev) => (prev - 1 + WHY_CARDS.length) % WHY_CARDS.length)
              }
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              onClick={() => setWhyIndex((prev) => (prev + 1) % WHY_CARDS.length)}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
          {WHY_CARDS.map((card, idx) => {
            const Icon = card.icon;
            const active = idx === whyIndex;
            return (
              <div
                key={card.title}
                onMouseEnter={() => setWhyIndex(idx)}
                className={`rounded-2xl p-6 border transition-all duration-300 cursor-default ${
                  active
                    ? "bg-blue-600 text-white border-blue-500 shadow-xl shadow-blue-600/20 -translate-y-1"
                    : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:-translate-y-1"
                }`}
              >
                <div
                  className={`w-11 h-11 rounded-xl flex items-center justify-center mb-4 ${
                    active
                      ? "bg-white/20 text-white"
                      : "bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400"
                  }`}
                >
                  <Icon className="w-5 h-5" />
                </div>
                <h3 className="text-base font-semibold mb-2">{card.title}</h3>
                <p
                  className={`text-xs leading-relaxed ${
                    active ? "text-blue-100" : "text-slate-500 dark:text-slate-400"
                  }`}
                >
                  {card.desc}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Single Unlimited Plan (or Admin-configured Plans) */}
      <section id="plans" className="relative z-10 max-w-5xl mx-auto px-6 py-16">
        <div className="text-center mb-10">
          <h2 className="text-2xl sm:text-3xl font-bold">Simple Unlimited Access</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-2">
            One all-inclusive unlimited plan. Pay via UPI and get instant onboarding.
          </p>

          <div className="mt-5 inline-flex items-center p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800">
            <button
              onClick={() => setBillingCycle("monthly")}
              className={`px-4 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition ${
                billingCycle === "monthly"
                  ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-300"
              }`}
            >
              Monthly
            </button>
            <button
              onClick={() => setBillingCycle("annual")}
              className={`px-4 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition ${
                billingCycle === "annual"
                  ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-300"
              }`}
            >
              Annual (Save {storeSettings.annual_discount_pct}%)
            </button>
          </div>
        </div>

        <div
          className={`grid gap-6 ${
            plans.length === 1
              ? "grid-cols-1 max-w-md mx-auto"
              : plans.length === 2
                ? "grid-cols-1 md:grid-cols-2 max-w-3xl mx-auto"
                : "grid-cols-1 md:grid-cols-3"
          }`}
        >
          {plans.map((plan) => {
            const displayPrice = plan.priceInr > 0 ? calcPrice(plan.priceInr) : 0;
            return (
              <div
                key={plan.id || plan.name}
                className={`rounded-3xl p-8 border flex flex-col justify-between transition hover:-translate-y-1 ${
                  plan.highlight
                    ? "bg-gradient-to-br from-blue-600 to-indigo-700 text-white border-blue-500 shadow-2xl shadow-blue-600/25"
                    : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 shadow-sm"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <span className="text-lg font-bold">{plan.name}</span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                        plan.highlight
                          ? "bg-white/20 text-white"
                          : "bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400"
                      }`}
                    >
                      {plan.badge}
                    </span>
                  </div>
                  <p className="text-4xl font-extrabold mb-1">
                    {displayPrice > 0 ? `₹${displayPrice}` : "Custom"}
                    {displayPrice > 0 && (
                      <span className="text-xs font-normal opacity-80">
                        /{billingCycle === "annual" ? "year" : "month"}
                      </span>
                    )}
                  </p>
                  <p
                    className={`text-xs font-semibold mb-2 ${
                      plan.highlight ? "text-blue-100" : "text-blue-600 dark:text-blue-400"
                    }`}
                  >
                    {plan.quotaLabel}
                  </p>
                  <p
                    className={`text-xs mb-6 ${
                      plan.highlight ? "text-blue-100" : "text-slate-500 dark:text-slate-400"
                    }`}
                  >
                    {plan.desc}
                  </p>
                  <ul className="space-y-2.5 text-sm mb-8">
                    {plan.perks.map((perk) => (
                      <li key={perk} className="flex items-start gap-2">
                        <Check
                          className={`w-4 h-4 mt-0.5 shrink-0 ${
                            plan.highlight ? "text-white" : "text-emerald-500"
                          }`}
                        />
                        <span>{perk}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {displayPrice > 0 ? (
                  <button
                    onClick={() => {
                      setOrderSuccess(false);
                      setOrderError("");
                      setCheckoutPlan({ name: plan.name, amountInr: displayPrice });
                    }}
                    className={`w-full py-3 rounded-xl text-sm font-semibold text-center transition cursor-pointer ${
                      plan.highlight
                        ? "bg-white text-blue-600 hover:bg-blue-50"
                        : "bg-slate-900 dark:bg-slate-800 text-white hover:bg-slate-800"
                    }`}
                  >
                    Get {plan.name}
                  </button>
                ) : (
                  <Link
                    href="/login"
                    className="w-full py-3 rounded-xl text-sm font-semibold text-center transition bg-slate-900 dark:bg-slate-800 text-white hover:bg-slate-800"
                  >
                    Sign In with Credentials
                  </Link>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Customer Feedback Section */}
      <section id="feedback" className="relative z-10 max-w-6xl mx-auto px-6 py-16">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold">User Feedback</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              What creators and users say about {APP_NAME}.
            </p>
          </div>
          <button
            onClick={() => {
              setFbSuccess(false);
              setShowFeedbackModal(true);
            }}
            className="px-4 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <MessageSquarePlus className="w-4 h-4 text-blue-600" />
            Leave Feedback
          </button>
        </div>

        {feedbacks.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Be the first to share your experience with {APP_NAME}!
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {feedbacks.map((fb) => (
              <div
                key={fb.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm space-y-3"
              >
                <div className="flex items-center gap-0.5 text-amber-400">
                  {Array.from({ length: fb.rating }).map((_, i) => (
                    <Star key={i} className="w-4 h-4 fill-amber-400" />
                  ))}
                </div>
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  &ldquo;{fb.message}&rdquo;
                </p>
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                  <p className="text-xs font-semibold">{fb.name}</p>
                  <p className="text-[11px] text-slate-400">{fb.role}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Checkout Modal */}
      {checkoutPlan && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setCheckoutPlan(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-2xl w-full max-w-md p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-blue-600" />
                  Checkout — {checkoutPlan.name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Amount: ₹{checkoutPlan.amountInr} ({billingCycle})
                </p>
              </div>
              <button
                onClick={() => setCheckoutPlan(null)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {orderSuccess ? (
              <div className="p-5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-center space-y-2">
                <p className="font-semibold text-emerald-800 dark:text-emerald-200">
                  Order Submitted!
                </p>
                <p className="text-xs text-emerald-700 dark:text-emerald-300">
                  The admin has been notified. Once verified, you will receive a welcome email with your login credentials and quick-start guide.
                </p>
                <button
                  onClick={() => setCheckoutPlan(null)}
                  className="mt-2 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                >
                  Done
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmitOrder} className="space-y-4">
                {orderError && (
                  <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs">
                    {orderError}
                  </div>
                )}

                {storeSettings.enable_static_upi && (
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-center space-y-2.5">
                    <div className="flex items-center justify-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                      <QrCode className="w-4 h-4 text-blue-600" />
                      Scan & Pay ₹{checkoutPlan.amountInr} via UPI
                    </div>
                    {storeSettings.upi_qr_url && (
                      <img
                        src={storeSettings.upi_qr_url}
                        alt="UPI QR Code"
                        className="w-40 h-40 mx-auto rounded-xl bg-white p-1.5 border border-slate-200 object-contain"
                      />
                    )}
                    {storeSettings.upi_id && (
                      <div className="flex items-center justify-center gap-2 text-xs">
                        <span className="font-mono font-medium">{storeSettings.upi_id}</span>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(storeSettings.upi_id);
                            setCopiedUpi(true);
                            setTimeout(() => setCopiedUpi(false), 1500);
                          }}
                          className="p-1 rounded bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 cursor-pointer"
                        >
                          {copiedUpi ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <input
                  type="text"
                  required
                  value={custName}
                  onChange={(e) => setCustName(e.target.value)}
                  placeholder="Your Full Name"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <input
                  type="email"
                  required
                  value={custEmail}
                  onChange={(e) => setCustEmail(e.target.value)}
                  placeholder="Your Email Address (used for login)"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <input
                  type="text"
                  required
                  value={paymentRef}
                  onChange={(e) => setPaymentRef(e.target.value)}
                  placeholder="UPI UTR / Transaction Reference Number"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <button
                  type="submit"
                  disabled={submittingOrder}
                  className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  {submittingOrder && <Loader2 className="w-4 h-4 animate-spin" />}
                  Submit Order
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Feedback Modal */}
      {showFeedbackModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setShowFeedbackModal(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-2xl w-full max-w-md p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Share Your Feedback</h3>
              <button
                onClick={() => setShowFeedbackModal(false)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {fbSuccess ? (
              <div className="p-5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-center space-y-2">
                <p className="font-semibold text-emerald-800 dark:text-emerald-200">
                  Thank you for your feedback!
                </p>
                <p className="text-xs text-emerald-700 dark:text-emerald-300">
                  Your review has been submitted and will appear once approved by the admin.
                </p>
                <button
                  onClick={() => setShowFeedbackModal(false)}
                  className="mt-2 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                >
                  Close
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmitFeedback} className="space-y-3">
                <input
                  type="text"
                  required
                  value={fbName}
                  onChange={(e) => setFbName(e.target.value)}
                  placeholder="Your Name"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                />
                <input
                  type="text"
                  value={fbRole}
                  onChange={(e) => setFbRole(e.target.value)}
                  placeholder="Role / Profession (optional, e.g. Video Editor)"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                />
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-slate-500">Rating:</span>
                  {[1, 2, 3, 4, 5].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setFbRating(r)}
                      className="cursor-pointer"
                    >
                      <Star
                        className={`w-5 h-5 ${
                          r <= fbRating ? "text-amber-400 fill-amber-400" : "text-slate-300"
                        }`}
                      />
                    </button>
                  ))}
                </div>
                <textarea
                  rows={3}
                  required
                  value={fbMessage}
                  onChange={(e) => setFbMessage(e.target.value)}
                  placeholder="Write your experience..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                />
                <button
                  type="submit"
                  disabled={fbSubmitting}
                  className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
                >
                  {fbSubmitting ? "Submitting..." : "Submit Feedback"}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Footer with Developer Portfolio */}
      <footer className="relative z-10 border-t border-slate-200 dark:border-slate-800 py-8 px-6 text-center text-xs text-slate-500 dark:text-slate-400 space-y-1.5">
        <p>© {new Date().getFullYear()} {APP_NAME} — Private Telegram Cloud Storage Workspace.</p>
        <p>
          Built by{" "}
          <a
            href="https://mannnish-kappa.vercel.app/"
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-blue-600 dark:text-blue-400 hover:underline"
          >
            Manish Kumawat
          </a>
        </p>
      </footer>
    </div>
  );
}
