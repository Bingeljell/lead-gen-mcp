// Thin LLM wrapper — tries Anthropic first, falls back to OpenAI.
// Returns null if neither key is present (tools degrade gracefully to regex).

interface Message { role: "user" | "assistant" | "system"; content: string; }

export interface LlmResult {
  content: string;
  structuredData?: Record<string, unknown>;
}

// ── Anthropic ─────────────────────────────────────────────────────────────────

interface AnthropicTextContent { type: "text"; text: string; }
interface AnthropicResponse { content: AnthropicTextContent[] }

async function callAnthropic(messages: Message[], systemPrompt?: string): Promise<string> {
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

  const filtered = messages.filter((m) => m.role !== "system");
  const sys = systemPrompt ?? messages.find((m) => m.role === "system")?.content ?? "";

  const res = await (client.messages.create as Function)({
    model: "claude-haiku-4-5-20251001",
    max_tokens: 1024,
    system: sys,
    messages: filtered.map((m) => ({ role: m.role, content: m.content })),
  }) as AnthropicResponse;

  return res.content.find((b) => b.type === "text")?.text ?? "";
}

// ── OpenAI ────────────────────────────────────────────────────────────────────

interface OpenAiChoice { message: { content: string | null } }
interface OpenAiResponse { choices: OpenAiChoice[] }

async function callOpenAi(messages: Message[], systemPrompt?: string): Promise<string> {
  const OpenAI = (await import("openai" as any)).default ?? (await import("openai" as any));
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

  const allMessages = systemPrompt
    ? [{ role: "system", content: systemPrompt }, ...messages.filter((m) => m.role !== "system")]
    : messages;

  const res = await client.chat.completions.create({
    model: "gpt-4o-mini",
    max_tokens: 1024,
    messages: allMessages,
  }) as OpenAiResponse;

  return res.choices[0]?.message?.content ?? "";
}

// ── Public facade ─────────────────────────────────────────────────────────────

export async function generateText(messages: Message[], systemPrompt?: string): Promise<string | null> {
  if (process.env.ANTHROPIC_API_KEY) return callAnthropic(messages, systemPrompt);
  if (process.env.OPENAI_API_KEY) return callOpenAi(messages, systemPrompt);
  return null;
}

export async function extractJson<T>(
  messages: Message[],
  systemPrompt: string
): Promise<T | null> {
  const raw = await generateText(messages, systemPrompt);
  if (!raw) return null;
  try {
    const match = raw.match(/\{[\s\S]*\}/);
    return match ? (JSON.parse(match[0]) as T) : null;
  } catch {
    return null;
  }
}
