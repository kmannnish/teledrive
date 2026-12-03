"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { DEFAULT_PLANS, PlanConfig } from "@/lib/plans";
import {
  ArrowLeft,
  Check,
  Copy,
  CreditCard,
  HardDrive,
  KeyRound,
  Loader2,
  Mail,
  MessageSquare,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  Search,
  Send,
  Settings,
  Shield,
  ShoppingBag,
  Star,
  Trash2,
  Unlink,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  X,
} from "lucide-react";

interface OrderItem {
  id: string;
  customer_name: string;
  customer_email: string;
  plan_name: string;
  billing_cycle: string;
  amount_inr: number;
  payment_method: string;
  payment_ref: string;
  status: "pending" | "approved" | "rejected";
  created_at: string;
}

interface FeedbackItem {
  id: string;
  name: string;
  role: string;
  rating: number;
  message: string;
  is_approved: boolean;
  created_at: string;
}

interface PaymentSettings {
  enable_static_upi: boolean;
  upi_id: string;
  upi_qr_url: string;
  enable_razorpay: boolean;
  razorpay_key_id: string;
  razorpay_key_secret: string;
  starter_price_inr: number;
  pro_price_inr: number;
  annual_discount_pct: number;
  smtp_host?: string;
  smtp_port?: number;
  smtp_user?: string;
  smtp_pass?: string;
  smtp_from_name?: string;
  admin_notify_email?: string;
  plans_json?: PlanConfig[];
}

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

