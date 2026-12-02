"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import {
  ArrowLeft,
  Check,
  Copy,
  HardDrive,
  KeyRound,
  Loader2,
  Search,
  Shield,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  X,
} from "lucide-react";

interface UserProfile {
  id: string;
  email: string;
  role: "admin" | "user";
  is_active: boolean;
  expires_at: string | null;
  storage_quota_bytes: number | null;
  telegram_channel_id: string | null;
  used_bytes?: number;
  file_count?: number;
  created_at: string;
}

const QUOTA_OPTIONS = [
  { label: "Unlimited", bytes: null },
  { label: "10 GB", bytes: 10 * 1024 * 1024 * 1024 },
  { label: "50 GB", bytes: 50 * 1024 * 1024 * 1024 },
  { label: "100 GB", bytes: 100 * 1024 * 1024 * 1024 },
  { label: "500 GB", bytes: 500 * 1024 * 1024 * 1024 },
];

const EXPIRY_OPTIONS = [
  { label: "Never expires", days: null },
  { label: "30 Days", days: 30 },
  { label: "90 Days", days: 90 },
  { label: "1 Year", days: 365 },
];

function formatBytes(bytes: number) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export default function AdminPage() {
  const router = useRouter();
  const [token, setToken] = useState<string | null>(null);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [quotaIndex, setQuotaIndex] = useState(0);
  const [expiryIndex, setExpiryIndex] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "expired" | "suspended">("all");
  const [resetTarget, setResetTarget] = useState<UserProfile | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [error, setError] = useState("");
  const [createdCreds, setCreatedCreds] = useState<{ email: string; password: string } | null>(
    null
  );
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const savedTheme = localStorage.getItem("teledrive_theme");
    if (savedTheme === "dark") {
      document.documentElement.classList.add("dark");
    }
  }, []);

  const fetchUsers = useCallback(async (accessToken: string) => {
    const res = await fetch("/api/admin/users", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = await res.json();
    if (res.ok) {
      setUsers(data.users || []);
    } else {
      setError(data.error || `Failed to load users (${res.status}).`);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (!data.session) {
        router.push("/login");
        return;
      }
      setToken(data.session.access_token);
      fetchUsers(data.session.access_token);
    });
  }, [router, fetchUsers]);

  function randomPass() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$";
    let result = "";
    for (let i = 0; i < 12; i++) {
      result += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return result;
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setError("");
    setCreating(true);
    setCreatedCreds(null);

    const selectedQuota = QUOTA_OPTIONS[quotaIndex];
    const selectedExpiry = EXPIRY_OPTIONS[expiryIndex];
    const expiresAt =
      selectedExpiry.days != null
        ? new Date(Date.now() + selectedExpiry.days * 86400 * 1000).toISOString()
        : null;

    const res = await fetch("/api/admin/users", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        email: email.trim(),
        password,
        expires_at: expiresAt,
        storage_quota_bytes: selectedQuota.bytes,
      }),
    });

    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Could not create user.");
    } else {
      setCreatedCreds({ email: email.trim(), password });
      setEmail("");
      setPassword("");
      await fetchUsers(token);
    }
    setCreating(false);
  }

  async function toggleActive(user: UserProfile) {
    if (!token) return;
    const res = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ userId: user.id, is_active: !user.is_active }),
    });
    if (res.ok) {
      await fetchUsers(token);
    } else {
      const data = await res.json();
      setError(data.error || "Failed to update status.");
    }
  }

  async function updateQuota(user: UserProfile, bytes: number | null) {
    if (!token) return;
    const res = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ userId: user.id, storage_quota_bytes: bytes }),
    });
    if (res.ok) await fetchUsers(token);
  }

  async function renewUser30Days(user: UserProfile) {
    if (!token) return;
    const base =
      user.expires_at && new Date(user.expires_at) > new Date()
        ? new Date(user.expires_at).getTime()
        : Date.now();
    const nextExpiry = new Date(base + 30 * 86400 * 1000).toISOString();
    const res = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ userId: user.id, expires_at: nextExpiry, is_active: true }),
    });
    if (res.ok) await fetchUsers(token);
  }

  async function handleResetPasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !resetTarget) return;
    setError("");
    const res = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ userId: resetTarget.id, new_password: resetPassword }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Failed to reset password.");
      return;
    }
    setCreatedCreds({ email: resetTarget.email, password: resetPassword });
    setResetTarget(null);
    setResetPassword("");
  }

  async function deleteUser(user: UserProfile) {
    if (!token) return;
    if (!confirm(`Permanently delete ${user.email}?`)) return;
    const res = await fetch("/api/admin/users", {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ userId: user.id }),
    });
    if (res.ok) {
      await fetchUsers(token);
    } else {
      const data = await res.json();
      setError(data.error || "Failed to delete user.");
    }
  }

  function copyCredentials() {
    if (!createdCreds) return;
    const text = `TeleDrive Login\nURL: ${window.location.origin}/login\nEmail: ${createdCreds.email}\nPassword: ${createdCreds.password}`;
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
      </div>
    );
  }

  const now = new Date();
  const totalStorageIndexed = users.reduce((acc, u) => acc + (u.used_bytes || 0), 0);
  const activeCount = users.filter(
    (u) => u.is_active && (!u.expires_at || new Date(u.expires_at) >= now)
  ).length;
  const inactiveCount = users.length - activeCount;

  const filteredUsers = users.filter((u) => {
    const matchesSearch = u.email.toLowerCase().includes(searchQuery.trim().toLowerCase());
    if (!matchesSearch) return false;
    const isExpired = u.expires_at != null && new Date(u.expires_at) < now;
    if (statusFilter === "active") return u.is_active && !isExpired;
    if (statusFilter === "expired") return isExpired;
    if (statusFilter === "suspended") return !u.is_active;
    return true;
  });

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Shield className="w-5 h-5 text-blue-600" />
          <h1 className="text-lg font-semibold">Admin Panel — User Management</h1>
        </div>
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Drive
        </Link>
      </header>

      <main className="max-w-6xl mx-auto p-6 space-y-6">
        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-sm flex justify-between items-center">
            <span>{error}</span>
            <button onClick={() => setError("")} className="cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Stats Cards */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 flex items-center justify-center">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Total Accounts</p>
              <p className="text-xl font-bold">{users.length}</p>
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 flex items-center justify-center">
              <UserCheck className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Active Plans</p>
              <p className="text-xl font-bold">{activeCount}</p>
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-red-50 dark:bg-red-950/60 text-red-600 flex items-center justify-center">
              <UserX className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Expired / Suspended</p>
              <p className="text-xl font-bold">{inactiveCount}</p>
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-50 dark:bg-purple-950/60 text-purple-600 flex items-center justify-center">
              <HardDrive className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Storage Indexed</p>
              <p className="text-xl font-bold">{formatBytes(totalStorageIndexed)}</p>
            </div>
          </div>
        </section>

        {/* Create User Card */}
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm">
          <h2 className="text-base font-semibold flex items-center gap-2 mb-4">
            <UserPlus className="w-4 h-4 text-blue-600" />
            Issue New Customer Credentials
          </h2>
          <form onSubmit={handleCreateUser} className="grid grid-cols-1 md:grid-cols-5 gap-3">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="customer@email.com"
              className="px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <div className="flex gap-2">
              <input
                type="text"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password (min 6)"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="button"
                onClick={() => setPassword(randomPass())}
                title="Generate random password"
                className="px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-sm shrink-0 cursor-pointer"
              >
                <KeyRound className="w-4 h-4" />
              </button>
            </div>
            <select
              value={quotaIndex}
              onChange={(e) => setQuotaIndex(Number(e.target.value))}
              className="px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm bg-white dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {QUOTA_OPTIONS.map((q, idx) => (
                <option key={q.label} value={idx}>
                  Quota: {q.label}
                </option>
              ))}
            </select>
            <select
              value={expiryIndex}
              onChange={(e) => setExpiryIndex(Number(e.target.value))}
              className="px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm bg-white dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {EXPIRY_OPTIONS.map((ex, idx) => (
                <option key={ex.label} value={idx}>
                  {ex.label}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={creating}
              className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium flex items-center justify-center gap-2 cursor-pointer"
            >
              {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : "Create Account"}
            </button>
          </form>

          {createdCreds && (
            <div className="mt-4 p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 flex items-center justify-between gap-4">
              <div className="text-sm text-emerald-900 dark:text-emerald-200">
                <p className="font-semibold">Credentials ready! Send these to your customer:</p>
                <p className="mt-1 font-mono text-xs">
                  Email: {createdCreds.email} | Password: {createdCreds.password}
                </p>
              </div>
              <button
                onClick={copyCredentials}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
          )}
        </section>

        {/* Users Table */}
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-base font-semibold">
              Registered Users ({filteredUsers.length})
            </h2>
            <div className="flex items-center gap-2 flex-wrap">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search email..."
                  className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as "all" | "active" | "expired" | "suspended")
                }
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              >
                <option value="all">All Status</option>
                <option value="active">Active</option>
                <option value="expired">Expired</option>
                <option value="suspended">Suspended</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400 text-xs uppercase border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-6 py-3">Email</th>
                  <th className="px-6 py-3">Used</th>
                  <th className="px-6 py-3">Plan Quota</th>
                  <th className="px-6 py-3">Expires</th>
                  <th className="px-6 py-3">Status</th>
                  <th className="px-6 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredUsers.map((u) => {
                  const isExpired = u.expires_at != null && new Date(u.expires_at) < now;
                  return (
                    <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="px-6 py-3.5 font-medium">
                        <div>{u.email}</div>
                        <div className="text-[11px] text-slate-400 font-mono">
                          {u.telegram_channel_id
                            ? `Channel: ${u.telegram_channel_id}`
                            : "Telegram not connected"}
                        </div>
                      </td>
                      <td className="px-6 py-3.5 text-xs text-slate-600 dark:text-slate-300">
                        {formatBytes(u.used_bytes || 0)} ({u.file_count || 0} files)
                      </td>
                      <td className="px-6 py-3.5 text-xs">
                        <select
                          value={u.storage_quota_bytes == null ? "" : String(u.storage_quota_bytes)}
                          onChange={(e) =>
                            updateQuota(u, e.target.value ? Number(e.target.value) : null)
                          }
                          className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                        >
                          {QUOTA_OPTIONS.map((q) => (
                            <option
                              key={q.label}
                              value={q.bytes == null ? "" : String(q.bytes)}
                            >
                              {q.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-6 py-3.5 text-xs">
                        {u.expires_at ? (
                          <span
                            className={
                              isExpired ? "text-red-500 font-medium" : "text-slate-600 dark:text-slate-300"
                            }
                          >
                            {new Date(u.expires_at).toLocaleDateString()}
                          </span>
                        ) : (
                          <span className="text-slate-400">Never</span>
                        )}
                      </td>
                      <td className="px-6 py-3.5">
                        <span
                          className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                            u.is_active && !isExpired
                              ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                              : "bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300"
                          }`}
                        >
                          {!u.is_active ? "Suspended" : isExpired ? "Expired" : "Active"}
                        </span>
                      </td>
                      <td className="px-6 py-3.5 text-right space-x-1.5 whitespace-nowrap">
                        {u.role !== "admin" && (
                          <>
                            <button
                              onClick={() => renewUser30Days(u)}
                              title="Extend subscription +30 days"
                              className="px-2 py-1 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 text-blue-700 dark:text-blue-300 text-xs font-medium cursor-pointer"
                            >
                              +30d
                            </button>
                            <button
                              onClick={() => {
                                setResetTarget(u);
                                setResetPassword(randomPass());
                              }}
                              title="Reset password"
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                            >
                              <KeyRound className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => toggleActive(u)}
                              title={u.is_active ? "Suspend user" : "Activate user"}
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              {u.is_active ? (
                                <UserX className="w-4 h-4 text-amber-600" />
                              ) : (
                                <UserCheck className="w-4 h-4 text-emerald-600" />
                              )}
                            </button>
                            <button
                              onClick={() => deleteUser(u)}
                              title="Delete user"
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-red-50 dark:hover:bg-red-950/60 text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      {/* Reset Password Modal */}
      {resetTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setResetTarget(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl w-full max-w-sm p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold mb-1">Reset Password</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">{resetTarget.email}</p>
            <form onSubmit={handleResetPasswordSubmit} className="space-y-4">
              <input
                type="text"
                required
                minLength={6}
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-sm font-medium text-white cursor-pointer"
                >
                  Save Password
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
