import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Pure helper to merge finalized transcript segments and interim speech
 * without duplicating adjacent words. Exported for unit testing.
 */
export function combineLiveTranscript(finalText, interimText) {
  const a = String(finalText || '').trim();
  const b = String(interimText || '').trim();
  if (!a) return b;
  if (!b) return a;
  const aWords = a.split(/\s+/);
  const bWords = b.split(/\s+/);
  // Avoid overlapping suffix/prefix duplication across SpeechRecognition result boundaries
  let overlap = 0;
  const maxCheck = Math.min(aWords.length, bWords.length);
  for (let len = maxCheck; len >= 1; len -= 1) {
    const tail = aWords.slice(-len).join(' ').toLowerCase();
    const head = bWords.slice(0, len).join(' ').toLowerCase();
    if (tail === head) {
      overlap = len;
      break;
    }
  }
  return [...aWords, ...bWords.slice(overlap)].join(' ').trim();
}

/**
 * Shared microphone hook supporting:
 * 1) Real-time continuous live transcription via Browser SpeechRecognition (interimResults=true)
 * 2) Post-recording audio capture + Groq Whisper fallback when SpeechRecognition is absent
 * Preserves cleanup, permission denial handling, and concurrent-session guards.
 */
export function useVoiceRecorder({
  onTranscript,
  onInterimTranscript,
  transcribeAudio,
  preferLiveSpeech = true,
}) {
  const mediaRecorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const cancelledRef = useRef(false);
  const userStoppedRef = useRef(false);
  const speechRef = useRef(null);
  const finalBufferRef = useRef('');
  const lastInterimRef = useRef('');
  const restartCountRef = useRef(0);

  const [status, setStatus] = useState('idle'); // 'idle' | 'recording' | 'processing'
  const [recognitionMode, setRecognitionMode] = useState('idle'); // 'live_speech' | 'whisper_fallback'
  const [interimText, setInterimText] = useState('');
  const [error, setError] = useState('');

  const releaseResources = useCallback(() => {
    if (speechRef.current) {
      try {
        speechRef.current.onresult = null;
        speechRef.current.onerror = null;
        speechRef.current.onend = null;
        speechRef.current.abort?.();
        speechRef.current.stop?.();
      } catch {
        // ignore cleanup error
      }
      speechRef.current = null;
    }

    if (mediaRecorderRef.current) {
      try {
        if (mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch {
        // ignore cleanup error
      }
      mediaRecorderRef.current = null;
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    chunksRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      userStoppedRef.current = true;
      releaseResources();
    };
  }, [releaseResources]);

  const cancelRecording = useCallback(() => {
    cancelledRef.current = true;
    userStoppedRef.current = true;
    finalBufferRef.current = '';
    lastInterimRef.current = '';
    setInterimText('');
    releaseResources();
    setStatus('idle');
    setRecognitionMode('idle');
    setError('');
  }, [releaseResources]);

  const stopRecording = useCallback(() => {
    cancelledRef.current = false;
    userStoppedRef.current = true;

    if (speechRef.current) {
      const combined = combineLiveTranscript(finalBufferRef.current, lastInterimRef.current);
      try {
        speechRef.current.stop();
      } catch {
        // ignore
      }
      speechRef.current = null;
      setInterimText('');
      setStatus('idle');
      setRecognitionMode('idle');
      if (combined) {
        onTranscript?.({ raw_transcript: combined, mode: 'live_speech' });
      }
      return;
    }

    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      setStatus('processing');
      mediaRecorderRef.current.stop();
    } else {
      releaseResources();
      setStatus('idle');
      setRecognitionMode('idle');
    }
  }, [onTranscript, releaseResources]);

  const startLiveSpeechRecognition = useCallback(
    (SpeechRec) => {
      const rec = new SpeechRec();
      rec.lang = 'en-IN';
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      speechRef.current = rec;
      finalBufferRef.current = '';
      lastInterimRef.current = '';
      restartCountRef.current = 0;
      setInterimText('');
      setRecognitionMode('live_speech');
      setStatus('recording');

      rec.onresult = (event) => {
        if (cancelledRef.current) return;
        let currentInterim = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const chunk = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            finalBufferRef.current = combineLiveTranscript(finalBufferRef.current, chunk);
          } else {
            currentInterim = combineLiveTranscript(currentInterim, chunk);
          }
        }
        lastInterimRef.current = currentInterim;
        const fullLive = combineLiveTranscript(finalBufferRef.current, currentInterim);
        setInterimText(currentInterim);
        onInterimTranscript?.({
          fullText: fullLive,
          finalText: finalBufferRef.current,
          interimText: currentInterim,
        });
      };

      rec.onerror = (event) => {
        const errCode = String(event?.error || '').toLowerCase();
        if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
          userStoppedRef.current = true;
          releaseResources();
          setStatus('idle');
          setRecognitionMode('idle');
          setError('Microphone permission was denied. Allow mic access or type below.');
          return;
        }
        if (errCode === 'no-speech' || errCode === 'network') {
          // Recoverable pause while recording — handled cleanly in onend
          return;
        }
        userStoppedRef.current = true;
        releaseResources();
        setStatus('idle');
        setRecognitionMode('idle');
        setError('Live speech capture stopped due to a microphone error. You can edit text below.');
      };

      rec.onend = () => {
        if (!cancelledRef.current && !userStoppedRef.current && speechRef.current && restartCountRef.current < 3) {
          restartCountRef.current += 1;
          try {
            rec.start();
            return;
          } catch {
            // Fall through to finish cleanly
          }
        }
        speechRef.current = null;
        if (!userStoppedRef.current && !cancelledRef.current) {
          const combined = combineLiveTranscript(finalBufferRef.current, lastInterimRef.current);
          setInterimText('');
          setStatus('idle');
          setRecognitionMode('idle');
          if (combined) {
            onTranscript?.({ raw_transcript: combined, mode: 'live_speech' });
          }
        }
      };

      try {
        rec.start();
      } catch {
        speechRef.current = null;
        setStatus('idle');
        setRecognitionMode('idle');
        setError('Could not start live microphone recognition.');
      }
    },
    [onInterimTranscript, onTranscript, releaseResources]
  );

  const startRecording = useCallback(async () => {
    if (status !== 'idle') return;
    setError('');
    cancelledRef.current = false;
    userStoppedRef.current = false;

    const SpeechRec =
      typeof window !== 'undefined' &&
      (window.SpeechRecognition || window.webkitSpeechRecognition);

    if (preferLiveSpeech && SpeechRec) {
      startLiveSpeechRecognition(SpeechRec);
      return;
    }

    // Fallback to MediaRecorder -> backend Groq Whisper transcription (post-recording)
    const canRecordAudio =
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices?.getUserMedia) &&
      typeof window !== 'undefined' &&
      typeof window.MediaRecorder !== 'undefined' &&
      typeof transcribeAudio === 'function';

    if (!canRecordAudio) {
      setError('Microphone recording is unsupported in this browser (use HTTPS or localhost in Chrome/Edge/Firefox).');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (cancelledRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';

      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        releaseResources();
        setStatus('idle');
        setRecognitionMode('idle');
        setError('Audio recording encountered a device error.');
      };
      recorder.onstop = async () => {
        const recordedChunks = [...chunksRef.current];
        const wasCancelled = cancelledRef.current;
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop());
          streamRef.current = null;
        }
        mediaRecorderRef.current = null;
        chunksRef.current = [];

        if (wasCancelled || recordedChunks.length === 0) {
          setStatus('idle');
          setRecognitionMode('idle');
          return;
        }

        const blob = new Blob(recordedChunks, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size === 0) {
          setStatus('idle');
          setRecognitionMode('idle');
          setError('No audio was captured. Speak clearly near the microphone.');
          return;
        }

        setStatus('processing');
        try {
          const result = await transcribeAudio(blob);
          if (!cancelledRef.current) {
            onTranscript?.({ ...result, mode: 'whisper_fallback' });
          }
        } catch (err) {
          if (!cancelledRef.current) {
            setError(err?.message || 'Whisper transcription failed. Type your text below.');
          }
        } finally {
          if (!cancelledRef.current) {
            setStatus('idle');
            setRecognitionMode('idle');
          }
        }
      };

      recorder.start();
      setRecognitionMode('whisper_fallback');
      setStatus('recording');
    } catch (err) {
      releaseResources();
      setStatus('idle');
      setRecognitionMode('idle');
      const msg = String(err?.name || err?.message || '').toLowerCase();
      if (msg.includes('notallowed') || msg.includes('permission') || msg.includes('denied')) {
        setError('Microphone permission was denied. Allow mic access in browser settings or type instead.');
      } else {
        setError('Microphone is unavailable on this device. You can type your input directly.');
      }
    }
  }, [onTranscript, preferLiveSpeech, releaseResources, startLiveSpeechRecognition, status, transcribeAudio]);

  return {
    status,
    recognitionMode,
    interimText,
    isRecording: status === 'recording',
    isProcessing: status === 'processing',
    isLiveSpeechSupported:
      typeof window !== 'undefined' &&
      Boolean(window.SpeechRecognition || window.webkitSpeechRecognition),
    error,
    clearError: () => setError(''),
    startRecording,
    stopRecording,
    cancelRecording,
  };
}
