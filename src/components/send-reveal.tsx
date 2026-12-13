"use client";

import { useEffect, useRef, useState } from "react";
import { Ticks } from "./transition";

/**
 * Headline reveal in the voice of a chat: a typing indicator first, then the words are "sent" one by one
 * (they drop in from the compose line), then the ticks go from sent to delivered to read.
 */
export function SendReveal({
  text,
  as: Tag = "h1",
  className = "",
  delay = 0,
  ticks = true,
  italic = [],
}: {
  text: string;
  as?: "h1" | "h2" | "h3" | "p" | "span";
  className?: string;
  delay?: number;
  ticks?: boolean;
  italic?: string[];
}) {
  const ref = useRef<HTMLElement>(null);
  const [stage, setStage] = useState<0 | 1 | 2 | 3 | 4>(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return setStage(4);
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        const words = text.split(" ").length;
        const t = [
          window.setTimeout(() => setStage(1), delay),
          window.setTimeout(() => setStage(2), delay + 520),
          window.setTimeout(() => setStage(3), delay + 620 + words * 70),
          window.setTimeout(() => setStage(4), delay + 1100 + words * 70),
        ];
        return () => t.forEach(window.clearTimeout);
      },
      { threshold: 0.2 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [text, delay]);

  const words = text.split(" ");
  return (
    <Tag ref={ref as never} className={`relative ${className}`} aria-label={text}>
      {stage === 1 && (
        <span aria-hidden className="absolute left-0 top-1/2 flex -translate-y-1/2 gap-1.5">
          {[0, 1, 2].map((i) => (
            <span key={i} className="typing-dot block h-2.5 w-2.5 rounded-full bg-current opacity-60" />
          ))}
        </span>
      )}
      <span aria-hidden style={{ visibility: stage >= 2 ? "visible" : "hidden" }}>
        {words.map((w, i) => (
          <span key={i} className={i === words.length - 1 ? "whitespace-nowrap" : ""}>
            <span
              className={italic.includes(w.replace(/[.,]/g, "")) ? "italic" : ""}
              style={{
                display: "inline-block",
                transform: stage >= 2 ? "none" : "translateY(0.6em) scale(0.92)",
                opacity: stage >= 2 ? 1 : 0,
                transition: `transform .5s cubic-bezier(.2,1.4,.4,1) ${i * 70}ms, opacity .3s ${i * 70}ms`,
                transformOrigin: "left bottom",
              }}
            >
              {w}
            </span>
            {i < words.length - 1 && " "}
            {ticks && i === words.length - 1 && (
              <span className="ml-2 inline-block align-baseline" style={{ opacity: stage >= 3 ? 1 : 0, transition: "opacity .25s" }}>
                <Ticks delivered={stage >= 3} read={stage >= 4} className="inline h-[0.32em] w-auto" />
              </span>
            )}
          </span>
        ))}
      </span>
    </Tag>
  );
}
