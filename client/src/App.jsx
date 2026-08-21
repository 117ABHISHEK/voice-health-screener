import { useEffect, useRef } from "react";

import CallControls from "./components/CallControls";
import HealthReport from "./components/HealthReport";
import StatusBadge from "./components/StatusBadge";
import Transcript from "./components/Transcript";

import { useAudioRecorder } from "./hooks/useAudioRecorder";
import { useWebSocket } from "./hooks/useWebSocket";

import "./App.css";

function App() {
  const stoppingCallRef = useRef(false);

  const {
    connectionStatus,
    callStatus,
    messages,
    startCall,
    endCall,
    endTurn,
    sendAudioChunk,
  } = useWebSocket();

  const {
    isRecording,
    error: recorderError,
    startRecording,
    stopRecording,
  } = useAudioRecorder();

  useEffect(() => {
    if (callStatus !== "LISTENING") {
      return;
    }

    if (stoppingCallRef.current) {
      return;
    }

    if (isRecording) {
      return;
    }

    startRecording(sendAudioChunk);
  }, [
    callStatus,
    isRecording,
    sendAudioChunk,
    startRecording,
  ]);

  const handleEndTurn = async () => {
    await stopRecording();

    endTurn();
  };

  const handleStartCall = () => {
    if (connectionStatus !== "CONNECTED") {
      return;
    }

    stoppingCallRef.current = false;

    startCall();
  };

  const handleEndCall = async () => {
    if (stoppingCallRef.current) {
      return;
    }

    stoppingCallRef.current = true;

    await stopRecording();

    endCall();
  };

  const displayedMessages = recorderError
    ? [
      ...messages,
      {
        type: "error",
        text: recorderError,
      },
    ]
    : messages;

  return (
    <div className="app">
      <div className="container">
        <header className="header">
          <div>
            <div className="brand">HealthAI</div>

            <p className="subtitle">
              AI Health Screening Assistant
            </p>
          </div>

          <StatusBadge status={connectionStatus} />
        </header>

        <main>
          <section className="call-card">
            <div className="ai-avatar">
              <span>AI</span>
            </div>

            <h1>Health Intake Assistant</h1>

            <p className="description">
              Have a short conversation with an AI assistant
              about your health concerns.
            </p>

            <StatusBadge
              status={
                isRecording
                  ? "LISTENING"
                  : callStatus
              }
            />

            <CallControls
              callStatus={callStatus}
              connectionStatus={connectionStatus}
              isRecording={isRecording}
              onStartCall={handleStartCall}
              onEndTurn={handleEndTurn}
              onEndCall={handleEndCall}
            />
          </section>

          <Transcript messages={displayedMessages} />

          <HealthReport report={null} />
        </main>
      </div>
    </div>
  );
}

export default App;