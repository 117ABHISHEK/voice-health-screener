import { transcribeAudio } from "../services/sttService.js";
import { getAIResponse, getGreeting } from "../services/llmService.js";
import { textToSpeech } from "../services/ttsService.js";
import { generateHealthReport } from "../services/reportService.js";

/*
|--------------------------------------------------------------------------
| Call handler  (per-connection state machine)
|--------------------------------------------------------------------------
| Protocol
|   Client -> Server:  START_CALL | <binary WAV> | END_TURN | END_CALL
|   Server -> Client:  CONNECTED | CALL_STARTED | STATUS | TRANSCRIPT_UPDATE
|                      | AGENT_REPLY | TURN_ERROR | CALL_ENDED
|                      | REPORT_PENDING | FINAL_REPORT | ERROR
|
| Turn ownership
|   - Server owns THINKING (while it runs STT -> LLM -> TTS) and all content.
|   - Client owns LISTENING / SPEAKING: it plays an AGENT_REPLY's audio
|     (SPEAKING), then resumes the mic (LISTENING). One AGENT_REPLY message
|     carries the whole agent turn (text + audio clips) so the client can
|     sequence deterministically.
|
| Failure handling
|   - STT / LLM failures emit a recoverable TURN_ERROR and the call returns
|     to LISTENING rather than dying.
|   - Empty transcription (silence / noise) triggers a spoken re-prompt.
|   - TTS failure degrades gracefully to text-only (AGENT_REPLY with no clips).
|   - Report generation never throws (see reportService), so END_CALL always
|     returns a structured report, even for a one-word call.
*/

const REPROMPT_TEXT =
  "Sorry, I didn't quite catch that. Could you say that once more?";

export function setupCallWebSocket(wss) {
  wss.on("connection", (ws) => {
    console.log("WebSocket client connected");

    const session = {
      callStarted: false,
      currentStatus: "IDLE",
      audioChunks: [],
      transcriptHistory: [],
      processingTurn: false,
    };

    sendMessage(ws, {
      event: "CONNECTED",
      message: "WebSocket connection established",
      status: "IDLE",
    });

    ws.on("message", async (message, isBinary) => {
      try {
        if (isBinary) {
          handleAudioChunk(session, message);
          return;
        }

        const payload = JSON.parse(message.toString());

        console.log("Client event:", payload.event);

        switch (payload.event) {
          case "START_CALL":
            await handleStartCall(ws, session);
            break;

          case "END_TURN":
            await handleEndTurn(ws, session);
            break;

          case "END_CALL":
            await handleEndCall(ws, session);
            break;

          default:
            sendMessage(ws, {
              event: "ERROR",
              message: `Unknown event: ${payload.event}`,
            });
        }
      } catch (error) {
        console.error("WebSocket message error:", error);

        sendMessage(ws, {
          event: "ERROR",
          message:
            error instanceof Error
              ? error.message
              : "Failed to process request.",
        });
      }
    });

    ws.on("close", () => {
      console.log("WebSocket client disconnected");
      session.audioChunks = [];
    });

    ws.on("error", (error) => {
      console.error("WebSocket error:", error);
    });
  });
}

async function handleStartCall(ws, session) {
  session.callStarted = true;
  session.currentStatus = "THINKING";
  session.audioChunks = [];
  session.transcriptHistory = [];
  session.processingTurn = false;

  console.log("Call started");

  sendMessage(ws, {
    event: "CALL_STARTED",
    status: "THINKING",
    message: "Health screening call started.",
  });

  // Fixed opener, seeded into history so the LLM has full context next turn.
  const greeting = getGreeting();
  session.transcriptHistory.push({ role: "assistant", content: greeting });

  await speak(ws, session, greeting, "greeting");
}

function handleAudioChunk(session, audioChunk) {
  // One WAV per turn arrives just before END_TURN. Ignore audio when no call
  // is active or while a turn is already being processed.
  if (!session.callStarted || session.processingTurn) {
    return;
  }

  session.audioChunks.push(Buffer.from(audioChunk));
}

