"use client";

import { useEffect, useRef } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

const NODES = [
  { id: "chat", x: 20, y: 40, w: 170, title: "Customer chat", sub: "free text" },
  { id: "parser", x: 230, y: 40, w: 190, title: "Order parser", sub: "ids + qty, never prices" },
  { id: "orders", x: 460, y: 40, w: 190, title: "Orders service", sub: "Postgres, row lock" },
  { id: "ziina", x: 690, y: 40, w: 190, title: "Ziina API", sub: "POST /payment_intent (fils)" },
  { id: "page", x: 690, y: 190, w: 190, title: "Hosted page", sub: "customer pays" },
  { id: "hook", x: 460, y: 190, w: 190, title: "Webhook receiver", sub: "IP list + HMAC on raw body" },
  { id: "recon", x: 460, y: 330, w: 190, title: "Reconciler", sub: "GET /payment_intent/{id}" },
  { id: "outbox", x: 230, y: 190, w: 190, title: "Outbox table", sub: "same transaction" },
  { id: "console", x: 20, y: 190, w: 170, title: "Console", sub: "SSE, Last-Event-ID" },
];
const EDGES: [string, string, string, string?][] = [
  ["M190 72 H230", "", "var(--color-ink-2)"],
  ["M420 72 H460", "", "var(--color-ink-2)"],
  ["M650 72 H690", "", "var(--color-thread)"],
  ["M785 104 V190", "redirect_url", "var(--color-thread)"],
  ["M690 222 H650", "", "var(--color-jade)"],
  ["M555 190 V104", "forward-only", "var(--color-jade)"],
  ["M460 222 H420", "", "var(--color-ink-2)"],
  ["M230 222 H190", "", "var(--color-ink-2)"],
  ["M650 362 H785 V254", "poll when silent", "var(--color-cobalt)"],
  ["M555 330 V254", "", "var(--color-cobalt)"],
];

/** Architecture drawn as threads that stitch themselves in once, when the diagram comes into view. */
export function FlowDiagram() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = root.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ scrollTrigger: { trigger: el, start: "top 85%", once: true } }).timeScale(3);
      gsap.utils.toArray<SVGPathElement>(".fd-edge").forEach((p, i) => {
        const len = p.getTotalLength();
        gsap.set(p, { strokeDasharray: `${len}`, strokeDashoffset: len, opacity: 0 }); // hidden until drawn, or its arrowhead shows alone
        tl.set(p, { opacity: 1 }, i * 0.6);
        tl.to(p, { strokeDashoffset: 0, duration: 1 }, i * 0.6);
      });
      tl.from(".fd-node", { opacity: 0, y: 12, stagger: 0.5, duration: 0.8 }, 0);
    }, el);
    return () => ctx.revert();
  }, []);
  return (
    <div ref={root} className="panel overflow-x-auto p-4" data-lenis-prevent>
      <svg viewBox="0 0 900 400" className="min-w-[760px]" role="img" aria-label="Architecture: chat to parser to orders to Ziina API; hosted page sends signed webhooks to the receiver; reconciler polls when silent; outbox feeds the console">
        {EDGES.map(([d, label, color], i) => (
          <g key={i}>
            <path className="fd-edge" d={d} fill="none" stroke={color} strokeWidth="2" markerEnd="url(#arrow)" />
          </g>
        ))}
        {EDGES.map(([d, label, color], i) => {
          if (!label) return null;
          const m = d.match(/M(\d+) (\d+) [HV](\d+)/);
          if (!m) return null;
          const horizontal = d.includes(" H");
          const [x1, y1, to] = [Number(m[1]), Number(m[2]), Number(m[3])];
          const lx = horizontal ? (x1 + to) / 2 : x1 + 8;
          const ly = horizontal ? y1 - 8 : (y1 + to) / 2;
          return (
            <text key={`l${i}`} x={lx} y={ly} fontSize="10.5" className="mono" fill={color} textAnchor={horizontal ? "middle" : "start"}>
              {label}
            </text>
          );
        })}
        {NODES.map((n) => (
          <g key={n.id} className="fd-node">
            <rect x={n.x} y={n.y} width={n.w} height="64" rx="16" fill="white" stroke="var(--color-line)" />
            <text x={n.x + 16} y={n.y + 28} fontSize="15" fontWeight="600" fill="var(--color-ink)">{n.title}</text>
            <text x={n.x + 16} y={n.y + 47} fontSize="11.5" className="mono" fill="var(--color-mute)">{n.sub}</text>
          </g>
        ))}
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 0L10 5L0 10z" fill="var(--color-ink-2)" />
          </marker>
        </defs>
      </svg>
    </div>
  );
}
