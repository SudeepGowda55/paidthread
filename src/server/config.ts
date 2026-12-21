import { ZIINA_WEBHOOK_IPS } from "./ziina/types";

export interface Config {
  publicUrl: string;
  mode: "mock" | "live";
  ziinaBaseUrl: string;
  ziinaToken: string;
  webhookSecret: string;
  testMode: boolean;
  allowedIps: string[];
  reconcileAfterSeconds: number;
}

/** Everything that changes between the mock and the real Ziina API comes from the environment. */
export function config(): Config {
  // Production always answers on the custom domain; elsewhere PUBLIC_URL (or localhost) is used.
  const publicUrl = (process.env.VERCEL_ENV === "production" ? "https://paidthread.sudeepgowda.tech" : process.env.PUBLIC_URL ?? "http://localhost:4620").replace(/\/$/, "");
  const ziinaBaseUrl = (process.env.ZIINA_BASE_URL ?? `${publicUrl}/api/mock-ziina`).replace(/\/$/, "");
  return {
    publicUrl,
    mode: ziinaBaseUrl.startsWith(publicUrl) ? "mock" : "live",
    ziinaBaseUrl,
    ziinaToken: process.env.ZIINA_TOKEN ?? "mock-token",
    webhookSecret: process.env.ZIINA_WEBHOOK_SECRET ?? "local-dev-webhook-secret",
    testMode: process.env.ZIINA_TEST_MODE !== "false",
    allowedIps: (process.env.ZIINA_WEBHOOK_IPS ?? ZIINA_WEBHOOK_IPS.join(",")).split(",").map((s) => s.trim()).filter(Boolean),
    reconcileAfterSeconds: Number(process.env.RECONCILE_AFTER_SECONDS ?? 20),
  };
}
