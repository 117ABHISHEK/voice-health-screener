function CallControls({
  callStatus,
  connectionStatus,
  onStartCall,
  onEndCall,
}) {
  const canStart =
    connectionStatus === "CONNECTED" &&
    callStatus !== "LISTENING" &&
    callStatus !== "THINKING" &&
    callStatus !== "SPEAKING";

  const canEnd =
    callStatus === "LISTENING" ||
    callStatus === "THINKING" ||
    callStatus === "SPEAKING";

  return (
    <div className="call-controls">
      <button
        className="start-call-button"
        onClick={onStartCall}
        disabled={!canStart}
      >
        Start Call
      </button>

      <button
        className="end-call-button"
        onClick={onEndCall}
        disabled={!canEnd}
      >
        End Call
      </button>
    </div>
  );
}

export default CallControls;