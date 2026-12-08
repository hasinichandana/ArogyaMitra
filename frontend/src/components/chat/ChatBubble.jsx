import ReactMarkdown from 'react-markdown';
import {
  AlertTriangle,
  Bot,
  Pause,
  Play,
  Square,
  User,
  Volume2,
} from 'lucide-react';

export default function ChatBubble({
  msg,
  ttsState,
  muted,
  onPlaySpeech,
  onPauseSpeech,
  onResumeSpeech,
  onStopSpeech,
  onContinueIncomplete,
}) {
  const isUser = msg.role === 'user';
  const msgKey = String(msg.id || msg.created_at || '');
  const isThisActive = ttsState?.activeId === msgKey;
  const isPlaying = isThisActive && ttsState?.status === 'playing';
  const isPaused = isThisActive && ttsState?.status === 'paused';

  return (
    <div className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}>
      {!isUser && (
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
          <Bot className="h-4 w-4" />
        </div>
      )}

      <div
        className={`max-w-[85%] overflow-x-auto rounded-2xl px-4 py-3 text-sm leading-relaxed ${
          isUser
            ? 'bg-slate-900 text-white'
            : 'border border-slate-200 bg-white text-slate-800 shadow-sm'
        }`}
      >
        {isUser ? (
          <p className="whitespace-pre-wrap">{msg.message}</p>
        ) : (
          <>
            <div className="space-y-2.5 break-words [&_h1]:text-base [&_h1]:font-bold [&_h1]:text-slate-900 [&_h2]:text-sm [&_h2]:font-bold [&_h2]:text-slate-900 [&_h3]:text-sm [&_h3]:font-semibold [&_h3]:text-slate-900 [&_ol]:list-decimal [&_ol]:space-y-1 [&_ol]:pl-5 [&_p]:leading-relaxed [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5 [&_strong]:font-semibold [&_strong]:text-slate-900 [&_code]:rounded [&_code]:bg-slate-100 [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-xs [&_pre]:overflow-x-auto [&_pre]:rounded-xl [&_pre]:bg-slate-900 [&_pre]:p-3 [&_pre]:text-xs [&_pre]:text-slate-100 [&_table]:w-full [&_table]:border-collapse [&_table]:text-xs [&_th]:border [&_th]:border-slate-200 [&_th]:bg-slate-50 [&_th]:px-2.5 [&_th]:py-1.5 [&_th]:text-left [&_td]:border [&_td]:border-slate-200 [&_td]:px-2.5 [&_td]:py-1.5">
              <ReactMarkdown>{msg.message}</ReactMarkdown>
            </div>

            {msg.is_incomplete && (
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-800">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  Response reached the model&apos;s output limit and may be incomplete.
                </span>
                {onContinueIncomplete && (
                  <button
                    type="button"
                    onClick={() => onContinueIncomplete()}
                    className="font-semibold text-amber-900 underline hover:no-underline"
                  >
                    Continue answer
                  </button>
                )}
              </div>
            )}

            {ttsState?.supported && (
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2 text-[11px]">
                {!isThisActive || ttsState.status === 'idle' ? (
                  <button
                    type="button"
                    disabled={muted}
                    onClick={() => onPlaySpeech?.(msgKey, msg.message)}
                    aria-label="Read AI response aloud"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-medium text-slate-700 hover:bg-emerald-50 hover:text-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Play className="h-3 w-3" />
                    <span>{muted ? 'Muted' : 'Listen'}</span>
                  </button>
                ) : (
                  <>
                    {isPlaying ? (
                      <button
                        type="button"
                        onClick={() => onPauseSpeech?.()}
                        aria-label="Pause speech"
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 font-semibold text-emerald-800 hover:bg-emerald-100"
                      >
                        <Pause className="h-3 w-3" />
                        <span>Pause</span>
                      </button>
                    ) : isPaused ? (
                      <button
                        type="button"
                        onClick={() => onResumeSpeech?.()}
                        aria-label="Resume speech"
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 font-semibold text-emerald-800 hover:bg-emerald-100"
                      >
                        <Play className="h-3 w-3" />
                        <span>Resume</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => onStopSpeech?.()}
                      aria-label="Stop speech"
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 font-semibold text-rose-700 hover:bg-rose-100"
                    >
                      <Square className="h-3 w-3" />
                      <span>Stop</span>
                    </button>
                    <span className="inline-flex items-center gap-1 text-emerald-700">
                      <Volume2 className="h-3 w-3 animate-pulse" />
                      {isPlaying ? 'Speaking...' : 'Paused'}
                    </span>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {isUser && (
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-200 text-slate-700">
          <User className="h-4 w-4" />
        </div>
      )}
    </div>
  );
}
