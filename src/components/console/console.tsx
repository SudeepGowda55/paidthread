"use client";

import { useState } from "react";
import { api, useWorkspace } from "@/lib/use-workspace";
import { SendReveal } from "../send-reveal";
import { Disclaimer } from "../disclaimer";
import { StitchButton } from "../magnetic";
import { ChatPanel } from "./chat";
import { OrdersTable } from "./orders";
import { CustomerPhone } from "./phone";
import { WebhookFeed } from "./webhook-feed";

export function Console() {
  const { state, refresh, flash, live } = useWorkspace();
  const [phoneUrl, setPhoneUrl] = useState<string | null>(null);

  return (
    <main className="mx-auto max-w-[1500px] px-4 pb-16 pt-24 md:px-8">
      <div className="mb-6 flex flex-wrap items-end gap-x-8 gap-y-3">
        <div>
          <p className="label mb-2">Saffron &amp; Sesame Bakehouse · synthetic merchant · Dubai</p>
          <SendReveal text="Chat in. Paid out." className="display text-5xl md:text-6xl" italic={["Paid"]} />
        </div>
        <div className="flex flex-1 flex-wrap items-center justify-end gap-3">
          <span className="chip" style={{ background: live ? "#e3f6ee" : "#eceef5", color: live ? "var(--color-jade)" : "var(--color-mute)" }}>
            {live ? "live: event stream open" : "connecting…"}
          </span>
          {state && <span className="chip chip-draft">Ziina API: {state.settings.mode === "mock" ? "mock (test mode)" : "live"}</span>}
          <StitchButton
            variant="light"
            className="!py-2 !text-sm"
            onClick={async () => {
              await api("/api/reset", {});
              setPhoneUrl(null);
              await refresh();
            }}
          >
            Reset sandbox
          </StitchButton>
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-[420px_minmax(0,1fr)_380px]">
        <ChatPanel messages={state?.messages ?? []} orders={state?.orders ?? []} onOpenLink={setPhoneUrl} onChange={refresh} />
        <OrdersTable
          orders={state?.orders ?? []}
          flash={flash}
          reconcileAfter={state?.settings.reconcileAfterSeconds ?? 20}
          onOpen={setPhoneUrl}
          onChange={refresh}
        />
        <div className="flex flex-col gap-5">
          {phoneUrl ? <CustomerPhone url={phoneUrl} onClose={() => setPhoneUrl(null)} /> : null}
          <WebhookFeed webhooks={state?.webhooks ?? []} lastSweep={state?.lastSweep ?? null} compact={Boolean(phoneUrl)} />
        </div>
      </div>
      <Disclaimer className="mt-10 max-w-3xl" />
    </main>
  );
}
