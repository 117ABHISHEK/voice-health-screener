import { config } from "../config/env.js";
import { sarvamFetch } from "./sarvamClient.js";

/*
|--------------------------------------------------------------------------
| Speech-to-Text  (Sarvam "saarika")
|--------------------------------------------------------------------------
| Receives a WAV buffer for a single user turn (the client encodes 16kHz
| mono 16-bit PCM WAV before sending — Sarvam's real-time STT expects
| WAV/MP3, not WebM/Opus) and returns the transcript text.
|
| The real-time /speech-to-text endpoint handles roughly 30s of audio per
| request, which comfortably covers a push-to-talk turn.
|
| Returns "" for empty input or when no speech is detected, so the caller
| can treat "silence" as a normal, non-fatal outcome.
*/

export async function transcribeAudio(audioBuffer, options = {}) {
  if (!audioBuffer || audioBuffer.length === 0) {
    return "";
  }

  const form = new FormData();

  const blob = new Blob([audioBuffer], { type: "audio/wav" });

  form.append("file", blob, "user-turn.wav");
  form.append("model", config.sarvam.sttModel);
  form.append(
    "language_code",
    options.language || config.sarvam.languageCode
  );

  // Do not set Content-Type — fetch derives the multipart boundary from the
  // FormData body automatically.
  const response = await sarvamFetch(config.sarvam.sttPath, {
    body: form,
  });

  const data = await response.json();

  const transcript =
    typeof data?.transcript === "string" ? data.transcript.trim() : "";

  return transcript;
}
