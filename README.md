# HealthAI — Voice Health Screener

A web app where a patient has a **live, spoken conversation** with an AI assistant ("Aria") that conducts a short preliminary health screening — then produces a structured, clinician-facing report from the call.

The assistant greets the caller, asks screening questions **one at a time** (name, main concern, how long, how severe, associated symptoms), adapts its follow-ups to what the caller says, and never re-asks something already answered. When the call ends, the transcript is summarized into a compact report a clinician could glance at — not a transcript dump.

Built entirely in **JavaScript**: a React (Vite) frontend and a Node.js (Express + `ws`) backend. The full speech pipeline — **speech-to-text → LLM → text-to-speech** — runs on [Sarvam AI](https://www.sarvam.ai/).

---

## How it works

The call is a turn-by-turn, **push-to-talk** conversation carried over a single WebSocket connection per session.

```
                        ┌──────────────────────── Browser (React) ────────────────────────┐
                        │                                                                  │
   🎙  mic  ──► MediaRecorder ──► decode + downsample ──► 16 kHz mono WAV                  │
                        │                                            │                     │
                        │                                            ▼  (binary frame)     │
                        │   ◄── plays agent audio clips ───┐    WebSocket  ws://…:5000     │
                        └──────────────────────────────────┼───────────│─────────────────┘
                                                            │           │
                        ┌───────────────────────────────────┼───────────▼─────────────────┐
                        │                Node.js server (Express + ws)                     │
                        │                                                                  │
                        │   WAV ──► [1] Sarvam STT ──► transcript                          │
                        │                                   │                              │
                        │            conversation history ◄─┘                              │
                        │                     │                                            │
                        │                     ▼                                            │
                        │            [2] Sarvam LLM (sarvam-m) ──► adaptive reply          │
                        │                     │                                            │
                        │                     ▼                                            │
                        │            [3] Sarvam TTS (bulbul) ──► base64 WAV clips ──────────► back to browser
                        │                                                                  │
                        │   On END_CALL: full transcript ──► [4] Sarvam LLM ──► JSON report │
                        └──────────────────────────────────────────────────────────────────┘
```

**One turn, step by step:**

1. The user clicks **Finish Speaking**. The browser stops the mic, converts the captured audio to a 16 kHz mono 16-bit PCM **WAV** (Sarvam STT wants WAV, not WebM/Opus), and sends it as a binary WebSocket frame, followed by an `END_TURN` event.
2. The server transcribes the WAV (**STT**), appends the user's words to the conversation history, and asks the LLM for the next line (**LLM**). The full history is sent every turn, so the model always knows what's been asked and answered.
3. The reply is synthesized to speech (**TTS**) and streamed back as one `AGENT_REPLY` message carrying both the text and the audio clips.
4. The browser shows the text, plays the clips back-to-back through a sequential queue, then re-arms the mic for the next turn.
5. On **End Call**, the server runs the transcript through the LLM once more to produce a structured JSON **report**, which the UI renders.

### Why these design choices

- **WebSocket transport.** One connection per call session gives real-time, bidirectional messaging with clean turn events, rather than juggling per-turn HTTP requests.
- **Client-side WAV encoding.** Converting audio to WAV in the browser keeps the Node server free of any audio-transcoding (`ffmpeg`) dependency and sends Sarvam STT exactly the format it expects.
- **Server owns conversation state.** The server holds the single source of truth for the transcript and turn state (`THINKING` while the pipeline runs; the client owns `LISTENING`/`SPEAKING`). One `AGENT_REPLY` per turn lets the client sequence text + audio deterministically without races.
- **Centralized Sarvam config.** All endpoints, model names, voice, and language live in one file (`server/src/config/env.js`) and are overridable by env var — so if Sarvam renames a model or you want a different voice, it's a one-line change, no code edits.

---

## Tech stack

| Layer      | Choice                                                        |
| ---------- | ------------------------------------------------------------- |
| Frontend   | React 19, Vite                                                |
| Backend    | Node.js, Express 5, `ws` (WebSocket)                           |
| STT        | Sarvam **saarika** (`/speech-to-text`)                        |
| LLM        | Sarvam **sarvam-m** (`/v1/chat/completions`, OpenAI-compatible) |
| TTS        | Sarvam **bulbul** (`/text-to-speech`)                         |
| Language   | English (`en-IN`) by default                                  |

The backend uses Node's built-in global `fetch`, `FormData`, and `Blob` — no HTTP SDK needed.

---

## Prerequisites

- **Node.js 18 or newer** (developed and tested on Node 22). Node 18+ is required for the built-in `fetch`/`FormData`/`Blob` globals the server relies on.
- A **Sarvam AI API key** — sign up and create one at <https://dashboard.sarvam.ai>.
- A modern browser with microphone access. The mic only works over a **secure context**, which `http://localhost` satisfies for local development.

---

## Setup

Clone the repo, then install dependencies for the two apps separately.

**1. Backend**

```bash
cd server
npm install
cp .env.example .env       # then edit .env and add your Sarvam key
```

Edit `server/.env`:

```bash
PORT=5000
CLIENT_URL=http://localhost:5173
SARVAM_API_KEY=your_sarvam_api_key_here
```

Only `SARVAM_API_KEY` is required; everything else has sensible defaults. See `server/.env.example` for the full list of optional overrides (base URL, model names, voice, language, TTS sample rate).

**2. Frontend**

```bash
cd client
npm install
```

The client talks to `ws://localhost:5000` by default. To point it elsewhere, create `client/.env` with `VITE_WS_URL=ws://your-host:port`.

---

## Running

Open two terminals.

**Terminal 1 — backend:**

```bash
cd server
npm run dev        # nodemon (auto-restart), or: npm start
```

**Terminal 2 — frontend:**

```bash
cd client
npm run dev
```

Open the Vite URL it prints (usually <http://localhost:5173>).

### Using it

1. Click **Start Call** — Aria greets you and asks for your name.
2. Speak your answer, then click **Finish Speaking**. Wait for Aria's spoken reply.
3. Repeat for each question. Aria asks one thing at a time and adapts to your answers.
4. Click **End Call** at any point. A structured screening report is generated and displayed.

---

## Failure handling

The pipeline is built so a single hiccup never kills the call:

- **Silence / unclear audio.** If STT returns an empty transcript, Aria gives a spoken re-prompt ("Sorry, I didn't quite catch that…") and the turn resets — the conversation history is left untouched.
- **STT or LLM API failure.** The server emits a recoverable `TURN_ERROR`; the UI shows a notice and returns to listening so the user can simply try that turn again. The call does not end.
- **TTS failure.** The turn degrades gracefully to **text-only** — the agent's reply still appears in the transcript, just without audio.
- **Short / incomplete calls.** Report generation **never throws**. Ending immediately yields an `INCOMPLETE` report; a brief call yields a `PARTIAL` one flagged as such in the UI. Only calls with enough answered turns are marked `COMPLETE`.
- **Malformed model output.** The report step tolerates the model wrapping JSON in prose or reasoning tags; if the JSON still can't be parsed, it falls back to a structured "needs manual review" report rather than crashing.
- **Request timeouts.** Every Sarvam call is wrapped with a 30-second `AbortController` timeout so a hung request surfaces as a normal, handled error.

---

## Project structure

```
voice-health-screener/
├── server/                        # Node.js backend
│   ├── src/
│   │   ├── server.js              # Express + WebSocket bootstrap
│   │   ├── config/env.js          # all Sarvam endpoints/models/voice (env-overridable)
│   │   ├── services/
│   │   │   ├── sarvamClient.js    # shared fetch wrapper (auth, timeout, errors)
│   │   │   ├── sttService.js      # speech-to-text  (saarika)
│   │   │   ├── llmService.js      # conversation LLM + system prompt (sarvam-m)
│   │   │   ├── ttsService.js      # text-to-speech  (bulbul)
│   │   │   └── reportService.js   # transcript → structured JSON report
│   │   └── websocket/callHandler.js  # per-connection state machine / turn-taking
│   ├── .env.example
│   └── package.json
│
└── client/                        # React (Vite) frontend
    ├── src/
    │   ├── App.jsx                # call orchestration
    │   ├── hooks/
    │   │   ├── useWebSocket.js    # connection, protocol, sequential audio playback
    │   │   └── useAudioRecorder.js# mic capture → 16 kHz mono WAV
    │   └── components/            # CallControls, StatusBadge, Transcript, HealthReport
    └── package.json
```

### WebSocket protocol

| Direction        | Messages                                                                                                  |
| ---------------- | --------------------------------------------------------------------------------------------------------- |
| Client → Server  | `START_CALL`, `<binary WAV>`, `END_TURN`, `END_CALL`                                                       |
| Server → Client  | `CONNECTED`, `CALL_STARTED`, `STATUS`, `TRANSCRIPT_UPDATE`, `AGENT_REPLY`, `TURN_ERROR`, `CALL_ENDED`, `REPORT_PENDING`, `FINAL_REPORT`, `ERROR` |

---

## Notes & assumptions

- **English (`en-IN`)** is the default. The stack is language-configurable via `SARVAM_LANGUAGE_CODE` and `SARVAM_TTS_SPEAKER` — Sarvam's models also support Hindi and other Indian languages.
- **Push-to-talk** turn-taking (explicit "Finish Speaking") was chosen for reliable, deterministic turn boundaries over browser voice-activity detection.
- Aria is a **screening/intake** assistant only — it collects information and does not diagnose, prescribe, or give treatment advice. The report carries a clear disclaimer.

## What I'd improve with more time

- **Streaming STT & barge-in.** Move from push-to-talk to live streaming transcription with voice-activity detection, so the user can just talk (and interrupt the agent) naturally.
- **Persistence.** Store transcripts and reports (e.g. Postgres) instead of keeping them in per-connection memory, and let a clinician export the report as PDF.
- **Reconnection.** Auto-reconnect the WebSocket and resume an in-progress call if the connection drops mid-turn.
- **Tests.** Add unit tests around report normalization and the turn state machine, plus an end-to-end test with mocked Sarvam responses.
- **Observability & auth.** Structured logging/metrics per turn, plus API-key-based access control on the WebSocket endpoint before any real deployment.
- **Accessibility polish.** Keyboard-only control of the call and ARIA live-region announcements of status changes.
