import { config } from "../config/env.js";
import { sarvamJson } from "./sarvamClient.js";

/*
|--------------------------------------------------------------------------
| Text-to-Speech  (Sarvam "bulbul")
|--------------------------------------------------------------------------
| Converts an agent reply into speech and returns an ARRAY of base64-encoded
| WAV clips. Intake replies are short and usually produce a single clip, but
| bulbul caps each input at ~500 characters, so longer text is split on
| sentence boundaries and returned as multiple clips. The client plays the
| clips back-to-back through its playback queue, which avoids having to
| re-mux multiple WAV headers on the server.
*/

function splitIntoChunks(text, maxChars) {
  if (text.length <= maxChars) {
    return [text];
  }

  const sentences = text.match(/[^.!?]+[.!?]*\s*/g) || [text];

  const chunks = [];
  let current = "";

  for (const sentence of sentences) {
    if (sentence.length > maxChars) {
      // Flush whatever is buffered, then hard-split the oversized sentence.
      if (current.trim()) {
        chunks.push(current.trim());
        current = "";
      }

      for (let i = 0; i < sentence.length; i += maxChars) {
        chunks.push(sentence.slice(i, i + maxChars).trim());
      }

      continue;
    }

    if ((current + sentence).length > maxChars && current) {
      chunks.push(current.trim());
      current = "";
    }

    current += sentence;
  }

  if (current.trim()) {
    chunks.push(current.trim());
  }

  return chunks.filter(Boolean);
}

export async function textToSpeech(text) {
  const clean = (text || "").trim();

  if (!clean) {
    return [];
  }

  const chunks = splitIntoChunks(clean, config.sarvam.ttsMaxCharsPerChunk);

  const clips = [];

  for (const chunk of chunks) {
    const data = await sarvamJson(config.sarvam.ttsPath, {
      inputs: [chunk],
      target_language_code: config.sarvam.languageCode,
      speaker: config.sarvam.ttsSpeaker,
      model: config.sarvam.ttsModel,
      speech_sample_rate: config.sarvam.ttsSampleRate,
      enable_preprocessing: true,
    });

    if (Array.isArray(data?.audios)) {
      clips.push(...data.audios);
    }
  }

  return clips;
}
