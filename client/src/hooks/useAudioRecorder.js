import {
  useCallback,
  useRef,
  useState,
} from "react";

export function useAudioRecorder() {
  const mediaRecorderRef = useRef(null);
  const streamRef = useRef(null);

  const [isRecording, setIsRecording] = useState(false);
  const [error, setError] = useState(null);

  const stopMicrophoneTracks = useCallback(() => {
    if (!streamRef.current) {
      return;
    }

    streamRef.current.getTracks().forEach((track) => {
      track.stop();
    });

    streamRef.current = null;
  }, []);

  const startRecording = useCallback(async (onAudioChunk) => {
    try {
      setError(null);

      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          "Your browser does not support microphone access."
        );
      }

      const stream =
        await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });

      streamRef.current = stream;

      let mimeType = "audio/webm";

      if (
        MediaRecorder.isTypeSupported(
          "audio/webm;codecs=opus"
        )
      ) {
        mimeType = "audio/webm;codecs=opus";
      } else if (
        MediaRecorder.isTypeSupported("audio/webm")
      ) {
        mimeType = "audio/webm";
      } else {
        throw new Error(
          "Your browser does not support a compatible audio format."
        );
      }

      const mediaRecorder = new MediaRecorder(stream, {
        mimeType,
      });

      mediaRecorderRef.current = mediaRecorder;

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size === 0) {
          return;
        }

        if (onAudioChunk) {
          onAudioChunk(event.data);
        }
      };

      mediaRecorder.onerror = (event) => {
        console.error(
          "MediaRecorder error:",
          event.error
        );

        setError(
          event.error?.message ||
            "Audio recording failed."
        );
      };

      mediaRecorder.onstop = () => {
        setIsRecording(false);
      };

      mediaRecorder.start(500);

      setIsRecording(true);

      console.log("Microphone recording started");
    } catch (err) {
      console.error(
        "Microphone access failed:",
        err
      );

      setError(
        err instanceof Error
          ? err.message
          : "Unable to access microphone."
      );

      setIsRecording(false);
    }
  }, []);

  const stopRecording = useCallback(() => {
    return new Promise((resolve) => {
      const recorder = mediaRecorderRef.current;

      if (!recorder) {
        stopMicrophoneTracks();
        setIsRecording(false);
        resolve();
        return;
      }

      const handleStop = () => {
        recorder.removeEventListener(
          "stop",
          handleStop
        );

        mediaRecorderRef.current = null;

        stopMicrophoneTracks();

        setIsRecording(false);

        console.log(
          "Microphone recording stopped"
        );

        resolve();
      };

      recorder.addEventListener(
        "stop",
        handleStop
      );

      if (recorder.state !== "inactive") {
        recorder.stop();
      } else {
        handleStop();
      }
    });
  }, [stopMicrophoneTracks]);

  return {
    isRecording,
    error,
    startRecording,
    stopRecording,
  };
}