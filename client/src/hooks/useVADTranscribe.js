import { useEffect, useRef, useCallback } from 'react';

const SERVER_URL = import.meta.env.VITE_SERVER_URL || import.meta.env.VITE_API_URL || 'http://localhost:5000';

// ── Adaptive voice detection (same rules as the background agent) ────────────
// A fixed threshold below normal room noise meant a recording started and never
// saw "silence", so nothing was ever transcribed. The threshold now follows the
// measured noise floor, each clip is capped, and short blips are dropped.
const VAD_POLL_MS        = 100;  // check the level every 100 ms
const VAD_MIN_THRESH     = 8;    // never treat anything quieter than this as speech
const VAD_START_MARGIN   = 9;    // speech must be this far above the noise floor…
const VAD_STOP_MARGIN    = 4;    // …and has ended once it falls back near it
const VAD_SILENCE_FRAMES = 8;    // ~800 ms of quiet ends an utterance
const VAD_MIN_VOICED     = 3;    // under 300 ms of speech = a click or bump, ignored
const VAD_MAX_FRAMES     = 80;   // hard cap: 8 s per clip
const VAD_MIN_BYTES      = 200;
const VAD_CALIBRATE_FRAMES = 15; // first 1.5 s: only measure the room, never record
const TTS_TAIL_MS        = 600;  // keep ignoring the mic briefly after CYPHER stops talking

/**
 * useVADTranscribe — browser-independent voice input.
 *
 * Records speech segments with an energy-based VAD and sends them to the
 * server's /api/transcribe (Gemini) endpoint. Each recognised transcript is
 * passed to `onTranscript`.
 *
 * @param {(text: string) => void} onTranscript  called with each transcript
 * @param {boolean} enabled                        start/stop listening
 * @param {() => boolean} isSpeaking               returns true while CYPHER is
 *                                                 talking (its own voice is ignored)
 */
