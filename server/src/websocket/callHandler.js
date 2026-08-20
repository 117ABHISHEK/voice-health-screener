export function setupCallWebSocket(wss) {
  wss.on("connection", (ws) => {
    console.log("WebSocket client connected");

    const session = {
      callStarted: false,
      transcriptHistory: [],
      currentStatus: "IDLE",
      audioChunks: [],
      audioChunkCount: 0,
      totalAudioBytes: 0,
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

        const payload = JSON.parse(message.toString());

        console.log("Client event:", payload.event);

        switch (payload.event) {
          case "START_CALL":
            handleStartCall(ws, session);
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
          message: "Failed to process request",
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

function handleStartCall(ws, session) {
  session.callStarted = true;
  session.currentStatus = "LISTENING";

  session.transcriptHistory = [];
  session.audioChunks = [];
  session.audioChunkCount = 0;
  session.totalAudioBytes = 0;

  console.log("Call started");

  sendMessage(ws, {
    event: "CALL_STARTED",
    status: "LISTENING",
    message: "Health screening call started",
  });
}

function handleAudioChunk(ws, session, audioChunk) {
  if (!session.callStarted) {
    return;
  }

  const chunk = Buffer.from(audioChunk);

  session.audioChunks.push(chunk);
  session.audioChunkCount += 1;
  session.totalAudioBytes += chunk.length;

  console.log(
    `Audio chunk ${session.audioChunkCount}: ${chunk.length} bytes`
  );

  sendMessage(ws, {
    event: "AUDIO_RECEIVED",
    chunkNumber: session.audioChunkCount,
    bytes: chunk.length,
  });
}

async function handleEndCall(ws, session) {
  session.callStarted = false;
  session.currentStatus = "ENDED";

  console.log("Call ended");

  console.log(
    `Total audio chunks: ${session.audioChunkCount}`
  );

  console.log(
    `Total audio bytes: ${session.totalAudioBytes}`
  );

  sendMessage(ws, {
    event: "CALL_ENDED",
    status: "ENDED",
    message: "Health screening call ended",
    audio: {
      chunks: session.audioChunkCount,
      bytes: session.totalAudioBytes,
    },
  });

  sendMessage(ws, {
    event: "REPORT_PENDING",
    message: "Health report generation will be added next.",
  });
}

function sendMessage(ws, data) {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(data));
  }
}