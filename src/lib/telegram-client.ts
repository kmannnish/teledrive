"use client";

import { Buffer } from "buffer";
import processPolyfill from "process";
import { TelegramClient, Api } from "telegram";
import { StringSession } from "telegram/sessions";

if (typeof window !== "undefined") {
  const win = window as unknown as Record<string, unknown>;
  if (!win.Buffer) win.Buffer = Buffer;
  if (!win.process) win.process = processPolyfill;
}

const API_ID = Number(process.env.NEXT_PUBLIC_TELEGRAM_API_ID);
const API_HASH = process.env.NEXT_PUBLIC_TELEGRAM_API_HASH || "";

export function getSessionStorageKey(userId: string) {
  return `teledrive_tg_session_${userId}`;
}

export function getSavedSession(userId: string): string {
  if (typeof window === "undefined") return "";
  return localStorage.getItem(getSessionStorageKey(userId)) || "";
}

export function saveSession(userId: string, sessionString: string) {
  if (typeof window === "undefined") return;
  localStorage.setItem(getSessionStorageKey(userId), sessionString);
}

export function clearSavedSession(userId: string) {
  if (typeof window === "undefined") return;
  localStorage.removeItem(getSessionStorageKey(userId));
}

let cachedClient: TelegramClient | null = null;
let cachedUserId: string | null = null;

export async function createOrGetClient(userId: string): Promise<TelegramClient> {
  if (cachedClient && cachedUserId === userId && cachedClient.connected) {
    return cachedClient;
  }

  if (!API_ID || !API_HASH) {
    throw new Error("Missing NEXT_PUBLIC_TELEGRAM_API_ID or NEXT_PUBLIC_TELEGRAM_API_HASH.");
  }

  const saved = getSavedSession(userId);
  const client = new TelegramClient(new StringSession(saved), API_ID, API_HASH, {
    connectionRetries: 5,
    useWSS: true,
  });

  await client.connect();
  cachedClient = client;
  cachedUserId = userId;
  return client;
}

export async function disconnectClient() {
  if (cachedClient) {
    try {
      await cachedClient.disconnect();
    } catch {
      // ignore disconnect errors
    }
    cachedClient = null;
    cachedUserId = null;
  }
}

export interface ChannelOption {
  id: string;
  title: string;
  isBroadcast: boolean;
}

export async function fetchWritableChannels(client: TelegramClient): Promise<ChannelOption[]> {
  const dialogs = await client.getDialogs({ limit: 100 });
  const channels: ChannelOption[] = [];

  for (const dialog of dialogs) {
    if (dialog.isChannel && dialog.entity) {
      const entity = dialog.entity as Api.Channel;
      if (entity.creator || entity.adminRights?.postMessages) {
        channels.push({
          id: entity.id.toString(),
          title: dialog.title || "Untitled Channel",
          isBroadcast: Boolean(entity.broadcast),
        });
      }
    }
  }

  return channels;
}

export async function createPrivateDriveChannel(
  client: TelegramClient,
  title = "TeleDrive Private Vault"
): Promise<ChannelOption> {
  const result = await client.invoke(
    new Api.channels.CreateChannel({
      title,
      about: "Private cloud storage channel managed by TeleDrive",
      broadcast: true,
    })
  );

  const updates = result as Api.Updates;
  const channel = updates.chats?.[0] as Api.Channel | undefined;
  if (!channel) {
    throw new Error("Channel was created but could not be read back.");
  }

  return {
    id: channel.id.toString(),
    title: channel.title,
    isBroadcast: true,
  };
}

export { Api };
