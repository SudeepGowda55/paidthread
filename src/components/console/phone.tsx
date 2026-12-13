"use client";

export function CustomerPhone({ url, onClose }: { url: string; onClose: () => void }) {
  const path = url.replace(/^https?:\/\/[^/]+/, "");
  return (
    <section aria-label="Customer's phone" className="relative mx-auto w-full max-w-[380px]">
      <div className="mb-2 flex items-center gap-2">
        <span className="label">Customer&apos;s phone · opened the link</span>
        <a href={path} target="_blank" rel="noreferrer" className="label ml-auto underline">new tab</a>
        <button onClick={onClose} className="label underline">close</button>
      </div>
      <div className="rounded-[40px] bg-[var(--color-ink)] p-2.5 shadow-[0_30px_60px_-30px_rgba(14,11,38,.7)]">
        <div className="mx-auto mb-1.5 h-1.5 w-16 rounded-full bg-white/20" />
        <iframe key={path} src={`${path}${path.includes("?") ? "&" : "?"}embedded=1`} title="Payment page" className="h-[560px] w-full rounded-[30px] bg-white" />
      </div>
    </section>
  );
}
