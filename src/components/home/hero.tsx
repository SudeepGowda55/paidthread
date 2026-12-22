"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { Ticks, useGo } from "../transition";
import { StitchButton } from "../magnetic";
import { sim } from "./sim";

gsap.registerPlugin(ScrollTrigger);

const scenePromise = typeof window !== "undefined" ? import("./scene") : null;
const HeroScene = dynamic(() => scenePromise ?? import("./scene"), { ssr: false });

/** Fixed full-bleed canvas behind the hero and the story; fades out when the story ends. */
export function SceneLayer() {
  const wrap = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    (window as unknown as { __ptSim?: typeof sim }).__ptSim = sim;
    const st = ScrollTrigger.create({
      trigger: "#after-story",
      start: "top bottom",
      end: "top 35%",
      scrub: true,
      onUpdate: (s) => {
        sim.visible = 1 - s.progress;
        el.style.opacity = String(1 - s.progress);
        el.style.visibility = s.progress >= 1 ? "hidden" : "visible";
      },
    });
    return () => st.kill();
  }, []);
  return (
    <div ref={wrap} className="fixed inset-0 z-0" style={{ transition: "opacity .2s" }}>
      <div className="h-full w-full" style={{ opacity: ready ? 1 : 0, transition: "opacity 1.2s ease" }}>
        <HeroScene onReady={() => setReady(true)} />
      </div>
    </div>
  );
}

const LINES = [
  { kind: "in", text: "Order in the chat." },
  { kind: "out", text: "Ziina link in one tap." },
  { kind: "paid", text: "Paid, and proven." },
] as const;

/** The headline is a conversation: each line arrives as a bubble after a typing indicator, then gets its ticks. */
export function Hero() {
  const go = useGo();
  const [stage, setStage] = useState(-1);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return setStage(LINES.length * 2);
    const timers = Array.from({ length: LINES.length * 2 + 1 }, (_, i) => window.setTimeout(() => setStage(i), 500 + i * 520));
    return () => timers.forEach(window.clearTimeout);
  }, []);

  return (
    <section className="relative z-10 flex min-h-[100svh] flex-col px-5 pt-24 md:px-8">
      <div className="mx-auto flex w-full max-w-[880px] flex-col gap-3 pt-[4vh] md:gap-4">
        {LINES.map((l, i) => {
          const typing = stage === i * 2;
          const sent = stage > i * 2;
          const align = l.kind === "out" ? "self-end" : "self-start";
          if (stage < i * 2) return <div key={l.text} className="h-[clamp(3.6rem,8vw,6.4rem)]" aria-hidden />;
          return (
            <div key={l.text} className={`${align} max-w-full`}>
              {typing ? (
                <div className={`bubble ${l.kind === "out" ? "bubble-out" : "bubble-in"} flex gap-1.5 px-5 py-4`} aria-hidden>
                  {[0, 1, 2].map((d) => (
                    <span key={d} className="typing-dot block h-2.5 w-2.5 rounded-full" style={{ background: l.kind === "out" ? "white" : "var(--color-ink-2)" }} />
                  ))}
                </div>
              ) : (
                <h1
                  className={`display flex items-end gap-3 px-6 py-3 text-[clamp(2.5rem,6.6vw,5.6rem)] md:px-8 ${
                    l.kind === "paid" ? "rounded-[22px] bg-[var(--color-gold)] text-[var(--color-ink)] shadow-[0_20px_50px_-24px_rgba(233,162,0,.9)]" : `bubble ${l.kind === "out" ? "bubble-out" : "bubble-in"}`
                  }`}
                  style={{ animation: sent ? "pt-send .55s cubic-bezier(.2,1.3,.4,1)" : undefined, transformOrigin: l.kind === "out" ? "right bottom" : "left bottom" }}
                >
                  <span className={l.kind === "paid" ? "italic" : ""}>{l.text}</span>
                  <span className="mb-[0.35em] text-[0.24em]" style={{ color: l.kind === "out" ? "white" : "var(--color-ink)" }}>
                    <Ticks delivered={stage > i * 2 + 1 || i < LINES.length - 1} read={l.kind !== "paid" && stage > i * 2 + 1} />
                  </span>
                </h1>
              )}
            </div>
          );
        })}
        <div data-og-hide className="mt-4 flex flex-col gap-5 md:mt-6 md:flex-row md:items-end md:justify-between" style={{ opacity: stage >= LINES.length * 2 - 1 ? 1 : 0, transition: "opacity .8s" }}>
          <p className="max-w-[440px] rounded-[16px] bg-white/75 p-4 text-[0.98rem] leading-relaxed text-[var(--color-ink-2)]">
            Paid Thread reads a customer&apos;s chat order, prices it from the menu, sends a Ziina payment link, and marks it paid only on a signed webhook, with a reconciler for the webhooks that never arrive.
          </p>
          <div className="flex flex-wrap gap-3">
            <StitchButton onClick={(e) => go("/console", { x: e.clientX, y: e.clientY })}>Open the console</StitchButton>
            <StitchButton variant="light" onClick={(e) => go("/how", { x: e.clientX, y: e.clientY })}>How it works</StitchButton>
          </div>
        </div>
      </div>
      <Hud />
      <style>{`@keyframes pt-send { from { transform: translateY(26px) scale(.86); opacity: 0 } to { transform: none; opacity: 1 } }`}</style>
    </section>
  );
}

function Hud() {
  const [n, setN] = useState({ threaded: 0, webhook: 0, reconciler: 0 });
  useEffect(() => {
    const id = window.setInterval(() => setN({ threaded: sim.threaded, webhook: sim.paidWebhook, reconciler: sim.paidReconciler }), 400);
    return () => window.clearInterval(id);
  }, []);
  return (
    <div data-og-hide className="pointer-events-none absolute bottom-6 left-5 right-5 flex items-end justify-between md:left-8 md:right-8">
      <div className="rounded-[14px] bg-white/80 px-4 py-3">
        <p className="label mb-1.5">simulation · not live data</p>
        <div className="mono flex gap-4 text-[0.8rem]">
          <span><b>{n.threaded}</b> orders threaded</span>
          <span style={{ color: "var(--color-jade)" }}><b>{n.webhook}</b> paid by webhook</span>
          <span style={{ color: "var(--color-cobalt)" }}><b>{n.reconciler}</b> restitched</span>
        </div>
      </div>
      <p className="label hidden md:block">scroll: follow one thread</p>
    </div>
  );
}
