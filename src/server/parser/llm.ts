/** One OpenAI-compatible chat client for Groq, Mistral or OpenAI, chosen by LLM_PROVIDER. */
const PROVIDERS = {
  groq: { url: "https://api.groq.com/openai/v1", key: "GROQ_API_KEY", model: "openai/gpt-oss-20b", fallbacks: ["qwen/qwen3.8-27b", "openai/gpt-oss-120b"] },
  mistral: { url: "https://api.mistral.ai/v1", key: "MISTRAL_API_KEY", model: "mistral-small-latest", fallbacks: [] },
  openai: { url: "https://api.openai.com/v1", key: "OPENAI_API_KEY", model: "gpt-5.4-mini", fallbacks: [] },
} as const;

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
  let lastError = "";
  for (const model of models) {
    const res = await fetch(`${p.url}/chat/completions`, {
      method: "POST",
      headers: { authorization: `Bearer ${process.env[p.key]}`, "content-type": "application/json" },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: 500,
        ...(model.startsWith("openai/gpt-oss") ? { reasoning_effort: "low" } : {}),
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) {
      const data = (await res.json()) as { choices: { message: { content: string } }[] };
      return { data: JSON.parse(data.choices[0].message.content), model };
    }
    lastError = `${info.provider} ${res.status}: ${(await res.text()).slice(0, 200)}`;
    if (res.status !== 429) break;
  }
  throw new Error(lastError);
}
