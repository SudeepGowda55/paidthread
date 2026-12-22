"use client";

import { useEffect, useRef } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SendReveal } from "../send-reveal";
import { StitchButton } from "../magnetic";
import { Disclaimer } from "../disclaimer";
import { useGo } from "../transition";
import { SITE } from "@/lib/site";

gsap.registerPlugin(ScrollTrigger);

interface Proof {
  orders: number;
  matches: number;
  wrong: number;
  clicks: number;
  settle: number;
  lost: number;
  modelRight: number;
  rulesRight: number;
}

/** Numbers that count up once when the section comes into view, so they never rest at a half-counted value. */
function ScrubNumbers({ proof }: { proof: Proof }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const nodes = Array.from(el.querySelectorAll<HTMLElement>("[data-to]"));
    const state = { k: 0 };
    const render = () =>
      nodes.forEach((n) => {
        const to = Number(n.dataset.to);
        n.textContent = Math.round(to * state.k).toLocaleString("en-US");
      });
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      state.k = 1;
      render();
      return;
    }
    const tween = gsap.to(state, { k: 1, duration: 1.2, ease: "power1.out", onUpdate: render, scrollTrigger: { trigger: el, start: "top 85%", once: true } });
    render();
    return () => {
      tween.scrollTrigger?.kill();
      tween.kill();
    };
  }, []);
  const items = [
    { to: proof.matches, suffix: ` / ${proof.orders}`, label: "orders in the chaos run match the payment record", color: "var(--color-jade)" },
    { to: proof.wrong, suffix: "", label: "orders marked paid that were not", color: "var(--color-thread)" },
    { to: proof.orders, suffix: ` from ${proof.clicks}`, label: "payment intents from racing link clicks", color: "var(--color-ink)" },
    { to: proof.lost, suffix: "", label: `payments that lost every webhook, all settled by the reconciler (median ${proof.settle} s)`, color: "var(--color-cobalt)" },
  ];
  return (
    <div ref={root} className="grid gap-4 md:grid-cols-2">
      {items.map((it) => (
        <div key={it.label} className="bubble bubble-in p-6">
          <p className="mono text-[clamp(2.6rem,5vw,4rem)] font-medium leading-none" style={{ color: it.color }}>
            <span data-to={it.to}>0</span>
            <span className="text-[0.5em] text-[var(--color-ink-2)]">{it.suffix}</span>
          </p>
          <p className="mt-3 text-[var(--color-ink-2)]">{it.label}</p>
        </div>
      ))}
    </div>
  );
}

const PLUGS = [
  { product: "Payment Links", text: "Each draft becomes a payment intent with the order in its message, so the link the customer opens says what they are paying for." },
  { product: "ZiiBoard", text: "ZiiBoard already puts a link in any chat from an amount the merchant types. Paid Thread works out that amount from the conversation and keeps the order book behind it." },
  { product: "Payment API and webhooks", text: "Signed webhooks with an IP allowlist, forward-only status updates, a reconciler on GET /payment_intent/{id}, and refunds keyed by their own UUID." },
];

export function After({ proof }: { proof: Proof }) {
  const go = useGo();
  return (
    <div id="after-story" className="relative z-10 bg-[var(--color-pearl)]">
      <section className="mx-auto max-w-[1200px] px-5 pb-10 pt-28 md:px-8">
        <p className="label mb-3">Measured, not promised</p>
        <SendReveal as="h2" text="It holds when the network doesn't." className="display max-w-4xl text-5xl md:text-7xl" italic={["doesn't."]} />
        <p className="mt-4 max-w-2xl text-[var(--color-ink-2)]">
          A chaos script ran {proof.orders} orders through the real routes against the mock: three simultaneous clicks on every link, lost, duplicated and late webhooks, declined cards. The order parser got {proof.modelRight} of 30 planted chat orders exactly right (rule fallback: {proof.rulesRight}).
        </p>
        <div className="mt-10">
          <ScrubNumbers proof={proof} />
        </div>
        <p className="label mt-4">Mock API on one machine, not Ziina&apos;s production network. I wrote the test cases.</p>
      </section>

      <section className="mx-auto max-w-[1200px] px-5 py-24 md:px-8">
        <p className="label mb-3">Where it plugs in</p>
        <SendReveal as="h2" text="Built on what Ziina already ships." className="display max-w-4xl text-5xl md:text-7xl" italic={["already"]} />
        <div className="mt-10 grid gap-4 md:grid-cols-3">
          {PLUGS.map((p, i) => (
            <div key={p.product} className={`bubble p-6 ${i === 1 ? "bubble-out" : "bubble-in"}`}>
              <h3 className="display text-3xl italic">{p.product}</h3>
              <p className={`mt-3 text-[0.95rem] leading-relaxed ${i === 1 ? "text-white/80" : "text-[var(--color-ink-2)]"}`}>{p.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-[1200px] px-5 pb-24 md:px-8">
        <div className="bubble bubble-out flex flex-col items-start gap-6 p-8 md:flex-row md:items-center md:p-12">
          <div className="flex-1">
            <h2 className="display text-5xl text-white md:text-6xl">Take a payment yourself.</h2>
            <p className="mt-3 max-w-xl text-white/70">Your own sandbox opens in the console: type an order as the customer, send the link, pay with the test card, then cut the network and watch the reconciler.</p>
          </div>
          <StitchButton variant="gold" onClick={(e) => go("/console", { x: e.clientX, y: e.clientY })}>Open the console</StitchButton>
        </div>
      </section>

      <footer className="border-t border-[var(--color-line)]">
        <div className="mx-auto flex max-w-[1200px] flex-col gap-4 px-5 py-10 md:flex-row md:items-start md:justify-between md:px-8">
          <div className="max-w-xl">
            <p className="display text-2xl italic">Paid Thread</p>
            <p className="mt-2 text-sm text-[var(--color-ink-2)]">
              Built by Sudeep B D, a software engineer in Bengaluru (Software Engineer at Elocity Technologies; before that, full stack blockchain developer at D Frame Foundation).
            </p>
            <Disclaimer className="mt-3" />
          </div>
          <div className="flex gap-5 text-sm">
            <a href={SITE.repo} target="_blank" rel="noreferrer" className="underline decoration-[var(--color-thread)] underline-offset-4">Source on GitHub</a>
            <a href="https://docs.ziina.com" target="_blank" rel="noreferrer" className="underline decoration-[var(--color-line)] underline-offset-4">Ziina API docs</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
