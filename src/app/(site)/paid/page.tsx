import type { Metadata } from "next";

export const metadata: Metadata = { title: "Payment received", robots: { index: false } };

export default async function Paid({ searchParams }: { searchParams: Promise<{ ref?: string; cancelled?: string; failed?: string }> }) {
  const q = await searchParams;
  const text = q.cancelled ? "Payment cancelled." : q.failed ? "Payment failed." : "Thank you, your payment went through.";
  return (
    <main className="grid min-h-dvh place-items-center px-6">
      <div className="bubble bubble-in max-w-md px-6 py-5">
        <p className="label mb-1">{q.ref ?? "order"}</p>
        <p className="display text-4xl">{text}</p>
        <p className="mt-2 text-sm text-[var(--color-mute)]">You can close this page and go back to the chat.</p>
      </div>
    </main>
  );
}
