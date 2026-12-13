"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Pointer as a typing indicator: a small bubble whose dots bounce while the pointer moves.
 * Over anything clickable it turns into delivery ticks, and pressing marks them read (gold).
 */
export function TypingCursor() {
  const ref = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<"idle" | "typing" | "ticks" | "read">("idle");
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    if (!window.matchMedia("(pointer: fine)").matches || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setEnabled(true);
    document.body.classList.add("has-cursor");
    let x = -100, y = -100, cx = -100, cy = -100, raf = 0, still: number | undefined;
    let overControl = false;
    const move = (e: PointerEvent) => {
      x = e.clientX;
      y = e.clientY;
      overControl = Boolean((e.target as HTMLElement).closest("a,button,[role=button],input,textarea,select,label"));
      setMode((m) => (m === "read" ? m : overControl ? "ticks" : "typing"));
      window.clearTimeout(still);
      still = window.setTimeout(() => setMode((m) => (m === "typing" ? "idle" : m)), 260);
    };
    const down = () => overControl && setMode("read");
    const up = () => setMode(overControl ? "ticks" : "idle");
    const tick = () => {
      cx += (x - cx) * 0.28;
      cy += (y - cy) * 0.28;
      if (ref.current) ref.current.style.transform = `translate3d(${cx}px, ${cy}px, 0)`;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerdown", down);
    window.addEventListener("pointerup", up);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", up);
      document.body.classList.remove("has-cursor");
    };
  }, []);

  if (!enabled) return null;
  const ticks = mode === "ticks" || mode === "read";
  return (
    <div ref={ref} aria-hidden className="pointer-events-none fixed left-0 top-0 z-[100]" style={{ willChange: "transform" }}>
      <div
        className="flex items-center justify-center gap-[3px] border border-[var(--color-line)] bg-white shadow-[0_6px_18px_-8px_rgba(14,11,38,.45)]"
        style={{
          width: ticks ? 38 : 34,
          height: 22,
          marginLeft: 6,
          marginTop: 8,
          borderRadius: "11px 11px 11px 3px",
          transition: "width .2s, background .2s",
          background: mode === "read" ? "var(--color-ink)" : "white",
        }}
      >
        {ticks ? (
          <svg viewBox="0 0 22 12" width="20" height="11" style={{ color: mode === "read" ? "var(--color-gold)" : "var(--color-ink-2)" }}>
            <path d="M1 6.5l3.2 3.2L10 3M8.5 8.4l1.3 1.3L16 3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ) : (
          [0, 1, 2].map((i) => (
            <span
              key={i}
              className={mode === "typing" ? "typing-dot" : ""}
              style={{ width: 4.5, height: 4.5, borderRadius: 9, background: "var(--color-ink-2)", opacity: mode === "typing" ? 1 : 0.45, display: "block" }}
            />
          ))
        )}
      </div>
    </div>
  );
}
