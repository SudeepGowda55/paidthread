/** One OpenAI-compatible chat client for Groq, Mistral or OpenAI, chosen by LLM_PROVIDER. */
const PROVIDERS = {
  groq: { url: "https://api.groq.com/openai/v1", key: "GROQ_API_KEY", model: "openai/gpt-oss-20b", fallbacks: ["qwen/qwen3.8-27b", "openai/gpt-oss-120b"] },
  mistral: { url: "https://api.mistral.ai/v1", key: "MISTRAL_API_KEY", model: "mistral-small-latest", fallbacks: [] },
  openai: { url: "https://api.openai.com/v1", key: "OPENAI_API_KEY", model: "gpt-5.4-mini", fallbacks: [] },
} as const;
/** Kimi K3.1 on Amazon Bedrock (Sydney): slower, but not bound by Groq's daily free limit. */
const BEDROCK = { url: "https://bedrock-runtime.ap-southeast-2.amazonaws.com/openai/v1", key: "AWS_BEARER_TOKEN_BEDROCK", model: "global.moonshotai.kimi-k3.1" };

export type Provider = keyof typeof PROVIDERS;

export function llmInfo(): { provider: Provider; model: string } | null {
  const provider = (process.env.LLM_PROVIDER ?? "groq") as Provider;
  const p = PROVIDERS[provider];
  if (!p || !process.env[p.key]) return null;
  return { provider, model: process.env.LLM_MODEL ?? p.model };
}

export async function chatJson(system: string, user: string): Promise<{ data: unknown; model: string }> {
  const info = llmInfo();
  if (!info) throw new Error("No LLM key configured");
  const p = PROVIDERS[info.provider];
  // Free tiers cap tokens per minute per model; a second model has its own quota.
  const models: string[] = [info.model, ...(process.env.LLM_MODEL ? [] : p.fallbacks)];
  const kimiTarget = { provider: "bedrock", ...BEDROCK, key: process.env[BEDROCK.key] };
  // Kimi is listed twice: Bedrock limits bursts, so one retry after a short wait usually works.
  const targets = [...models.map((model) => ({ provider: info.provider as string, url: p.url as string, key: process.env[p.key], model })), kimiTarget, kimiTarget].filter((t) => t.key);
  let lastError = "";
  let down = "";
  for (const { provider, url, key, model } of targets) {
    if (provider === down) continue;
    const kimi = provider === "bedrock";
    if (kimi && lastError.startsWith("bedrock")) await new Promise((r) => setTimeout(r, 1500));
    const res = await fetch(`${url}/chat/completions`, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: kimi ? 2000 : 500, // Kimi reasons before it answers
        ...(model.startsWith("openai/gpt-oss") ? { reasoning_effort: "low" } : {}),
        ...(kimi ? {} : { response_format: { type: "json_object" } }),
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
      signal: AbortSignal.timeout(kimi ? 25_000 : 15_000),
    }).catch((e: Error) => new Response(e.message, { status: 503 }));
    if (res.ok) {
      const data = (await res.json()) as { choices: { message: { content: string } }[] };
      const text = data.choices[0].message.content.replace(/<think>[\s\S]*?<\/think>/g, "");
      return { data: JSON.parse(kimi ? text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1) : text), model: `${provider}:${model}` };
    }
    lastError = `${provider} ${res.status}: ${(await res.text()).slice(0, 200)}`;
    if (res.status !== 429) down = provider; // only a rate limit is per model
  }
  throw new Error(lastError);
}
