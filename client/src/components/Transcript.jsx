function Transcript({ messages }) {
  return (
    <section className="transcript">
      <div className="section-header">
        <h2>Call Activity</h2>
        <span>{messages.length} events</span>
      </div>

      {messages.length === 0 ? (
        <div className="empty-transcript">
          <p>No conversation yet.</p>
          <span>Start a call to begin.</span>
        </div>
      ) : (
        <div className="transcript-list">
          {messages.map((message, index) => (
            <div
              className={`transcript-message ${message.type}`}
              key={index}
            >
              {message.text}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export default Transcript;