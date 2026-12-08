import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import {
  Activity,
  Check,
  CheckCircle2,
  Clock,
  Droplets,
  Dumbbell,
  Edit3,
  Flame,
  Footprints,
  Loader2,
  Mic,
  MicOff,
  Moon,
  RefreshCw,
  Salad,
  Save,
  Send,
  Sparkles,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { aiService } from '../../services/aiService';
import { nutritionService } from '../../services/nutritionService';
import { wellnessService } from '../../services/wellnessService';
import { workoutService } from '../../services/workoutService';
import { useVoiceRecorder } from '../../hooks/useVoiceRecorder';
import { ttsController } from '../../utils/voiceUtils';
import { formatCurrencyINR, formatGoalLabel } from '../../utils/formatters';
import { getExerciseImageUrl } from '../../utils/imageMapper';
import SmartImage from '../common/SmartImage';
import { Alert, Badge, Button, Modal } from '../common/UI';

const STATE_LABELS = {
  ready: 'Ready to listen',
  recording: 'Recording',
  transcribing: 'Transcribing speech...',
  transcript_ready: 'Transcript ready — review or edit before executing',
  understanding: 'Understanding request...',
  executing: 'Executing request...',
  result: 'Result displayed',
  error: 'Error',
};

export default function VoiceCommandBar() {
  const navigate = useNavigate();

  const [panelOpen, setPanelOpen] = useState(false);
  const [uiState, setUiState] = useState('ready');
  const [transcript, setTranscript] = useState('');
  const [response, setResponse] = useState(null);
  const [conversationContext, setConversationContext] = useState(null);
  const [turns, setTurns] = useState([]);
  const [errorMsg, setErrorMsg] = useState('');
  const [actionMsg, setActionMsg] = useState('');
  const [savingAction, setSavingAction] = useState(false);

  // Editable states for preview results before confirmation
  const [editingWorkoutParams, setEditingWorkoutParams] = useState(false);
  const [workoutEditForm, setWorkoutEditForm] = useState({
    days: 4,
    duration_minutes: 45,
    experience_level: 'beginner',
    goal: 'general_fitness',
  });
  const [editableFoodItems, setEditableFoodItems] = useState([]);
  const [editableFoodMeal, setEditableFoodMeal] = useState('snack');
  const [activeDietDay, setActiveDietDay] = useState(0);
  const [ttsState, setTtsState] = useState(() => ttsController.getState());

  const executingRef = useRef(false);
  const transcriptInputRef = useRef(null);

  useEffect(() => {
    const unsub = ttsController.subscribe(setTtsState);
    return () => unsub();
  }, []);

  const executeTranscript = async (textToRun, overrideContext = undefined) => {
    const cleaned = String(textToRun || '').trim();
    if (!cleaned) {
      setErrorMsg('Please speak or type a request first.');
      setUiState('error');
      return;
    }
    if (executingRef.current) return;
    executingRef.current = true;

    setErrorMsg('');
    setActionMsg('');
    setUiState('understanding');

    try {
      const ctxToUse = overrideContext !== undefined ? overrideContext : conversationContext;
      setUiState('executing');
      const res = await aiService.executeVoiceCommand({
        transcript: cleaned,
        conversation_context: ctxToUse,
      });
      const data = res.data;

      setResponse(data);
      setConversationContext(data.conversation_context || null);
      setTurns((prev) => [
        ...prev.slice(-6),
        { user: cleaned, intent: data.intent, assistant: data.assistant_message },
      ]);
      setUiState('result');

      if (data.result_type === 'stop_voice') {
        ttsController.stop();
        voiceRecorder.cancelRecording();
      } else if (data.result_type === 'navigate' && data.result_data?.target_route) {
        navigate(data.result_data.target_route);
      } else if (data.result_type === 'workout_plan' && data.parameters) {
        setWorkoutEditForm({
          days: data.parameters.days || 4,
          duration_minutes: data.parameters.duration_minutes || 45,
          experience_level: data.parameters.experience_level || 'beginner',
          goal: data.parameters.goal || 'general_fitness',
        });
        setEditingWorkoutParams(false);
      } else if (data.result_type === 'food_log_draft' && data.result_data) {
        setEditableFoodItems(data.result_data.parsed_items || []);
        setEditableFoodMeal(data.result_data.detected_meal_type || data.result_data.meal_type || 'snack');
      } else if (data.result_type === 'diet_plan') {
        setActiveDietDay(0);
      }
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to process voice request. Please retry.');
      setUiState('error');
    } finally {
      executingRef.current = false;
    }
  };

  const transcriptRef = useRef('');
  transcriptRef.current = transcript;

  const voiceRecorder = useVoiceRecorder({
    preferLiveSpeech: true,
    transcribeAudio: async (blob) => {
      setUiState('transcribing');
      const res = await aiService.transcribeChatAudio(blob);
      return { raw_transcript: res.data?.transcript || '' };
    },
    onInterimTranscript: (liveText) => {
      setTranscript(liveText);
    },
    onTranscript: (result) => {
      const spoken = String(
        result?.mode === 'live_speech'
          ? transcriptRef.current || result?.raw_transcript || ''
          : result?.raw_transcript || ''
      ).trim();
      if (!spoken) {
        setErrorMsg('No speech detected in audio. Try speaking clearly or type your request below.');
        setUiState('transcript_ready');
        return;
      }
      setTranscript(spoken);
      setUiState('transcript_ready');
      // Automatically execute once visible transcript is rendered so user sees speech AND gets immediate action
      executeTranscript(spoken);
    },
  });

  useEffect(() => {
    if (voiceRecorder.isRecording) {
      setUiState('recording');
    } else if (voiceRecorder.isProcessing) {
      setUiState('transcribing');
    }
  }, [voiceRecorder.isRecording, voiceRecorder.isProcessing]);

  useEffect(() => {
    if (voiceRecorder.error) {
      setErrorMsg(voiceRecorder.error);
      setUiState('error');
    }
  }, [voiceRecorder.error]);

  useEffect(() => {
    return () => voiceRecorder.cancelRecording();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleTriggerVoiceCmd = () => {
    setPanelOpen(true);
    setErrorMsg('');
    setActionMsg('');
    voiceRecorder.clearError();
    if (!voiceRecorder.isRecording && !voiceRecorder.isProcessing && !executingRef.current) {
      voiceRecorder.startRecording();
    }
  };

  const handleClosePanel = () => {
    voiceRecorder.cancelRecording();
    ttsController.stop();
    setPanelOpen(false);
  };

  const handleSaveWorkoutPreview = async () => {
    const plan = response?.result_data;
    if (!plan || savingAction) return;
    setSavingAction(true);
    setErrorMsg('');
    try {
      const res = await workoutService.saveWorkoutPlan({
        title: plan.title,
        goal: plan.goal,
        experience_level: plan.experience_level,
        plan_json: plan.plan_json,
      });
      setResponse((prev) => ({
        ...prev,
        result_data: { ...res.data, is_saved: true },
      }));
      setActionMsg('Workout plan saved to your Workout Planner!');
    } catch (err) {
      setErrorMsg(err?.message || 'Could not save workout plan.');
    } finally {
      setSavingAction(false);
    }
  };

  const handleSaveDietPreview = async () => {
    const plan = response?.result_data;
    if (!plan || savingAction) return;
    setSavingAction(true);
    setErrorMsg('');
    try {
      const res = await nutritionService.saveDietPlan({
        title: plan.title,
        budget: plan.budget,
        plan_json: plan.plan_json,
      });
      setResponse((prev) => ({
        ...prev,
        result_data: { ...res.data, is_saved: true },
      }));
      setActionMsg('Meal plan saved to your Diet Planner!');
    } catch (err) {
      setErrorMsg(err?.message || 'Could not save meal plan.');
    } finally {
      setSavingAction(false);
    }
  };

  const handleConfirmFoodDraft = async () => {
    const draft = response?.result_data;
    if (!draft || editableFoodItems.length === 0 || savingAction) return;
    setSavingAction(true);
    setErrorMsg('');
    try {
      await nutritionService.confirmVoiceLog({
        voice_log_id: draft.id,
        meal_type: editableFoodMeal || 'snack',
        items: editableFoodItems,
      });
      setResponse((prev) => ({
        ...prev,
        result_data: { ...draft, confirmed: true },
      }));
      setActionMsg(`Confirmed & saved ${editableFoodItems.length} item(s) to ${editableFoodMeal} logs!`);
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to save confirmed food logs.');
    } finally {
      setSavingAction(false);
    }
  };

  const handleConfirmWaterLog = async () => {
    const amt = response?.result_data?.amount_ml || 250;
    if (savingAction) return;
    setSavingAction(true);
    setErrorMsg('');
    try {
      await wellnessService.addWaterLog(amt);
      setActionMsg(`Logged ${amt} ml water to today's Hydration Tracker!`);
      setResponse((prev) => ({
        ...prev,
        result_data: { ...prev.result_data, confirmed: true },
      }));
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to log water.');
    } finally {
      setSavingAction(false);
    }
  };

  const handleRegenerateEditedWorkout = (e) => {
    e.preventDefault();
    const editedPrompt = `Create a workout plan for ${workoutEditForm.days} days with duration of ${workoutEditForm.duration_minutes} minutes, experience level ${workoutEditForm.experience_level}, for ${workoutEditForm.goal.replace(/_/g, ' ')}.`;
    setTranscript(editedPrompt);
    executeTranscript(editedPrompt, null);
  };

  const isBusy = uiState === 'transcribing' || uiState === 'understanding' || uiState === 'executing';

  return (
    <>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={handleTriggerVoiceCmd}
          aria-label="Open Voice Assistant"
          title="Speak any ArogyaMitra request in natural language"
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
            voiceRecorder.isRecording
              ? 'border-rose-300 bg-rose-50 text-rose-700'
              : 'border-emerald-200 bg-emerald-50/80 text-emerald-800 hover:bg-emerald-100'
          }`}
        >
          {voiceRecorder.isRecording ? (
            <MicOff className="h-3.5 w-3.5 animate-pulse text-rose-600" />
          ) : (
            <Mic className="h-3.5 w-3.5 text-emerald-600" />
          )}
          <span className="hidden sm:inline">
            {voiceRecorder.isRecording ? 'Listening...' : 'Voice Cmd'}
          </span>
        </button>

        {panelOpen === false && response && (
          <button
            type="button"
            onClick={() => setPanelOpen(true)}
            className="hidden rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 md:inline-flex"
          >
            Last Result
          </button>
        )}
      </div>

      <Modal
        open={panelOpen}
        onClose={handleClosePanel}
        title="ArogyaMitra Voice Assistant"
        maxWidth="max-w-4xl"
      >
        <div className="space-y-4">
          {/* Status Header + Mic Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="flex items-center gap-2.5">
              {voiceRecorder.isRecording ? (
                <span className="h-3 w-3 animate-pulse rounded-full bg-rose-600" />
              ) : isBusy ? (
                <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
              ) : (
                <Sparkles className="h-4 w-4 text-emerald-600" />
              )}
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Assistant Status •{' '}
                  {voiceRecorder.isLiveSpeechSupported ? 'Live Speech Ready' : 'Whisper Fallback'}
                </p>
                <p className="text-sm font-semibold text-slate-900">
                  {voiceRecorder.isRecording && voiceRecorder.recognitionMode === 'live'
                    ? 'Listening live — words update below as you speak'
                    : STATE_LABELS[uiState] || 'Ready'}
                </p>
                {voiceRecorder.isRecording && voiceRecorder.interimText && (
                  <p className="mt-0.5 text-xs text-emerald-700">
                    Interim: &ldquo;{voiceRecorder.interimText}&rdquo;
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {voiceRecorder.isRecording ? (
                <>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={voiceRecorder.stopRecording}
                    aria-label="Stop recording and process"
                  >
                    <MicOff className="h-4 w-4" />
                    Stop &amp; Transcribe
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      voiceRecorder.cancelRecording();
                      setUiState('ready');
                    }}
                  >
                    <X className="h-4 w-4" />
                    Cancel
                  </Button>
                </>
              ) : (
                <Button
                  size="sm"
                  disabled={isBusy}
                  onClick={() => {
                    setErrorMsg('');
                    voiceRecorder.clearError();
                    voiceRecorder.startRecording();
                  }}
                >
                  <Mic className="h-4 w-4" />
                  {transcript ? 'Retry / Follow-up Mic' : 'Start Listening'}
                </Button>
              )}

              {ttsState.status !== 'idle' && (
                <Button size="sm" variant="secondary" onClick={() => ttsController.stop()}>
                  <Square className="h-3.5 w-3.5" />
                  Stop Speech
                </Button>
              )}
            </div>
          </div>

          <Alert type="error" message={errorMsg} onDismiss={() => setErrorMsg('')} />
          <Alert type="success" message={actionMsg} onDismiss={() => setActionMsg('')} />

          {/* Visible & Editable Speech Transcript */}
          <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="voice-cmd-transcript"
                className="text-xs font-bold uppercase tracking-wider text-slate-600"
              >
                Recognized Speech / Natural Language Request
              </label>
              {transcript && (
                <button
                  type="button"
                  onClick={() => {
                    setTranscript('');
                    transcriptInputRef.current?.focus();
                  }}
                  className="text-xs font-medium text-slate-500 hover:text-slate-800"
                >
                  Clear
                </button>
              )}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <textarea
                id="voice-cmd-transcript"
                ref={transcriptInputRef}
                rows={2}
                value={transcript}
                onChange={(e) => setTranscript(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    executeTranscript(transcript);
                  }
                }}
                placeholder='Say or type e.g. "Create a workout plan for 6 days with duration of 40 minutes, intermediate level", or follow-up "Make it 5 days instead"'
                className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              />
              <Button
                disabled={!transcript.trim() || isBusy || voiceRecorder.isRecording}
                loading={isBusy}
                onClick={() => executeTranscript(transcript)}
                className="self-end sm:self-stretch"
              >
                <Send className="h-4 w-4" />
                Execute
              </Button>
            </div>
          </div>

          {/* Dynamic Executed Result Display */}
          {response && (
            <div className="space-y-4 rounded-2xl border border-emerald-200/80 bg-emerald-50/30 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                    Assistant Response
                  </p>
                  <p className="mt-0.5 text-sm font-medium text-slate-800">
                    {response.assistant_message}
                  </p>
                </div>
                {ttsState.supported && response.assistant_message && (
                  <button
                    type="button"
                    onClick={() => ttsController.speak('voice-cmd-reply', response.assistant_message)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-emerald-50"
                  >
                    <Volume2 className="h-3.5 w-3.5 text-emerald-600" />
                    Read Aloud
                  </button>
                )}
              </div>

              {/* 1. WORKOUT PLAN FULL UI RESULT */}
              {response.result_type === 'workout_plan' && response.result_data && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
                    <div>
                      <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
                        <Dumbbell className="h-4 w-4 text-emerald-600" />
                        {response.result_data.title}
                      </h3>
                      <p className="mt-1 text-xs font-semibold capitalize text-emerald-700">
                        {response.result_data.experience_level} |{' '}
                        {formatGoalLabel(response.result_data.goal)} |{' '}
                        {response.result_data.plan_json?.weekly_schedule?.length || response.parameters?.days} Days |{' '}
                        {response.result_data.plan_json?.duration_minutes || response.parameters?.duration_minutes} Minutes
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        loading={savingAction}
                        disabled={Boolean(response.result_data.is_saved)}
                        onClick={handleSaveWorkoutPreview}
                      >
                        <Save className="h-3.5 w-3.5" />
                        {response.result_data.is_saved ? 'Saved' : 'Save Plan'}
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={isBusy}
                        onClick={() => executeTranscript(response.transcript, null)}
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Regenerate
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setEditingWorkoutParams((v) => !v)}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        Edit
                      </Button>
                    </div>
                  </div>

                  {editingWorkoutParams && (
                    <form
                      onSubmit={handleRegenerateEditedWorkout}
                      className="grid gap-3 rounded-xl border border-slate-200 bg-white p-3.5 sm:grid-cols-5"
                    >
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-slate-600">Days (1-7)</label>
                        <input
                          type="number"
                          min={1}
                          max={7}
                          value={workoutEditForm.days}
                          onChange={(e) => setWorkoutEditForm({ ...workoutEditForm, days: Number(e.target.value) })}
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-slate-600">Minutes</label>
                        <input
                          type="number"
                          min={10}
                          max={240}
                          value={workoutEditForm.duration_minutes}
                          onChange={(e) => setWorkoutEditForm({ ...workoutEditForm, duration_minutes: Number(e.target.value) })}
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-slate-600">Level</label>
                        <select
                          value={workoutEditForm.experience_level}
                          onChange={(e) => setWorkoutEditForm({ ...workoutEditForm, experience_level: e.target.value })}
                          className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"
                        >
                          <option value="beginner">Beginner</option>
                          <option value="intermediate">Intermediate</option>
                          <option value="advanced">Advanced</option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-slate-600">Goal</label>
                        <select
                          value={workoutEditForm.goal}
                          onChange={(e) => setWorkoutEditForm({ ...workoutEditForm, goal: e.target.value })}
                          className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"
                        >
                          <option value="weight_loss">Weight Loss</option>
                          <option value="fat_loss">Fat Loss</option>
                          <option value="muscle_gain">Muscle Gain</option>
                          <option value="general_fitness">General Fitness</option>
                        </select>
                      </div>
                      <Button type="submit" size="sm" className="self-end">
                        Apply &amp; Update
                      </Button>
                    </form>
                  )}

                  <div className="grid gap-3 md:grid-cols-2">
                    {(response.result_data.plan_json?.weekly_schedule || []).map((day, dIdx) => (
                      <div key={dIdx} className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                          <div>
                            <p className="font-bold text-slate-900">{day.day}</p>
                            <p className="text-[11px] text-slate-500">{day.workout_title}</p>
                          </div>
                          <Badge tone="slate">
                            <Clock className="mr-1 inline h-3 w-3" />
                            {day.estimated_duration_minutes} min
                          </Badge>
                        </div>
                        <ul className="mt-2.5 space-y-2">
                          {(day.exercises || []).map((ex, eIdx) => (
                            <li key={eIdx} className="flex items-center gap-2.5 rounded-lg bg-slate-50 p-2">
                              <SmartImage
                                src={getExerciseImageUrl(
                                  ex.exercise_name,
                                  ex.muscle_group,
                                  ex.image_url
                                )}
                                alt={ex.exercise_name}
                                className="h-10 w-10 shrink-0 rounded-lg border border-slate-200 object-cover"
                              />
                              <div>
                                <p className="font-semibold text-slate-900">{ex.exercise_name}</p>
                                <p className="text-[11px] text-slate-600">
                                  {ex.sets} sets × {ex.repetitions} • Rest {ex.rest_duration}
                                </p>
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 2. DIET PLAN RESULT */}
              {response.result_type === 'diet_plan' && response.result_data && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3.5">
                    <div>
                      <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                        <Salad className="h-4 w-4 text-emerald-600" />
                        {response.result_data.title}
                      </h3>
                      <p className="text-xs text-slate-500">
                        Weekly Cost: {formatCurrencyINR(response.result_data.plan_json?.weekly_estimated_cost || 0)}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        loading={savingAction}
                        disabled={Boolean(response.result_data.is_saved)}
                        onClick={handleSaveDietPreview}
                      >
                        <Save className="h-3.5 w-3.5" />
                        {response.result_data.is_saved ? 'Saved' : 'Save Diet Plan'}
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => executeTranscript(response.transcript, null)}
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Regenerate
                      </Button>
                    </div>
                  </div>

                  {response.result_data.plan_json?.weekly_plan?.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {response.result_data.plan_json.weekly_plan.map((d, idx) => (
                        <button
                          key={d.day}
                          type="button"
                          onClick={() => setActiveDietDay(idx)}
                          className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                            idx === activeDietDay
                              ? 'bg-emerald-600 text-white'
                              : 'border border-slate-200 bg-white text-slate-700'
                          }`}
                        >
                          {d.day}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {(
                      response.result_data.plan_json?.weekly_plan?.[activeDietDay]?.meals ||
                      response.result_data.plan_json?.meals ||
                      []
                    ).map((meal, i) => (
                      <div key={i} className="rounded-xl border border-slate-200 bg-white p-3 text-xs">
                        <div className="flex justify-between font-bold text-slate-900">
                          <span>{meal.meal_type}</span>
                          <span className="text-emerald-700">{formatCurrencyINR(meal.approximate_cost)}</span>
                        </div>
                        <p className="mt-1 text-slate-700">{(meal.food_items || []).join(', ')}</p>
                        <p className="mt-1 text-[11px] text-slate-500">
                          {Math.round(meal.estimated_calories)} kcal • {meal.protein}g P
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 3. FOOD LOG DRAFT (CONFIRM BEFORE SAVING) */}
              {response.result_type === 'food_log_draft' && response.result_data && (
                <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                      <span>Parsed Meal:</span>
                      <select
                        value={editableFoodMeal}
                        onChange={(e) => setEditableFoodMeal(e.target.value)}
                        className="rounded-lg border border-slate-200 px-2 py-1 text-xs capitalize"
                      >
                        <option value="breakfast">breakfast</option>
                        <option value="lunch">lunch</option>
                        <option value="dinner">dinner</option>
                        <option value="snack">snack</option>
                      </select>
                    </div>
                    <Button
                      size="sm"
                      loading={savingAction}
                      disabled={Boolean(response.result_data.confirmed) || editableFoodItems.length === 0}
                      onClick={handleConfirmFoodDraft}
                    >
                      <Save className="h-3.5 w-3.5" />
                      {response.result_data.confirmed ? 'Saved to Logs' : 'Confirm & Save'}
                    </Button>
                  </div>
                  <div className="space-y-2">
                    {editableFoodItems.map((item, idx) => (
                      <div key={idx} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-2 text-xs">
                        <span className="font-semibold text-slate-900">{item.matched_name}</span>
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            step="0.25"
                            min={0.1}
                            max={20}
                            value={item.portion_multiplier}
                            onChange={(e) => {
                              const mult = Math.max(0.1, Number(e.target.value || 1));
                              setEditableFoodItems((prev) =>
                                prev.map((row, rIdx) =>
                                  rIdx === idx
                                    ? {
                                        ...row,
                                        portion_multiplier: mult,
                                        calories: Math.round(Number(row.base_calories || 0) * mult * 10) / 10,
                                        protein: Math.round(Number(row.base_protein || 0) * mult * 10) / 10,
                                      }
                                    : row
                                )
                              );
                            }}
                            className="w-16 rounded border border-slate-200 bg-white px-2 py-0.5 text-center font-bold"
                          />
                          <span>× {item.serving_size}</span>
                          <Badge tone="slate">{item.calories} kcal</Badge>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 4. WATER LOG CONFIRMATION */}
              {response.result_type === 'water_log_confirm' && response.result_data && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-200 bg-white p-3.5">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <Droplets className="h-4 w-4 text-sky-600" />
                    <span>Log +{response.result_data.amount_ml} ml water now?</span>
                  </div>
                  <Button
                    size="sm"
                    loading={savingAction}
                    disabled={Boolean(response.result_data.confirmed)}
                    onClick={handleConfirmWaterLog}
                  >
                    <Check className="h-3.5 w-3.5" />
                    {response.result_data.confirmed ? 'Logged' : 'Confirm Water Log'}
                  </Button>
                </div>
              )}

              {/* 5. START WORKOUT CONFIRMATION */}
              {response.result_type === 'start_workout_confirm' && response.result_data && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-white p-3.5">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <Dumbbell className="h-4 w-4 text-emerald-600" />
                    <span>{response.result_data.latest_plan_title || 'Open Workout Tracker'}</span>
                  </div>
                  <Button
                    size="sm"
                    onClick={() => {
                      handleClosePanel();
                      navigate(response.result_data.target_route || '/workouts');
                    }}
                  >
                    Start Workout
                  </Button>
                </div>
              )}

              {/* 6. READ-ONLY METRICS (WATER / SLEEP / STEPS / CALORIES / PROGRESS) */}
              {response.result_type === 'water_summary' && response.result_data && (
                <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-3.5 text-xs">
                  <div className="flex items-center gap-2 font-bold text-slate-900">
                    <Droplets className="h-4 w-4 text-sky-600" />
                    <span>{response.result_data.today_ml} / {response.result_data.goal_ml} ml ({response.result_data.progress_pct}%)</span>
                  </div>
                  <Button size="sm" variant="secondary" onClick={() => { handleClosePanel(); navigate('/wellness'); }}>
                    Open Hydration
                  </Button>
                </div>
              )}

              {response.result_type === 'sleep_summary' && response.result_data && (
                <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-3.5 text-xs">
                  <div className="flex items-center gap-2 font-bold text-slate-900">
                    <Moon className="h-4 w-4 text-indigo-600" />
                    <span>Latest: {response.result_data.latest_sleep_hours ?? '—'} hrs • 7d Avg: {response.result_data.weekly_average_hours} hrs</span>
                  </div>
                  <Button size="sm" variant="secondary" onClick={() => { handleClosePanel(); navigate('/wellness'); }}>
                    Open Sleep Log
                  </Button>
                </div>
              )}

              {response.result_type === 'steps_summary' && response.result_data && (
                <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-3.5 text-xs">
                  <div className="flex items-center gap-2 font-bold text-slate-900">
                    <Footprints className="h-4 w-4 text-emerald-600" />
                    <span>{response.result_data.today_steps} / {response.result_data.daily_goal} steps</span>
                  </div>
                  <Button size="sm" variant="secondary" onClick={() => { handleClosePanel(); navigate('/wellness'); }}>
                    Open Activity
                  </Button>
                </div>
              )}

              {response.result_type === 'nutrition_summary' && response.result_data?.nutrition && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3.5 text-xs">
                  <div className="flex items-center gap-2 font-bold text-slate-900">
                    <Flame className="h-4 w-4 text-emerald-600" />
                    <span>
                      Intake: {response.result_data.nutrition.consumed.calories} / {response.result_data.nutrition.goals.calories} kcal • Remaining: {response.result_data.nutrition.remaining_calories} kcal
                    </span>
                  </div>
                  <Button size="sm" variant="secondary" onClick={() => { handleClosePanel(); navigate('/nutrition'); }}>
                    Open Nutrition
                  </Button>
                </div>
              )}

              {response.result_type === 'progress_summary' && response.result_data && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3.5 text-xs">
                  <div className="flex items-center gap-2 font-bold text-slate-900">
                    <Activity className="h-4 w-4 text-emerald-600" />
                    <span>
                      Weekly: {response.result_data.weekly_workouts_completed} • Total: {response.result_data.total_workouts_completed} • Streak: {response.result_data.streaks?.current_workout_streak ?? 0}d
                    </span>
                  </div>
                  <Button size="sm" variant="secondary" onClick={() => { handleClosePanel(); navigate('/progress'); }}>
                    Open Progress
                  </Button>
                </div>
              )}

              {/* 7. AI MENTOR / COACH RICH MARKDOWN */}
              {(response.result_type === 'mentor_reply' || response.result_type === 'coach_recommendation') && (
                <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-sm text-slate-800">
                  <ReactMarkdown>{response.assistant_message}</ReactMarkdown>
                </div>
              )}
            </div>
          )}

          {/* Conversation History Pills */}
          {turns.length > 0 && (
            <div className="border-t border-slate-100 pt-2">
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Active Voice Conversation ({turns.length})
              </p>
              <div className="flex flex-wrap gap-1.5">
                {turns.map((t, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setTranscript(t.user)}
                    className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-600 hover:bg-slate-100"
                  >
                    <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                    <span className="max-w-[220px] truncate">{t.user}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </Modal>
    </>
  );
}
