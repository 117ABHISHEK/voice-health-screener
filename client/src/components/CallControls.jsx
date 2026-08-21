function CallControls({
  callStatus,
  connectionStatus,
  isRecording,
  onStartCall,
  onEndTurn,
  onEndCall,
}) {
  const canStart =
    connectionStatus === "CONNECTED" &&
    (callStatus === "IDLE" || callStatus === "ENDED");

  const canFinishTurn =
    callStatus === "LISTENING" &&
    isRecording;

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
        {callStatus === "ENDED" ? "Start New Call" : "Start Call"}
      </button>

      <button
        className="finish-turn-button"
        onClick={onEndTurn}
        disabled={!canFinishTurn}
      >
        Finish Speaking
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