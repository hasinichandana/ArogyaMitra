/**
 * Shared Text-to-Speech (TTS), Markdown speech sanitization, and Voice Command utilities.
 * Keeps browser speech safe (no API keys, no raw Markdown, no overlapping audio).
 */

export function stripMarkdownForSpeech(text) {
  if (!text || typeof text !== 'string') return '';

  let clean = text;
  // Remove fenced code blocks completely so TTS never reads raw code aloud
  clean = clean.replace(/```[\s\S]*?```/g, ' ');
  // Remove inline code backticks while preserving inner words
  clean = clean.replace(/`([^`]*)`/g, '$1');
  // Replace Markdown links [label](url) -> label
  clean = clean.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1');
  // Remove images ![alt](url)
  clean = clean.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
  // Remove Markdown table divider lines and pipes
  clean = clean.replace(/^\|?[\s:-]+\|[\s|:-]*$/gm, ' ');
  clean = clean.replace(/\|/g, ', ');
  // Remove headings (#), blockquotes (>), horizontal rules (--- / ***)
  clean = clean.replace(/^\s{0,3}#{1,6}\s+/gm, '');
  clean = clean.replace(/^\s*>\s?/gm, '');
  clean = clean.replace(/^\s*[-*_]{3,}\s*$/gm, ' ');
  // Remove bullet & numbered list markers smoothly
  clean = clean.replace(/^\s*[-*+]\s+/gm, '');
  clean = clean.replace(/^\s*\d+\.\s+/gm, '');
  // Strip emphasis markers (*, _, ~)
  clean = clean.replace(/(\*\*|__|~~|\*|_)/g, '');
  // Collapse whitespace & punctuation artifacts
  clean = clean.replace(/\s*\n+\s*/g, '. ');
  clean = clean.replace(/\.\s*\./g, '.');
  clean = clean.replace(/\s{2,}/g, ' ').trim();
  return clean;
}

const VOICE_COMMANDS = [
  {
    patterns: [/\bstop voice interaction\b/i, /\bstop listening\b/i, /\bstop voice\b/i, /\bmute voice\b/i],
    command: { type: 'STOP_VOICE', label: 'Stop voice interaction', requiresConfirmation: false },
  },
  {
    patterns: [/\b(?:open|go to|show)\s+(?:the\s+)?dashboard\b/i],
    command: { type: 'NAVIGATE', path: '/dashboard', label: 'Open Dashboard', requiresConfirmation: false },
  },
  {
    patterns: [/\b(?:open|go to|show)\s+(?:the\s+)?workout\s+tracker\b/i, /\b(?:open|go to)\s+workouts\b/i],
    command: { type: 'NAVIGATE', path: '/workouts', label: 'Open Workout Tracker', requiresConfirmation: false },
  },
  {
    patterns: [/\b(?:open|go to|show)\s+(?:the\s+)?nutrition\s+tracker\b/i, /\b(?:open|go to)\s+nutrition\b/i],
    command: { type: 'NAVIGATE', path: '/nutrition', label: 'Open Nutrition Tracker', requiresConfirmation: false },
  },
  {
    patterns: [/\b(?:open|go to|show)\s+(?:the\s+)?(?:meal|diet)\s+planner\b/i],
    command: { type: 'NAVIGATE', path: '/diet-plans', label: 'Open Meal Planner', requiresConfirmation: false },
  },
  {
    patterns: [/\b(?:open|go to|show)\s+(?:the\s+)?ai\s+mentor\b/i, /\b(?:open|go to)\s+mentor\b/i],
    command: { type: 'NAVIGATE', path: '/chat', label: 'Open AI Mentor', requiresConfirmation: false },
  },
  {
    patterns: [/\blog\s+(?:my\s+)?water\b/i, /\badd\s+water\b/i],
    command: {
      type: 'LOG_WATER',
      amount_ml: 250,
      label: 'Log 250 ml of water to hydration tracker',
      requiresConfirmation: true,
    },
  },
  {
    patterns: [/\bstart\s+(?:a\s+|my\s+)?workout\b/i, /\bbegin\s+workout\b/i],
    command: {
      type: 'START_WORKOUT',
      path: '/workouts',
      label: 'Start a workout session in Workout Tracker',
      requiresConfirmation: true,
    },
  },
];

export function parseVoiceCommand(transcript) {
  const cleaned = String(transcript || '').trim();
  if (!cleaned) return null;
  for (const entry of VOICE_COMMANDS) {
    if (entry.patterns.some((rx) => rx.test(cleaned))) {
      return { ...entry.command, rawTranscript: cleaned };
    }
  }
  return null;
}

class SpeechController {
  constructor() {
    this.listeners = new Set();
    this.state = {
      supported: typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance !== 'undefined',
      status: 'idle', // 'idle' | 'playing' | 'paused'
      activeId: null,
      error: '',
    };
    this.sessionToken = 0;
  }

  getState() {
    return { ...this.state };
  }

  subscribe(fn) {
    this.listeners.add(fn);
    fn(this.getState());
    return () => this.listeners.delete(fn);
  }

  _emit(partial) {
    this.state = { ...this.state, ...partial };
    const snapshot = this.getState();
    this.listeners.forEach((fn) => fn(snapshot));
  }

  _selectEnglishVoice() {
    if (typeof window === 'undefined' || !window.speechSynthesis) return null;
    const voices = window.speechSynthesis.getVoices() || [];
    return (
      voices.find((v) => v.lang === 'en-IN') ||
      voices.find((v) => v.lang === 'en-US') ||
      voices.find((v) => v.lang?.toLowerCase().startsWith('en')) ||
      null
    );
  }

  speak(id, rawText) {
    if (!this.state.supported) {
      this._emit({ error: 'Text-to-Speech is not supported in this browser.', status: 'idle', activeId: null });
      return false;
    }

    const spokenText = stripMarkdownForSpeech(rawText);
    if (!spokenText) {
      this._emit({ error: 'Nothing readable to speak.', status: 'idle', activeId: null });
      return false;
    }

    // Cancel any ongoing speech first to guarantee zero overlapping playback
    window.speechSynthesis.cancel();
    this.sessionToken += 1;
    const myToken = this.sessionToken;

    const utterance = new window.SpeechSynthesisUtterance(spokenText);
    const voice = this._selectEnglishVoice();
    if (voice) utterance.voice = voice;
    utterance.lang = voice?.lang || 'en-US';
    utterance.rate = 1.0;
    utterance.pitch = 1.0;

    utterance.onstart = () => {
      if (this.sessionToken !== myToken) return;
      this._emit({ status: 'playing', activeId: id, error: '' });
    };
    utterance.onpause = () => {
      if (this.sessionToken !== myToken) return;
      this._emit({ status: 'paused', activeId: id });
    };
    utterance.onresume = () => {
      if (this.sessionToken !== myToken) return;
      this._emit({ status: 'playing', activeId: id });
    };
    utterance.onend = () => {
      if (this.sessionToken !== myToken) return;
      this._emit({ status: 'idle', activeId: null });
    };
    utterance.onerror = () => {
      if (this.sessionToken !== myToken) return;
      this._emit({ status: 'idle', activeId: null, error: 'Speech playback interrupted.' });
    };

    this._emit({ status: 'playing', activeId: id, error: '' });
    window.speechSynthesis.speak(utterance);
    return true;
  }

  pause() {
    if (!this.state.supported) return;
    if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
      window.speechSynthesis.pause();
      this._emit({ status: 'paused' });
    }
  }

  resume() {
    if (!this.state.supported) return;
    if (window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
      this._emit({ status: 'playing' });
    }
  }

  stop() {
    this.sessionToken += 1;
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    this._emit({ status: 'idle', activeId: null });
  }
}

export const ttsController = new SpeechController();
