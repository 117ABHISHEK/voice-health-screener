import { transcribeAudio } from "../services/sttService.js";

export function setupCallWebSocket(wss) {
  wss.on("connection", (ws) => {
    console.log("WebSocket client connected");

    const session = {
      callStarted: false,

      currentStatus: "IDLE",

      audioChunks: [],
      audioChunkCount: 0,
      totalAudioBytes: 0,

      transcriptHistory: [],

      processingAudio: false,
    };

    sendMessage(ws, {
      event: "CONNECTED",
      message: "WebSocket connection established",
      status: "IDLE",
    });

    ws.on("message", async (message, isBinary) => {
      try {
        if (isBinary) {
          handleAudioChunk(ws, session, message);
          return;
        }

        const payload = JSON.parse(
          message.toString()
        );

        console.log(
          "Client event:",
          payload.event
        );

        switch (payload.event) {
          case "START_CALL":
            handleStartCall(ws, session);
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
        console.error(
          "WebSocket message error:",
          error
        );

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
      console.log(
        "WebSocket client disconnected"
      );

      session.audioChunks = [];
    });

    ws.on("error", (error) => {
      console.error(
        "WebSocket error:",
        error
      );
    });
  });
}

function handleStartCall(ws, session) {
  session.callStarted = true;
  session.currentStatus = "LISTENING";

  session.audioChunks = [];
  session.audioChunkCount = 0;
  session.totalAudioBytes = 0;

  session.transcriptHistory = [];

  session.processingAudio = false;

  console.log("Call started");

  sendMessage(ws, {
    event: "CALL_STARTED",
    status: "LISTENING",
    message:
      "Health screening call started.",
  });
}

function handleAudioChunk(
  ws,
  session,
  audioChunk
) {
  if (!session.callStarted) {
    return;
  }

  if (session.processingAudio) {
    return;
  }

  const chunk = Buffer.from(audioChunk);

  session.audioChunks.push(chunk);
  session.audioChunkCount += 1;
  session.totalAudioBytes += chunk.length;

  console.log(
    `Audio chunk ${session.audioChunkCount}: ${chunk.length} bytes`
  );
}

async function handleEndTurn(
  ws,
  session
) {
  if (!session.callStarted) {
    return;
  }

  if (session.processingAudio) {
    return;
  }

  if (session.audioChunks.length === 0) {
    sendMessage(ws, {
      event: "TRANSCRIPT_UPDATE",
      text: "",
      message:
        "No useful audio was captured.",
    });

    return;
  }

  session.processingAudio = true;
  session.currentStatus = "THINKING";

  sendMessage(ws, {
    event: "STATUS",
    status: "THINKING",
  });

  try {
    const audioBuffer = Buffer.concat(
      session.audioChunks
    );

    console.log(
      `Transcribing ${audioBuffer.length} bytes`
    );

    const transcript =
      await transcribeAudio(
        audioBuffer,
        {
          language: "en",
        }
      );

    if (!transcript) {
      sendMessage(ws, {
        event: "TRANSCRIPT_UPDATE",
        text: "",
        message:
          "No speech could be detected.",
      });
    } else {
      session.transcriptHistory.push({
        role: "user",
        content: transcript,
      });

      sendMessage(ws, {
        event: "TRANSCRIPT_UPDATE",
        text: transcript,
      });

      console.log(
        "User transcript:",
        transcript
      );
    }
  } catch (error) {
    console.error(
      "STT processing error:",
      error
    );

    sendMessage(ws, {
      event: "ERROR",
      message:
        "Speech recognition failed. Please try speaking again.",
    });
  } finally {
    session.audioChunks = [];
    session.audioChunkCount = 0;
    session.totalAudioBytes = 0;
    session.processingAudio = false;

    session.currentStatus = "LISTENING";

    sendMessage(ws, {
      event: "STATUS",
      status: "LISTENING",
    });
  }
}

async function handleEndCall(
  ws,
  session
) {
  session.callStarted = false;
  session.currentStatus = "ENDED";

  session.audioChunks = [];

  console.log("Call ended");

  console.log(
    `Transcript turns: ${session.transcriptHistory.length}`
  );

  sendMessage(ws, {
    event: "CALL_ENDED",
    status: "ENDED",
    message:
      "Health screening call ended.",
    transcript:
      session.transcriptHistory,
  });

  sendMessage(ws, {
    event: "REPORT_PENDING",
    message:
      "Health report generation will be added next.",
  });
}

function sendMessage(ws, data) {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(data));
  }
}