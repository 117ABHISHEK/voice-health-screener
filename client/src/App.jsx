import CallControls from "./components/CallControls";
import HealthReport from "./components/HealthReport";
import StatusBadge from "./components/StatusBadge";
import Transcript from "./components/Transcript";
import { useWebSocket } from "./hooks/useWebSocket";

import "./App.css";

function App() {
  const {
    connectionStatus,
    callStatus,
    messages,
    startCall,
    endCall,
  } = useWebSocket();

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

            <StatusBadge status={callStatus} />

            <CallControls
              callStatus={callStatus}
              connectionStatus={connectionStatus}
              onStartCall={startCall}
              onEndCall={endCall}
            />
          </section>

          <Transcript messages={messages} />

          <HealthReport report={null} />
        </main>
      </div>
    </div>
  );
}

export default App;