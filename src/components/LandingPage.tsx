"use client";

import Link from "next/link";
import {
  ArrowRight,
  Check,
  Cloud,
  FolderSync,
  HardDrive,
  Lock,
  Moon,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  UploadCloud,
  Zap,
} from "lucide-react";
import { useEffect, useState } from "react";

const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME || "TeleDrive";

const FEATURES = [
  {
    icon: HardDrive,
    title: "Google Drive–Style Workspace",
    desc: "Familiar folders, breadcrumbs, Grid & List views, drag-and-drop moving, Ctrl/Shift/box multi-select, and keyboard shortcuts.",
  },
  {
    icon: Lock,
    title: "Zero-Knowledge AES-256 Vault",
    desc: "Optionally encrypt files right in your browser before upload. Even inside Telegram, encrypted files stay unreadable without your Vault Key.",
  },
  {
    icon: UploadCloud,
    title: "Complete Folder Upload & ZIP Export",
    desc: "Drag entire nested folders with live MB/s speed and ETA, or download any folder back as a clean .zip archive.",
  },
  {
    icon: Zap,
    title: "Direct Browser-to-Telegram Speed",
    desc: "No middleman file server bottlenecks. Your browser streams directly to your private Telegram channel with 2 GB+ auto-splitting.",
  },
  {
    icon: Smartphone,
    title: "Sync Directly from Mobile Telegram",
    desc: "Forward photos or documents to your private vault channel with a /Folder/Subfolder caption and sync them straight into your Drive.",
  },
  {
    icon: ShieldCheck,
    title: "100% Data Ownership",
    desc: "Your files live in your own private Telegram channel on your own account—never locked inside someone else's proprietary servers.",
  },
];

const PLANS = [
  {
    name: "Starter",
    badge: "Personal",
    quota: "50 GB Index",
    desc: "Ideal for personal photos, study material, and daily document backups.",
    perks: [
      "Private Telegram channel vault",
      "Full Google Drive–style UI",
      "Folder upload & .zip download",
      "Instant image & PDF preview",
    ],
    highlight: false,
  },
  {
    name: "Pro Unlimited",
    badge: "Most Popular",
    quota: "Unlimited",
    desc: "For creators, freelancers, and power users storing large video & project archives.",
    perks: [
      "Unlimited indexed cloud storage",
      "Zero-Knowledge AES-256 encryption",
      "Files >2 GB auto-split & reassemble",
      "Multi-device persistent Telegram session",
    ],
    highlight: true,
  },
  {
    name: "Custom / Team",
    badge: "Flexible",
    quota: "Custom Quota",
    desc: "Tailored storage quotas, validity periods, and dedicated onboarding.",
    perks: [
      "Custom GB limits & validity days",
      "Priority credential provisioning",
      "Mobile caption-to-folder sync",
      "Full light & dark mode workspace",
    ],
    highlight: false,
  },
];

