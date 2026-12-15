// AI providers for reading ink as LaTeX (and text, if chosen): the user's own
// key with Anthropic, Google Gemini, or anything that speaks the OpenAI chat
// API (OpenAI, OpenRouter, Groq, Mistral, a local Ollama or LM Studio). Pure:
// requests are built and replies read here; the host sends them.
import { RECOGNIZE_SYSTEM, recognizePrompt, type RecognizeKind } from "./recognize";

export type ProviderId = "anthropic" | "openai" | "gemini";
export type ProviderConfig = { provider: ProviderId; model: string; baseUrl: string };

export const PROVIDERS: Record<ProviderId, { label: string; model: string; baseUrl: string; keyHint: string; keyOptional: boolean }> = {
  anthropic: { label: "Anthropic (Claude)", model: "claude-opus-5-5", baseUrl: "", keyHint: "sk-ant-…", keyOptional: false },
  gemini: { label: "Google Gemini", model: "", baseUrl: "https://generativelanguage.googleapis.com/v1beta", keyHint: "AIza…", keyOptional: false },
  openai: { label: "OpenAI or compatible (OpenRouter, Groq, Ollama…)", model: "", baseUrl: "https://api.openai.com/v1", keyHint: "sk-…", keyOptional: true },
};

export const PROVIDER_IDS = Object.keys(PROVIDERS) as ProviderId[];

/** Read stored provider settings leniently: data.json may come from an older version or another device. */
export function validProvider(raw: unknown): ProviderConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<ProviderConfig>;
  const provider = PROVIDER_IDS.includes(r.provider as ProviderId) ? (r.provider as ProviderId) : "anthropic";
  const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  return { provider, model: text(r.model, 120), baseUrl: text(r.baseUrl, 300) };
}

/** The model to call: the user's choice, else the provider's default. */
export function modelOf(cfg: ProviderConfig): string {
  return cfg.model || PROVIDERS[cfg.provider].model;
}

function base(cfg: ProviderConfig) {
  const url = (cfg.baseUrl || PROVIDERS[cfg.provider].baseUrl).replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(url)) throw new Error("The provider address must start with https:// (or http:// for a local server).");
  return url;
}

export type HttpRequest = { url: string; headers: Record<string, string>; body: string };

/** The request for an OpenAI-compatible or Gemini model to read a PNG of ink. Anthropic goes through its SDK. */
export function providerRequest(cfg: ProviderConfig, key: string, pngBase64: string, kind: RecognizeKind): HttpRequest {
  const model = modelOf(cfg);
  if (!model) throw new Error(`Choose a model for ${PROVIDERS[cfg.provider].label} in Inkweave settings.`);
  if (!key && !PROVIDERS[cfg.provider].keyOptional) throw new Error(`Add your ${PROVIDERS[cfg.provider].label} API key in Inkweave settings.`);
  const prompt = recognizePrompt(kind);
  if (cfg.provider === "gemini") {
    return {
      url: `${base(cfg)}/models/${encodeURIComponent(model)}:generateContent`,
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: RECOGNIZE_SYSTEM }] },
        contents: [{ role: "user", parts: [{ inline_data: { mime_type: "image/png", data: pngBase64 } }, { text: prompt }] }],
      }),
    };
  }
  if (cfg.provider === "openai") {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (key) headers.authorization = `Bearer ${key}`;
    return {
      url: `${base(cfg)}/chat/completions`,
      headers,
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: RECOGNIZE_SYSTEM },
          {
            role: "user",
            content: [
              { type: "image_url", image_url: { url: `data:image/png;base64,${pngBase64}` } },
              { type: "text", text: prompt },
            ],
          },
        ],
      }),
    };
  }
  throw new Error("Anthropic requests go through its SDK.");
}

/** The model's text from a reply, or the provider's own error message. */
export function providerReply(provider: ProviderId, status: number, raw: unknown): string {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  const err = typeof r.error === "string" ? r.error : r.error?.message;
  if (status === 401 || status === 403) throw new Error(`The ${PROVIDERS[provider].label} key was rejected${err ? `: ${err}` : ""}. Check it in Inkweave settings.`);
  if (status === 429) throw new Error("Rate limited by the provider. Try again in a minute.");
  if (status >= 400 || err) throw new Error(`${PROVIDERS[provider].label}: ${err || `request failed (${status})`}`);
  let text = "";
  if (provider === "gemini") {
    const parts = r.candidates?.[0]?.content?.parts;
    text = Array.isArray(parts) ? parts.map((p: any) => (typeof p?.text === "string" ? p.text : "")).join("") : "";
  } else {
    const content = r.choices?.[0]?.message?.content;
    text = typeof content === "string" ? content : Array.isArray(content) ? content.map((p: any) => p?.text ?? "").join("") : "";
  }
  if (!text.trim()) throw new Error("No text came back. Try selecting the ink again.");
  return text;
}
