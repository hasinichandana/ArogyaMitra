import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BatteryLow,
  Bot,
  Flame,
  History,
  Loader2,
  MessageSquarePlus,
  Mic,
  MicOff,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { aiService } from '../services/aiService';
import { useVoiceRecorder } from '../hooks/useVoiceRecorder';
import { ttsController } from '../utils/voiceUtils';
import { formatDate } from '../utils/formatters';
import { Alert, Badge, Button, Card, Spinner } from '../components/common/UI';
import ChatBubble from '../components/chat/ChatBubble';

const SUGGESTED_PROMPTS = [
  'Create a beginner workout plan.',
  'Suggest affordable high-protein foods.',
  'Help me improve my workout consistency.',
  "Explain today's workout.",
  'Give me a weekly fitness summary.',
];

const ENERGY_MODES = [
  { id: 'normal', label: 'Normal Day', desc: 'Full goal momentum' },
  { id: 'low_energy', label: 'Low Energy', desc: 'Gentle 15-20 min recovery' },
  { id: 'missed_workout', label: 'Missed Workout', desc: 'Guilt-free restart plan' },
];

export default function ChatPage() {
  const [activeTab, setActiveTab] = useState('chat'); // 'chat' | 'coach'
  const [conversations, setConversations] = useState([]);
  const [activeConvId, setActiveConvId] = useState(null);
  const [sourcesByMsgId, setSourcesByMsgId] = useState({});
  const [input, setInput] = useState('');

  const [loadingHistory, setLoadingHistory] = useState(true);
  const [sending, setSending] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');

  const [energyMode, setEnergyMode] = useState('normal');
  const [coachingNote, setCoachingNote] = useState(null);
  const [coachHistory, setCoachHistory] = useState([]);
  const [loadingCoach, setLoadingCoach] = useState(false);
  const [loadingCoachHistory, setLoadingCoachHistory] = useState(false);

  const [voiceDraftPending, setVoiceDraftPending] = useState(false);
  const [muted, setMuted] = useState(false);
  const [ttsState, setTtsState] = useState(() => ttsController.getState());

  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);

  const voiceRecorder = useVoiceRecorder({
    transcribeAudio: async (blob) => {
      const res = await aiService.transcribeChatAudio(blob);
      return { raw_transcript: res.data?.transcript || '' };
    },
    onTranscript: (result) => {
      const spoken = String(result?.raw_transcript || '').trim();
      if (spoken) {
        setInput(spoken);
        setVoiceDraftPending(true);
        setTimeout(() => inputRef.current?.focus(), 50);
      }
    },
  });

  useEffect(() => {
    const unsub = ttsController.subscribe(setTtsState);
    return () => {
      unsub();
      ttsController.stop();
    };
  }, []);

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const res = await aiService.getChatHistory();
      const list = res.data || [];
      setConversations(list);
      if (list.length > 0 && !activeConvId) {
        setActiveConvId(list[0].id);
      }
    } catch (err) {
      setError(err?.message || 'Failed to load chat conversations.');
    } finally {
      setLoadingHistory(false);
    }
  }, [activeConvId]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const loadCoachHistory = useCallback(async () => {
    setLoadingCoachHistory(true);
    try {
      const res = await aiService.getCoachingHistory();
      const rows = res.data || [];
      setCoachHistory(rows);
      if (rows.length > 0 && !coachingNote) {
        setCoachingNote(rows[0]);
      }
    } catch {
      // ignore if empty
    } finally {
      setLoadingCoachHistory(false);
    }
  }, [coachingNote]);

  useEffect(() => {
    loadCoachHistory();
  }, [loadCoachHistory]);

  const handleGenerateCoaching = async () => {
    setLoadingCoach(true);
    setError('');
    try {
      const res = await aiService.generateCoaching({
        energy_mode: energyMode,
        recommendation_type: 'daily',
      });
      setCoachingNote(res.data);
      setCoachHistory((prev) => [res.data, ...prev]);
    } catch (err) {
      setError(err?.message || 'Unable to generate daily AI coaching.');
    } finally {
      setLoadingCoach(false);
    }
  };

  const activeConversation =
    conversations.find((c) => c.id === activeConvId) || null;

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeConversation?.messages?.length, sending]);

  const handleNewConversation = async () => {
    setCreating(true);
    setError('');
    try {
      const res = await aiService.createConversation('Fitness Coaching Chat');
      const created = { ...res.data, messages: [] };
      setConversations((prev) => [created, ...prev]);
      setActiveConvId(created.id);
    } catch (err) {
      setError(err?.message || 'Could not start a new conversation.');
    } finally {
      setCreating(false);
    }
  };

  const sendMessageText = async (text) => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    setError('');
    setInput('');
    setVoiceDraftPending(false);
    setSending(true);
    ttsController.stop();

    try {
      const res = await aiService.sendMessage({
        message: trimmed,
        conversation_id: activeConvId,
        include_rag: true,
      });

      const payload = res.data;
      const targetConvId = payload.conversation_id;
      const assistantMsg = {
        ...payload.assistant_message,
        is_incomplete: Boolean(payload.is_incomplete),
      };

      if (payload.retrieved_sources?.length && assistantMsg?.id) {
        setSourcesByMsgId((prev) => ({
          ...prev,
          [assistantMsg.id]: payload.retrieved_sources,
        }));
      }

      setConversations((prev) => {
        const exists = prev.some((c) => c.id === targetConvId);
        if (!exists) {
          const newConv = {
            id: targetConvId,
            title: payload.conversation_title || trimmed.slice(0, 50),
            created_at: new Date().toISOString(),
            messages: [payload.user_message, assistantMsg],
          };
          return [newConv, ...prev];
        }
        return prev.map((c) =>
          c.id === targetConvId
            ? {
                ...c,
                messages: [
                  ...(c.messages || []),
                  payload.user_message,
                  assistantMsg,
                ],
              }
            : c
        );
      });
      setActiveConvId(targetConvId);
    } catch (err) {
      setError(
        err?.message || 'Unable to reach AI Fitness Mentor. Please retry.'
      );
      setInput(trimmed);
    } finally {
      setSending(false);
    }
  };

  const handleFormSubmit = (e) => {
    e.preventDefault();
    sendMessageText(input);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            AI Fitness Mentor & Motivational Coach
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Personalized coaching grounded in your live fitness telemetry and RAG
            exercise & nutrition knowledge base.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
            <button
              type="button"
              onClick={() => setActiveTab('chat')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                activeTab === 'chat'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              Mentor Chat
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('coach')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                activeTab === 'coach'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              Motivational Coach
            </button>
          </div>
          {activeTab === 'chat' && (
            <>
              <button
                type="button"
                onClick={() => {
                  const nextMuted = !muted;
                  setMuted(nextMuted);
                  if (nextMuted) ttsController.stop();
                }}
                aria-label={muted ? 'Unmute speech playback' : 'Mute speech playback'}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  muted
                    ? 'border-rose-200 bg-rose-50 text-rose-700'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5 text-emerald-600" />}
                <span>{muted ? 'Speech Muted' : 'Voice Output On'}</span>
              </button>
              <Button onClick={handleNewConversation} loading={creating} size="sm">
                <MessageSquarePlus className="h-4 w-4" />
                New Conversation
              </Button>
            </>
          )}
        </div>
      </div>

      <Alert
        type="error"
        message={error || voiceRecorder.error || ttsState.error}
        onDismiss={() => {
          setError('');
          voiceRecorder.clearError();
        }}
      />

      {activeTab === 'coach' ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <Card className="lg:col-span-7 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Adaptive Daily Coaching
                </h2>
                <p className="text-xs text-slate-500">
                  Select how you feel today — recommendations are grounded in your real logs.
                </p>
              </div>
              <Button onClick={handleGenerateCoaching} loading={loadingCoach} size="sm">
                <Sparkles className="h-4 w-4" />
                {loadingCoach ? 'Personalizing...' : 'Generate Daily Coach Plan'}
              </Button>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-3">
              {ENERGY_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setEnergyMode(m.id)}
                  className={`rounded-xl border p-3 text-left transition-colors ${
                    energyMode === m.id
                      ? 'border-emerald-500 bg-emerald-50/70'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                    {m.id === 'normal' ? (
                      <Flame className="h-3.5 w-3.5 text-emerald-600" />
                    ) : m.id === 'low_energy' ? (
                      <BatteryLow className="h-3.5 w-3.5 text-amber-600" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5 text-sky-600" />
                    )}
                    <span>{m.label}</span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">{m.desc}</p>
                </button>
              ))}
            </div>

            {coachingNote ? (
              <div className="space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-slate-900">
                    {coachingNote.title}
                  </h3>
                  <Badge tone="emerald">
                    {coachingNote.energy_mode?.replace('_', ' ') || 'normal'}
                  </Badge>
                </div>
                <p className="text-sm leading-relaxed text-slate-700">
                  {coachingNote.message}
                </p>

                {coachingNote.action_plan &&
                  Object.keys(coachingNote.action_plan).length > 0 && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      {Object.entries(coachingNote.action_plan).map(([key, val]) => (
                        <div
                          key={key}
                          className="rounded-xl border border-slate-200/80 bg-white p-3"
                        >
                          <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                            {key.replace('_', ' ')}
                          </p>
                          <p className="mt-1 text-xs text-slate-700">{String(val)}</p>
                        </div>
                      ))}
                    </div>
                  )}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500">
                Choose an energy mode and click &quot;Generate Daily Coach Plan&quot; to get tailored coaching from your workouts, nutrition, water, sleep, and step metrics.
              </div>
            )}
          </Card>

          <Card className="lg:col-span-5">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-emerald-600" />
              <h2 className="text-base font-bold text-slate-900">
                Recommendation History ({coachHistory.length})
              </h2>
            </div>
            {loadingCoachHistory ? (
              <Spinner label="Loading coaching notes..." />
            ) : coachHistory.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">
                No coaching recommendations generated yet.
              </p>
            ) : (
              <div className="mt-3 max-h-[500px] space-y-2.5 overflow-y-auto pr-1">
                {coachHistory.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setCoachingNote(item)}
                    className={`w-full rounded-xl border p-3 text-left transition-colors ${
                      coachingNote?.id === item.id
                        ? 'border-emerald-500 bg-emerald-50/70'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-sm font-semibold text-slate-900">
                        {item.title}
                      </p>
                      <Badge tone="slate">
                        {item.energy_mode?.replace('_', ' ') || 'daily'}
                      </Badge>
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs text-slate-600">
                      {item.message}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-400">
                      {formatDate(item.created_at)}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </Card>
        </div>
      ) : (
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Conversations Sidebar */}
        <Card className="lg:col-span-4 xl:col-span-3" padding="p-4">
          <h2 className="text-sm font-bold text-slate-900">
            Chat History ({conversations.length})
          </h2>
          {loadingHistory ? (
            <Spinner label="Loading chats..." />
          ) : conversations.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500">
              No chats yet. Send a message or click a suggested prompt to start.
            </p>
          ) : (
            <div className="mt-3 max-h-[520px] space-y-2 overflow-y-auto pr-1">
              {conversations.map((conv) => (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => setActiveConvId(conv.id)}
                  className={`w-full rounded-xl border p-3 text-left transition-colors ${
                    conv.id === activeConvId
                      ? 'border-emerald-500 bg-emerald-50/70'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <p className="truncate text-sm font-semibold text-slate-900">
                    {conv.title}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {(conv.messages || []).length} messages •{' '}
                    {formatDate(conv.created_at)}
                  </p>
                </button>
              ))}
            </div>
          )}
        </Card>

        {/* Chat Thread */}
        <Card
          className="flex h-[620px] flex-col lg:col-span-8 xl:col-span-9"
          padding="p-0"
        >
          {/* Suggested Prompts */}
          <div className="border-b border-slate-100 bg-slate-50/70 px-4 py-3">
            <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
              <span>Suggested Prompts</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {SUGGESTED_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={sending}
                  onClick={() => sendMessageText(prompt)}
                  className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-800 disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>

          {/* Scrollable Messages */}
          <div className="flex-1 space-y-4 overflow-y-auto p-5">
            {!activeConversation ||
            (activeConversation.messages || []).length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
                  <Bot className="h-6 w-6" />
                </div>
                <h3 className="mt-3 text-base font-bold text-slate-900">
                  Ask ArogyaMitra anything about training or nutrition
                </h3>
                <p className="mt-1 max-w-md text-xs text-slate-500">
                  General wellness coaching only — never medical diagnosis. Try
                  one of the suggested prompts above or type your own question.
                </p>
              </div>
            ) : (
              (activeConversation.messages || []).map((msg) => (
                <ChatBubble
                  key={msg.id}
                  msg={msg}
                  sources={sourcesByMsgId[msg.id]}
                  ttsState={ttsState}
                  muted={muted}
                  onPlaySpeech={(id, text) => !muted && ttsController.speak(id, text)}
                  onPauseSpeech={() => ttsController.pause()}
                  onResumeSpeech={() => ttsController.resume()}
                  onStopSpeech={() => ttsController.stop()}
                  onContinueIncomplete={() =>
                    sendMessageText('Continue directly from where you stopped and finish the remaining response.')
                  }
                />
              ))
            )}

            {sending && (
              <div className="flex items-center gap-3">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-600 text-white">
                  <Bot className="h-4 w-4" />
                </div>
                <div className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-medium text-slate-500 shadow-sm">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-600" />
                  <span>ArogyaMitra is retrieving knowledge and thinking...</span>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Voice Recording / Transcript Review Indicator */}
          {(voiceRecorder.isRecording || voiceRecorder.isProcessing || voiceDraftPending || ttsState.status !== 'idle') && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-emerald-50/70 px-4 py-2 text-xs">
              <div className="flex items-center gap-2">
                {voiceRecorder.isRecording && (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-rose-700">
                    <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-rose-600" />
                    Listening... speak clearly, then click Stop.
                  </span>
                )}
                {voiceRecorder.isProcessing && (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-amber-800">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Transcribing with Whisper...
                  </span>
                )}
                {!voiceRecorder.isRecording && !voiceRecorder.isProcessing && voiceDraftPending && (
                  <span className="font-semibold text-emerald-800">
                    Recognized speech ready — review/edit your text below before clicking Send.
                  </span>
                )}
                {ttsState.status === 'playing' && (
                  <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                    <Volume2 className="h-3.5 w-3.5 animate-pulse" />
                    Speaking response...
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {(voiceRecorder.isRecording || voiceRecorder.isProcessing) && (
                  <button
                    type="button"
                    onClick={voiceRecorder.cancelRecording}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 font-semibold text-rose-700 hover:bg-rose-50"
                  >
                    <X className="h-3.5 w-3.5" />
                    Cancel
                  </button>
                )}
                {voiceDraftPending && !voiceRecorder.isRecording && !voiceRecorder.isProcessing && (
                  <button
                    type="button"
                    onClick={() => {
                      setInput('');
                      setVoiceDraftPending(false);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <X className="h-3.5 w-3.5" />
                    Clear Text
                  </button>
                )}
                {ttsState.status !== 'idle' && (
                  <button
                    type="button"
                    onClick={() => ttsController.stop()}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Square className="h-3 w-3" />
                    Stop Audio
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Input Bar */}
          <form
            onSubmit={handleFormSubmit}
            className="flex items-center gap-2 border-t border-slate-200 bg-white p-4"
          >
            {voiceRecorder.isRecording ? (
              <Button
                type="button"
                variant="danger"
                onClick={voiceRecorder.stopRecording}
                aria-label="Stop voice recording"
              >
                <MicOff className="h-4 w-4" />
                <span className="hidden sm:inline">Stop</span>
              </Button>
            ) : (
              <Button
                type="button"
                variant="secondary"
                disabled={sending || voiceRecorder.isProcessing}
                onClick={voiceRecorder.startRecording}
                aria-label="Record voice question"
                title="Speak your fitness or nutrition question"
              >
                <Mic className="h-4 w-4 text-emerald-600" />
                <span className="hidden sm:inline">Speak</span>
              </Button>
            )}
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                if (!e.target.value.trim()) setVoiceDraftPending(false);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && voiceDraftPending) {
                  setInput('');
                  setVoiceDraftPending(false);
                }
              }}
              disabled={sending}
              aria-label="Message AI Fitness Mentor"
              placeholder="Ask or speak about squat depth, high-protein budget meals, or recovery..."
              className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
            <Button type="submit" disabled={!input.trim() || sending || voiceRecorder.isRecording}>
              <Send className="h-4 w-4" />
              <span className="hidden sm:inline">Send</span>
            </Button>
          </form>
        </Card>
      </div>
      )}
    </div>
  );
}
