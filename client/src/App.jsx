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
    report,
    reportPending,
    startCall,
    endCall,
    endTurn,
    sendAudio,
  } = useWebSocket();

  const {
    isRecording,
    error: recorderError,
    startRecording,
    stopRecording,
  } = useAudioRecorder();

  // Re-arm the microphone whenever it's the user's turn to speak.
  useEffect(() => {
    if (callStatus !== "LISTENING") {
      return;
    }

    if (stoppingCallRef.current || isRecording) {
      return;
    }

    startRecording();
  }, [callStatus, isRecording, startRecording]);

  const handleStartCall = () => {
    if (connectionStatus !== "CONNECTED") {
      return;
    }

    stoppingCallRef.current = false;
    startCall();
  };

  const handleEndTurn = async () => {
    // Stop the mic, encode the turn to WAV, ship it, then close the turn.
    const wav = await stopRecording();

    if (wav) {
      sendAudio(wav);
    }

    endTurn();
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
    ? [...messages, { type: "error", text: recorderError }]
    : messages;

  const liveStatus = isRecording ? "LISTENING" : callStatus;

  return (
    <div className="app">
      <div className="container">
        <header className="header">
          <div className="brand-block">
            <div className="brand">HealthAI</div>
            <p className="subtitle">AI Health Screening Assistant</p>
          </div>

          <StatusBadge status={connectionStatus} />
        </header>

        <main className="main">
          <section className="call-card">
            <div className={`ai-avatar ${liveStatus.toLowerCase()}`}>
              <span>AI</span>
            </div>

            <h1>Health Intake Assistant</h1>

            <p className="description">
              Have a short spoken conversation about your health concern. The
              assistant asks one question at a time; click{" "}
              <strong>Finish Speaking</strong> after each answer.
            </p>

            <StatusBadge status={liveStatus} />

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

          <HealthReport report={report} pending={reportPending} />
        </main>
      </div>
    </div>
  );
}

export default App;
