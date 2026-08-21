import { useCallback, useEffect, useRef, useState } from "react";

const WS_URL = "ws://localhost:5000";

export function useWebSocket() {
  const socketRef = useRef(null);

  const [connectionStatus, setConnectionStatus] = useState("CONNECTING");
  const [callStatus, setCallStatus] = useState("IDLE");
  const [messages, setMessages] = useState([]);

  const addMessage = useCallback((message) => {
    setMessages((previous) => [...previous, message]);
  }, []);

  const sendMessage = useCallback((payload) => {
    if (!socketRef.current) {
      console.error("WebSocket is not initialized");
      return false;
    }

    if (socketRef.current.readyState !== WebSocket.OPEN) {
      console.error("WebSocket is not connected");
      return false;
    }

    socketRef.current.send(JSON.stringify(payload));

    return true;
  }, []);

  const sendAudioChunk = useCallback(async (audioBlob) => {
    if (!socketRef.current) {
      console.error("WebSocket is not initialized");
      return false;
    }

    if (socketRef.current.readyState !== WebSocket.OPEN) {
      console.error("WebSocket is not connected");
      return false;
    }

    try {
      const audioBuffer = await audioBlob.arrayBuffer();

      socketRef.current.send(audioBuffer);

      return true;
    } catch (error) {
      console.error("Failed to send audio chunk:", error);

      return false;
    }
  }, []);

  useEffect(() => {
    const socket = new WebSocket(WS_URL);

    socketRef.current = socket;

    socket.onopen = () => {
      console.log("WebSocket connected");

      setConnectionStatus("CONNECTED");
    };

    socket.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);

        console.log("Server event:", data);

        switch (data.event) {
          case "CONNECTED":
            setConnectionStatus("CONNECTED");
            break;

          case "CALL_STARTED":
            setCallStatus("LISTENING");

            addMessage({
              type: "system",
              text: data.message,
            });

            break;
          case "TRANSCRIPT_UPDATE":
            if (data.text) {
              addMessage({
                type: "user",
                text: data.text,
              });
            }

            break;

          case "STATUS":
            setCallStatus(data.status);
            break;

          case "AUDIO_RECEIVED":
            console.log(`Audio chunk received by server: ${data.chunkNumber}`);
            break;

          case "CALL_ENDED":
            setCallStatus("ENDED");

            addMessage({
              type: "system",
              text: data.message,
            });

            break;

          case "REPORT_PENDING":
            addMessage({
              type: "system",
              text: data.message,
            });

            break;

          case "ERROR":
            addMessage({
              type: "error",
              text: data.message,
            });

            break;

          default:
            console.log("Unhandled server event:", data.event);
        }
      } catch (error) {
        console.error("Failed to parse WebSocket message:", error);
      }
    };

    socket.onerror = (error) => {
      console.error("WebSocket error:", error);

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
  }, [addMessage]);

  const startCall = useCallback(() => {
    const sent = sendMessage({
      event: "START_CALL",
    });

    return sent;
  }, [sendMessage]);

  const endTurn = useCallback(() => {
    return sendMessage({
      event: "END_TURN",
    });
  }, [sendMessage]);

  const endCall = useCallback(() => {
    const sent = sendMessage({
      event: "END_CALL",
    });

    return sent;
  }, [sendMessage]);

  return {
    connectionStatus,
    callStatus,
    messages,
    startCall,
    endCall,
    endTurn,
    sendAudioChunk,
  };
}