export default function LandingPage() {
  const [darkMode, setDarkMode] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem("teledrive_theme");
    if (saved === "dark") {
      document.documentElement.classList.add("dark");
      setDarkMode(true);
    }
  }, []);

  function toggleTheme() {
    const next = !darkMode;
    setDarkMode(next);
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("teledrive_theme", next ? "dark" : "light");
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Navbar */}
      <header className="sticky top-0 z-30 bg-white/85 dark:bg-slate-900/85 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-sm">
              <Cloud className="w-5 h-5" />
            </div>
            <span className="font-bold text-lg tracking-tight">{APP_NAME}</span>
          </div>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a href="#features" className="hover:text-blue-600 dark:hover:text-blue-400">
              Features
            </a>
            <a href="#why-us" className="hover:text-blue-600 dark:hover:text-blue-400">
              Why {APP_NAME}
            </a>
            <a href="#plans" className="hover:text-blue-600 dark:hover:text-blue-400">
              Plans
            </a>
          </nav>

          <div className="flex items-center gap-3">
            <button
              onClick={toggleTheme}
              title="Toggle theme"
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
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
      <section className="max-w-6xl mx-auto px-6 pt-16 pb-20 text-center">
        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 text-xs font-semibold mb-6">
          <Sparkles className="w-3.5 h-3.5" />
          Unlimited Telegram Cloud Storage • Google Drive Experience
        </div>

        <h1 className="text-4xl sm:text-6xl font-extrabold tracking-tight max-w-4xl mx-auto leading-tight">
          Turn Your Private Telegram Into an{" "}
          <span className="text-blue-600 dark:text-blue-400">Unlimited Cloud Drive</span>
        </h1>

        <p className="mt-6 text-base sm:text-lg text-slate-600 dark:text-slate-300 max-w-2xl mx-auto leading-relaxed">
          Stop paying monthly fees for 15 GB limits. {APP_NAME} gives you a fast, encrypted,
          Google Drive–style web workspace backed directly by your own private Telegram channel.
        </p>

        <div className="mt-9 flex flex-col sm:flex-row items-center justify-center gap-4">
          <Link
            href="/login"
            className="w-full sm:w-auto px-7 py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 shadow-lg shadow-blue-600/20 transition"
          >
            Open My Drive
            <ArrowRight className="w-4 h-4" />
          </Link>
          <a
            href="#features"
            className="w-full sm:w-auto px-7 py-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold text-sm inline-flex items-center justify-center transition"
          >
            Explore All Features
          </a>
        </div>

        {/* Highlights Strip */}
        <div className="mt-14 grid grid-cols-2 md:grid-cols-4 gap-4 max-w-4xl mx-auto">
          {[
            { label: "Storage Limit", value: "Unlimited" },
            { label: "Client Encryption", value: "AES-256-GCM" },
            { label: "Max File Support", value: "2 GB+ Auto-Split" },
            { label: "Data Ownership", value: "100% Yours" },
          ].map((stat) => (
            <div
              key={stat.label}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm"
            >
              <p className="text-lg sm:text-xl font-bold text-blue-600 dark:text-blue-400">
                {stat.value}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{stat.label}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Feature Catalogue */}
      <section id="features" className="max-w-6xl mx-auto px-6 py-16">
        <div className="text-center mb-12">
          <h2 className="text-2xl sm:text-3xl font-bold">
            Everything You Expect From a Modern Cloud Drive
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-2">
            Built for speed, privacy, and effortless file organization.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {FEATURES.map((f) => {
            const Icon = f.icon;
            return (
              <div
                key={f.title}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm hover:border-blue-300 dark:hover:border-blue-700 transition"
              >
                <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center mb-4">
                  <Icon className="w-5 h-5" />
                </div>
                <h3 className="text-base font-semibold mb-2">{f.title}</h3>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  {f.desc}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Why Choose Us Comparison */}
      <section id="why-us" className="max-w-5xl mx-auto px-6 py-16">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-8 shadow-sm">
          <div className="flex items-center gap-2 text-blue-600 dark:text-blue-400 text-xs font-semibold uppercase tracking-wider mb-2">
            <FolderSync className="w-4 h-4" />
            Why Choose {APP_NAME}
          </div>
          <h2 className="text-2xl font-bold mb-6">
            Traditional Cloud Storage vs. {APP_NAME}
          </h2>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs uppercase text-slate-500">
                  <th className="py-3 pr-4">Feature</th>
                  <th className="py-3 px-4">Traditional Cloud</th>
                  <th className="py-3 pl-4 text-blue-600 dark:text-blue-400">{APP_NAME}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {[
                  ["Storage Capacity", "15 GB free cap, then expensive monthly upgrades", "Unlimited on your own Telegram channel"],
                  ["Account Isolation", "Shared vendor servers", "Your own private Telegram account & channel"],
                  ["Zero-Knowledge Encryption", "Vendor holds keys (on standard plans)", "Optional browser-side AES-256-GCM Vault"],
                  ["Folder Upload & ZIP Export", "Yes", "Yes — with live MB/s speed & ETA"],
                  ["Mobile Forwarding Sync", "No", "Yes — send to Telegram with /Folder caption"],
                ].map(([feat, trad, ours]) => (
                  <tr key={feat}>
                    <td className="py-3.5 pr-4 font-medium">{feat}</td>
                    <td className="py-3.5 px-4 text-slate-500 dark:text-slate-400">{trad}</td>
                    <td className="py-3.5 pl-4 font-medium text-emerald-600 dark:text-emerald-400">
                      {ours}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Plans / Product Catalogue */}
      <section id="plans" className="max-w-6xl mx-auto px-6 py-16">
        <div className="text-center mb-12">
          <h2 className="text-2xl sm:text-3xl font-bold">Simple, Flexible Access Plans</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-2">
            Invite-only workspace. Contact the administrator to get your personal login credentials.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {PLANS.map((plan) => (
            <div
              key={plan.name}
              className={`rounded-3xl p-7 border flex flex-col justify-between ${
                plan.highlight
                  ? "bg-blue-600 text-white border-blue-500 shadow-xl shadow-blue-600/20"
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
                <p className="text-3xl font-extrabold mb-2">{plan.quota}</p>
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

              <Link
                href="/login"
                className={`w-full py-2.5 rounded-xl text-sm font-semibold text-center transition ${
                  plan.highlight
                    ? "bg-white text-blue-600 hover:bg-blue-50"
                    : "bg-slate-900 dark:bg-slate-800 text-white hover:bg-slate-800 dark:hover:bg-slate-700"
                }`}
              >
                Sign In with Credentials
              </Link>
            </div>
          ))}
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
        © {new Date().getFullYear()} {APP_NAME} — Private Telegram Cloud Storage Workspace.
      </footer>
    </div>
  );
}
