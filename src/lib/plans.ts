export interface PlanConfig {
  id: string;
  name: string;
  badge: string;
  quotaLabel: string;
  quotaGb: number | null;
  priceInr: number;
  desc: string;
  perks: string[];
  highlight: boolean;
}

export const DEFAULT_PLANS: PlanConfig[] = [
  {
    id: "unlimited",
    name: "Pro Unlimited",
    badge: "All-In-One",
    quotaLabel: "Unlimited",
    quotaGb: null,
    priceInr: 499,
    desc: "Unlimited private Telegram cloud storage with Google Drive UI, folder uploads, and AES-256 Vault encryption.",
    perks: [
      "Unlimited indexed cloud storage",
      "Private Telegram channel vault (100% yours)",
      "Complete folder upload & .zip download",
      "Zero-Knowledge AES-256 encryption",
      "Files >2 GB auto-split & reassemble",
      "Mobile caption-to-folder sync & multi-device session",
    ],
    highlight: true,
  },
];
