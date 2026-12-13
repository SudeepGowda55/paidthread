"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { NAV } from "@/lib/site";

type Go = (href: string, from?: { x: number; y: number }) => void;
const Ctx = createContext<Go>(() => {});
export const useGo = () => useContext(Ctx);

const labelFor = (href: string) => NAV.find((n) => n.href === href)?.label ?? href.replace(/^\//, "") ?? "page";

/**
 * Page transition: the click "sends a message". A chat bubble grows from the pointer to cover the screen,
 * shows the destination with delivery ticks, and once the new route is ready it lifts away like a sent message.
 */
export function TransitionProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useState<{ phase: "idle" | "cover" | "hold" | "leave"; x: number; y: number; label: string }>({ phase: "idle", x: 0, y: 0, label: "" });
  const target = useRef<string | null>(null);

  const go = useCallback<Go>(
    (href, from) => {
      if (href === pathname || state.phase !== "idle") return;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return router.push(href);
      target.current = href;
      const p = from ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 };
      setState({ phase: "cover", x: p.x, y: p.y, label: labelFor(href) });
      window.setTimeout(() => {
        setState((s) => ({ ...s, phase: "hold" }));
        router.push(href);
      }, 520);
    },
    [pathname, router, state.phase],
  );

  useEffect(() => {
    if (state.phase !== "hold" || pathname !== target.current) return;
    window.scrollTo(0, 0);
    const t = window.setTimeout(() => setState((s) => ({ ...s, phase: "leave" })), 260);
    return () => window.clearTimeout(t);
  }, [pathname, state.phase]);

  // Each phase schedules only its own next step, so a phase change can't cancel a later one.
  useEffect(() => {
    if (state.phase !== "leave") return;
    const t = window.setTimeout(() => setState((s) => ({ ...s, phase: "idle" })), 650);
    return () => window.clearTimeout(t);
  }, [state.phase]);

  const r = typeof window === "undefined" ? 2000 : Math.hypot(Math.max(state.x, window.innerWidth - state.x), Math.max(state.y, window.innerHeight - state.y)) * 1.15;

  return (
    <Ctx.Provider value={go}>
      {children}
      {state.phase !== "idle" && (
        <div aria-hidden className={`fixed inset-0 z-[90] ${state.phase === "leave" ? "pointer-events-none" : "pointer-events-auto"}`}>
          <div
            className="absolute bg-[var(--color-ink)]"
            style={{
              left: state.x,
              top: state.y,
              width: r * 2,
              height: r * 2,
              marginLeft: -r,
              marginTop: -r,
              borderRadius: "50% 50% 50% 8%",
              transform: state.phase === "cover" ? "scale(0.02)" : state.phase === "leave" ? "translateY(-110vh) scale(0.9)" : "scale(1)",
              transition: state.phase === "leave" ? "transform .62s cubic-bezier(.7,0,.3,1)" : "transform .5s cubic-bezier(.65,0,.35,1)",
              animation: state.phase === "cover" ? "pt-grow .5s cubic-bezier(.65,0,.35,1) forwards" : undefined,
            }}
          />
          <div
            className="absolute inset-0 flex items-center justify-center"
            style={{ opacity: state.phase === "hold" ? 1 : 0, transition: "opacity .18s" }}
          >
            <div className="bubble bubble-out flex items-end gap-3 px-6 py-4 text-white" style={{ background: "#1d1940" }}>
              <span className="display text-4xl italic md:text-5xl">{state.label}</span>
              <Ticks delivered />
            </div>
          </div>
        </div>
      )}
      <style>{`@keyframes pt-grow { from { transform: scale(0.02) } to { transform: scale(1) } }`}</style>
    </Ctx.Provider>
  );
}

export function Ticks({ delivered = false, read = false, className = "" }: { delivered?: boolean; read?: boolean; className?: string }) {
  const color = read ? "var(--color-gold)" : "currentColor";
  return (
    <svg viewBox="0 0 22 12" width="22" height="12" className={className} aria-hidden style={{ color, opacity: read ? 1 : 0.7, flexShrink: 0 }}>
      <path d="M1 6.5l3.2 3.2L10 3" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      {delivered && <path d="M8.5 8.4l1.3 1.3L16 3" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}

/** Internal link that plays the bubble transition. */
export function TLink({ href, children, className, ...rest }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  const go = useGo();
  return (
    <a
      href={href}
      className={className}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        go(href, { x: e.clientX, y: e.clientY });
      }}
      {...rest}
    >
      {children}
    </a>
  );
}
