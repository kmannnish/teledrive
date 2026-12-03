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
  Menu,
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
import { ReactNode, useEffect, useRef, useState } from "react";
import { DEFAULT_PLANS, PlanConfig } from "@/lib/plans";
import InteractiveMeshCanvas from "@/components/InteractiveMeshCanvas";
import VantaCloudsCanvas from "@/components/VantaCloudsCanvas";
import VantaFogCanvas from "@/components/VantaFogCanvas";
import VantaHaloCanvas from "@/components/VantaHaloCanvas";

function Reveal({ children, delay = 0 }: { children: ReactNode; delay?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          obs.disconnect();
        }
      },
      { threshold: 0.12 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      style={{ transitionDelay: `${delay}ms` }}
      className={`transition-all duration-700 ease-out ${
        visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-8"
      }`}
    >
      {children}
    </div>
  );
}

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
const ANDROID_APK_URL =
  process.env.NEXT_PUBLIC_ANDROID_APK_URL ||
  "https://github.com/kmannnish/teledrive/releases/latest/download/TeleDrive.apk";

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
  const [scrolled, setScrolled] = useState(false);
  const [cloudOffset, setCloudOffset] = useState({ x: 0, y: 0 });
  const [billingCycle, setBillingCycle] = useState<"monthly" | "annual">("monthly");
  const [activeSlide, setActiveSlide] = useState(0);
  const [whyIndex, setWhyIndex] = useState(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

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

  // Smooth auto-advance slider + Header scroll state + Cloud mouse parallax
  useEffect(() => {
    const timer = setInterval(() => {
      setActiveSlide((prev) => (prev + 1) % SLIDES.length);
    }, 5500);

    function onScroll() {
      setScrolled(window.scrollY > 40);
    }
    function onMove(e: MouseEvent) {
      const nx = (e.clientX / window.innerWidth - 0.5) * 40;
      const ny = (e.clientY / window.innerHeight - 0.5) * 24;
      setCloudOffset({ x: nx, y: ny });
    }

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("mousemove", onMove, { passive: true });
    return () => {
      clearInterval(timer);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("mousemove", onMove);
    };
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
    <div className="min-h-screen bg-slate-50 dark:bg-[#020512] text-slate-900 dark:text-slate-100 overflow-x-hidden relative">
      {/* Header: Transparent initially, transitions to solid/frosted on scroll */}
      <header
        className={`fixed top-0 left-0 right-0 z-30 transition-all duration-300 ${
          scrolled || mobileMenuOpen
            ? "bg-white/65 dark:bg-slate-900/65 backdrop-blur-xl border-b border-slate-200/80 dark:border-white/10 shadow-lg"
            : "bg-transparent border-b border-transparent"
        }`}
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 sm:h-20 flex items-center justify-between gap-2">
          <a
            href="#"
            onClick={(e) => {
              e.preventDefault();
              setMobileMenuOpen(false);
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            className="flex items-center gap-2 sm:gap-2.5 cursor-pointer hover:opacity-90 transition-opacity shrink-0"
          >
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-blue-600/20">
              <Cloud className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <span className="font-bold text-base sm:text-lg tracking-tight">{APP_NAME}</span>
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-200/90">
            <a href="#showcase" className="hover:text-blue-600 dark:hover:text-white transition">
              How It Works
            </a>
            <a href="#why-us" className="hover:text-blue-600 dark:hover:text-white transition">
              Why {APP_NAME}
            </a>
            <a href="#plans" className="hover:text-blue-600 dark:hover:text-white transition">
              Plan
            </a>
            <a href="#feedback" className="hover:text-blue-600 dark:hover:text-white transition">
              Reviews
            </a>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3">
            <button
              onClick={toggleTheme}
              title="Toggle theme"
              className="p-2 rounded-xl border border-slate-200/80 dark:border-white/15 bg-white/60 dark:bg-white/5 backdrop-blur-md hover:bg-white dark:hover:bg-white/10 text-slate-600 dark:text-slate-200 cursor-pointer transition"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <Link
              href="/login"
              className="px-3.5 py-2 sm:px-4 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 shadow-lg shadow-blue-600/25 transition whitespace-nowrap"
            >
              Sign In
              <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </Link>
            <button
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className="md:hidden p-2 rounded-xl border border-slate-200/80 dark:border-white/15 bg-white/60 dark:bg-white/5 backdrop-blur-md text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Dropdown Navigation */}
        {mobileMenuOpen && (
          <nav className="md:hidden px-4 pb-4 pt-2 border-t border-slate-200/70 dark:border-white/10 flex flex-col gap-1 text-sm font-medium text-slate-700 dark:text-slate-200">
            <a
              href="#showcase"
              onClick={() => setMobileMenuOpen(false)}
              className="px-3 py-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 transition"
            >
              How It Works
            </a>
            <a
              href="#why-us"
              onClick={() => setMobileMenuOpen(false)}
              className="px-3 py-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 transition"
            >
              Why {APP_NAME}
            </a>
            <a
              href="#plans"
              onClick={() => setMobileMenuOpen(false)}
              className="px-3 py-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 transition"
            >
              Plan
            </a>
            <a
              href="#feedback"
              onClick={() => setMobileMenuOpen(false)}
              className="px-3 py-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 transition"
            >
              Reviews
            </a>
          </nav>
        )}
      </header>

      {/* Full-Bleed Minimal Hero Section with Vanta 3D Birds */}
      <section className="relative min-h-screen pt-16 sm:pt-20 flex items-center justify-center overflow-hidden">
        <InteractiveMeshCanvas darkMode={darkMode} />

        <div className="relative z-10 max-w-5xl mx-auto px-4 sm:px-6 py-12 pb-20 sm:py-20 text-center">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/70 dark:bg-slate-900/70 backdrop-blur-md border border-slate-200/80 dark:border-slate-700/80 text-blue-600 dark:text-blue-400 text-[11px] sm:text-xs font-semibold mb-5 sm:mb-6 shadow-sm">
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>{SLIDES[activeSlide].step} • {SLIDES[activeSlide].badge}</span>
          </div>

          <h1 className="text-3xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight max-w-4xl mx-auto leading-[1.12]">
            Turn Your Private Telegram Into an{" "}
            <span className="bg-gradient-to-r from-blue-600 via-indigo-500 to-cyan-500 bg-clip-text text-transparent">
              Unlimited Cloud Drive
            </span>
          </h1>

          <p className="mt-4 sm:mt-5 text-sm sm:text-lg text-slate-600 dark:text-slate-300 max-w-2xl mx-auto leading-relaxed">
            {SLIDES[activeSlide].desc}
          </p>

          <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3.5">
            <a
              href="#plans"
              className="w-full sm:w-auto px-7 py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 shadow-lg shadow-blue-600/25 transition hover:-translate-y-0.5"
            >
              Get Unlimited Access
              <ArrowRight className="w-4 h-4" />
            </a>
            <Link
              href="/login"
              className="w-full sm:w-auto px-7 py-3.5 rounded-2xl bg-white/80 dark:bg-slate-900/80 backdrop-blur-md border border-slate-200 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-800 font-semibold text-sm inline-flex items-center justify-center transition"
            >
              Sign In
            </Link>
            <a
              href={ANDROID_APK_URL}
              download="TeleDrive.apk"
              target="_blank"
              rel="noopener noreferrer"
              className="w-full sm:w-auto px-6 py-3.5 rounded-2xl bg-emerald-600/90 hover:bg-emerald-600 backdrop-blur-md text-white font-semibold text-sm inline-flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20 transition hover:-translate-y-0.5"
            >
              <Smartphone className="w-4 h-4" />
              Download Android App
            </a>
          </div>

          {/* Minimal Hero Slide Switcher */}
          <div className="mt-10 flex items-center justify-center gap-2">
            {SLIDES.map((s, idx) => (
              <button
                key={s.step}
                onClick={() => setActiveSlide(idx)}
                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                  activeSlide === idx
                    ? "w-8 bg-blue-600"
                    : "w-2 bg-slate-300 dark:bg-slate-700 hover:bg-slate-400"
                }`}
                aria-label={s.title}
              />
            ))}
          </div>
        </div>
      </section>

      {/* Middle Sections (Between Birds & Clouds): Official Vanta.js Colorful Fog */}
      <div className="relative overflow-hidden">
        <VantaFogCanvas darkMode={darkMode} />

        {/* Section 2: Interactive Walkthrough & Feature Slider */}
        <section id="showcase" className="relative z-10 py-14 sm:py-20">
          <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <Reveal>
          <div className="text-center mb-8 sm:mb-10">
            <h2 className="text-2xl sm:text-4xl font-bold tracking-tight">
              See How {APP_NAME} Works
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-2">
              Swipe through the 4-step workflow and interactive workspace preview.
            </p>
          </div>

          <div className="bg-white/75 dark:bg-slate-900/75 backdrop-blur-xl border border-slate-200/80 dark:border-slate-800/80 rounded-2xl sm:rounded-3xl p-4 sm:p-8 lg:p-10 shadow-xl overflow-hidden">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 sm:gap-8 items-center">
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
            <div className="bg-gradient-to-br from-slate-900 to-slate-800 text-white rounded-2xl p-4 sm:p-6 border border-slate-700 shadow-2xl space-y-4 sm:space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full bg-red-400 shrink-0" />
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-400 shrink-0" />
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 shrink-0" />
                  <span className="ml-1 sm:ml-2 text-xs font-medium text-slate-300 truncate">
                    {SLIDES[activeSlide].mockupTitle}
                  </span>
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-blue-500/20 text-blue-300 text-[11px] font-semibold shrink-0">
                  {SLIDES[activeSlide].badge}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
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
        </Reveal>
        </div>
      </section>

      {/* Smooth "Why Choose Us" Interactive Slider */}
      <section id="why-us" className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-20">
        <Reveal delay={100}>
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

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
          {WHY_CARDS.map((card, idx) => {
            const Icon = card.icon;
            const active = idx === whyIndex;
            return (
              <div
                key={card.title}
                onMouseEnter={() => setWhyIndex(idx)}
                onClick={() => setWhyIndex(idx)}
                className={`rounded-2xl p-5 sm:p-6 border backdrop-blur-xl transition-all duration-300 cursor-pointer sm:cursor-default ${
                  active
                    ? "bg-blue-600/75 dark:bg-blue-600/70 text-white border-blue-400/50 shadow-xl shadow-blue-600/25 -translate-y-1"
                    : "bg-white/65 dark:bg-slate-900/65 border-slate-200/80 dark:border-white/10 shadow-lg hover:-translate-y-1"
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
        </Reveal>
      </section>
      </div>

      {/* Bottom Sections (From Simple Unlimited Access Plans onwards): Official Vanta.js 3D Clouds */}
      <div className="relative overflow-hidden">
        <VantaCloudsCanvas darkMode={darkMode} />

      {/* Single Unlimited Plan (or Admin-configured Plans) */}
      <section id="plans" className="relative z-10 max-w-5xl mx-auto px-4 sm:px-6 py-14 sm:py-20">
        <Reveal delay={100}>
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
          className={`grid gap-5 sm:gap-6 ${
            plans.length === 1
              ? "grid-cols-1 max-w-md mx-auto"
              : plans.length === 2
                ? "grid-cols-1 md:grid-cols-2 max-w-3xl mx-auto"
                : "grid-cols-1 md:grid-cols-2 lg:grid-cols-3"
          }`}
        >
          {plans.map((plan) => {
            const displayPrice = plan.priceInr > 0 ? calcPrice(plan.priceInr) : 0;
            return (
              <div
                key={plan.id || plan.name}
                className={`rounded-3xl p-6 sm:p-8 border backdrop-blur-xl flex flex-col justify-between transition hover:-translate-y-1 ${
                  plan.highlight
                    ? "bg-gradient-to-br from-blue-600/75 to-indigo-700/75 text-white border-white/25 shadow-2xl shadow-blue-600/25"
                    : "bg-white/65 dark:bg-slate-900/65 border-slate-200/80 dark:border-white/10 shadow-xl"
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
        </Reveal>
      </section>
      </div>

      {/* 4th Unique Section (User Feedback): Official Vanta.js Cosmic Halo */}
      <section id="feedback" className="relative overflow-hidden py-16 pb-24 sm:py-24 text-white">
        <VantaHaloCanvas darkMode={darkMode} />
        <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6">
        <Reveal delay={100}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold text-white">User Feedback</h2>
            <p className="text-sm text-slate-300 mt-1">
              What creators and users say about {APP_NAME}.
            </p>
          </div>
          <button
            onClick={() => {
              setFbSuccess(false);
              setShowFeedbackModal(true);
            }}
            className="w-full sm:w-auto justify-center px-4 py-2.5 rounded-xl bg-white/10 backdrop-blur-md border border-white/20 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer transition"
          >
            <MessageSquarePlus className="w-4 h-4 text-blue-400" />
            Leave Feedback
          </button>
        </div>

        {feedbacks.length === 0 ? (
          <div className="bg-white/10 backdrop-blur-md border border-white/15 rounded-2xl p-6 sm:p-8 text-center text-sm text-slate-200">
            Be the first to share your experience with {APP_NAME}!
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
            {feedbacks.map((fb) => (
              <div
                key={fb.id}
                className="bg-white/10 backdrop-blur-md border border-white/15 rounded-2xl p-6 shadow-xl space-y-3"
              >
                <div className="flex items-center gap-0.5 text-amber-400">
                  {Array.from({ length: fb.rating }).map((_, i) => (
                    <Star key={i} className="w-4 h-4 fill-amber-400" />
                  ))}
                </div>
                <p className="text-sm text-slate-100 leading-relaxed">
                  &ldquo;{fb.message}&rdquo;
                </p>
                <div className="pt-2 border-t border-white/10">
                  <p className="text-xs font-semibold text-white">{fb.name}</p>
                  <p className="text-[11px] text-slate-300">{fb.role}</p>
                </div>
              </div>
            ))}
          </div>
        )}
        </Reveal>
        </div>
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

      {/* Fixed Bottom-Left Portfolio Badge (Khod-style) */}
      <a
        href="https://mannnish-kappa.vercel.app/"
        target="_blank"
        rel="noopener noreferrer"
        className="fixed bottom-3 left-3 sm:bottom-5 sm:left-5 z-40 flex items-center gap-2.5 sm:gap-3 px-3 py-2 sm:px-4 sm:py-2.5 rounded-xl bg-slate-900/85 dark:bg-slate-900/85 backdrop-blur-md border border-white/15 shadow-2xl hover:border-amber-300/50 transition group"
      >
        <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-white/10 text-white flex items-center justify-center font-extrabold text-xs sm:text-sm tracking-tight">
          MK
        </div>
        <div className="text-[11px] sm:text-xs leading-tight">
          <p className="text-slate-300 hidden sm:block">Built &amp; designed</p>
          <p className="text-slate-300">
            <span className="sm:hidden">By </span>
            <span className="hidden sm:inline">by </span>
            <span className="font-semibold text-amber-300 group-hover:underline">Manish Kumawat</span>
          </p>
        </div>
      </a>
    </div>
  );
}
