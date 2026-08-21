function labelFor(type) {
  switch (type) {
    case "user":
      return "You";
    case "agent":
      return "Aria";
    case "error":
      return "Notice";
    default:
      return "System";
  }
}

function Transcript({ messages }) {
  return (
    <section className="transcript">
      <div className="section-header">
        <h2>Conversation</h2>
        <span>{messages.length} messages</span>
      </div>

      {messages.length === 0 ? (
        <div className="empty-transcript">
          <p>No conversation yet.</p>
          <span>Click “Start Call” to begin your health screening.</span>
        </div>
      ) : (
        <div className="transcript-list">
          {messages.map((message, index) => (
            <div className={`transcript-message ${message.type}`} key={index}>
              <span className="msg-role">{labelFor(message.type)}</span>
              <span className="msg-text">{message.text}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export default Transcript;
