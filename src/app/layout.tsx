import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME || "TeleDrive";

export const metadata: Metadata = {
  title: `${APP_NAME} — Unlimited Private Telegram Cloud Storage`,
  description:
    "Turn your private Telegram channel into an unlimited, encrypted Google Drive–style cloud workspace with folder uploads, ZIP exports, and AES-256 Vault encryption.",
  keywords: [
    "Telegram cloud storage",
    "unlimited cloud drive",
    "private Telegram drive",
    "encrypted cloud storage",
    "Google Drive alternative",
    APP_NAME,
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