export const useVADTranscribe = (onTranscript, enabled, isSpeaking = () => false) => {
  const streamRef      = useRef(null);
  const ctxRef         = useRef(null);
  const analyserRef    = useRef(null);
  const intervalRef    = useRef(null);
  const recorderRef    = useRef(null);
  const recordingRef   = useRef(false);
  const activeRef      = useRef(false);
  const floorRef       = useRef(null);
  const clipRef        = useRef({ frames: 0, voiced: 0, rmsSum: 0, silence: 0 });
  const ttsUntilRef    = useRef(0);
  const onTranscriptRef = useRef(onTranscript);
  const isSpeakingRef  = useRef(isSpeaking);

  onTranscriptRef.current = onTranscript;
  isSpeakingRef.current   = isSpeaking;

  const handleBlob = useCallback(async (blob, mimeType, meta = {}) => {
    try {
      const base64 = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload  = () => resolve(String(r.result).split(',')[1]);
        r.onerror = reject;
        r.readAsDataURL(blob);
      });

      const res = await fetch(`${SERVER_URL}/api/transcribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audio: base64, mimeType }),
      });
      if (!res.ok) return;

      const { transcript = '' } = await res.json();
      const text = transcript.trim();
      if (text) {
        console.log('[VAD] 📝 Transcript:', text);
        // meta.startedAt = when the user began speaking (transcription is slow)
        onTranscriptRef.current?.(text, meta);
      }
    } catch (e) {
      console.warn('[VAD] Transcription error:', e.message);
    }
  }, []);

  const abortRecording = useCallback(() => {
    recordingRef.current = false;
    const rec = recorderRef.current;
    if (rec) { rec.onstop = null; try { rec.stop(); } catch { /* ignore */ } }
  }, []);

  const stop = useCallback(() => {
    activeRef.current = false;
    if (intervalRef.current) { clearInterval(intervalRef.current); intervalRef.current = null; }
    if (recordingRef.current) abortRecording();
    if (streamRef.current) { streamRef.current.getTracks().forEach(t => t.stop()); streamRef.current = null; }
    if (ctxRef.current) { ctxRef.current.close().catch(() => {}); ctxRef.current = null; }
  }, [abortRecording]);

  const start = useCallback(async () => {
    if (activeRef.current) return;
    activeRef.current = true;

    try {
      streamRef.current = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, sampleRate: 16000 },
        video: false,
      });

      ctxRef.current = new (window.AudioContext || window.webkitAudioContext)();
      const src = ctxRef.current.createMediaStreamSource(streamRef.current);
      analyserRef.current = ctxRef.current.createAnalyser();
      analyserRef.current.fftSize = 512;
      src.connect(analyserRef.current);

      const buf = new Uint8Array(analyserRef.current.frequencyBinCount);
      let logTick = 0;
      const calib = { frames: 0, sum: 0 };
      floorRef.current = null;                   // re-measure the room on every start

      const startRecording = () => {
        const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus' : 'audio/webm';
        const chunks = [];                         // per-recording, so clips never mix
        const rec = new MediaRecorder(streamRef.current, { mimeType: mime });
        rec.ondataavailable = e => { if (e.data.size > 0) chunks.push(e.data); };
        rec.start();
        rec._chunks = chunks;
        rec._startedAt = Date.now();
        recorderRef.current = rec;
        recordingRef.current = true;
        clipRef.current = { frames: 0, voiced: 0, rmsSum: 0, silence: 0 };
      };

      const finishRecording = () => {
        recordingRef.current = false;
        const rec = recorderRef.current;
        const { frames, voiced, rmsSum } = clipRef.current;
        if (frames >= VAD_MAX_FRAMES) {
          // Hit the cap — almost always steady noise. Absorb it into the floor.
          floorRef.current = Math.max(floorRef.current, rmsSum / Math.max(1, frames) - VAD_STOP_MARGIN);
        }
        const startedAt = rec._startedAt;
        rec.onstop = async () => {
          const blob = new Blob(rec._chunks, { type: rec.mimeType });
          if (voiced < VAD_MIN_VOICED || blob.size < VAD_MIN_BYTES) return;
          await handleBlob(blob, rec.mimeType, { startedAt });
        };
        try { rec.stop(); } catch { /* ignore */ }
      };

      intervalRef.current = setInterval(() => {
        if (!activeRef.current) return;

        // Don't record CYPHER's own voice (plus a short tail after it stops).
        if (isSpeakingRef.current?.()) ttsUntilRef.current = Date.now() + TTS_TAIL_MS;
        if (Date.now() < ttsUntilRef.current) {
          if (recordingRef.current) abortRecording();
          return;
        }

        analyserRef.current.getByteFrequencyData(buf);
        const rms = Math.sqrt(buf.reduce((s, v) => s + v * v, 0) / buf.length);

        // Calibrate on the room's real background level before listening.
        if (floorRef.current === null) {
          calib.sum += rms;
          if (++calib.frames < VAD_CALIBRATE_FRAMES) return;
          floorRef.current = calib.sum / calib.frames;
          console.log(`[VAD] Calibrated — room noise level ${floorRef.current.toFixed(1)}`);
        }
        const floor = floorRef.current;
        const startThresh = Math.max(VAD_MIN_THRESH, floor + VAD_START_MARGIN);
        const stopThresh  = Math.max(VAD_MIN_THRESH * 0.75, floor + VAD_STOP_MARGIN);

        if (++logTick % 100 === 0) {
          console.debug(`[VAD] level ${rms.toFixed(1)} · noise floor ${floor.toFixed(1)} · speech above ${startThresh.toFixed(1)}`);
        }

        if (!recordingRef.current) {
          floorRef.current = rms < startThresh
            ? floor * 0.95 + rms * 0.05
            : floor * 0.995 + rms * 0.005;
          if (rms > startThresh) startRecording();
          return;
        }

        const clip = clipRef.current;
        clip.frames++;
        clip.rmsSum += rms;
        if (rms > stopThresh) { clip.voiced++; clip.silence = 0; }
        else clip.silence++;

        if (clip.silence >= VAD_SILENCE_FRAMES || clip.frames >= VAD_MAX_FRAMES) finishRecording();
      }, VAD_POLL_MS);

      console.log('[VAD] ✅ Server-transcription listening active');
    } catch (e) {
      console.error('[VAD] ❌ Failed to start:', e.message);
      activeRef.current = false;
    }
  }, [handleBlob, abortRecording]);

  useEffect(() => {
    if (enabled) start();
    else stop();
    return () => stop();
  }, [enabled, start, stop]);
};