async function handleEndTurn(ws, session) {
  if (!session.callStarted || session.processingTurn) {
    return;
  }

  session.processingTurn = true;
  session.currentStatus = "THINKING";

  sendMessage(ws, { event: "STATUS", status: "THINKING" });

  const audioBuffer = session.audioChunks.length
    ? Buffer.concat(session.audioChunks)
    : Buffer.alloc(0);

  session.audioChunks = [];

  try {
    // 1) Speech-to-text
    let transcript = "";

    try {
      transcript = await transcribeAudio(audioBuffer);
    } catch (sttError) {
      console.error("STT error:", sttError);

      sendMessage(ws, {
        event: "TURN_ERROR",
        message: "I couldn't process that audio. Let's try again.",
      });

      return;
    }

    // Call may have ended while we were awaiting the API.
    if (!session.callStarted) {
      return;
    }

    // 2) Silence / unclear audio -> spoken re-prompt, no history change.
    if (!transcript) {
      console.log("No speech detected; re-prompting.");
      await speak(ws, session, REPROMPT_TEXT, "reprompt");
      return;
    }

    session.transcriptHistory.push({ role: "user", content: transcript });
    sendMessage(ws, { event: "TRANSCRIPT_UPDATE", text: transcript });
    console.log("User:", transcript);

    // 3) LLM turn
    let reply = "";

    try {
      reply = await getAIResponse(session.transcriptHistory);
    } catch (llmError) {
      console.error("LLM error:", llmError);

      sendMessage(ws, {
        event: "TURN_ERROR",
        message:
          "I'm having trouble responding right now. Could you try that again?",
      });

      return;
    }

    if (!session.callStarted) {
      return;
    }

    session.transcriptHistory.push({ role: "assistant", content: reply });
    console.log("Agent:", reply);

    // 4) Text-to-speech + reply (TTS failure degrades to text-only)
    await speak(ws, session, reply, "reply");
  } finally {
    session.processingTurn = false;
    session.currentStatus = "LISTENING";
  }
}

async function handleEndCall(ws, session) {
  session.callStarted = false;
  session.currentStatus = "ENDED";
  session.audioChunks = [];

  console.log(
    `Call ended. Transcript turns: ${session.transcriptHistory.length}`
  );

  sendMessage(ws, {
    event: "CALL_ENDED",
    status: "ENDED",
    message: "Health screening call ended.",
    transcript: session.transcriptHistory,
  });

  sendMessage(ws, {
    event: "REPORT_PENDING",
    message: "Generating your health report…",
  });

  try {
    const report = await generateHealthReport(session.transcriptHistory);

    sendMessage(ws, { event: "FINAL_REPORT", report });
  } catch (error) {
    // generateHealthReport is designed not to throw, but guard anyway.
    console.error("Unexpected report failure:", error);

    sendMessage(ws, {
      event: "FINAL_REPORT",
      report: {
        status: "PARTIAL",
        patientName: "Not provided",
        chiefComplaint: "Not provided",
        onsetDuration: "Not provided",
        severity: "Not provided",
        associatedSymptoms: [],
        summary:
          "The report could not be generated automatically. Please review the transcript.",
        redFlags: "Unable to assess automatically.",
        recommendedFollowUp: "Manual review recommended.",
        turns: session.transcriptHistory.length,
      },
    });
  }
}

/*
| Synthesize `text` and send it as a single agent turn. On TTS failure we
| still send the text with no clips so the UI can show it (text-only mode).
*/
async function speak(ws, session, text, kind) {
  let clips = [];

  try {
    clips = await textToSpeech(text);
  } catch (error) {
    console.error("TTS failed:", error);
  }

  sendMessage(ws, {
    event: "AGENT_REPLY",
    kind,
    text,
    clips,
    audioAvailable: clips.length > 0,
  });
}

function sendMessage(ws, data) {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(data));
  }
}
