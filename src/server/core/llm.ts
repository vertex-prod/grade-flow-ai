/**
 * Free-tier friendly AI client. Talks to any OpenAI-compatible chat endpoint:
 *   gemini      Google AI Studio free tier   https://aistudio.google.com/apikey
 *   groq        Groq free tier               https://console.groq.com/keys
 *   openrouter  OpenRouter free models (openrouter/free picks one that is free and up now)  https://openrouter.ai/keys
 *   ollama      Runs on your own computer    https://ollama.com (no key)
 * The model returns JSON that matches a schema; code validates it afterwards.
 */
export const PROVIDERS: Record<string, { base: string; model: string; needsKey: boolean }> = {
  gemini: { base: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-3.5-flash-lite', needsKey: true },
  groq: { base: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile', needsKey: true },
  openrouter: { base: 'https://openrouter.ai/api/v1', model: 'openrouter/free', needsKey: true },
  ollama: { base: 'http://localhost:11434/v1', model: 'llama3.1', needsKey: false }
};

export class AiError extends Error {
  constructor(message: string, public kind: 'config' | 'ai' | 'file' = 'ai') {
    super(message);
  }
}

export interface Slot { name: string; base: string; model: string; key: string; needsKey: boolean }

const list = (v: string | undefined) => (v ?? '').split(',').map((x) => x.trim()).filter(Boolean);

/**
 * Every provider + key the server may use, in priority order.
 *   AI_PROVIDER / AI_API_KEY     the main provider (still works on its own, as before)
 *   AI_PROVIDERS                 optional order, e.g. "gemini,groq,openrouter"
 *   GEMINI_API_KEY, GROQ_API_KEY, OPENROUTER_API_KEY   one key per provider; several keys can be comma-separated
 *   GROQ_MODEL, OPENROUTER_MODEL, GEMINI_MODEL          optional model for that provider (AI_MODEL only changes the main one)
 * A provider with no key is skipped. If one fails (quota, busy, bad key) the next one answers.
 */
export function slots(): Slot[] {
  const primary = (process.env.AI_PROVIDER || 'gemini').trim().toLowerCase();
  const listed = list(process.env.AI_PROVIDERS).map((x) => x.toLowerCase());
  for (const n of [primary, ...listed]) {
    if (!PROVIDERS[n]) throw new AiError(`AI provider "${n}" is unknown. Use: ${Object.keys(PROVIDERS).join(', ')}.`, 'config');
  }
  const order = [...new Set(listed.length ? listed : [primary, ...Object.keys(PROVIDERS)])];
  const out: Slot[] = [];
  for (const name of order) {
    const preset = PROVIDERS[name];
    const main = name === primary;
    const base = (main && process.env.AI_BASE_URL ? process.env.AI_BASE_URL : preset.base).replace(/\/$/, '');
    const model = (main && process.env.AI_MODEL) || process.env[`${name.toUpperCase()}_MODEL`]?.trim() || preset.model; // GROQ_MODEL etc. choose a model for a backup provider
    if (!preset.needsKey) {
      if (main || listed.includes(name)) out.push({ name, base, model, key: '', needsKey: false }); // e.g. Ollama: only when asked for
      continue;
    }
    const keys = new Set([...list(process.env[`${name.toUpperCase()}_API_KEY`]), ...(main ? list(process.env.AI_API_KEY) : [])]);
    for (const key of keys) out.push({ name, base, model, key, needsKey: true });
  }
  return out;
}

export function isConfigured(): boolean {
  try {
    return slots().length > 0;
  } catch {
    return false;
  }
}

export function parseJson(text: string): Record<string, unknown> {
  let t = text.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(t);
  if (fenced) t = fenced[1].trim();
  if (!t.startsWith('{')) {
    const start = t.indexOf('{'), end = t.lastIndexOf('}');
    if (start >= 0 && end > start) t = t.slice(start, end + 1);
  }
  let data: unknown;
  try { data = JSON.parse(t); } catch { throw new AiError('The AI answer was not valid JSON.'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new AiError('The AI answer was not a JSON object.');
  return data as Record<string, unknown>;
}

/** omitEmpty: the answer may leave out fields the sheet does not show. Far fewer output tokens, which is what makes big forms slow. */
export interface Tool { name: string; description?: string; input_schema: Record<string, unknown>; omitEmpty?: boolean }
export type Caller = (prompt: string, tool: Tool, maxTokens?: number) => Promise<Record<string, unknown>>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let turn = 0; // AI_ROTATE=1: each request starts on the next key, so teachers share the quota evenly

async function callSlot({ name, base, model, key }: Slot, prompt: string, tool: Tool, maxTokens: number, pauses: number[]): Promise<Record<string, unknown>> {
  const system = 'You are a careful data-extraction engine. Reply with ONE compact JSON object only (no prose, no markdown, no indentation) ' +
    'that follows this JSON Schema. ' +
    (tool.omitEmpty ? 'Leave out any field, object or array the sheet does not show; do not write empty values.' : 'Use empty strings or empty arrays when a value is not present.') +
    '\n' + JSON.stringify(tool.input_schema);
  const body: Record<string, unknown> = {
    model, max_tokens: Math.max(maxTokens, 8192), temperature: 0,
    response_format: { type: 'json_object' },
    messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }]
  };
  // Gemini 2.x accepts "none"; Gemini 3.x rejects it (HTTP 400), so use the lowest level it allows.
  if (name === 'gemini') body.reasoning_effort = /gemini-(?:[3-9]|\d{2,})/.test(model) ? 'minimal' : 'none';
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) };

  let res: Response | null = null;
  for (const [attempt, pause] of pauses.entries()) {
    if (pause) await sleep(pause);
    try {
      res = await fetch(`${base}/chat/completions`, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(120_000) });
    } catch (error) {
      if (attempt === pauses.length - 1) throw new AiError(`Could not reach the AI service (${name}): ${(error as Error).name}.`);
      continue;
    }
    if (![500, 502, 503, 504].includes(res.status)) break; // free tiers drop busy requests; try again shortly
  }
  if (!res) throw new AiError(`Could not reach the AI service (${name}).`);
  if (res.status === 429) throw new AiError(`The free AI quota was reached (${name}). Wait a minute and try again.`);
  if (res.status === 401 || res.status === 403) throw new AiError(`The AI provider rejected the key (${name}, HTTP ${res.status}). Check the API key.`, 'config');
  if (res.status >= 400) throw new AiError(`The AI service failed (${name}, HTTP ${res.status}): ${(await res.text()).slice(0, 200)}`);
  let choice: { message?: { content?: string }; finish_reason?: string };
  try { choice = (await res.json()).choices[0]; } catch { throw new AiError('The AI service returned an unexpected answer.'); }
  if (choice.finish_reason === 'length') throw new AiError('The AI answer was cut off (too long for this model). Try a smaller file or a model with a larger output limit.');
  return parseJson(choice.message?.content ?? '');
}

