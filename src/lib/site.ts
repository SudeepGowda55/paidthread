export const SITE = {
  name: "Paid Thread",
  url: (process.env.NEXT_PUBLIC_SITE_URL ?? "https://paidthread.vercel.app").replace(/\/$/, ""),
  repo: "https://github.com/SudeepGowda55/paidthread",
  tagline: "From chat order to proven payment",
  description:
    "Paid Thread turns a customer's chat order into a priced Ziina payment link, marks it paid from the signed webhook, and reconciles the payments whose webhook never arrived.",
};

export const OG_IMAGE = { url: "/og.png", width: 1200, height: 627, alt: "Paid Thread: chat order to Ziina payment link to proven payment" };

export const NAV = [
  { href: "/", label: "Story" },
  { href: "/console", label: "Console" },
  { href: "/ledger", label: "Ledger" },
  { href: "/how", label: "How it works" },
  { href: "/settings", label: "Settings" },
];

export function pageMeta(path: string, title: string, description: string) {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { title: `${title} · ${SITE.name}`, description, url: path, siteName: SITE.name, type: "website" as const, images: [OG_IMAGE] },
    twitter: { card: "summary_large_image" as const, title: `${title} · ${SITE.name}`, description, images: [OG_IMAGE.url] },
  };
}
