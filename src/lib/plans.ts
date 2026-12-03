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
    id: "starter",
    name: "Starter",
    badge: "Personal",
    quotaLabel: "50 GB Index",
    quotaGb: 50,
    priceInr: 199,
    desc: "Ideal for personal photos, study material, and daily document backups.",
    perks: [
      "Private Telegram channel vault",
      "Full Google Drive–style UI",
      "Folder upload & .zip download",
      "Instant image & PDF preview",
    ],
    highlight: false,
  },
  {
    id: "pro",
    name: "Pro Unlimited",
    badge: "Most Popular",
    quotaLabel: "Unlimited",
    quotaGb: null,
    priceInr: 499,
    desc: "For creators, freelancers, and power users storing large video & project archives.",
    perks: [
      "Unlimited indexed cloud storage",
      "Zero-Knowledge AES-256 encryption",
      "Files >2 GB auto-split & reassemble",
      "Multi-device persistent Telegram session",
    ],
    highlight: true,
  },
  {
    id: "custom",
    name: "Custom / Team",
    badge: "Flexible",
    quotaLabel: "Custom Quota",
    quotaGb: null,
    priceInr: 0,
    desc: "Tailored storage quotas, validity periods, and dedicated onboarding.",
    perks: [
      "Custom GB limits & validity days",
      "Priority credential provisioning",
      "Mobile caption-to-folder sync",
      "Full light & dark mode workspace",
    ],
    highlight: false,
  },
];
