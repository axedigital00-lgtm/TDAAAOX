// Claude (Anthropic) : dernier relais de Stella et des textes, après Gemini puis Nemotron.
// Payant à l'usage : n'est appelé que si les deux premiers ont échoué, et seulement si ANTHROPIC_API_KEY existe.
import Anthropic from "@anthropic-ai/sdk";
import type { BetaContentBlockParam, BetaMessageParam, MessageCreateParamsNonStreaming } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { suivre } from "@/lib/services-suivi/compteur";

const MODELE = "claude-opus-5-5";
// Clé refusée ou crédit épuisé : on laisse Claude de côté 10 minutes au lieu de le réessayer à chaque message.
let enPause = 0;
export const claudeConfigure = () => !!process.env.ANTHROPIC_API_KEY?.trim() && Date.now() > enPause;
const surErreur = (e: unknown) => {
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError || e instanceof Anthropic.RateLimitError || (e instanceof Anthropic.BadRequestError && /credit|billing/i.test(e.message))) enPause = Date.now() + 600_000;
  throw e;
};

let client: Anthropic | null = null;
const api = () => (client ??= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 1, timeout: 90_000 }));

interface Brut { role?: string; content?: unknown; tool_calls?: { id: string; name?: string; function?: { name?: string; arguments?: string } }[]; tool_call_id?: string }

function blocs(content: unknown): BetaContentBlockParam[] {
  if (!Array.isArray(content)) return [{ type: "text", text: String(content ?? "") || " " }];
  const out: BetaContentBlockParam[] = [];
  for (const b of content as { type?: string; text?: string; image_url?: { url?: string } | string }[]) {
    if (b?.type === "text" && b.text) out.push({ type: "text", text: b.text });
    if (b?.type !== "image_url") continue;
    const url = typeof b.image_url === "string" ? b.image_url : b.image_url?.url;
    const d = url?.match(/^data:(image\/(?:jpeg|png|gif|webp));base64,(.+)$/);
    if (d) out.push({ type: "image", source: { type: "base64", media_type: d[1] as "image/jpeg", data: d[2] } });
    else if (url?.startsWith("https://")) out.push({ type: "image", source: { type: "url", url } });
  }
  return out.length ? out : [{ type: "text", text: " " }];
}

/** Messages internes (format OpenAI : system, user, assistant + tool_calls, tool) → format Claude. */
export function versClaude(messages: Brut[]): { system: string; messages: BetaMessageParam[] } {
  let system = "";
  const out: BetaMessageParam[] = [];
  for (const m of messages) {
    if (!m) continue;
    if (m.role === "system") system += (system ? "\n\n" : "") + String(m.content ?? "");
    else if (m.role === "tool") out.push({ role: "user", content: [{ type: "tool_result", tool_use_id: m.tool_call_id ?? "", content: String(m.content ?? "") }] });
    else if (m.role === "assistant" && m.tool_calls?.length) {
      const texte = typeof m.content === "string" && m.content.trim() ? [{ type: "text" as const, text: m.content }] : [];
      out.push({ role: "assistant", content: [...texte, ...m.tool_calls.map((tc) => {
        let input: Record<string, unknown> = {};
        try { input = JSON.parse(tc.function?.arguments ?? "{}"); } catch {}
        return { type: "tool_use" as const, id: tc.id, name: tc.function?.name ?? tc.name ?? "", input };
      })] });
    } else out.push({ role: m.role === "assistant" ? "assistant" : "user", content: m.role === "assistant" ? String(m.content ?? "") || " " : blocs(m.content) });
  }
  if (out[0]?.role !== "user") out.unshift({ role: "user", content: "Bonjour" });
  return { system, messages: out };
}

// Effort bas : réponses de discussion, coût contenu. La réflexion compte dans max_tokens, d'où la marge.
// fallbacks "default" : si Claude décline par sécurité, l'API relance d'elle-même sur un modèle de repli.
const params = (messages: Brut[], maxTokens: number): MessageCreateParamsNonStreaming => ({
  model: MODELE, max_tokens: Math.min(16_000, Math.max(4_000, maxTokens * 2)), ...versClaude(messages),
  output_config: { effort: "low" }, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
});

const texteDe = (r: Anthropic.Beta.BetaMessage) => r.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("").trim();

export async function completionClaude(messages: Brut[], maxTokens = 800): Promise<{ text: string; provider: string }> {
  const r = await suivre("claude", () => api().beta.messages.create(params(messages, maxTokens))).catch(surErreur);
  if (r.stop_reason === "refusal") throw new Error("Claude a décliné la demande");
  return { text: texteDe(r), provider: r.model };
}

export async function completionWithToolsClaude(messages: Brut[], tools: { name: string; description: string; parameters: Record<string, unknown> }[], maxTokens = 2000) {
  const r = await suivre("claude", () => api().beta.messages.create({
    ...params(messages, maxTokens),
    ...(tools.length && { tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: { type: "object" as const, ...t.parameters } })) }),
  })).catch(surErreur);
  if (r.stop_reason === "refusal") throw new Error("Claude a décliné la demande");
  const appels = r.content.flatMap((b) => (b.type === "tool_use" ? [{ id: b.id, name: b.name, arguments: (b.input ?? {}) as Record<string, unknown> }] : []));
  return appels.length
    ? { toolCalls: appels, stopReason: "tool_use" as const, provider: r.model }
    : { text: texteDe(r), stopReason: "end_turn" as const, provider: r.model };
}

export async function* fluxClaude(systemPrompt: string, messages: { role: "user" | "assistant"; content: string }[], maxTokens = 4000): AsyncGenerator<string> {
  const flux = api().beta.messages.stream({ ...params([{ role: "system", content: systemPrompt }, ...messages], maxTokens), max_tokens: Math.max(8_000, maxTokens * 2) });
  try { for await (const e of flux) if (e.type === "content_block_delta" && e.delta.type === "text_delta") yield e.delta.text; } catch (e) { surErreur(e); }
}
