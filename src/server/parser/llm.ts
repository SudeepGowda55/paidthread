/** One OpenAI-compatible chat client for Groq, Mistral or OpenAI, chosen by LLM_PROVIDER. */
const PROVIDERS = {
  groq: { url: "https://api.groq.com/openai/v1", key: "GROQ_API_KEY", model: "openai/gpt-oss-20b" },
  mistral: { url: "https://api.mistral.ai/v1", key: "MISTRAL_API_KEY", model: "mistral-small-latest" },
  openai: { url: "https://api.openai.com/v1", key: "OPENAI_API_KEY", model: "gpt-5.4-mini" },
} as const;

export type Provider = keyof typeof PROVIDERS;

export function llmInfo(): { provider: Provider; model: string } | null {
  const provider = (process.env.LLM_PROVIDER ?? "groq") as Provider;
  const p = PROVIDERS[provider];
  if (!p || !process.env[p.key]) return null;
  return { provider, model: process.env.LLM_MODEL ?? p.model };
}

export async function chatJson(system: string, user: string): Promise<unknown> {
  const info = llmInfo();
  if (!info) throw new Error("No LLM key configured");
  const p = PROVIDERS[info.provider];
  const res = await fetch(`${p.url}/chat/completions`, {
    method: "POST",
    headers: { authorization: `Bearer ${process.env[p.key]}`, "content-type": "application/json" },
    body: JSON.stringify({
      model: info.model,
      temperature: 0,
      max_tokens: 900,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`${info.provider} ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as { choices: { message: { content: string } }[] };
  return JSON.parse(data.choices[0].message.content);
}