export const callAi: Caller = async (prompt, tool, maxTokens = 4096) => {
  const all = slots();
  if (!all.length) throw new AiError('No AI key is set on the server. Set AI_API_KEY (or GEMINI_API_KEY / GROQ_API_KEY / OPENROUTER_API_KEY). See docs/ENV.md.', 'config');
  const start = process.env.AI_ROTATE === '1' ? turn++ % all.length : 0;
  const order = [...all.slice(start), ...all.slice(0, start)];
  const pauses = order.length > 1 ? [0, 3000, 8000] : [0, 3000, 8000, 15000, 25000]; // busy servers usually recover in seconds; with a spare provider, switch sooner
  const errors: AiError[] = [];
  for (const slot of order) {
    try {
      return await callSlot(slot, prompt, tool, maxTokens, pauses);
    } catch (error) {
      if (!(error instanceof AiError)) throw error;
      errors.push(error);
    }
  }
  throw errors.find((e) => e.kind !== 'config') ?? errors[0];
};

export interface SlotCheck { provider: string; model: string; key: string; ok: boolean; ms: number; message: string }

/** Sends one tiny question to every provider + key the server has, so the teacher can see which ones answer. The key itself is never shown (only "key 1", "key 2"). */
export async function checkSlots(): Promise<SlotCheck[]> {
  const all = slots();
  const seen = new Map<string, number>();
  return Promise.all(all.map(async ({ name, base, model, key, needsKey }) => {
    const n = (seen.set(name, (seen.get(name) ?? 0) + 1), seen.get(name)!);
    const label = needsKey ? `key ${n}` : 'no key';
    const started = Date.now();
    const done = (ok: boolean, message: string): SlotCheck => ({ provider: name, model, key: label, ok, ms: Date.now() - started, message });
    try {
      const body: Record<string, unknown> = { model, max_tokens: 16, temperature: 0, messages: [{ role: 'user', content: 'Reply with the single word OK.' }] };
      if (name === 'gemini') body.reasoning_effort = /gemini-(?:[3-9]|\d{2,})/.test(model) ? 'minimal' : 'none';
      const res = await fetch(`${base}/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify(body), signal: AbortSignal.timeout(25_000) });
      if (res.ok) return done(true, 'Working');
      if (res.status === 429) return done(false, 'Reached its free quota for now (HTTP 429). It works again after a wait.');
      if (res.status === 401 || res.status === 403) return done(false, `The key was rejected (HTTP ${res.status}). Check or replace the key.`);
      if (res.status === 404) return done(false, 'The model was not found (HTTP 404). Check the model name.');
      return done(false, `HTTP ${res.status}: ${(await res.text()).slice(0, 120)}`);
    } catch (error) {
      return done(false, `Could not reach it (${(error as Error).name}).`);
    }
  }));
}
