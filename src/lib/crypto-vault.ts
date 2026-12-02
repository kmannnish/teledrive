"use client";

const SALT_LEN = 16;
const IV_LEN = 12;

async function deriveKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    "raw",
    enc.encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"]
  );

  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: salt as BufferSource,
      iterations: 100000,
      hash: "SHA-256",
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

export async function encryptFileForVault(
  file: File,
  passphrase: string
): Promise<File> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_LEN));
  const iv = crypto.getRandomValues(new Uint8Array(IV_LEN));
  const key = await deriveKey(passphrase, salt);
  const plainBuffer = await file.arrayBuffer();

  const cipherBuffer = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    key,
    plainBuffer
  );

  const combined = new Uint8Array(SALT_LEN + IV_LEN + cipherBuffer.byteLength);
  combined.set(salt, 0);
  combined.set(iv, SALT_LEN);
  combined.set(new Uint8Array(cipherBuffer), SALT_LEN + IV_LEN);

  return new File([combined], `${file.name}.enc`, {
    type: "application/octet-stream",
  });
}

export async function decryptBlobFromVault(
  blob: Blob,
  passphrase: string,
  mimeType: string
): Promise<Blob> {
  const buffer = await blob.arrayBuffer();
  if (buffer.byteLength <= SALT_LEN + IV_LEN) {
    throw new Error("Encrypted file is corrupted or too small.");
  }

  const bytes = new Uint8Array(buffer);
  const salt = bytes.slice(0, SALT_LEN);
  const iv = bytes.slice(SALT_LEN, SALT_LEN + IV_LEN);
  const cipher = bytes.slice(SALT_LEN + IV_LEN);

  const key = await deriveKey(passphrase, salt);
  try {
    const plainBuffer = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: iv as BufferSource },
      key,
      cipher
    );
    return new Blob([plainBuffer], { type: mimeType || "application/octet-stream" });
  } catch {
    throw new Error("Wrong Vault Password or corrupted encrypted file.");
  }
}
