import { useCallback, useEffect, useRef, useState } from "react";
import processorURL from "./message-audio-processor.js?url&no-inline";

export const voiceMessageType = "audio/wav";
const sampleRate = 16000;
const sampleBytes = 2;
const wavHeaderBytes = 44;
const maxSeconds = 5 * 60;

export function voiceMessageSeconds(fileSize: number) {
  return Math.max(0, (fileSize - wavHeaderBytes) / (sampleRate * sampleBytes));
}

export function voiceTime(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

function recordingFile(buffer: ArrayBuffer, bytes: number) {
  const header = new Uint8Array(wavHeaderBytes);
  const text = new TextEncoder();
  header.set(text.encode("RIFF"), 0);
  header.set(text.encode("WAVEfmt "), 8);
  header.set(text.encode("data"), 36);
  const fields = new DataView(header.buffer);
  fields.setUint32(4, bytes + wavHeaderBytes - 8, true);
  fields.setUint32(16, 16, true);
  fields.setUint16(20, 1, true); // PCM
  fields.setUint16(22, 1, true); // Mono
  fields.setUint32(24, sampleRate, true);
  fields.setUint32(28, sampleRate * sampleBytes, true);
  fields.setUint16(32, sampleBytes, true);
  fields.setUint16(34, sampleBytes * 8, true);
  fields.setUint32(40, bytes, true);
  return new File(
    [header, new Uint8Array(buffer, 0, bytes)],
    "voice-message.wav",
    {
      type: voiceMessageType,
    },
  );
}

export type VoiceRecordingIssue =
  "unsupported" | "permission" | "unavailable" | "empty" | "failed";
type RecordingPhase = "opening" | "recording" | "finishing";

function startVoiceRecording(
  onStart: () => void,
  onRecorded: (file: File) => void,
  onIssue: (issue: VoiceRecordingIssue) => void,
) {
  const context = new AudioContext({ sampleRate });
  let closed = false;
  let stream: MediaStream | undefined;
  let node: AudioWorkletNode | undefined;
  let startTimeout: number | undefined;
  let durationTimeout: number | undefined;
  let stopTimeout: number | undefined;

  const releaseMicrophone = () => {
    for (const track of stream?.getTracks() ?? []) {
      track.removeEventListener("ended", stop);
      track.stop();
    }
    stream = undefined;
  };
  const cancel = () => {
    if (closed) return;
    closed = true;
    window.clearTimeout(startTimeout);
    window.clearTimeout(durationTimeout);
    window.clearTimeout(stopTimeout);
    releaseMicrophone();
    node?.port.close();
    node?.disconnect();
    void context.close().catch(() => {});
  };
  const fail = (issue: VoiceRecordingIssue) => {
    if (closed) return;
    cancel();
    onIssue(issue);
  };
  function stop() {
    if (closed || !node || stopTimeout !== undefined) return;
    node.port.postMessage("stop");
    stopTimeout = window.setTimeout(() => fail("failed"), 2000);
  }

  const connect = async () => {
    // Resume within the click, while the browser still has user activation.
    const resume = context.resume();
    const module = context.audioWorklet.addModule(processorURL);
    const microphone = navigator.mediaDevices
      .getUserMedia({
        audio: { channelCount: { ideal: 1 } },
      })
      .then((captured) => {
        if (closed) captured.getTracks().forEach((track) => track.stop());
        else {
          stream = captured;
          startTimeout = window.setTimeout(() => fail("failed"), 10000);
        }
        return captured;
      });
    const [, , captured] = await Promise.all([resume, module, microphone]);
    if (closed) return;
    window.clearTimeout(startTimeout);
    const track = captured.getAudioTracks()[0];
    if (track?.readyState !== "live") {
      fail("unavailable");
      return;
    }
    node = new AudioWorkletNode(context, "message-audio", {
      channelCount: 1,
      channelCountMode: "explicit",
      processorOptions: { maxSamples: sampleRate * maxSeconds },
    });
    node.onprocessorerror = () => fail("failed");
    node.port.onmessage = ({
      data,
    }: MessageEvent<{ buffer: ArrayBuffer; bytes: number }>) => {
      if (closed) return;
      cancel();
      if (data.bytes > 0) onRecorded(recordingFile(data.buffer, data.bytes));
      else onIssue("empty");
    };
    track.addEventListener("ended", stop, { once: true });
    context.createMediaStreamSource(captured).connect(node);
    node.connect(context.destination);
    durationTimeout = window.setTimeout(stop, maxSeconds * 1000);
    onStart();
  };
  void connect().catch((error: unknown) => {
    const name = error instanceof DOMException ? error.name : "";
    if (name === "NotAllowedError" || name === "SecurityError")
      fail("permission");
    else if (
      name === "NotFoundError" ||
      name === "NotReadableError" ||
      name === "AbortError"
    )
      fail("unavailable");
    else fail("failed");
  });
  return { stop, cancel };
}

export function useVoiceRecording(
  onRecorded: (file: File) => void,
  onIssue: (issue: VoiceRecordingIssue) => void,
) {
  const active = useRef<ReturnType<typeof startVoiceRecording> | null>(null);
  const [phase, setPhase] = useState<RecordingPhase | null>(null);
  const [seconds, setSeconds] = useState(0);
  const cancel = useCallback(() => {
    active.current?.cancel();
    active.current = null;
    setPhase(null);
  }, []);

  useEffect(() => {
    window.addEventListener("pagehide", cancel);
    return () => {
      window.removeEventListener("pagehide", cancel);
      active.current?.cancel();
    };
  }, [cancel]);
  useEffect(() => {
    if (phase !== "recording") return;
    const start = performance.now();
    const timer = window.setInterval(() => {
      setSeconds(
        Math.min(maxSeconds, Math.floor((performance.now() - start) / 1000)),
      );
    }, 250);
    return () => window.clearInterval(timer);
  }, [phase]);

  const start = () => {
    if (active.current) return;
    if (
      !navigator.mediaDevices?.getUserMedia ||
      typeof AudioContext === "undefined" ||
      typeof AudioWorkletNode === "undefined"
    ) {
      onIssue("unsupported");
      return;
    }
    setSeconds(0);
    setPhase("opening");
    const clear = () => {
      active.current = null;
      setPhase(null);
    };
    const problem = (issue: VoiceRecordingIssue) => {
      clear();
      onIssue(issue);
    };
    try {
      active.current = startVoiceRecording(
        () => setPhase("recording"),
        (file) => {
          clear();
          onRecorded(file);
        },
        problem,
      );
    } catch {
      problem("failed");
    }
  };

  const stop = () => {
    if (phase !== "recording") return;
    setPhase("finishing");
    active.current?.stop();
  };
  return { phase, seconds, start, stop, cancel };
}
