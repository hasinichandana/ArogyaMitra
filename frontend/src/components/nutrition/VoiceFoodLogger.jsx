import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  Minus,
  Plus,
  Radio,
  Save,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { nutritionService } from '../../services/nutritionService';
import { useVoiceRecorder } from '../../hooks/useVoiceRecorder';
import { getFoodImageUrl, scaleFoodPortion } from '../../utils/imageMapper';
import SmartImage from '../common/SmartImage';
import { Alert, Badge, Button, Card } from '../common/UI';

const VOICE_EXAMPLES = [
  'I ate two apples and one banana for breakfast.',
  'I ate two idlis and one cup of sambar for breakfast.',
  'Add 150 grams chicken breast and 1 cup cooked rice for lunch.',
  '200 ml toned milk and 1 boiled egg.',
];

const MEAL_CATEGORIES = ['breakfast', 'lunch', 'dinner', 'snack'];

function isContinuousUnit(unit) {
  return unit === 'g' || unit === 'ml';
}

function normalizeParsedItem(raw) {
  const quantity = Math.max(0.1, Number(raw.quantity ?? raw.portion_multiplier ?? 1) || 1);
  const unit = raw.unit || raw.base_unit || 'serving';
  const baseCalories = Number(raw.base_calories ?? raw.calories ?? 0);
  const baseProtein = Number(raw.base_protein ?? raw.protein ?? 0);
  const baseCarbs = Number(raw.base_carbohydrates ?? raw.carbohydrates ?? 0);
  const baseFats = Number(raw.base_fats ?? raw.fats ?? 0);
  const baseFiber = Number(raw.base_fiber ?? raw.fiber ?? 0);
  const servingGrams = Number(raw.serving_grams || (isContinuousUnit(unit) ? 100 : 100));
  const options =
    Array.isArray(raw.serving_options) && raw.serving_options.length > 0
      ? raw.serving_options
      : [
          { unit, label: unit, grams: isContinuousUnit(unit) ? 1 : servingGrams },
          { unit: 'g', label: 'g (grams)', grams: 1 },
        ];

  const scaled = scaleFoodPortion(
    {
      calories: baseCalories,
      protein: baseProtein,
      carbohydrates: baseCarbs,
      fats: baseFats,
      fiber: baseFiber,
      serving_grams: servingGrams,
      base_serving_amount: Number(raw.base_serving_amount || 1),
      base_unit: raw.base_unit || unit,
      serving_options: options,
    },
    quantity,
    unit
  );

  return {
    ...raw,
    quantity: scaled.quantity,
    unit: scaled.unit,
    portion_multiplier:
      raw.portion_multiplier ??
      (servingGrams > 0 ? Math.round((scaled.estimatedGrams / servingGrams) * 1000) / 1000 : 1),
    estimated_grams: raw.estimated_grams ?? scaled.estimatedGrams,
    serving_grams: servingGrams,
    serving_options: options,
    base_calories: baseCalories,
    base_protein: baseProtein,
    base_carbohydrates: baseCarbs,
    base_fats: baseFats,
    base_fiber: baseFiber,
    calories: raw.calories ?? scaled.calories,
    protein: raw.protein ?? scaled.protein,
    carbohydrates: raw.carbohydrates ?? scaled.carbohydrates,
    fats: raw.fats ?? scaled.fats,
    fiber: raw.fiber ?? scaled.fiber,
  };
}

function recalculateItemPortion(item, nextQuantity, nextUnit) {
  const unit = nextUnit || item.unit || 'serving';
  const clampedQty = Math.max(isContinuousUnit(unit) ? 5 : 0.25, Math.min(2000, Number(nextQuantity) || 1));
  const foodShape = {
    calories: item.base_calories ?? 0,
    protein: item.base_protein ?? 0,
    carbohydrates: item.base_carbohydrates ?? 0,
    fats: item.base_fats ?? 0,
    fiber: item.base_fiber ?? 0,
    serving_grams: item.serving_grams || 100,
    base_serving_amount: item.base_serving_amount || 1,
    base_unit: item.base_unit || 'serving',
    serving_options: item.serving_options || [],
  };
  const scaled = scaleFoodPortion(foodShape, clampedQty, unit);
  const multiplier =
    foodShape.serving_grams > 0
      ? Math.round((scaled.estimatedGrams / foodShape.serving_grams) * 1000) / 1000
      : clampedQty;

  return {
    ...item,
    quantity: scaled.quantity,
    unit: scaled.unit,
    portion_multiplier: multiplier,
    estimated_grams: scaled.estimatedGrams,
    serving_size: `${scaled.quantity} ${scaled.unit} (~${scaled.estimatedGrams}g)`,
    calories: scaled.calories,
    protein: scaled.protein,
    carbohydrates: scaled.carbohydrates,
    fats: scaled.fats,
    fiber: scaled.fiber,
  };
}

