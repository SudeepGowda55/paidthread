"use client";

import { useEffect, useRef } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

const ATTEMPTS = [
  { t: 0, label: "first try" },
  { t: 1, label: "retry 1" },
  { t: 3, label: "retry 2" },
  { t: 7, label: "retry 3" },
];
const RECONCILE_AT = 20;
const SPAN = 24;
const x = (t: number) => 40 + (t / SPAN) * 920;

/**
 * Scroll-scrubbed: a needle runs along the thread of time after a payment. Each of the API's delivery attempts
 * becomes a broken stitch; at the reconciler threshold a cobalt stitch closes the gap.
 */
export function RetryLadder() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ scrollTrigger: reduced ? undefined : { trigger: el, start: "top 70%", end: "bottom 45%", scrub: 0.6 } });
      tl.fromTo(".rl-needle", { attr: { transform: `translate(${x(0)} 0)` } }, { attr: { transform: `translate(${x(RECONCILE_AT)} 0)` }, ease: "none", duration: RECONCILE_AT }, 0);
      tl.fromTo(".rl-thread", { attr: { "stroke-dashoffset": 920 } }, { attr: { "stroke-dashoffset": 920 - (RECONCILE_AT / SPAN) * 920 }, ease: "none", duration: RECONCILE_AT }, 0);
      ATTEMPTS.forEach((a, i) => {
        tl.fromTo(`.rl-a${i}`, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.6 }, a.t);
        tl.fromTo(`.rl-x${i}`, { scale: 0, transformOrigin: "50% 50%" }, { scale: 1, duration: 0.4 }, a.t + 0.3);
      });
      tl.fromTo(".rl-fix", { opacity: 0, scale: 0.4, transformOrigin: "50% 50%" }, { opacity: 1, scale: 1, duration: 1 }, RECONCILE_AT - 0.2);
      tl.fromTo(".rl-gold", { attr: { "stroke-dashoffset": 400 } }, { attr: { "stroke-dashoffset": 0 }, duration: 3 }, RECONCILE_AT);
      tl.to(".rl-needle", { opacity: 0, duration: 0.4 }, RECONCILE_AT); // it would cover the "paid" tick
    }, el);
    return () => ctx.revert();
  }, []);

  return (
    <div ref={root} className="panel overflow-x-auto p-6" data-lenis-prevent>
      <svg viewBox="0 0 1000 230" className="min-w-[760px]" role="img" aria-label="Timeline: the first webhook delivery and three retries are lost; at twenty seconds the reconciler reads the payment and marks the order paid">
        <line x1="40" x2="960" y1="120" y2="120" stroke="var(--color-line)" strokeWidth="2" strokeDasharray="7 5" />
        <line className="rl-thread" x1="40" x2="960" y1="120" y2="120" stroke="var(--color-thread)" strokeWidth="2.5" strokeDasharray="920" strokeDashoffset="920" />
        {[0, 5, 10, 15, 20, 24].map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1="132" y2="140" stroke="var(--color-mute)" />
            <text x={x(t)} y="158" textAnchor="middle" className="mono" fontSize="12" fill="var(--color-mute)">{t} s</text>
          </g>
        ))}
        <text x={x(0)} y="196" fontSize="12" className="mono" fill="var(--color-ink-2)">customer pays</text>
        {ATTEMPTS.map((a, i) => (
          <g key={a.t} className={`rl-a${i}`} opacity="0">
            <line x1={x(a.t)} x2={x(a.t)} y1="120" y2={i % 2 ? 64 : 80} stroke="var(--color-ink-2)" strokeDasharray="3 3" />
            <text x={x(a.t)} y={i % 2 ? 54 : 70} textAnchor="middle" fontSize="13" fill="var(--color-ink)">{a.label}</text>
            <g className={`rl-x${i}`}>
              <circle cx={x(a.t)} cy="120" r="9" fill="white" stroke="var(--color-thread)" strokeWidth="2" />
              <path d={`M${x(a.t) - 4} 116l8 8M${x(a.t) + 4} 116l-8 8`} stroke="var(--color-thread)" strokeWidth="2" strokeLinecap="round" />
            </g>
          </g>
        ))}
        <text x={x(4)} y="30" textAnchor="middle" fontSize="12" className="mono" fill="var(--color-mute)">webhook deliveries, all lost</text>
        <g className="rl-fix" opacity="0">
          <line x1={x(RECONCILE_AT)} x2={x(RECONCILE_AT)} y1="120" y2="58" stroke="var(--color-cobalt)" strokeWidth="2" />
          <rect x={x(RECONCILE_AT) - 92} y="22" width="184" height="36" rx="10" fill="var(--color-cobalt)" />
          <text x={x(RECONCILE_AT)} y="45" textAnchor="middle" fontSize="13" fill="white">GET /payment_intent/{"{id}"}</text>
          <circle cx={x(RECONCILE_AT)} cy="120" r="11" fill="var(--color-gold)" />
          <path d={`M${x(RECONCILE_AT) - 5} 120l3.5 3.5 6.5-7`} stroke="var(--color-ink)" strokeWidth="2.2" fill="none" strokeLinecap="round" />
          <text x={x(RECONCILE_AT)} y="196" textAnchor="middle" fontSize="12" className="mono" fill="var(--color-cobalt)">reconciler: paid</text>
        </g>
        <path className="rl-gold" d={`M${x(RECONCILE_AT) + 14} 120 H 960`} stroke="var(--color-gold)" strokeWidth="3" strokeDasharray="400" strokeDashoffset="400" />
        <g className="rl-needle" transform={`translate(${x(0)} 0)`}>
          <path d="M0 96 L3 120 L0 144 L-3 120 Z" fill="var(--color-ink)" />
          <ellipse cx="0" cy="102" rx="1.4" ry="3" fill="white" />
        </g>
      </svg>
      <p className="label mt-2">Retry spacing in the mock is 1, 2 and 4 seconds; Ziina documents three retries but not their timing.</p>
    </div>
  );
}
