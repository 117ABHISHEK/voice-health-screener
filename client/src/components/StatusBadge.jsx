function StatusBadge({ status }) {
  const statusLabels = {
    CONNECTING: "Connecting",
    CONNECTED: "Connected",
    DISCONNECTED: "Disconnected",
    ERROR: "Connection Error",
    IDLE: "Ready",
    LISTENING: "Listening",
    THINKING: "Thinking",
    SPEAKING: "Speaking",
    ENDED: "Call Ended",
  };

  return (
    <div className={`status-badge status-${status.toLowerCase()}`}>
      <span className="status-indicator" />
      <span>{statusLabels[status] || status}</span>
    </div>
  );
}

export default StatusBadge;