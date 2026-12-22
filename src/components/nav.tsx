"use client";

import { usePathname } from "next/navigation";
import { NAV, SITE } from "@/lib/site";
import { TLink } from "./transition";

export function Nav() {
  const pathname = usePathname();
  return (
    <header className="fixed inset-x-0 top-0 z-50 border-b border-[rgba(211,213,226,.7)] bg-[rgba(238,240,245,.9)]">
      <div className="mx-auto flex h-16 max-w-[1400px] items-center gap-6 px-5 md:px-8">
        <TLink href="/" className="flex items-center gap-2.5" aria-label="Paid Thread home">
          <Logo />
          <span className="display text-[1.55rem] italic leading-none">Paid Thread</span>
        </TLink>
        <nav className="ml-auto hidden items-center gap-1 md:flex" aria-label="Main">
          {NAV.slice(1).map((n) => {
            const active = pathname === n.href;
            return (
              <TLink key={n.href} href={n.href} className="group relative px-3 py-2 text-[0.88rem] font-medium text-[var(--color-ink-2)] hover:text-[var(--color-ink)]">
                {n.label}
                <svg className="absolute inset-x-3 -bottom-0.5 h-2 w-[calc(100%-1.5rem)] overflow-visible" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden>
                  <path
                    d="M0 4 Q 12.5 0 25 4 T 50 4 T 75 4 T 100 4"
                    fill="none"
                    stroke="var(--color-thread)"
                    strokeWidth="1.6"
                    vectorEffect="non-scaling-stroke"
                    strokeDasharray="5 4"
                    style={{ opacity: active ? 1 : 0, transition: "opacity .3s" }}
                    className={active ? "" : "group-hover:!opacity-60"}
                  />
                </svg>
              </TLink>
            );
          })}
        </nav>
        <MobileMenu />
        <a
          href={SITE.repo}
          target="_blank"
          rel="noreferrer"
          aria-label="GitHub repository"
          className="grid h-9 w-9 place-items-center rounded-full border border-[var(--color-line)] text-[var(--color-mute)] transition-colors hover:border-[var(--color-ink)] hover:text-[var(--color-ink)] md:ml-2"
        >
          <svg viewBox="0 0 16 16" width="17" height="17" fill="currentColor" aria-hidden>
            <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
          </svg>
        </a>
      </div>
    </header>
  );
}

function MobileMenu() {
  const pathname = usePathname();
  // Keyed by path: the layout stays mounted, so a new page needs a fresh, closed menu.
  return (
    <details key={pathname} className="relative ml-auto md:hidden">
      <summary className="list-none rounded-[10px] border border-[var(--color-line)] bg-white/80 px-3 py-1.5 text-sm font-medium">Menu</summary>
      <div className="bubble absolute right-0 mt-2 flex w-48 flex-col p-2">
        {NAV.map((n) => (
          <TLink key={n.href} href={n.href} className="rounded-lg px-3 py-2 text-sm hover:bg-[var(--color-pearl)]">
            {n.label}
          </TLink>
        ))}
      </div>
    </details>
  );
}

export function Logo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <path d="M5 6h22a3 3 0 013 3v11a3 3 0 01-3 3H13l-6 5v-5H5a3 3 0 01-3-3V9a3 3 0 013-3z" fill="var(--color-ink)" />
      <path d="M7 15c3-4 5 4 9 0s6 4 9 0" fill="none" stroke="var(--color-thread)" strokeWidth="2" strokeLinecap="round" />
      <circle cx="25" cy="15" r="2.2" fill="var(--color-gold)" />
    </svg>
  );
}