export default function VoiceFoodLogger({ onSavedToLogs }) {
  const [transcript, setTranscript] = useState('');
  const [mealType, setMealType] = useState('snack');
  const [parsing, setParsing] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const [draft, setDraft] = useState(null);
  const [items, setItems] = useState([]);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const transcriptRef = useRef('');
  transcriptRef.current = transcript;

  const parseRecognizedText = async (textToParse, activeMeal = mealType) => {
    const cleaned = String(textToParse || '').trim();
    if (!cleaned) {
      setError('Speak or type what you ate first.');
      return;
    }
    setParsing(true);
    setError('');
    setSuccess('');
    try {
      const res = await nutritionService.parseVoiceText(cleaned, activeMeal);
      const data = res.data;
      setDraft(data);
      setItems((data.parsed_items || []).map(normalizeParsedItem));
      if (data.detected_meal_type) {
        setMealType(data.detected_meal_type);
      }
    } catch (err) {
      setError(err?.message || 'Failed to parse food description.');
    } finally {
      setParsing(false);
    }
  };

  const voiceRecorder = useVoiceRecorder({
    preferLiveSpeech: true,
    transcribeAudio: async (blob) => {
      const res = await nutritionService.transcribeVoiceFood(blob, mealType);
      return res.data;
    },
    onInterimTranscript: (liveText) => {
      setTranscript(liveText);
    },
    onTranscript: async (data) => {
      if (!data) return;
      if (data.mode === 'live_speech') {
        const finalSpoken = String(transcriptRef.current || data.raw_transcript || '').trim();
        if (finalSpoken) {
          setTranscript(finalSpoken);
          await parseRecognizedText(finalSpoken, mealType);
        } else {
          setError('No speech detected. Try speaking closer to the microphone or type your meal.');
        }
        return;
      }

      if (data.raw_transcript) setTranscript(data.raw_transcript);
      if (data.detected_meal_type) setMealType(data.detected_meal_type);
      if (Array.isArray(data.parsed_items)) {
        setDraft(data);
        setItems(data.parsed_items.map(normalizeParsedItem));
      }
    },
  });

  useEffect(() => {
    return () => voiceRecorder.cancelRecording();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleStartLiveVoice = () => {
    setError('');
    setSuccess('');
    setDraft(null);
    setItems([]);
    setTranscript('');
    voiceRecorder.clearError();
    voiceRecorder.startRecording();
  };

  const handleParseText = async (e) => {
    e?.preventDefault();
    if (parsing) return;
    await parseRecognizedText(transcript, mealType);
  };

  const updateItemField = (idx, field, val) => {
    setItems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        if (field === 'quantity') {
          return recalculateItemPortion(item, val, item.unit);
        }
        if (field === 'unit') {
          const prevContinuous = isContinuousUnit(item.unit);
          const nextContinuous = isContinuousUnit(val);
          let nextQty = item.quantity;
          if (!prevContinuous && nextContinuous) {
            nextQty = Math.max(25, Math.round(item.estimated_grams || 100));
          } else if (prevContinuous && !nextContinuous) {
            nextQty = 1;
          }
          return recalculateItemPortion(item, nextQty, val);
        }
        return { ...item, [field]: val };
      })
    );
  };

  const stepItemQuantity = (idx, deltaDir) => {
    setItems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const step = isContinuousUnit(item.unit) ? 25 : 0.5;
        const nextQty = Math.max(
          isContinuousUnit(item.unit) ? 5 : 0.5,
          Math.round((Number(item.quantity || 1) + deltaDir * step) * 100) / 100
        );
        return recalculateItemPortion(item, nextQty, item.unit);
      })
    );
  };

  const handleConfirmSave = async () => {
    if (!draft || items.length === 0 || confirming) return;
    setConfirming(true);
    setError('');
    try {
      await nutritionService.confirmVoiceLog({
        voice_log_id: draft.id,
        meal_type: mealType.trim() || 'snack',
        items,
      });
      setSuccess(`Confirmed! Saved ${items.length} voice meal item(s) to ${mealType} logs.`);
      setDraft(null);
      setItems([]);
      setTranscript('');
      onSavedToLogs?.();
    } catch (err) {
      setError(err?.message || 'Failed to confirm voice food log.');
    } finally {
      setConfirming(false);
    }
  };

  const handleCancelDraft = () => {
    setDraft(null);
    setItems([]);
    setSuccess('');
    setError('');
  };

  const draftTotals = items.reduce(
    (acc, item) => ({
      calories: Math.round((acc.calories + Number(item.calories || 0)) * 10) / 10,
      protein: Math.round((acc.protein + Number(item.protein || 0)) * 10) / 10,
      carbs: Math.round((acc.carbs + Number(item.carbohydrates || 0)) * 10) / 10,
      fats: Math.round((acc.fats + Number(item.fats || 0)) * 10) / 10,
      grams: Math.round(acc.grams + Number(item.estimated_grams || 0)),
    }),
    { calories: 0, protein: 0, carbs: 0, fats: 0, grams: 0 }
  );

  return (
    <div className="space-y-5">
      <Alert
        type="error"
        message={error || voiceRecorder.error}
        onDismiss={() => {
          setError('');
          voiceRecorder.clearError();
        }}
      />
      <Alert type="success" message={success} onDismiss={() => setSuccess('')} />

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-slate-900">
                Real-Time Live Voice Food Logging
              </h2>
              {voiceRecorder.isLiveSpeechSupported ? (
                <Badge tone="emerald">Live Speech API Ready</Badge>
              ) : (
                <Badge tone="slate">Whisper Fallback Mode</Badge>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Speak naturally and watch your words appear live while you speak. Edit text anytime, stop to parse exact portions, and save only when you confirm.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {voiceRecorder.isRecording ? (
              <>
                <Button
                  variant="danger"
                  onClick={voiceRecorder.stopRecording}
                  aria-label="Stop voice food recording"
                >
                  <MicOff className="h-4 w-4" />
                  Stop Listening
                </Button>
                <Button
                  variant="secondary"
                  onClick={voiceRecorder.cancelRecording}
                  aria-label="Cancel voice recording"
                >
                  <X className="h-4 w-4" />
                  Cancel
                </Button>
              </>
            ) : (
              <Button
                onClick={handleStartLiveVoice}
                disabled={voiceRecorder.isProcessing || parsing}
                aria-label="Start voice food logging"
              >
                <Mic className="h-4 w-4" />
                {voiceRecorder.isProcessing ? 'Transcribing...' : 'Start Voice Input'}
              </Button>
            )}
          </div>
        </div>

        {(voiceRecorder.isRecording || voiceRecorder.isProcessing || parsing) && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900">
            <div className="flex items-center gap-2">
              {voiceRecorder.isRecording ? (
                <>
                  <Radio className="h-4 w-4 animate-pulse text-rose-600" />
                  <span>
                    {voiceRecorder.recognitionMode === 'live'
                      ? 'Listening live — words update below as you speak. Click Stop Listening to parse meal.'
                      : 'Recording audio for Whisper fallback transcription... click Stop Listening when done.'}
                  </span>
                </>
              ) : voiceRecorder.isProcessing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-700" />
                  <span>Transcribing audio via Groq Whisper...</span>
                </>
              ) : (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-700" />
                  <span>Matching foods and calculating accurate portions...</span>
                </>
              )}
            </div>
            {voiceRecorder.isRecording && voiceRecorder.interimText && (
              <span className="rounded-lg bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-emerald-800">
                Interim: &ldquo;{voiceRecorder.interimText}&rdquo;
              </span>
            )}
          </div>
        )}

        {/* Example Prompts */}
        <div className="mt-4 flex flex-wrap gap-1.5">
          {VOICE_EXAMPLES.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => setTranscript(ex)}
              className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs text-slate-700 hover:border-emerald-400 hover:bg-emerald-50"
            >
              {ex}
            </button>
          ))}
        </div>

        <form onSubmit={handleParseText} className="mt-4 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
            <label htmlFor="live-voice-food-transcript">
              Live Transcript (editable while recording or after stopping)
            </label>
            {transcript && (
              <button
                type="button"
                onClick={() => setTranscript('')}
                className="text-slate-400 hover:text-slate-700"
              >
                Clear text
              </button>
            )}
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
            <textarea
              id="live-voice-food-transcript"
              rows={2}
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              aria-label="Spoken meal transcript"
              placeholder='Click "Start Voice Input" and speak: "I ate two apples and one banana for breakfast"'
              className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
            <div className="flex shrink-0 gap-2">
              <select
                value={MEAL_CATEGORIES.includes(mealType) ? mealType : 'snack'}
                onChange={(e) => setMealType(e.target.value)}
                aria-label="Meal category"
                className="w-32 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm capitalize"
              >
                {MEAL_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              <Button type="submit" loading={parsing} disabled={voiceRecorder.isRecording || !transcript.trim()}>
                <Sparkles className="h-4 w-4" />
                Parse Meal
              </Button>
            </div>
          </div>
        </form>
      </Card>

      {/* Editable Confirmation Table with Accurate Portion Controls */}
      {draft && (
        <Card className="border-emerald-200 bg-emerald-50/40">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Confirm Parsed Food Entries (<span className="capitalize">{mealType}</span>)
              </h3>
              <p className="text-xs text-slate-500">
                Transcript: &ldquo;{draft.raw_transcript}&rdquo; • Adjust quantity with +/-, pick unit, or edit before saving.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="sm" onClick={handleCancelDraft}>
                <X className="h-3.5 w-3.5" />
                Cancel
              </Button>
              <Button
                size="sm"
                loading={confirming}
                onClick={handleConfirmSave}
                disabled={items.length === 0}
              >
                <Save className="h-3.5 w-3.5" />
                Confirm &amp; Save to Logs
              </Button>
            </div>
          </div>

          <div className="mt-4 space-y-2.5">
            {items.map((item, idx) => (
              <div
                key={item.temp_id || idx}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-white p-3 text-xs"
              >
                <div className="flex min-w-[220px] flex-1 items-center gap-3">
                  <SmartImage
                    src={getFoodImageUrl(item.matched_name, item.category, item.image_url)}
                    alt={item.matched_name}
                    className="h-12 w-12 shrink-0 rounded-xl border border-slate-100 object-cover"
                  />
                  <div className="flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <input
                        type="text"
                        aria-label="Food item name"
                        value={item.matched_name}
                        onChange={(e) => updateItemField(idx, 'matched_name', e.target.value)}
                        className="min-w-[160px] flex-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-900"
                      />
                      {item.source === 'verified_food_db' ? (
                        <Badge tone="emerald">
                          <CheckCircle2 className="mr-1 inline h-3 w-3" />
                          Verified DB
                        </Badge>
                      ) : (
                        <Badge tone="amber">Estimated</Badge>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Estimated weight: <span className="font-semibold text-slate-700">~{item.estimated_grams}g</span>
                      {' • '}
                      {item.calories} kcal • {item.protein}g P • {item.carbohydrates}g C • {item.fats}g F
                    </p>
                  </div>
                </div>

                {/* Human-friendly Portion Stepper + Unit Selector */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                    <button
                      type="button"
                      aria-label="Decrease quantity"
                      onClick={() => stepItemQuantity(idx, -1)}
                      className="px-2 py-1.5 text-slate-700 hover:bg-slate-200"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <input
                      type="number"
                      aria-label="Food quantity"
                      step={isContinuousUnit(item.unit) ? '10' : '0.5'}
                      min={isContinuousUnit(item.unit) ? 5 : 0.25}
                      max={2000}
                      value={item.quantity}
                      onChange={(e) => updateItemField(idx, 'quantity', Number(e.target.value))}
                      className="w-16 bg-white py-1 text-center text-xs font-bold text-slate-900 focus:outline-none"
                    />
                    <button
                      type="button"
                      aria-label="Increase quantity"
                      onClick={() => stepItemQuantity(idx, 1)}
                      className="px-2 py-1.5 text-slate-700 hover:bg-slate-200"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <select
                    aria-label="Portion unit"
                    value={item.unit || 'serving'}
                    onChange={(e) => updateItemField(idx, 'unit', e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-700"
                  >
                    {(item.serving_options || []).map((opt) => (
                      <option key={opt.unit} value={opt.unit}>
                        {opt.label || opt.unit}
                      </option>
                    ))}
                  </select>

                  <Badge tone="slate">{item.calories} kcal</Badge>

                  <button
                    type="button"
                    aria-label="Remove food item"
                    onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                    className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {items.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800">
              <span>Meal Total (~{draftTotals.grams}g)</span>
              <div className="flex flex-wrap gap-3">
                <span className="text-emerald-700">{draftTotals.calories} kcal</span>
                <span>Protein: {draftTotals.protein}g</span>
                <span>Carbs: {draftTotals.carbs}g</span>
                <span>Fats: {draftTotals.fats}g</span>
              </div>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
