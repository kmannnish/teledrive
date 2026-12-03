"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import {
  clearSavedSession,
  disconnectClient,
  getSavedSession,
  saveSession,
} from "@/lib/telegram-client";
import TelegramConnect from "@/components/TelegramConnect";
import DriveWorkspace from "@/components/DriveWorkspace";
import LandingPage from "@/components/LandingPage";
import { Cloud, Loader2, LogOut, Moon, Shield, Sun } from "lucide-react";

interface Profile {
  id: string;
  email: string;
  role: "admin" | "user";
  is_active: boolean;
  expires_at: string | null;
  storage_quota_bytes: number | null;
  telegram_channel_id: string | null;
  telegram_session?: string | null;
}

const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME || "TeleDrive";

export default function HomePage() {
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [hasSession, setHasSession] = useState(false);
  const [loading, setLoading] = useState(true);
  const [darkMode, setDarkMode] = useState(false);

  useEffect(() => {
    const savedTheme = localStorage.getItem("teledrive_theme");
    if (savedTheme === "dark") {
      document.documentElement.classList.add("dark");
      setDarkMode(true);
    }
  }, []);

  function toggleDarkMode() {
    const next = !darkMode;
    setDarkMode(next);
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("teledrive_theme", next ? "dark" : "light");
  }

  useEffect(() => {
    async function checkAuth() {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session) {
        setLoading(false);
        return;
      }

      const { data, error } = await supabase
        .from("profiles")
        .select(
          "id, email, role, is_active, expires_at, storage_quota_bytes, telegram_channel_id, telegram_session"
        )
        .eq("id", session.user.id)
        .single();

      const isExpired = data?.expires_at && new Date(data.expires_at) < new Date();
      if (error || !data || !data.is_active || isExpired) {
        await supabase.auth.signOut();
        router.push("/login");
        return;
      }

      if (data.telegram_session && !getSavedSession(data.id)) {
        saveSession(data.id, data.telegram_session);
      }

      setProfile(data);
      setHasSession(Boolean(getSavedSession(data.id) || data.telegram_session));
      setLoading(false);
    }

    checkAuth();
  }, [router]);

  async function handleLogout() {
    await disconnectClient();
    await supabase.auth.signOut();
    router.push("/login");
  }

  async function handleReconnectTelegram() {
    if (!profile) return;
    await disconnectClient();
    clearSavedSession(profile.id);
    await supabase
      .from("profiles")
      .update({ telegram_session: null })
      .eq("id", profile.id);
    setHasSession(false);
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
      </div>
    );
  }

  if (!profile) {
    return <LandingPage />;
  }

  const isTelegramReady = Boolean(profile.telegram_channel_id) && hasSession;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      <header
        onContextMenu={(e) => e.preventDefault()}
        className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 py-3 flex items-center justify-between gap-2 shrink-0"
      >
        <Link
          href="/"
          className="flex items-center gap-2 sm:gap-2.5 cursor-pointer hover:opacity-85 transition-opacity shrink-0"
        >
          <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center">
            <Cloud className="w-4 h-4" />
          </div>
          <span className="font-bold text-base sm:text-lg">{APP_NAME}</span>
        </Link>

        <div className="flex items-center gap-2 sm:gap-3">
          <button
            onClick={toggleDarkMode}
            title={darkMode ? "Switch to Light Mode" : "Switch to Dark Mode"}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <span className="text-sm text-slate-600 dark:text-slate-300 hidden md:inline truncate max-w-[180px]">
            {profile.email}
          </span>
          {profile.role === "admin" && (
            <Link
              href="/admin"
              className="px-2.5 sm:px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-medium inline-flex items-center gap-1.5"
            >
              <Shield className="w-3.5 h-3.5 text-blue-600" />
              <span className="hidden sm:inline">Admin Panel</span>
              <span className="sm:hidden">Admin</span>
            </Link>
          )}
          <button
            onClick={handleLogout}
            className="px-2.5 sm:px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sign Out</span>
          </button>
        </div>
      </header>

      {!isTelegramReady ? (
        <main className="max-w-5xl mx-auto p-4 sm:p-8 w-full">
          <TelegramConnect
            userId={profile.id}
            onConnected={(channelId) => {
              setProfile({ ...profile, telegram_channel_id: channelId });
              setHasSession(true);
            }}
          />
        </main>
      ) : (
        <DriveWorkspace
          userId={profile.id}
          channelId={profile.telegram_channel_id!}
          storageQuotaBytes={profile.storage_quota_bytes}
          onReconnectTelegram={handleReconnectTelegram}
        />
      )}
    </div>
  );
}
