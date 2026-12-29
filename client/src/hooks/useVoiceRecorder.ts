/**
 * Recording a voice note with the browser's MediaRecorder. The result is a plain audio File: in a
 * message, sent like any attachment, encrypted here (services/dm sendFile); on the Create page, added
 * to a post as any other sound is (services/postUploads).
 */
import { useCallback, useEffect, useRef, useState } from "react";

/** Longest note: past this the recording stops on its own. */
export const MAX_VOICE_SECONDS = 5 * 60;

const PREFERRED = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus", "audio/webm"];

export function voiceMimeType(from = PREFERRED): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  return from.find((t) => MediaRecorder.isTypeSupported?.(t));
}

export function canRecordVoice(from?: string[]): boolean {
  return typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && !!voiceMimeType(from);
}

const EXTENSION: Record<string, string> = { "audio/webm": "webm", "audio/mp4": "m4a", "audio/ogg": "ogg" };

export type VoiceState = "idle" | "starting" | "recording";

/** `onLimit`: the note reached `most` seconds — finish it (usually: stop and send). `types`: the first this browser has. */
export function useVoiceRecorder({
  onLimit,
  most = MAX_VOICE_SECONDS,
  types,
}: { onLimit?: () => void; most?: number; types?: string[] } = {}) {
  const [state, setState] = useState<VoiceState>("idle");
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const finish = useRef<((file: File | null) => void) | null>(null);
  const ticker = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const limit = useRef(onLimit);
  limit.current = onLimit;
  /** Bumped by cancel and unmount: a start still waiting on the microphone prompt must not go on. */
  const generation = useRef(0);

  const release = useCallback(() => {
    if (ticker.current !== undefined) clearInterval(ticker.current);
    ticker.current = undefined;
    recorder.current?.stream.getTracks().forEach((t) => t.stop());
    recorder.current = null;
    setState("idle");
    setSeconds(0);
  }, []);

  const start = useCallback(async () => {
    const mime = voiceMimeType(types);
    if (!mime) return setError("This browser can't record audio.");
    setError(null);
    setState("starting");
    const mine = ++generation.current;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      if (mine === generation.current) setState("idle");
      return setError("Microphone access was blocked.");
    }
    // Discarded, or the chat closed, while the permission prompt was up: never record.
    if (mine !== generation.current) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    const rec = new MediaRecorder(stream, { mimeType: mime });
    chunks.current = [];
    rec.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
    rec.onstop = () => {
      const base = mime.split(";")[0];
      const blob = new Blob(chunks.current, { type: base });
      const file = blob.size
        ? new File([blob], `voice-${new Date().toISOString().replace(/[:.]/g, "-")}.${EXTENSION[base] ?? "audio"}`, {
            type: base,
          })
        : null;
      finish.current?.(file);
      finish.current = null;
    };
    recorder.current = rec;
    rec.start(250);
    setState("recording");
    const began = Date.now();
    ticker.current = setInterval(() => {
      const s = Math.floor((Date.now() - began) / 1000);
      setSeconds(s);
      if (s >= most && ticker.current !== undefined) {
        clearInterval(ticker.current);
        ticker.current = undefined;
        limit.current?.();
      }
    }, 250);
  }, [most, types]);

  /** Stop and hand back the recording (null when there was nothing). */
  const stop = useCallback(
    () =>
      new Promise<File | null>((resolve) => {
        const rec = recorder.current;
        if (!rec || rec.state === "inactive") return resolve(null);
        finish.current = (file) => {
          release();
          resolve(file);
        };
        rec.stop();
      }),
    [release],
  );

  const cancel = useCallback(() => {
    generation.current++;
    finish.current = null;
    if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
    release();
  }, [release]);

  useEffect(() => cancel, [cancel]);

  return { state, seconds, error, start, stop, cancel };
}
