"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { Cloud, Lock, Mail, Loader2, ShieldAlert } from "lucide-react";

const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME || "TeleDrive";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showResetModal, setShowResetModal] = useState(false);
  const [resetTab, setResetTab] = useState<"otp" | "old">("otp");
  const [resetEmail, setResetEmail] = useState("");
  const [otpToken, setOtpToken] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [oldPass, setOldPass] = useState("");
  const [newPass, setNewPass] = useState("");
  const [resetBusy, setResetBusy] = useState(false);
  const [resetErr, setResetErr] = useState("");

  function handleForgotPassword() {
    setResetErr("");
    setResetEmail(email.trim());
    setOtpToken("");
    setOtpCode("");
    setOldPass("");
    setNewPass("");
    setShowResetModal(true);
  }

  async function handleSendOtp() {
    setResetErr("");
    if (!resetEmail.trim()) {
      setResetErr("Please enter your email.");
      return;
    }
    setResetBusy(true);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "send_otp", email: resetEmail.trim() }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to send OTP.");
      setOtpToken(json.otpToken);
    } catch (err: unknown) {
      setResetErr(err instanceof Error ? err.message : "Failed to send OTP.");
    } finally {
      setResetBusy(false);
    }
  }

  async function handleResetSubmit(e: React.FormEvent) {
    e.preventDefault();
    setResetErr("");
    setResetBusy(true);
    try {
      const payload =
        resetTab === "otp"
          ? {
              action: "verify_otp",
              email: resetEmail.trim(),
              otp: otpCode.trim(),
              newPassword: newPass,
              otpToken,
            }
          : {
              action: "change_with_old",
              email: resetEmail.trim(),
              oldPassword: oldPass,
              newPassword: newPass,
            };

      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Reset failed.");
      setShowResetModal(false);
      setEmail(resetEmail.trim());
      setNotice("Password updated! You can now sign in with your new password.");
    } catch (err: unknown) {
      setResetErr(err instanceof Error ? err.message : "Reset failed.");
    } finally {
      setResetBusy(false);
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const { data, error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (signInError || !data.user) {
        setError(signInError?.message || "Invalid email or password.");
        setLoading(false);
        return;
      }

      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("is_active, expires_at")
        .eq("id", data.user.id)
        .single();

      if (profileError) {
        await supabase.auth.signOut();
        setError(`Profile check failed: ${profileError.message}`);
        setLoading(false);
        return;
      }

      if (!profile?.is_active) {
        await supabase.auth.signOut();
        setError("Your account has been suspended or is inactive. Contact the administrator.");
        setLoading(false);
        return;
      }

      if (profile.expires_at && new Date(profile.expires_at) < new Date()) {
        await supabase.auth.signOut();
        setError("Your subscription has expired. Contact the administrator to renew.");
        setLoading(false);
        return;
      }

      router.push("/");
      router.refresh();
    } catch {
      setError("Unexpected error during sign in.");
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-lg border border-slate-200 p-8">
        <div className="flex flex-col items-center mb-8">
          <Link
            href="/"
            className="flex flex-col items-center group cursor-pointer"
          >
            <div className="w-12 h-12 rounded-xl bg-blue-600 text-white flex items-center justify-center mb-3 shadow-sm group-hover:scale-105 transition-transform">
              <Cloud className="w-6 h-6" />
            </div>
            <h1 className="text-2xl font-bold text-slate-900 group-hover:text-blue-600 transition-colors">
              {APP_NAME}
            </h1>
          </Link>
          <p className="text-sm text-slate-500 mt-1">
            Private Telegram Cloud Storage Workspace
          </p>
        </div>

        {notice && (
          <div className="mb-5 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm">
            {notice}
          </div>
        )}

        {error && (
          <div className="mb-5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-medium text-sm transition flex items-center justify-center gap-2 cursor-pointer"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Signing in...
              </>
            ) : (
              "Sign In"
            )}
          </button>

          <div className="text-right">
            <button
              type="button"
              onClick={handleForgotPassword}
              disabled={loading}
              className="text-xs text-blue-600 hover:underline cursor-pointer"
            >
              Forgot / Reset Password?
            </button>
          </div>
        </form>

        <div className="mt-6 pt-5 border-t border-slate-100 text-center">
          <p className="text-xs text-slate-500">
            Access is invite-only. Contact the administrator for login credentials.
          </p>
        </div>
      </div>

      {showResetModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setShowResetModal(false)}
        >
          <div
            className="w-full max-w-md bg-white rounded-2xl shadow-xl border border-slate-200 p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">Reset Password</h2>
              <button
                type="button"
                onClick={() => setShowResetModal(false)}
                className="text-slate-400 hover:text-slate-700 text-sm cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100">
              <button
                type="button"
                onClick={() => { setResetTab("otp"); setResetErr(""); }}
                className={`py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                  resetTab === "otp" ? "bg-white text-blue-600 shadow-sm" : "text-slate-600"
                }`}
              >
                Email 6-Digit OTP
              </button>
              <button
                type="button"
                onClick={() => { setResetTab("old"); setResetErr(""); }}
                className={`py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                  resetTab === "old" ? "bg-white text-blue-600 shadow-sm" : "text-slate-600"
                }`}
              >
                Use Old Password
              </button>
            </div>

            {resetErr && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
                {resetErr}
              </div>
            )}

            <form onSubmit={handleResetSubmit} className="space-y-3">
              <input
                type="email"
                required
                value={resetEmail}
                onChange={(e) => setResetEmail(e.target.value)}
                placeholder="Account Email"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900"
              />

              {resetTab === "otp" ? (
                <>
                  {!otpToken ? (
                    <button
                      type="button"
                      onClick={handleSendOtp}
                      disabled={resetBusy}
                      className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium cursor-pointer"
                    >
                      {resetBusy ? "Sending OTP..." : "Send 6-Digit OTP to Email"}
                    </button>
                  ) : (
                    <>
                      <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl p-2.5">
                        6-digit OTP sent to {resetEmail}. Check your inbox!
                      </p>
                      <input
                        type="text"
                        required
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value)}
                        placeholder="Enter 6-digit OTP"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900"
                      />
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={newPass}
                        onChange={(e) => setNewPass(e.target.value)}
                        placeholder="New Password (min 6 chars)"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900"
                      />
                      <button
                        type="submit"
                        disabled={resetBusy}
                        className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium cursor-pointer"
                      >
                        {resetBusy ? "Updating..." : "Verify OTP & Reset Password"}
                      </button>
                    </>
                  )}
                </>
              ) : (
                <>
                  <input
                    type="password"
                    required
                    value={oldPass}
                    onChange={(e) => setOldPass(e.target.value)}
                    placeholder="Current / Previous Password"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900"
                  />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={newPass}
                    onChange={(e) => setNewPass(e.target.value)}
                    placeholder="New Password (min 6 chars)"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900"
                  />
                  <button
                    type="submit"
                    disabled={resetBusy}
                    className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium cursor-pointer"
                  >
                    {resetBusy ? "Updating..." : "Update Password"}
                  </button>
                </>
              )}
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