const GB = 1024 * 1024 * 1024;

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

  // Create form (fully custom)
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [customQuotaGb, setCustomQuotaGb] = useState(""); // empty = Unlimited
  const [customDays, setCustomDays] = useState(""); // empty = Never

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "expired" | "suspended">("all");

  // Edit User Modal
  const [editUser, setEditUser] = useState<UserProfile | null>(null);
  const [editQuotaGb, setEditQuotaGb] = useState("");
  const [editExpiryDate, setEditExpiryDate] = useState("");
  const [editIsActive, setEditIsActive] = useState(true);
  const [editPassword, setEditPassword] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  // Delete Confirm Modal
  const [deleteTarget, setDeleteTarget] = useState<UserProfile | null>(null);
  const [deletingUser, setDeletingUser] = useState(false);

  // Tabs: users | orders | feedback | settings
  const [activeTab, setActiveTab] = useState<"users" | "orders" | "feedback" | "settings">("users");
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [feedbacks, setFeedbacks] = useState<FeedbackItem[]>([]);
  const [paySettings, setPaySettings] = useState<PaymentSettings>({
    enable_static_upi: true,
    upi_id: "",
    upi_qr_url: "",
    enable_razorpay: false,
    razorpay_key_id: "",
    razorpay_key_secret: "",
    starter_price_inr: 199,
    pro_price_inr: 499,
    annual_discount_pct: 25,
  });
  const [savingSettings, setSavingSettings] = useState(false);

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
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

  const fetchOrdersAndSettings = useCallback(async (accessToken: string) => {
    const [ordRes, fbRes] = await Promise.all([
      fetch("/api/admin/orders", { headers: { Authorization: `Bearer ${accessToken}` } }),
      fetch("/api/admin/feedback", { headers: { Authorization: `Bearer ${accessToken}` } }),
    ]);
    if (ordRes.ok) {
      const data = await ordRes.json();
      setOrders(data.orders || []);
      if (data.settings) setPaySettings(data.settings);
    }
    if (fbRes.ok) {
      const fbData = await fbRes.json();
      setFeedbacks(fbData.feedbacks || []);
    }
  }, []);

  useEffect(() => {
    async function initAdmin() {
      const { data: refreshed } = await supabase.auth.refreshSession();
      const session = refreshed.session || (await supabase.auth.getSession()).data.session;
      if (!session?.access_token) {
        router.push("/login");
        return;
      }
      setToken(session.access_token);
      fetchUsers(session.access_token);
      fetchOrdersAndSettings(session.access_token);
    }
    initAdmin();
  }, [router, fetchUsers, fetchOrdersAndSettings]);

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

    const quotaNum = Number(customQuotaGb);
    const storageQuotaBytes =
      customQuotaGb.trim() !== "" && Number.isFinite(quotaNum) && quotaNum > 0
        ? Math.round(quotaNum * GB)
        : null;

    const daysNum = Number(customDays);
    const expiresAt =
      customDays.trim() !== "" && Number.isFinite(daysNum) && daysNum > 0
        ? new Date(Date.now() + daysNum * 86400 * 1000).toISOString()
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
        storage_quota_bytes: storageQuotaBytes,
      }),
    });

    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Could not create user.");
    } else {
      setCreatedCreds({ email: email.trim(), password });
      setEmail("");
      setPassword("");
      setCustomQuotaGb("");
      setCustomDays("");
      await fetchUsers(token);
    }
    setCreating(false);
  }

  function openEditModal(u: UserProfile) {
    setEditUser(u);
    setEditQuotaGb(
      u.storage_quota_bytes != null ? String(Math.round((u.storage_quota_bytes / GB) * 100) / 100) : ""
    );
    setEditExpiryDate(u.expires_at ? new Date(u.expires_at).toISOString().slice(0, 10) : "");
    setEditIsActive(u.is_active);
    setEditPassword("");
  }

  async function handleSaveEdit(e: React.FormEvent, resendEmail = false) {
    e.preventDefault();
    if (!token || !editUser) return;
    setSavingEdit(true);
    setError("");

    const quotaNum = Number(editQuotaGb);
    const storageQuotaBytes =
      editQuotaGb.trim() !== "" && Number.isFinite(quotaNum) && quotaNum > 0
        ? Math.round(quotaNum * GB)
        : null;

    const expiresAt = editExpiryDate
      ? new Date(`${editExpiryDate}T23:59:59.000Z`).toISOString()
      : null;

    const body: Record<string, unknown> = {
      userId: editUser.id,
      is_active: editIsActive,
      storage_quota_bytes: storageQuotaBytes,
      expires_at: expiresAt,
      resend_email: resendEmail,
    };

    if (editPassword.trim()) {
      body.new_password = editPassword.trim();
    }

    const res = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    });

    const data = await res.json();
    setSavingEdit(false);
    if (!res.ok) {
      setError(data.error || "Failed to update user.");
      return;
    }

    const finalPass = data.generatedPassword || editPassword.trim();
    if (finalPass) {
      setCreatedCreds({ email: editUser.email, password: finalPass });
    }
    setNotice(
      resendEmail
        ? `Updated ${editUser.email} — ${data.emailStatus || "Email processed"}`
        : `Updated ${editUser.email}`
    );
    setTimeout(() => setNotice(""), 4000);
    setEditUser(null);
    await fetchUsers(token);
  }

  async function toggleFeedbackApprove(fb: FeedbackItem) {
    if (!token) return;
    const res = await fetch("/api/admin/feedback", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ id: fb.id, is_approved: !fb.is_approved }),
    });
    if (res.ok) await fetchOrdersAndSettings(token);
  }

  async function deleteFeedback(id: string) {
    if (!token) return;
    const res = await fetch("/api/admin/feedback", {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ id }),
    });
    if (res.ok) await fetchOrdersAndSettings(token);
  }

  async function handleRevokeTelegram(u: UserProfile) {
    if (!token) return;
    const res = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ userId: u.id, revoke_telegram: true }),
    });
    if (res.ok) {
      setNotice(`Revoked Telegram session for ${u.email}`);
      setTimeout(() => setNotice(""), 3000);
      setEditUser(null);
      await fetchUsers(token);
    }
  }

  async function toggleHold(user: UserProfile) {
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

  async function confirmDeleteUser() {
    if (!token || !deleteTarget) return;
    setDeletingUser(true);
    const res = await fetch("/api/admin/users", {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ userId: deleteTarget.id }),
    });
    setDeletingUser(false);
    if (res.ok) {
      setDeleteTarget(null);
      await fetchUsers(token);
    } else {
      const data = await res.json();
      setError(data.error || "Failed to delete user.");
    }
  }

  function copyCredentials() {
    if (!createdCreds) return;
    const appName = process.env.NEXT_PUBLIC_APP_NAME || "TeleDrive";
    const text = `${appName} Login\nURL: ${window.location.origin}/login\nEmail: ${createdCreds.email}\nPassword: ${createdCreds.password}`;
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setSavingSettings(true);
    setError("");
    const res = await fetch("/api/admin/orders", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(paySettings),
    });
    setSavingSettings(false);
    if (res.ok) {
      setNotice("Payment & pricing settings saved!");
      setTimeout(() => setNotice(""), 3000);
    } else {
      const d = await res.json();
      setError(d.error || "Failed to save settings.");
    }
  }

  async function handleOrderAction(orderId: string, action: "approve" | "reject") {
    if (!token) return;
    setError("");
    const res = await fetch("/api/admin/orders", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ orderId, action }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Order action failed.");
      return;
    }
    if (action === "approve" && d.credentials) {
      setCreatedCreds(d.credentials);
      setNotice(
        `Approved order & created account for ${d.credentials.email} — ${d.emailStatus || ""}`
      );
      await fetchUsers(token);
    }
    await fetchOrdersAndSettings(token);
  }

  function handleQrUpload(file: File | null) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setPaySettings((prev) => ({ ...prev, upi_qr_url: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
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
      <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 py-3.5 sm:py-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <Shield className="w-5 h-5 text-blue-600 shrink-0" />
          <h1 className="text-base sm:text-lg font-semibold truncate">
            Admin Panel <span className="hidden sm:inline">— Full Control</span>
          </h1>
        </div>
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white shrink-0"
        >
          <ArrowLeft className="w-4 h-4" />
          <span className="hidden sm:inline">Back to Drive</span>
          <span className="sm:hidden">Drive</span>
        </Link>
      </header>

      <main className="max-w-6xl mx-auto p-4 sm:p-6 space-y-6">
        {notice && (
          <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-sm">
            {notice}
          </div>
        )}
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
              <p className="text-xs text-slate-500 dark:text-slate-400">On Hold / Expired</p>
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

        {/* Navigation Tabs */}
        <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
          <button
            onClick={() => setActiveTab("users")}
            className={`px-4 py-2 rounded-xl text-sm font-medium inline-flex items-center gap-2 cursor-pointer ${
              activeTab === "users"
                ? "bg-blue-600 text-white"
                : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
            }`}
          >
            <Users className="w-4 h-4" />
            Users ({users.length})
          </button>
          <button
            onClick={() => setActiveTab("orders")}
            className={`px-4 py-2 rounded-xl text-sm font-medium inline-flex items-center gap-2 cursor-pointer ${
              activeTab === "orders"
                ? "bg-blue-600 text-white"
                : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
            }`}
          >
            <ShoppingBag className="w-4 h-4" />
            Orders ({orders.filter((o) => o.status === "pending").length} pending)
          </button>
          <button
            onClick={() => setActiveTab("feedback")}
            className={`px-4 py-2 rounded-xl text-sm font-medium inline-flex items-center gap-2 cursor-pointer ${
              activeTab === "feedback"
                ? "bg-blue-600 text-white"
                : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
            }`}
          >
            <MessageSquare className="w-4 h-4" />
            Feedback ({feedbacks.length})
          </button>
          <button
            onClick={() => setActiveTab("settings")}
            className={`px-4 py-2 rounded-xl text-sm font-medium inline-flex items-center gap-2 cursor-pointer ${
              activeTab === "settings"
                ? "bg-blue-600 text-white"
                : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
            }`}
          >
            <Settings className="w-4 h-4" />
            Payment Settings
          </button>
        </div>

        {createdCreds && (
          <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 flex items-center justify-between gap-4">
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

        {activeTab === "orders" && (
          <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-semibold">Customer Orders ({orders.length})</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400 text-xs uppercase border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-6 py-3">Customer</th>
                    <th className="px-6 py-3">Plan</th>
                    <th className="px-6 py-3">Amount</th>
                    <th className="px-6 py-3">UTR / Ref</th>
                    <th className="px-6 py-3">Status</th>
                    <th className="px-6 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {orders.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-6 py-8 text-center text-xs text-slate-400">
                        No orders yet.
                      </td>
                    </tr>
                  ) : (
                    orders.map((o) => (
                      <tr key={o.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                        <td className="px-6 py-3.5">
                          <div className="font-medium">{o.customer_name}</div>
                          <div className="text-xs text-slate-400">{o.customer_email}</div>
                        </td>
                        <td className="px-6 py-3.5 text-xs">
                          {o.plan_name} ({o.billing_cycle})
                        </td>
                        <td className="px-6 py-3.5 text-xs font-semibold">₹{o.amount_inr}</td>
                        <td className="px-6 py-3.5 text-xs font-mono">{o.payment_ref || "—"}</td>
                        <td className="px-6 py-3.5">
                          <span
                            className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                              o.status === "approved"
                                ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                                : o.status === "rejected"
                                  ? "bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300"
                                  : "bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300"
                            }`}
                          >
                            {o.status}
                          </span>
                        </td>
                        <td className="px-6 py-3.5 text-right space-x-2">
                          {o.status === "pending" && (
                            <>
                              <button
                                onClick={() => handleOrderAction(o.id, "approve")}
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium cursor-pointer"
                              >
                                Approve & Create
                              </button>
                              <button
                                onClick={() => handleOrderAction(o.id, "reject")}
                                className="px-2.5 py-1 rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-red-600 text-xs font-medium cursor-pointer"
                              >
                                Reject
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {activeTab === "feedback" && (
          <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-semibold">Customer Feedback ({feedbacks.length})</h2>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {feedbacks.length === 0 ? (
                <p className="p-8 text-center text-xs text-slate-400">No feedback submitted yet.</p>
              ) : (
                feedbacks.map((fb) => (
                  <div key={fb.id} className="p-5 flex items-start justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm">{fb.name}</span>
                        <span className="text-xs text-slate-400">({fb.role})</span>
                        <span className="inline-flex items-center gap-0.5 text-amber-400 text-xs">
                          {Array.from({ length: fb.rating }).map((_, i) => (
                            <Star key={i} className="w-3.5 h-3.5 fill-amber-400" />
                          ))}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${
                            fb.is_approved
                              ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                              : "bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300"
                          }`}
                        >
                          {fb.is_approved ? "Published" : "Pending"}
                        </span>
                      </div>
                      <p className="text-sm text-slate-600 dark:text-slate-300">{fb.message}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => toggleFeedbackApprove(fb)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                          fb.is_approved
                            ? "border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                            : "bg-emerald-600 text-white hover:bg-emerald-700"
                        }`}
                      >
                        {fb.is_approved ? "Hide" : "Approve"}
                      </button>
                      <button
                        onClick={() => deleteFeedback(fb.id)}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/60 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        )}

        {activeTab === "settings" && (
          <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-8">
            <form onSubmit={handleSaveSettings} className="space-y-8">
              {/* Editable Plans Catalogue */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold flex items-center gap-2">
                    <CreditCard className="w-4 h-4 text-blue-600" />
                    Plans & Pricing Catalogue
                  </h2>
                  <div className="flex items-center gap-3">
                    <label className="text-xs font-medium flex items-center gap-2">
                      Annual Discount (%):
                      <input
                        type="number"
                        value={paySettings.annual_discount_pct}
                        onChange={(e) =>
                          setPaySettings({
                            ...paySettings,
                            annual_discount_pct: Number(e.target.value),
                          })
                        }
                        className="w-20 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const current = paySettings.plans_json || DEFAULT_PLANS;
                        setPaySettings({
                          ...paySettings,
                          plans_json: [
                            ...current,
                            {
                              id: `plan_${Date.now()}`,
                              name: "New Plan",
                              badge: "New",
                              quotaLabel: "100 GB Index",
                              quotaGb: 100,
                              priceInr: 299,
                              desc: "Custom plan description",
                              perks: ["Private Telegram vault", "Google Drive UI"],
                              highlight: false,
                            },
                          ],
                        });
                      }}
                      className="px-3 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Plan
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                  {(paySettings.plans_json || DEFAULT_PLANS).map((plan, idx) => {
                    const updatePlan = (patch: Partial<PlanConfig>) => {
                      const list = [...(paySettings.plans_json || DEFAULT_PLANS)];
                      list[idx] = { ...list[idx], ...patch };
                      setPaySettings({ ...paySettings, plans_json: list });
                    };
                    return (
                      <div
                        key={plan.id || idx}
                        className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <input
                            type="text"
                            value={plan.name}
                            onChange={(e) => updatePlan({ name: e.target.value })}
                            placeholder="Plan Name"
                            className="font-semibold px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 w-full"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const list = (paySettings.plans_json || DEFAULT_PLANS).filter(
                                (_, i) => i !== idx
                              );
                              setPaySettings({ ...paySettings, plans_json: list });
                            }}
                            className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950/60 cursor-pointer"
                            title="Remove plan"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={plan.badge}
                            onChange={(e) => updatePlan({ badge: e.target.value })}
                            placeholder="Badge (e.g. Popular)"
                            className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                          <input
                            type="number"
                            min="0"
                            value={plan.priceInr}
                            onChange={(e) => updatePlan({ priceInr: Number(e.target.value) })}
                            placeholder="Price ₹/mo (0=Custom)"
                            className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={plan.quotaLabel}
                            onChange={(e) => updatePlan({ quotaLabel: e.target.value })}
                            placeholder="Label (e.g. 50 GB)"
                            className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                          <input
                            type="number"
                            min="0"
                            value={plan.quotaGb ?? ""}
                            onChange={(e) =>
                              updatePlan({
                                quotaGb: e.target.value ? Number(e.target.value) : null,
                              })
                            }
                            placeholder="Quota GB (empty=∞)"
                            className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                        </div>

                        <input
                          type="text"
                          value={plan.desc}
                          onChange={(e) => updatePlan({ desc: e.target.value })}
                          placeholder="Short description"
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />

                        <textarea
                          rows={3}
                          value={plan.perks.join("\n")}
                          onChange={(e) =>
                            updatePlan({
                              perks: e.target.value
                                .split("\n")
                                .map((s) => s.trim())
                                .filter(Boolean),
                            })
                          }
                          placeholder="One feature per line"
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />

                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={plan.highlight}
                            onChange={(e) => updatePlan({ highlight: e.target.checked })}
                          />
                          Highlight as Most Popular
                        </label>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Payment Gateways */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
                  <label className="flex items-center gap-2 text-sm font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={paySettings.enable_static_upi}
                      onChange={(e) =>
                        setPaySettings({ ...paySettings, enable_static_upi: e.target.checked })
                      }
                    />
                    Enable Static UPI QR + UTR (0% Fee)
                  </label>
                  <input
                    type="text"
                    value={paySettings.upi_id}
                    onChange={(e) => setPaySettings({ ...paySettings, upi_id: e.target.value })}
                    placeholder="Your UPI ID (e.g. name@okaxis)"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                  <div className="flex items-center gap-4">
                    <label className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      Upload UPI QR Image
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => handleQrUpload(e.target.files?.[0] || null)}
                      />
                    </label>
                    {paySettings.upi_qr_url && (
                      <img
                        src={paySettings.upi_qr_url}
                        alt="UPI QR"
                        className="w-16 h-16 rounded-lg border bg-white object-contain"
                      />
                    )}
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
                  <label className="flex items-center gap-2 text-sm font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={paySettings.enable_razorpay}
                      onChange={(e) =>
                        setPaySettings({ ...paySettings, enable_razorpay: e.target.checked })
                      }
                    />
                    Enable Razorpay
                  </label>
                  <input
                    type="text"
                    value={paySettings.razorpay_key_id}
                    onChange={(e) =>
                      setPaySettings({ ...paySettings, razorpay_key_id: e.target.value })
                    }
                    placeholder="Razorpay Key ID (rzp_live_...)"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                  <input
                    type="password"
                    value={paySettings.razorpay_key_secret}
                    onChange={(e) =>
                      setPaySettings({ ...paySettings, razorpay_key_secret: e.target.value })
                    }
                    placeholder="Razorpay Key Secret"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                </div>
              </div>

              {/* Email / SMTP Settings for Automated Welcome Email */}
              <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
                <h3 className="text-sm font-semibold flex items-center gap-2">
                  <Mail className="w-4 h-4 text-blue-600" />
                  Welcome Email Settings (Auto-sent on Order Approval)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  For Gmail, use host <code>smtp.gmail.com</code>, port <code>587</code>, your Gmail address, and a 16-character <strong>Google App Password</strong>.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <input
                    type="text"
                    value={paySettings.smtp_host || "smtp.gmail.com"}
                    onChange={(e) =>
                      setPaySettings({ ...paySettings, smtp_host: e.target.value })
                    }
                    placeholder="SMTP Host (smtp.gmail.com)"
                    className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                  <input
                    type="number"
                    value={paySettings.smtp_port || 587}
                    onChange={(e) =>
                      setPaySettings({ ...paySettings, smtp_port: Number(e.target.value) })
                    }
                    placeholder="SMTP Port (587)"
                    className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                  <input
                    type="text"
                    value={paySettings.smtp_from_name || ""}
                    onChange={(e) =>
                      setPaySettings({ ...paySettings, smtp_from_name: e.target.value })
                    }
                    placeholder="Sender Name (e.g. TeleDrive)"
                    className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                  <input
                    type="email"
                    value={paySettings.smtp_user || ""}
                    onChange={(e) =>
                      setPaySettings({ ...paySettings, smtp_user: e.target.value })
                    }
                    placeholder="SMTP Email (your@gmail.com)"
                    className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                  <input
                    type="password"
                    value={paySettings.smtp_pass || ""}
                    onChange={(e) =>
                      setPaySettings({ ...paySettings, smtp_pass: e.target.value })
                    }
                    placeholder="SMTP App Password"
                    className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                  <input
                    type="email"
                    value={paySettings.admin_notify_email || ""}
                    onChange={(e) =>
                      setPaySettings({ ...paySettings, admin_notify_email: e.target.value })
                    }
                    placeholder="Admin Alert Email (receives instant new-order alerts)"
                    className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={savingSettings}
                className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium inline-flex items-center gap-2 cursor-pointer"
              >
                {savingSettings && <Loader2 className="w-4 h-4 animate-spin" />}
                Save All Plan, Payment & Email Settings
              </button>
            </form>
          </section>
        )}

        {activeTab === "users" && (
          <>
            {/* Create User Card (Fully Custom Plan) */}
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm">
          <h2 className="text-base font-semibold flex items-center gap-2 mb-4">
            <UserPlus className="w-4 h-4 text-blue-600" />
            Create Customer Account (Custom Plan)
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
            <input
              type="number"
              min="0"
              step="any"
              value={customQuotaGb}
              onChange={(e) => setCustomQuotaGb(e.target.value)}
              placeholder="Quota GB (empty = Unlimited)"
              className="px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <input
              type="number"
              min="1"
              value={customDays}
              onChange={(e) => setCustomDays(e.target.value)}
              placeholder="Valid Days (empty = Never)"
              className="px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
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
                <option value="suspended">On Hold</option>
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
                  <th className="px-6 py-3 text-right">Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredUsers.map((u) => {
                  const isExpired = u.expires_at != null && new Date(u.expires_at) < now;
                  return (
                    <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="px-6 py-3.5 font-medium">
                        <div className="flex items-center gap-2">
                          <span>{u.email}</span>
                          {u.role === "admin" && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300">
                              admin
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono">
                          {u.telegram_channel_id
                            ? `Channel: ${u.telegram_channel_id}`
                            : "Telegram not connected"}
                        </div>
                      </td>
                      <td className="px-6 py-3.5 text-xs text-slate-600 dark:text-slate-300">
                        {formatBytes(u.used_bytes || 0)} ({u.file_count || 0} files)
                      </td>
                      <td className="px-6 py-3.5 text-xs font-medium">
                        {u.storage_quota_bytes != null
                          ? formatBytes(u.storage_quota_bytes)
                          : "Unlimited"}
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
                          {!u.is_active ? "On Hold" : isExpired ? "Expired" : "Active"}
                        </span>
                      </td>
                      <td className="px-6 py-3.5 text-right space-x-1.5 whitespace-nowrap">
                        {u.role !== "admin" && (
                          <>
                            <button
                              onClick={() => openEditModal(u)}
                              title="Edit plan, quota, expiry, password"
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => renewUser30Days(u)}
                              title="Extend +30 days"
                              className="px-2 py-1 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 text-blue-700 dark:text-blue-300 text-xs font-medium cursor-pointer"
                            >
                              +30d
                            </button>
                            <button
                              onClick={() => toggleHold(u)}
                              title={u.is_active ? "Hold / Suspend login" : "Activate login"}
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              {u.is_active ? (
                                <PauseCircle className="w-4 h-4 text-amber-600" />
                              ) : (
                                <PlayCircle className="w-4 h-4 text-emerald-600" />
                              )}
                            </button>
                            <button
                              onClick={() => setDeleteTarget(u)}
                              title="Remove user"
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
          </>
        )}
      </main>

      {/* Edit User Modal (Full Control: Quota, Expiry, Hold, Password, Revoke Telegram) */}
      {editUser && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setEditUser(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl w-full max-w-md p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold">Edit Customer</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">{editUser.email}</p>
              </div>
              <button
                onClick={() => setEditUser(null)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Custom Storage Quota in GB (leave empty for Unlimited)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={editQuotaGb}
                  onChange={(e) => setEditQuotaGb(e.target.value)}
                  placeholder="Unlimited"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Expiry Date (leave empty for Never)
                </label>
                <div className="flex gap-2">
                  <input
                    type="date"
                    value={editExpiryDate}
                    onChange={(e) => setEditExpiryDate(e.target.value)}
                    className="flex-1 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  {editExpiryDate && (
                    <button
                      type="button"
                      onClick={() => setEditExpiryDate("")}
                      className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs cursor-pointer"
                    >
                      Never
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                <div>
                  <p className="text-xs font-medium">Account Access</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {editIsActive ? "User can log in" : "On Hold — login blocked"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditIsActive((v) => !v)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                    editIsActive
                      ? "bg-emerald-600 text-white"
                      : "bg-amber-600 text-white"
                  }`}
                >
                  {editIsActive ? "Active" : "On Hold"}
                </button>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Reset / Change Password (optional)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    minLength={6}
                    value={editPassword}
                    onChange={(e) => setEditPassword(e.target.value)}
                    placeholder="Leave empty to keep current password"
                    className="flex-1 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => setEditPassword(randomPass())}
                    title="Generate random password"
                    className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <KeyRound className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {editUser.telegram_channel_id && (
                <button
                  type="button"
                  onClick={() => handleRevokeTelegram(editUser)}
                  className="w-full py-2 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Unlink className="w-3.5 h-3.5" />
                  Revoke Telegram Connection
                </button>
              )}

              <div className="flex justify-between items-center gap-2 pt-2 flex-wrap">
                <button
                  type="button"
                  disabled={savingEdit}
                  onClick={(e) => handleSaveEdit(e as unknown as React.FormEvent, true)}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  Save & Resend Email
                </button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setEditUser(null)}
                    className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingEdit}
                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-sm font-medium text-white flex items-center gap-2 cursor-pointer"
                  >
                    {savingEdit && <Loader2 className="w-4 h-4 animate-spin" />}
                    Save Changes
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => !deletingUser && setDeleteTarget(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl w-full max-w-sm p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold">Remove Customer Account?</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Permanently delete <strong>{deleteTarget.email}</strong>? Their files remain in their own Telegram channel, but their login and Drive index will be removed.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={deletingUser}
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingUser}
                onClick={confirmDeleteUser}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-60 text-sm font-medium text-white inline-flex items-center gap-2 cursor-pointer"
              >
                {deletingUser && <Loader2 className="w-4 h-4 animate-spin" />}
                {deletingUser ? "Removing..." : "Remove User"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
