export function setupCallWebSocket(wss) {
  wss.on("connection", (ws) => {
    console.log("🔌 WebSocket client connected");

    // Session state for this specific call
    const session = {
      callStarted: false,
      transcriptHistory: [],
      currentStatus: "IDLE",
    };

    // Tell frontend that connection is ready
    sendMessage(ws, {
      event: "CONNECTED",
      message: "WebSocket connection established",
      status: "IDLE",
    });

    ws.on("message", async (message) => {
      try {
        const payload = JSON.parse(message.toString());

        console.log("📩 Client event:", payload.event);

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
        console.error("❌ WebSocket message error:", error);

        sendMessage(ws, {
          event: "ERROR",
          message: "Failed to process request",
        });
      }
    });

    ws.on("close", () => {
      console.log("🔌 WebSocket client disconnected");
    });

    ws.on("error", (error) => {
      console.error("❌ WebSocket error:", error);
    });
  });
}

function handleStartCall(ws, session) {
  session.callStarted = true;
  session.currentStatus = "LISTENING";
  session.transcriptHistory = [];

  console.log("📞 Call started");

  sendMessage(ws, {
    event: "CALL_STARTED",
    status: "LISTENING",
    message: "Health screening call started",
  });
}

async function handleEndCall(ws, session) {
  session.callStarted = false;
  session.currentStatus = "ENDED";

  console.log("📴 Call ended");

  sendMessage(ws, {
    event: "CALL_ENDED",
    status: "ENDED",
    message: "Health screening call ended",
  });

  // Report generation will be connected in Step 5.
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