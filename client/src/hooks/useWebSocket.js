import { useCallback, useEffect, useRef, useState } from "react";

/*
|--------------------------------------------------------------------------
| useWebSocket  (connection + protocol + agent audio playback)
|--------------------------------------------------------------------------
| Owns the WebSocket connection, translates server events into UI state, and
| plays back the agent's audio clips sequentially (no overlap). It also owns
| the LISTENING / THINKING / SPEAKING call status:
|   - THINKING  : set by the server while it runs STT -> LLM -> TTS
|   - SPEAKING  : while agent audio clips are playing
|   - LISTENING : once playback finishes (App then re-arms the mic)
*/

const WS_URL = import.meta.env.VITE_WS_URL || "ws://localhost:5000";

export function useWebSocket() {
  const socketRef = useRef(null);

  const [connectionStatus, setConnectionStatus] = useState("CONNECTING");
  const [callStatus, setCallStatus] = useState("IDLE");
  const [messages, setMessages] = useState([]);
  const [report, setReport] = useState(null);
  const [reportPending, setReportPending] = useState(false);

  // Sequential audio playback queue
  const playbackQueueRef = useRef([]);
  const currentAudioRef = useRef(null);
  const isPlayingRef = useRef(false);
  // Holds the latest playNext so the recursive "play the next clip" calls
  // inside audio event handlers don't reference the callback before it's
  // declared (and stay correct if it were ever recreated).
  const playNextRef = useRef(() => {});

  const addMessage = useCallback((message) => {
    setMessages((previous) => [...previous, message]);
  }, []);

  const playNext = useCallback(() => {
    const queue = playbackQueueRef.current;

    if (queue.length === 0) {
      isPlayingRef.current = false;
      currentAudioRef.current = null;

      // Finished speaking -> hand the turn back to the user.
      setCallStatus((prev) => (prev === "SPEAKING" ? "LISTENING" : prev));
      return;
    }

    isPlayingRef.current = true;

    const clip = queue.shift();
    const audio = new Audio(`data:audio/wav;base64,${clip}`);
    currentAudioRef.current = audio;

    audio.onended = () => playNextRef.current();
    audio.onerror = () => {
      console.error("Audio clip playback failed");
      playNextRef.current();
    };

    audio.play().catch((err) => {
      console.error("Audio playback blocked/failed:", err);
      playNextRef.current();
    });
  }, []);

  // Keep the ref pointed at the current playNext.
  useEffect(() => {
    playNextRef.current = playNext;
  }, [playNext]);

  const enqueueClips = useCallback(
    (clips) => {
      if (!clips || clips.length === 0) {
        return;
      }

      playbackQueueRef.current.push(...clips);

      if (!isPlayingRef.current) {
        playNext();
      }
    },
    [playNext]
  );

  const stopPlayback = useCallback(() => {
    playbackQueueRef.current = [];

    if (currentAudioRef.current) {
      currentAudioRef.current.pause();
      currentAudioRef.current = null;
    }

    isPlayingRef.current = false;
  }, []);

  const sendMessage = useCallback((payload) => {
    const socket = socketRef.current;

    if (!socket || socket.readyState !== WebSocket.OPEN) {
      console.error("WebSocket is not connected");
      return false;
    }

    socket.send(JSON.stringify(payload));
    return true;
  }, []);

  const sendAudio = useCallback((arrayBuffer) => {
    const socket = socketRef.current;

    if (!socket || socket.readyState !== WebSocket.OPEN) {
      console.error("WebSocket is not connected");
      return false;
    }

    if (!arrayBuffer || !arrayBuffer.byteLength) {
      return false;
    }

    socket.send(arrayBuffer);
    return true;
  }, []);

  useEffect(() => {
    const socket = new WebSocket(WS_URL);
    socketRef.current = socket;

    socket.onopen = () => {
      console.log("WebSocket connected");
      setConnectionStatus("CONNECTED");
    };

    socket.onmessage = (event) => {
      let data;

      try {
        data = JSON.parse(event.data);
      } catch (err) {
        console.error("Failed to parse WebSocket message:", err);
        return;
      }

      switch (data.event) {
        case "CONNECTED":
          setConnectionStatus("CONNECTED");
          break;

        case "CALL_STARTED":
          setCallStatus(data.status || "THINKING");
          break;

        case "STATUS":
          setCallStatus(data.status);
          break;

        case "TRANSCRIPT_UPDATE":
          if (data.text) {
            addMessage({ type: "user", text: data.text });
          }
          break;

        case "AGENT_REPLY":
          if (data.text) {
            addMessage({ type: "agent", text: data.text });
          }

          if (data.clips && data.clips.length > 0) {
            setCallStatus("SPEAKING");
            enqueueClips(data.clips);
          } else {
            // TTS unavailable this turn -> text-only, resume listening.
            setCallStatus("LISTENING");
          }
          break;

        case "TURN_ERROR":
          addMessage({ type: "error", text: data.message });
          // Recoverable: let the user try their turn again.
          setCallStatus("LISTENING");
          break;

        case "CALL_ENDED":
          stopPlayback();
          setCallStatus("ENDED");
          if (data.message) {
            addMessage({ type: "system", text: data.message });
          }
          break;

        case "REPORT_PENDING":
          setReportPending(true);
          break;

        case "FINAL_REPORT":
          setReport(data.report);
          setReportPending(false);
          break;

        case "ERROR":
          addMessage({ type: "error", text: data.message });
          break;

        default:
          console.log("Unhandled server event:", data.event);
      }
    };

    socket.onerror = (err) => {
      console.error("WebSocket error:", err);
      setConnectionStatus("ERROR");
    };

    socket.onclose = () => {
      console.log("WebSocket disconnected");
      setConnectionStatus("DISCONNECTED");
    };

    return () => {
      socket.close();
      socketRef.current = null;
    };
  }, [addMessage, enqueueClips, stopPlayback]);

  const startCall = useCallback(() => {
    // Reset state for a fresh call.
    setMessages([]);
    setReport(null);
    setReportPending(false);
    stopPlayback();

    return sendMessage({ event: "START_CALL" });
  }, [sendMessage, stopPlayback]);

  const endTurn = useCallback(
    () => sendMessage({ event: "END_TURN" }),
    [sendMessage]
  );

  const endCall = useCallback(() => {
    stopPlayback();
    return sendMessage({ event: "END_CALL" });
  }, [sendMessage, stopPlayback]);

  return {
    connectionStatus,
    callStatus,
    messages,
    report,
    reportPending,
    startCall,
    endCall,
    endTurn,
    sendAudio,
  };
}
