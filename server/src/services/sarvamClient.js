import { config, isSarvamConfigured } from "../config/env.js";

/*
|--------------------------------------------------------------------------
| Sarvam HTTP client
|--------------------------------------------------------------------------
| A thin fetch wrapper shared by the STT / LLM / TTS / report services.
|
| Notes:
| - Sarvam authenticates with the `api-subscription-key` header (NOT a
|   Bearer token), which is why we call fetch directly instead of reusing
|   an OpenAI-style SDK.
| - Uses Node's built-in global fetch / FormData / Blob (Node 18+).
| - Every non-2xx response is turned into an Error carrying the status and
|   response body so the WebSocket layer can log something actionable.
*/

const DEFAULT_TIMEOUT_MS = 30000;

export async function sarvamFetch(
  path,
  { method = "POST", headers = {}, body, timeoutMs = DEFAULT_TIMEOUT_MS } = {}
) {
  if (!isSarvamConfigured()) {
    throw new Error(
      "SARVAM_API_KEY is not configured. Add it to server/.env (see server/.env.example)."
    );
  }

  const url = `${config.sarvam.baseUrl}${path}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response;

  try {
    response = await fetch(url, {
      method,
      headers: {
        "api-subscription-key": config.sarvam.apiKey,
        ...headers,
      },
      body,
      signal: controller.signal,
    });
  } catch (error) {
    if (error?.name === "AbortError") {
      throw new Error(`Sarvam ${path} timed out after ${timeoutMs}ms.`);
    }

    throw new Error(`Sarvam ${path} request failed: ${error.message}`);
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    let detail = "";

    try {
      detail = await response.text();
    } catch {
      // ignore — best-effort detail only
    }

    throw new Error(
      `Sarvam ${path} returned ${response.status} ${response.statusText}. ${detail.slice(
        0,
        500
      )}`
    );
  }

  return response;
}

/*
| JSON-in / JSON-out helper for the chat + TTS endpoints.
*/
export async function sarvamJson(path, payload, options = {}) {
  const response = await sarvamFetch(path, {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    ...options,
  });

  return response.json();
}
