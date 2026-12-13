"use client";

import { useEffect, useRef, useState } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { sim } from "./sim";

gsap.registerPlugin(ScrollTrigger);

const CHAPTERS = [
  {
    title: "Read the chat",
    body: "\u201c2 boxes of date cookies and a karak for Ahmed, deliver to Marina.\u201d A model reads the customer's messages, including later corrections, and returns menu ids and quantities. Nothing else.",
    tag: "parser → zod → menu ids",
    color: "var(--color-ink)",
  },
  {
    title: "Price it from the menu",
    body: "The server prices every line from the products table in fils, adds delivery under AED 200, and puts a draft in front of the merchant. The model never sees or states a price.",
    tag: "AED 129.00 = 12,900 fils",
    color: "var(--color-thread)",
  },
  {
    title: "Signed, or it didn't happen",
    body: "One click creates one Ziina payment intent, however many times it is pressed. The order turns paid only on a webhook from Ziina's four addresses whose HMAC matches the raw body.",
    tag: "X-Hmac-Signature · 3.29.184.186 …",
    color: "var(--color-jade)",
  },
  {
    title: "Pick up the dropped stitch",
    body: "Ziina retries a failed webhook three times, then stops. When an order hears nothing, the reconciler asks GET /payment_intent/{id} itself and closes the gap, so a paying customer is never left marked unpaid.",
    tag: "reconciler · FOR UPDATE SKIP LOCKED",
    color: "var(--color-cobalt)",
  },
];

/** Pinned story: scrolling drives the hero simulation's camera through the four steps, one chapter card at a time. */
export function Story() {
  const root = useRef<HTMLElement>(null);
  const [chapter, setChapter] = useState(0);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const st = ScrollTrigger.create({
      trigger: el,
      start: "top top",
      end: "bottom bottom",
      scrub: 0.8,
      onUpdate: (s) => {
        sim.progress = s.progress;
        const c = Math.min(CHAPTERS.length - 1, Math.floor(s.progress * CHAPTERS.length * 0.999));
        if (c !== sim.chapter) {
          sim.chapter = c;
          if (c === 3) sim.forceDrop = true;
          setChapter(c);
        }
      },
      onLeaveBack: () => (sim.progress = 0),
    });
    return () => st.kill();
  }, []);

  return (
    <section ref={root} className="relative z-10" style={{ height: `${CHAPTERS.length * 100 + 60}vh` }} aria-label="How one order travels">
      <div className="sticky top-0 flex h-[100svh] items-end px-5 pb-10 md:items-center md:px-8 md:pb-0">
        <div className="relative w-full max-w-[460px]">
          {CHAPTERS.map((c, i) => (
            <article
              key={c.title}
              className="bubble bubble-in absolute bottom-0 left-0 w-full p-6 md:bottom-auto md:top-1/2 md:-translate-y-1/2"
              style={{
                opacity: i === chapter ? 1 : 0,
                transform: `translateY(${i === chapter ? 0 : i < chapter ? -30 : 30}px)`,
                transition: "opacity .45s, transform .6s cubic-bezier(.2,1,.3,1)",
                pointerEvents: i === chapter ? "auto" : "none",
              }}
              aria-hidden={i !== chapter}
            >
              <div className="mb-3 flex items-center gap-2">
                {CHAPTERS.map((_, j) => (
                  <span key={j} className="h-1 rounded-full transition-all" style={{ width: j === chapter ? 28 : 10, background: j <= chapter ? c.color : "var(--color-line)" }} />
                ))}
              </div>
              <h2 className="display text-[2.6rem] leading-none md:text-5xl">{c.title}</h2>
              <p className="mt-3 text-[0.97rem] leading-relaxed text-[var(--color-ink-2)]">{c.body}</p>
              <p className="mono mt-4 inline-block rounded-[8px] px-2 py-1 text-xs text-white" style={{ background: c.color }}>{c.tag}</p>
            </article>
          ))}
          <div className="invisible p-6" aria-hidden>
            <h2 className="display text-5xl">x</h2>
            <p className="mt-3 text-[0.97rem] leading-relaxed">{CHAPTERS[3].body}</p>
            <p className="mt-4 text-xs">x</p>
          </div>
        </div>
      </div>
    </section>
  );
}
