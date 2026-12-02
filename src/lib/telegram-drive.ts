"use client";

import { TelegramClient } from "telegram";
import { Api } from "telegram";

const CHUNK_LIMIT_BYTES = 1900 * 1024 * 1024; // 1.9 GB safe threshold under Telegram's 2 GB limit

export async function resolveChannelEntity(client: TelegramClient, channelId: string) {
  const peerId = `-100${channelId.replace(/^-100/, "")}`;
  try {
    return await client.getInputEntity(peerId);
  } catch {
    await client.getDialogs({ limit: 100 });
    return await client.getInputEntity(peerId);
  }
}

export async function uploadFileToChannel(
  client: TelegramClient,
  channelId: string,
  file: File,
  onProgress?: (percent: number) => void,
  isCancelled?: () => boolean
): Promise<number[]> {
  const entity = await resolveChannelEntity(client, channelId);
  const messageIds: number[] = [];

  if (file.size <= CHUNK_LIMIT_BYTES) {
    const progressHandler: ((progress: number) => void) & { isCanceled?: boolean } = (
      progress
    ) => {
      if (isCancelled?.()) {
        progressHandler.isCanceled = true;
        return;
      }
      if (onProgress) onProgress(Math.round(progress * 100));
    };

    const inputFile = await client.uploadFile({
      file,
      workers: 4,
      onProgress: progressHandler,
    });
    if (isCancelled?.()) throw new Error("Upload cancelled");

    const msg = await client.sendFile(entity, {
      file: inputFile,
      forceDocument: true,
      attributes: [new Api.DocumentAttributeFilename({ fileName: file.name })],
      caption: file.name,
    });
    messageIds.push(msg.id);
    return messageIds;
  }

  // Split files > 1.9 GB into < 2 GB parts
  const totalParts = Math.ceil(file.size / CHUNK_LIMIT_BYTES);
  for (let i = 0; i < totalParts; i++) {
    if (isCancelled?.()) throw new Error("Upload cancelled");
    const start = i * CHUNK_LIMIT_BYTES;
    const end = Math.min(start + CHUNK_LIMIT_BYTES, file.size);
    const partBlob = file.slice(start, end);
    const partName = `${file.name}.part${i + 1}`;
    const partFile = new File([partBlob], partName, {
      type: "application/octet-stream",
    });

    const progressHandler: ((progress: number) => void) & { isCanceled?: boolean } = (
      progress
    ) => {
      if (isCancelled?.()) {
        progressHandler.isCanceled = true;
        return;
      }
      if (onProgress) {
        const overall = ((i + progress) / totalParts) * 100;
        onProgress(Math.round(overall));
      }
    };

    const inputFile = await client.uploadFile({
      file: partFile,
      workers: 4,
      onProgress: progressHandler,
    });
    if (isCancelled?.()) throw new Error("Upload cancelled");

    const msg = await client.sendFile(entity, {
      file: inputFile,
      forceDocument: true,
      attributes: [new Api.DocumentAttributeFilename({ fileName: partName })],
      caption: `${file.name} (Part ${i + 1}/${totalParts})`,
    });
    messageIds.push(msg.id);
  }

  return messageIds;
}

export async function downloadFileFromChannel(
  client: TelegramClient,
  channelId: string,
  messageIds: number[],
  mimeType: string,
  onProgress?: (percent: number) => void
): Promise<Blob> {
  const entity = await resolveChannelEntity(client, channelId);
  const messages = await client.getMessages(entity, { ids: messageIds });

  const parts: BlobPart[] = [];
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    if (!msg) {
      throw new Error("File message not found in your Telegram channel.");
    }
    const data = await client.downloadMedia(msg, {
      progressCallback: (received, total) => {
        if (onProgress && total) {
          const partProgress = Number(received) / Number(total);
          const overall = ((i + partProgress) / messages.length) * 100;
          onProgress(Math.round(overall));
        }
      },
    });

    if (!data) {
      throw new Error("Failed to download media from Telegram.");
    }

    if (typeof data === "string") {
      parts.push(new TextEncoder().encode(data));
    } else {
      parts.push(new Uint8Array(data));
    }
  }

  return new Blob(parts, { type: mimeType || "application/octet-stream" });
}

export async function deleteMessagesFromChannel(
  client: TelegramClient,
  channelId: string,
  messageIds: number[]
) {
  if (!messageIds.length) return;
  const entity = await resolveChannelEntity(client, channelId);
  for (let i = 0; i < messageIds.length; i += 100) {
    const batch = messageIds.slice(i, i + 100);
    await client.deleteMessages(entity, batch, { revoke: true });
  }
}

export async function renameChannelTitle(
  client: TelegramClient,
  channelId: string,
  title: string
) {
  const entity = await resolveChannelEntity(client, channelId);
  await client.invoke(
    new Api.channels.EditTitle({
      channel: entity as unknown as Api.TypeInputChannel,
      title,
    })
  );
}

export interface ChannelMediaItem {
  messageId: number;
  name: string;
  sizeBytes: number;
  mimeType: string;
  caption?: string;
}

export async function fetchChannelMediaMessages(
  client: TelegramClient,
  channelId: string,
  limit = 100
): Promise<ChannelMediaItem[]> {
  const entity = await resolveChannelEntity(client, channelId);
  const messages = await client.getMessages(entity, { limit });
  const items: ChannelMediaItem[] = [];

  for (const msg of messages) {
    if (!msg || !msg.media) continue;
    const caption = typeof msg.message === "string" ? msg.message.trim() : "";

    if (msg.media instanceof Api.MessageMediaDocument && msg.media.document instanceof Api.Document) {
      const doc = msg.media.document;
      const filenameAttr = doc.attributes?.find(
        (a): a is Api.DocumentAttributeFilename => a instanceof Api.DocumentAttributeFilename
      );
      const name = filenameAttr?.fileName || `document_${msg.id}`;
      items.push({
        messageId: msg.id,
        name,
        sizeBytes: Number(doc.size) || 0,
        mimeType: doc.mimeType || "application/octet-stream",
        caption,
      });
    } else if (msg.media instanceof Api.MessageMediaPhoto) {
      items.push({
        messageId: msg.id,
        name: `photo_${msg.id}.jpg`,
        sizeBytes: 0,
        mimeType: "image/jpeg",
        caption,
      });
    }
  }

  return items;
}
