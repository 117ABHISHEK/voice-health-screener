import { useCallback, useEffect, useRef, useState } from "react";

const WS_URL = "ws://localhost:5000";

export function useWebSocket() {
  const socketRef = useRef(null);

  const [connectionStatus, setConnectionStatus] = useState("CONNECTING");
  const [callStatus, setCallStatus] = useState("IDLE");
  const [messages, setMessages] = useState([]);

  /*
   * Add a message to the call activity.
   *
   * Declared before useEffect so React's Hooks ESLint
   * rules can correctly track the dependency.
   */
  const addMessage = useCallback((message) => {
    setMessages((previous) => [...previous, message]);
  }, []);

  /*
   * Send a message through the WebSocket.
   */
  const sendMessage = useCallback((payload) => {
    if (!socketRef.current) {
      console.error("WebSocket is not initialized");
      return;
    }

    if (socketRef.current.readyState !== WebSocket.OPEN) {
      console.error("WebSocket is not connected");
      return;
    }

    socketRef.current.send(JSON.stringify(payload));
  }, []);

  /*
   * Establish WebSocket connection.
   */
  useEffect(() => {
    const socket = new WebSocket(WS_URL);

    socketRef.current = socket;

    socket.onopen = () => {
      console.log("🔌 WebSocket connected");

      setConnectionStatus("CONNECTED");
    };

    socket.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);

        console.log("📩 Server event:", data);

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
            console.log(
              "Unhandled server event:",
              data.event
            );
        }
      } catch (error) {
        console.error(
          "Failed to parse WebSocket message:",
          error
        );
      }
    };

    socket.onerror = (error) => {
      console.error("❌ WebSocket error:", error);

      setConnectionStatus("ERROR");
    };

    socket.onclose = () => {
      console.log("🔌 WebSocket disconnected");

      setConnectionStatus("DISCONNECTED");
    };

    return () => {
      socket.close();
      socketRef.current = null;
    };
  }, [addMessage]);

  /*
   * Start health screening call.
   */
  const startCall = useCallback(() => {
    sendMessage({
      event: "START_CALL",
    });
  }, [sendMessage]);

  /*
   * End health screening call.
   */
  const endCall = useCallback(() => {
    sendMessage({
      event: "END_CALL",
    });
  }, [sendMessage]);

  return {
    connectionStatus,
    callStatus,
    messages,
    startCall,
    endCall,
  };
}