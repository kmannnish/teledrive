"use client";

import { useRef, useState } from "react";
import QRCode from "qrcode";
import { TelegramClient } from "telegram";
import { supabase } from "@/lib/supabase";
import {
  Api,
  ChannelOption,
  createOrGetClient,
  createPrivateDriveChannel,
  disconnectClient,
  fetchWritableChannels,
  getSavedSession,
  saveSession,
} from "@/lib/telegram-client";
import {
  CheckCircle2,
  FolderPlus,
  KeyRound,
  Loader2,
  Phone,
  QrCode,
  Radio,
  ShieldCheck,
} from "lucide-react";

interface TelegramConnectProps {
  userId: string;
  onConnected: (channelId: string) => void;
}

type Step = "choose" | "qr" | "phone" | "code" | "password" | "channel";

const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME || "TeleDrive";

export default function TelegramConnect({ userId, onConnected }: TelegramConnectProps) {
  const [step, setStep] = useState<Step>("choose");
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [phoneCodeHash, setPhoneCodeHash] = useState("");
  const [isCodeViaApp, setIsCodeViaApp] = useState(true);
  const [client, setClient] = useState<TelegramClient | null>(null);
  const [channels, setChannels] = useState<ChannelOption[]>([]);
  const [selectedChannelId, setSelectedChannelId] = useState("");
  const [customVaultName, setCustomVaultName] = useState(`${APP_NAME} Private Vault`);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Used when QR login needs a 2FA password
  const passwordResolverRef = useRef<((pw: string) => void) | null>(null);
  const [qrNeedsPassword, setQrNeedsPassword] = useState(false);

  const apiId = Number(process.env.NEXT_PUBLIC_TELEGRAM_API_ID);
  const apiHash = process.env.NEXT_PUBLIC_TELEGRAM_API_HASH || "";

  async function finishLoginAndLoadChannels(tg: TelegramClient) {
    const sessionStr = tg.session.save() as unknown as string;
    saveSession(userId, sessionStr);
    const list = await fetchWritableChannels(tg);
    setChannels(list);
    if (list.length > 0) setSelectedChannelId(list[0].id);
    setStep("channel");
  }

  async function handleStartQrLogin() {
    setError("");
    setLoading(true);
    setQrNeedsPassword(false);
    setStep("qr");

    try {
      const tg = await createOrGetClient(userId);
      setClient(tg);

      const isAuthorized = await tg.checkAuthorization();
      if (isAuthorized) {
        await finishLoginAndLoadChannels(tg);
        setLoading(false);
        return;
      }

      setLoading(false);
      await tg.signInUserWithQrCode(
        { apiId, apiHash },
        {
          qrCode: async ({ token }) => {
            const base64Url = Buffer.from(token)
              .toString("base64")
              .replace(/\+/g, "-")
              .replace(/\//g, "_")
              .replace(/=+$/, "");
            const url = `tg://login?token=${base64Url}`;
            const dataUrl = await QRCode.toDataURL(url, { width: 240, margin: 2 });
            setQrDataUrl(dataUrl);
          },
          password: async () => {
            setQrNeedsPassword(true);
            setStep("password");
            return new Promise<string>((resolve) => {
              passwordResolverRef.current = resolve;
            });
          },
          onError: async (err) => {
            setError(err.message || "QR login error.");
            return false;
          },
        }
      );

      await finishLoginAndLoadChannels(tg);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "QR login failed.");
    } finally {
      setLoading(false);
    }
  }

  async function handleSendCode(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const tg = await createOrGetClient(userId);
      setClient(tg);

      const isAuthorized = await tg.checkAuthorization();
      if (isAuthorized) {
        await finishLoginAndLoadChannels(tg);
        setLoading(false);
        return;
      }

      const res = await tg.sendCode({ apiId, apiHash }, phone.trim());
      setPhoneCodeHash(res.phoneCodeHash);
      setIsCodeViaApp(Boolean(res.isCodeViaApp));
      setStep("code");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to send Telegram code.");
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyCode(e: React.FormEvent) {
    e.preventDefault();
    if (!client) return;
    setError("");
    setLoading(true);

    try {
      await client.invoke(
        new Api.auth.SignIn({
          phoneNumber: phone.trim(),
          phoneCodeHash,
          phoneCode: code.trim(),
        })
      );
      await finishLoginAndLoadChannels(client);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("SESSION_PASSWORD_NEEDED")) {
        setQrNeedsPassword(false);
        setStep("password");
      } else {
        setError(msg || "Invalid verification code.");
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyPassword(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    if (qrNeedsPassword && passwordResolverRef.current) {
      setLoading(true);
      passwordResolverRef.current(password);
      passwordResolverRef.current = null;
      return;
    }

    if (!client) return;
    setLoading(true);

    try {
      await client.signInWithPassword(
        { apiId, apiHash },
        {
          password: async () => password,
          onError: (err) => {
            throw err;
          },
        }
      );
      await finishLoginAndLoadChannels(client);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Invalid 2FA password.");
    } finally {
      setLoading(false);
    }
  }

  async function handleCreateNewChannel() {
    if (!client) return;
    setError("");
    setLoading(true);

    try {
      const title = customVaultName.trim() || `${APP_NAME} Private Vault`;
      const created = await createPrivateDriveChannel(client, title);
      setChannels((prev) => [created, ...prev]);
      setSelectedChannelId(created.id);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to create private channel.");
    } finally {
      setLoading(false);
    }
  }

  async function handleSaveChannel() {
    if (!selectedChannelId) {
      setError("Please select or create a private channel.");
      return;
    }
    setError("");
    setLoading(true);

    try {
      const sessionStr = getSavedSession(userId);
      const { error: updateError } = await supabase
        .from("profiles")
        .update({
          telegram_channel_id: selectedChannelId,
          telegram_session: sessionStr || null,
        })
        .eq("id", userId);

      if (updateError) {
        setError(updateError.message);
        setLoading(false);
        return;
      }

      onConnected(selectedChannelId);
    } catch {
      setError("Failed to save channel selection.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="max-w-lg mx-auto bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-8">
      <div className="flex items-center gap-3 mb-2">
        <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center">
          <Radio className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Connect Your Personal Telegram
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Your browser connects directly to Telegram. Files stay in your own private channel.
          </p>
        </div>
      </div>

      {error && (
        <div className="my-4 p-3 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs">
          {error}
        </div>
      )}

      {step === "choose" && (
        <div className="mt-6 space-y-3">
          <button
            type="button"
            onClick={handleStartQrLogin}
            className="w-full py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium flex items-center justify-center gap-2 cursor-pointer"
          >
            <QrCode className="w-4 h-4" />
            Connect with QR Code (Recommended)
          </button>
          <button
            type="button"
            onClick={() => {
              setError("");
              setStep("phone");
            }}
            className="w-full py-3 px-4 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-sm font-medium flex items-center justify-center gap-2 cursor-pointer"
          >
            <Phone className="w-4 h-4" />
            Connect with Phone Number
          </button>
        </div>
      )}

      {step === "qr" && (
        <div className="mt-6 text-center space-y-4">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt="Telegram Login QR Code"
              className="mx-auto w-56 h-56 rounded-xl border border-slate-200 p-2 bg-white"
            />
          ) : (
            <div className="w-56 h-56 mx-auto rounded-xl border border-slate-200 flex items-center justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
            </div>
          )}
          <div className="text-xs text-slate-600 space-y-1">
            <p className="font-semibold text-slate-800">Scan from your phone&apos;s Telegram app:</p>
            <p>1. Open Telegram → <strong>Settings</strong> → <strong>Devices</strong></p>
            <p>2. Tap <strong>Link Desktop Device</strong> and scan this QR code</p>
          </div>
          <button
            type="button"
            onClick={async () => {
              await disconnectClient();
              setQrDataUrl("");
              setError("");
              setStep("choose");
            }}
            className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
          >
            ← Back
          </button>
        </div>
      )}

      {step === "phone" && (
        <form onSubmit={handleSendCode} className="mt-6 space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1.5">
              Telegram Phone Number (with country code)
            </label>
            <div className="relative">
              <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+919876543210"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Telegram sends the login code to your <strong>Telegram app</strong> (official &quot;Telegram&quot; chat), not SMS. If you don&apos;t receive it, use <strong>QR Code</strong> instead.
          </p>
          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium flex items-center justify-center gap-2 cursor-pointer"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Send Verification Code"}
          </button>
          <button
            type="button"
            onClick={async () => {
              await disconnectClient();
              setError("");
              setStep("choose");
            }}
            className="w-full text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
          >
            ← Back
          </button>
        </form>
      )}

      {step === "code" && (
        <form onSubmit={handleVerifyCode} className="mt-6 space-y-4">
          <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-blue-800 text-xs">
            {isCodeViaApp
              ? "Telegram sent the login code to your Telegram app (check the official 'Telegram' chat, not SMS)."
              : "Telegram sent the login code via SMS to your phone."}
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1.5">
              Enter the code
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="12345"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium flex items-center justify-center gap-2 cursor-pointer"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Verify Code"}
          </button>
          <div className="flex items-center justify-between text-xs pt-1">
            <button
              type="button"
              onClick={() => {
                setStep("phone");
                setCode("");
                setError("");
              }}
              className="text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              Change phone number
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={async () => {
                if (!client) return;
                setError("");
                setLoading(true);
                try {
                  const resent = await client.invoke(
                    new Api.auth.ResendCode({
                      phoneNumber: phone.trim(),
                      phoneCodeHash,
                    })
                  );
                  if ("phoneCodeHash" in resent && resent.phoneCodeHash) {
                    setPhoneCodeHash(resent.phoneCodeHash);
                  }
                  setIsCodeViaApp(false);
                } catch (err: unknown) {
                  setError(err instanceof Error ? err.message : "Could not resend code.");
                } finally {
                  setLoading(false);
                }
              }}
              className="text-blue-600 hover:text-blue-700 font-medium cursor-pointer"
            >
              Resend code (try SMS)
            </button>
          </div>
        </form>
      )}

      {step === "password" && (
        <form onSubmit={handleVerifyPassword} className="mt-6 space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1.5">
              Two-Step Verification (2FA) Password
            </label>
            <div className="relative">
              <ShieldCheck className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Your Telegram 2FA password"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium flex items-center justify-center gap-2 cursor-pointer"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Unlock Account"}
          </button>
        </form>
      )}

      {step === "channel" && (
        <div className="mt-6 space-y-4">
          <div className="space-y-2">
            <label className="text-xs font-medium text-slate-600 dark:text-slate-300 block">
              New Private Vault Name (optional)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={customVaultName}
                onChange={(e) => setCustomVaultName(e.target.value)}
                placeholder={`${APP_NAME} Private Vault`}
                className="flex-1 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="button"
                onClick={handleCreateNewChannel}
                disabled={loading}
                className="px-3 py-2 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-100 inline-flex items-center gap-1 shrink-0 cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                Create Vault
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <label className="text-sm font-medium text-slate-700 dark:text-slate-200">
              Select Your Storage Channel
            </label>
          </div>

          {channels.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 p-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
              No writable channels found. Click <strong>Create New Private Vault</strong> above to make one automatically.
            </p>
          ) : (
            <select
              value={selectedChannelId}
              onChange={(e) => setSelectedChannelId(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {channels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.title} (ID: {ch.id})
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={handleSaveChannel}
            disabled={loading || !selectedChannelId}
            className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-medium flex items-center justify-center gap-2 cursor-pointer"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4" />
                Save & Open My Drive
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
}
