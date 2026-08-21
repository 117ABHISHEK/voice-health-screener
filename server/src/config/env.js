import dotenv from "dotenv";

dotenv.config();

/*
|--------------------------------------------------------------------------
| Configuration
|--------------------------------------------------------------------------
| Every Sarvam endpoint / model / voice string lives here so that if Sarvam
| changes a model name or path, it is a single-line edit (or an env override)
| rather than a hunt through the service files.
*/

export const config = {
  port: Number(process.env.PORT) || 5000,

  clientUrl: process.env.CLIENT_URL || "http://localhost:5173",

  sarvam: {
    // Auth + base
    apiKey: process.env.SARVAM_API_KEY || "",
    baseUrl: process.env.SARVAM_BASE_URL || "https://api.sarvam.ai",

    // Endpoints
    sttPath: "/speech-to-text",
    ttsPath: "/text-to-speech",
    chatPath: "/v1/chat/completions",

    // Models
    sttModel: process.env.SARVAM_STT_MODEL || "saarika:v2",
    chatModel: process.env.SARVAM_CHAT_MODEL || "sarvam-m",
    ttsModel: process.env.SARVAM_TTS_MODEL || "bulbul:v2",

    // Language + voice (English-only intake => en-IN)
    languageCode: process.env.SARVAM_LANGUAGE_CODE || "en-IN",
    ttsSpeaker: process.env.SARVAM_TTS_SPEAKER || "anushka",
    ttsSampleRate: Number(process.env.SARVAM_TTS_SAMPLE_RATE) || 22050,

    // Safety limit: bulbul accepts ~500 chars per input string.
    ttsMaxCharsPerChunk:
      Number(process.env.SARVAM_TTS_MAX_CHARS) || 450,
  },
};

/*
| Convenience flag used by services to fail fast with a clear message when
| the key is missing, rather than surfacing an opaque 401/403 from Sarvam.
*/
export const isSarvamConfigured = () =>
  Boolean(config.sarvam.apiKey);
