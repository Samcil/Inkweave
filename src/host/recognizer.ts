// Handwriting and maths recognition. Text can be read without a key by a
// stroke recogniser (Google's handwriting input service); LaTeX, and text if
// the user prefers, go to an AI model with the user's own key: Anthropic
// through its SDK, Gemini or any OpenAI-compatible API by plain HTTP.
// Requests go through Obsidian's requestUrl: not subject to browser CORS on
// desktop or mobile, and keys never meet page scripts.
import Anthropic from "@anthropic-ai/sdk";
import { requestUrl, type App } from "obsidian";
import { HANDWRITING_URL, handwritingLanguage, handwritingReply, handwritingRequest } from "../core/handwriting";
import { PROVIDERS, modelOf, providerReply, providerRequest, type ProviderConfig, type ProviderId } from "../core/providers";
import { RECOGNIZE_SYSTEM, cleanResult, recognizePrompt, type RecognizeKind } from "../core/recognize";
import type { Point } from "../core/types";

export type RecognitionSettings = {
  /** Handwriting to text: Google's free stroke recogniser, or the AI provider below. */
  text: "google" | "ai";
  ai: ProviderConfig;
};

export const DEFAULT_RECOGNITION: RecognitionSettings = { text: "google", ai: { provider: "anthropic", model: "", baseUrl: "" } };

export type RecognizeInput = { png: string; lines: Point[][][] };
export type Recognized = { text: string; by: string };

/**
 * Keys are secrets: never in data.json (which syncs and is often in git).
 * Obsidian 1.11.4+ has SecretStorage; older versions keep them on this device.
 */
type WithSecrets = App & { secretStorage?: { getSecret(id: string): string | null; setSecret(id: string, v: string): void } };

const secretId = (p: ProviderId) => (p === "anthropic" ? "inkweave-anthropic-key" : `inkweave-key-${p}`);

export function readKey(app: App, provider: ProviderId = "anthropic"): string {
  const id = secretId(provider);
  const store = (app as WithSecrets).secretStorage;
  const local = window.localStorage.getItem(id) ?? "";
  if (!store) return local;
  const secret = store.getSecret(id) ?? "";
  if (secret || !local) return secret;
  // Saved before Obsidian had secret storage: move it there.
  store.setSecret(id, local);
  window.localStorage.removeItem(id);
  return local;
}

export function writeKey(app: App, key: string, provider: ProviderId = "anthropic") {
  const id = secretId(provider);
  const store = (app as WithSecrets).secretStorage;
  if (store) store.setSecret(id, key.trim());
  else if (key.trim()) window.localStorage.setItem(id, key.trim());
  else window.localStorage.removeItem(id);
}

/** fetch() on top of requestUrl, enough for the SDK's non-streaming calls. */
const obsidianFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const headers: Record<string, string> = {};
  new Headers(init?.headers).forEach((v, k) => (headers[k] = v));
  const r = await requestUrl({
    url,
    method: init?.method ?? "GET",
    headers,
    body: typeof init?.body === "string" ? init.body : undefined,
    throw: false,
  });
  return new Response(r.arrayBuffer, { status: r.status, headers: r.headers });
}) as typeof fetch;

export async function recognize(app: App, settings: RecognitionSettings, input: RecognizeInput, kind: RecognizeKind): Promise<Recognized> {
  if (kind === "text" && settings.text === "google") return { text: await readStrokes(input.lines), by: "Google handwriting (free)" };
  const cfg = settings.ai;
  const key = readKey(app, cfg.provider);
  const by = `${PROVIDERS[cfg.provider].label.split(" (")[0]} · ${modelOf(cfg) || "model"}`;
  if (cfg.provider === "anthropic") return { text: await viaClaude(key, cfg, input.png, kind), by };
  let r;
  const req = providerRequest(cfg, key, input.png, kind);
  try {
    r = await requestUrl({ url: req.url, method: "POST", headers: req.headers, body: req.body, throw: false });
  } catch {
    throw new Error(`Could not reach ${PROVIDERS[cfg.provider].label}. Check your connection and the address in settings.`);
  }
  let json: unknown;
  try {
    json = r.json;
  } catch {
    json = undefined;
  }
  return { text: cleanResult(providerReply(cfg.provider, r.status, json), kind), by };
}

async function readStrokes(lines: Point[][][]): Promise<string> {
  if (!lines.length) throw new Error("Select some handwriting first.");
  let r;
  try {
    r = await requestUrl({
      url: HANDWRITING_URL,
      method: "POST",
      headers: { "content-type": "application/json" },
      body: handwritingRequest(lines, handwritingLanguage(navigator.language)),
      throw: false,
    });
  } catch {
    throw new Error("Could not reach the handwriting service. It needs an internet connection.");
  }
  if (r.status !== 200) throw new Error(`The handwriting service is not answering (${r.status}). Try again, or choose an AI provider in settings.`);
  return handwritingReply(r.json);
}

async function viaClaude(apiKey: string, cfg: ProviderConfig, pngBase64: string, kind: RecognizeKind): Promise<string> {
  if (!apiKey) throw new Error("Add your Anthropic API key in Inkweave settings, or choose another provider.");
  // The flag only silences the SDK's generic browser warning: requestUrl runs outside the page.
  const client = new Anthropic({ apiKey, fetch: obsidianFetch, dangerouslyAllowBrowser: true, maxRetries: 2 });
  try {
    const msg = await client.beta.messages.create({
      model: modelOf(cfg),
      max_tokens: 8000,
      // A transcription is a simple task: low effort keeps it fast and cheap.
      output_config: { effort: "low" },
      // If a safety classifier declines, the API retries on a fallback model.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: RECOGNIZE_SYSTEM,
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: "image/png", data: pngBase64 } },
            { type: "text", text: recognizePrompt(kind) },
          ],
        },
      ],
    });
    if (msg.stop_reason === "refusal") throw new Error("Claude declined to read this ink.");
    const text = msg.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    if (!text.trim()) throw new Error("No text came back. Try selecting the ink again.");
    return cleanResult(text, kind);
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new Error("The Anthropic API key was rejected. Check it in Inkweave settings.");
    if (e instanceof Anthropic.RateLimitError) throw new Error("Rate limited by the Anthropic API. Try again in a minute.");
    if (e instanceof Anthropic.APIConnectionError) throw new Error("Could not reach the Anthropic API. Check your connection.");
    throw e;
  }
}
