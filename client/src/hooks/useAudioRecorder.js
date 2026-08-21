import { useCallback, useRef, useState } from "react";

/*
|--------------------------------------------------------------------------
| useAudioRecorder  (push-to-talk, WAV output)
|--------------------------------------------------------------------------
| Records one user turn with MediaRecorder, then on stop converts the
| captured audio into a 16kHz mono 16-bit PCM WAV — the format Sarvam's
| speech-to-text expects. Doing the WAV encoding in the browser keeps the
| Node server free of any audio-transcoding (ffmpeg) dependency.
|
| startRecording()          -> begins capturing
| stopRecording()           -> Promise<ArrayBuffer|null> resolving to WAV bytes
*/

const TARGET_SAMPLE_RATE = 16000;

function pickMimeType() {
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];

  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) {
      return type;
    }
  }

  return "";
}

function toMonoFloat32(audioBuffer) {
  const channels = audioBuffer.numberOfChannels;
  const length = audioBuffer.length;

  if (channels === 1) {
    return audioBuffer.getChannelData(0);
  }

  const mixed = new Float32Array(length);

  for (let channel = 0; channel < channels; channel += 1) {
    const data = audioBuffer.getChannelData(channel);

    for (let i = 0; i < length; i += 1) {
      mixed[i] += data[i] / channels;
    }
  }

  return mixed;
}

function downsample(samples, sourceRate, targetRate) {
  if (targetRate >= sourceRate) {
    return samples;
  }

  const ratio = sourceRate / targetRate;
  const newLength = Math.round(samples.length / ratio);
  const result = new Float32Array(newLength);

  let offsetResult = 0;
  let offsetSource = 0;

  while (offsetResult < newLength) {
    const nextOffsetSource = Math.round((offsetResult + 1) * ratio);

    let accum = 0;
    let count = 0;

    for (
      let i = offsetSource;
      i < nextOffsetSource && i < samples.length;
      i += 1
    ) {
      accum += samples[i];
      count += 1;
    }

    result[offsetResult] = count > 0 ? accum / count : 0;
    offsetResult += 1;
    offsetSource = nextOffsetSource;
  }

  return result;
}

function encodeWav(samples, sampleRate) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);

  const writeString = (offset, str) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  const dataSize = samples.length * 2;

  writeString(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true); // PCM header size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeString(36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;

  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return buffer;
}

export function useAudioRecorder() {
  const mediaRecorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const audioContextRef = useRef(null);

  const [isRecording, setIsRecording] = useState(false);
  const [error, setError] = useState(null);

  const getAudioContext = useCallback(() => {
    if (!audioContextRef.current) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      audioContextRef.current = new AudioCtx();
    }

    return audioContextRef.current;
  }, []);

  const stopMicrophoneTracks = useCallback(() => {
    if (!streamRef.current) {
      return;
    }

    streamRef.current.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  const startRecording = useCallback(async () => {
    try {
      setError(null);

      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Your browser does not support microphone access.");
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      streamRef.current = stream;
      chunksRef.current = [];

      const mimeType = pickMimeType();
      const mediaRecorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      mediaRecorderRef.current = mediaRecorder;

      mediaRecorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      mediaRecorder.onerror = (event) => {
        console.error("MediaRecorder error:", event.error);
        setError(event.error?.message || "Audio recording failed.");
      };

      mediaRecorder.start(); // single blob delivered on stop
      setIsRecording(true);

      console.log("Microphone recording started");
    } catch (err) {
      console.error("Microphone access failed:", err);
      setError(
        err instanceof Error ? err.message : "Unable to access microphone."
      );
      setIsRecording(false);
    }
  }, []);

  const stopRecording = useCallback(() => {
    return new Promise((resolve) => {
      const recorder = mediaRecorderRef.current;

      const finalize = async () => {
        mediaRecorderRef.current = null;
        stopMicrophoneTracks();
        setIsRecording(false);

        const chunks = chunksRef.current;
        chunksRef.current = [];

        if (!chunks.length) {
          resolve(null);
          return;
        }

        try {
          const blob = new Blob(chunks, {
            type: recorder?.mimeType || "audio/webm",
          });
          const arrayBuffer = await blob.arrayBuffer();

          if (!arrayBuffer.byteLength) {
            resolve(null);
            return;
          }

          const context = getAudioContext();

          if (context.state === "suspended") {
            await context.resume();
          }

          const audioBuffer = await context.decodeAudioData(
            arrayBuffer.slice(0)
          );

          const mono = toMonoFloat32(audioBuffer);
          const downsampled = downsample(
            mono,
            audioBuffer.sampleRate,
            TARGET_SAMPLE_RATE
          );
          const wav = encodeWav(downsampled, TARGET_SAMPLE_RATE);

          console.log(
            `Encoded WAV: ${wav.byteLength} bytes (${TARGET_SAMPLE_RATE} Hz mono)`
          );

          resolve(wav);
        } catch (err) {
          console.error("WAV encoding failed:", err);
          setError("Could not process the recorded audio.");
          resolve(null);
        }
      };

      if (!recorder) {
        stopMicrophoneTracks();
        setIsRecording(false);
        finalize();
        return;
      }

      const handleStop = () => {
        recorder.removeEventListener("stop", handleStop);
        finalize();
      };

      recorder.addEventListener("stop", handleStop);

      if (recorder.state !== "inactive") {
        recorder.stop();
      } else {
        recorder.removeEventListener("stop", handleStop);
        finalize();
      }
    });
  }, [getAudioContext, stopMicrophoneTracks]);

  return {
    isRecording,
    error,
    startRecording,
    stopRecording,
  };
}
