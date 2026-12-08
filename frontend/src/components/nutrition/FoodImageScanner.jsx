import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  Minus,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { nutritionService } from '../../services/nutritionService';
import { formatDate } from '../../utils/formatters';
import { getFoodImageUrl, scaleFoodPortion } from '../../utils/imageMapper';
import SmartImage from '../common/SmartImage';
import { Alert, Badge, Button, Card } from '../common/UI';

export default function FoodImageScanner({ onSavedToLogs }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [mealType, setMealType] = useState('lunch');
  const [mealHint, setMealHint] = useState('');

  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [analysis, setAnalysis] = useState(null);
  const [editableItems, setEditableItems] = useState([]);
  const [history, setHistory] = useState([]);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    nutritionService
      .getImageScanHistory()
      .then((res) => setHistory(res.data || []))
      .catch(() => {});
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraOpen(false);
  };

  const openCamera = async () => {
    setError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Camera capture is not supported in this browser. Please upload an image instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      setTimeout(async () => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
      }, 50);
    } catch {
      setError('Unable to access camera. Check permissions or upload an image from your device.');
    }
  };

  const capturePhoto = () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `meal_${Date.now()}.jpg`, { type: 'image/jpeg' });
        setSelectedFile(file);
        setPreviewUrl(URL.createObjectURL(file));
        stopCamera();
      },
      'image/jpeg',
      0.88
    );
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const validTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!validTypes.includes(file.type)) {
      setError('Unsupported file format. Please choose a JPEG, PNG, or WebP image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Selected image exceeds the 5 MB limit.');
      return;
    }
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setError('');
    setSuccess('');
  };

  const handleAnalyze = async () => {
    if (!selectedFile || scanning) {
      if (!selectedFile) setError('Capture or upload a food image first.');
      return;
    }
    setScanning(true);
    setError('');
    setSuccess('');
    try {
      const res = await nutritionService.scanFoodImage(selectedFile, mealType, mealHint);
      setAnalysis(res.data);
      setEditableItems(
        (res.data.detected_items || []).map((item) => ({
          ...item,
          quantity: item.quantity ?? item.portion_multiplier ?? 1,
          unit: item.unit || item.base_unit || 'serving',
          serving_options: item.serving_options || [
            { unit: item.unit || 'serving', label: item.serving_size || '1 serving', grams: item.serving_grams || 100 },
            { unit: 'g', label: 'g (grams)', grams: 1 },
          ],
        }))
      );
    } catch (err) {
      setError(err?.message || 'Unable to analyze food image.');
    } finally {
      setScanning(false);
    }
  };

  const updateItemField = (index, field, value) => {
    setEditableItems((prev) =>
      prev.map((item, idx) => {
        if (idx !== index) return item;
        if (field === 'quantity' || field === 'unit') {
          const nextUnit = field === 'unit' ? value : item.unit || 'serving';
          const isCont = nextUnit === 'g' || nextUnit === 'ml';
          let nextQty = field === 'quantity' ? Number(value) : Number(item.quantity ?? 1);
          if (field === 'unit') {
            const wasCont = item.unit === 'g' || item.unit === 'ml';
            if (!wasCont && isCont) nextQty = Math.max(25, Math.round(item.estimated_grams || 100));
            else if (wasCont && !isCont) nextQty = 1;
          }
          const clamped = Math.max(isCont ? 5 : 0.25, Math.min(2000, Number(nextQty) || 1));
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
          const scaled = scaleFoodPortion(foodShape, clamped, nextUnit);
          const mult =
            foodShape.serving_grams > 0
              ? Math.round((scaled.estimatedGrams / foodShape.serving_grams) * 1000) / 1000
              : clamped;
          return {
            ...item,
            quantity: scaled.quantity,
            unit: scaled.unit,
            portion_multiplier: mult,
            estimated_grams: scaled.estimatedGrams,
            serving_size: `${scaled.quantity} ${scaled.unit} (~${scaled.estimatedGrams}g)`,
            calories: scaled.calories,
            protein: scaled.protein,
            carbohydrates: scaled.carbohydrates,
            fats: scaled.fats,
            fiber: scaled.fiber,
          };
        }
        return { ...item, [field]: value };
      })
    );
  };

  const addEmptyItem = () => {
    setEditableItems((prev) => [
      ...prev,
      {
        temp_id: `manual-${Date.now()}`,
        food_item_id: null,
        matched_name: 'Custom Item',
        serving_size: '1 serving (~100g)',
        quantity: 1,
        unit: 'serving',
        estimated_grams: 100,
        serving_grams: 100,
        serving_options: [
          { unit: 'serving', label: '1 serving', grams: 100 },
          { unit: 'g', label: 'g (grams)', grams: 1 },
        ],
        portion_multiplier: 1,
        base_calories: 150,
        base_protein: 5,
        base_carbohydrates: 20,
        base_fats: 5,
        base_fiber: 2,
        calories: 150,
        protein: 5,
        carbohydrates: 20,
        fats: 5,
        fiber: 2,
        source: 'manual_edit',
      },
    ]);
  };

  const totals = useMemo(
    () =>
      editableItems.reduce(
        (acc, i) => ({
          calories: Math.round((acc.calories + Number(i.calories || 0)) * 10) / 10,
          protein: Math.round((acc.protein + Number(i.protein || 0)) * 10) / 10,
          carbs: Math.round((acc.carbs + Number(i.carbohydrates || 0)) * 10) / 10,
          fats: Math.round((acc.fats + Number(i.fats || 0)) * 10) / 10,
          fiber: Math.round((acc.fiber + Number(i.fiber || 0)) * 10) / 10,
        }),
        { calories: 0, protein: 0, carbs: 0, fats: 0, fiber: 0 }
      ),
    [editableItems]
  );

  const handleSaveToLogs = async () => {
    if (!analysis || editableItems.length === 0 || saving) return;
    setSaving(true);
    setError('');
    try {
      const res = analysis.id
        ? await nutritionService.saveImageScanToLogs(analysis.id, {
            meal_type: mealType,
            items: editableItems,
          })
        : await nutritionService.confirmFoodScan({
            meal_type: mealType,
            image_filename: analysis.image_filename || 'meal.jpg',
            vision_provider: analysis.vision_provider || 'gemini',
            items: editableItems,
          });
      const confirmedRecord = res.data.analysis;
      setAnalysis(confirmedRecord);
      setHistory((prev) => [
        confirmedRecord,
        ...prev.filter((h) => h.id !== confirmedRecord.id),
      ]);
      setSuccess('Confirmed! Meal scan saved to Scan History and Food Logs.');
      onSavedToLogs?.();
    } catch (err) {
      setError(err?.message || 'Failed to save scanned meal.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <Alert type="error" message={error} onDismiss={() => setError('')} />
      <Alert type="success" message={success} onDismiss={() => setSuccess('')} />

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Upload / Camera Capture */}
        <Card className="lg:col-span-5">
          <h2 className="text-base font-bold text-slate-900">
            Capture or Upload Meal Photo
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Identifies multiple dishes, matches nutrients from the verified food
            database, and lets you edit portions before saving. All values are
            estimates.
          </p>

          <div className="mt-4 flex flex-wrap gap-2">
            {cameraOpen ? (
              <>
                <Button size="sm" onClick={capturePhoto}>
                  <Camera className="h-4 w-4" />
                  Capture Photo
                </Button>
                <Button variant="danger" size="sm" onClick={stopCamera}>
                  <CameraOff className="h-4 w-4" />
                  Cancel
                </Button>
              </>
            ) : (
              <Button variant="secondary" size="sm" onClick={openCamera}>
                <Camera className="h-4 w-4" />
                Use Camera
              </Button>
            )}

            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
              <Upload className="h-4 w-4" />
              <span>Upload Image</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>
          </div>

          {cameraOpen && (
            <div className="mt-4 overflow-hidden rounded-xl bg-slate-900">
              <video ref={videoRef} playsInline muted className="w-full" />
            </div>
          )}

          {!cameraOpen && previewUrl && (
            <img
              src={previewUrl}
              alt="Meal preview"
              className="mt-4 max-h-60 w-full rounded-xl object-cover"
            />
          )}

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Meal Category
              </label>
              <input
                type="text"
                value={mealType}
                onChange={(e) => setMealType(e.target.value)}
                placeholder="lunch, post-workout..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Optional Note
              </label>
              <input
                type="text"
                value={mealHint}
                onChange={(e) => setMealHint(e.target.value)}
                placeholder="e.g., 2 rotis & dal"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <Button
            onClick={handleAnalyze}
            loading={scanning}
            disabled={!selectedFile}
            className="mt-4 w-full"
          >
            <Sparkles className="h-4 w-4" />
            {scanning ? 'Analyzing Meal Image...' : 'Analyze Food Image'}
          </Button>
        </Card>

        {/* Results & Editable Portions */}
        <Card className="lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900">
              Detected Foods & Estimated Nutrition
            </h2>
            {analysis && (
              <Badge tone="emerald">
                Nutrition Score: {analysis.nutrition_score}/100
              </Badge>
            )}
          </div>

          {!analysis ? (
            <p className="mt-4 text-sm text-slate-500">
              Upload or capture a meal photo to view detected dishes, portion
              controls, nutrition score, and healthier swaps.
            </p>
          ) : (
            <div className="mt-4 space-y-4">
              <p className="rounded-xl bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-900">
                {analysis.score_explanation}
              </p>

              {/* Editable Item List */}
              <div className="space-y-2.5">
                {editableItems.map((item, idx) => (
                  <div
                    key={item.temp_id || idx}
                    className="rounded-xl border border-slate-200 p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex min-w-[200px] flex-1 items-center gap-3">
                        <SmartImage
                          src={getFoodImageUrl(item.matched_name, mealType, item.image_url)}
                          alt={item.matched_name}
                          className="h-11 w-11 shrink-0 rounded-xl border border-slate-100 object-cover"
                        />
                        <input
                          type="text"
                          value={item.matched_name}
                          onChange={(e) =>
                            updateItemField(idx, 'matched_name', e.target.value)
                          }
                          className="min-w-[160px] flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold text-slate-900"
                        />
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="flex items-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                          <button
                            type="button"
                            aria-label="Decrease scanned portion"
                            onClick={() => {
                              const step = item.unit === 'g' || item.unit === 'ml' ? 25 : 0.5;
                              const nextQty = Math.max(
                                item.unit === 'g' || item.unit === 'ml' ? 5 : 0.5,
                                Number(item.quantity ?? 1) - step
                              );
                              updateItemField(idx, 'quantity', nextQty);
                            }}
                            className="px-2 py-1 text-slate-700 hover:bg-slate-200"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <input
                            type="number"
                            step={item.unit === 'g' || item.unit === 'ml' ? '10' : '0.5'}
                            min={item.unit === 'g' || item.unit === 'ml' ? 5 : 0.25}
                            max={2000}
                            value={item.quantity ?? item.portion_multiplier ?? 1}
                            onChange={(e) =>
                              updateItemField(idx, 'quantity', Number(e.target.value))
                            }
                            className="w-14 bg-white py-1 text-center font-bold text-slate-900 focus:outline-none"
                          />
                          <button
                            type="button"
                            aria-label="Increase scanned portion"
                            onClick={() => {
                              const step = item.unit === 'g' || item.unit === 'ml' ? 25 : 0.5;
                              updateItemField(idx, 'quantity', Number(item.quantity ?? 1) + step);
                            }}
                            className="px-2 py-1 text-slate-700 hover:bg-slate-200"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <select
                          value={item.unit || 'serving'}
                          onChange={(e) => updateItemField(idx, 'unit', e.target.value)}
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-slate-700"
                        >
                          {(item.serving_options || [{ unit: 'serving', label: 'serving' }]).map(
                            (opt) => (
                              <option key={opt.unit} value={opt.unit}>
                                {opt.label || opt.unit}
                              </option>
                            )
                          )}
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            setEditableItems((prev) =>
                              prev.filter((_, i) => i !== idx)
                            )
                          }
                          className="rounded-lg p-1 text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-slate-600">
                      <Badge tone="slate">{item.calories} kcal</Badge>
                      <Badge tone="emerald">{item.protein}g P</Badge>
                      <Badge tone="sky">{item.carbohydrates}g C</Badge>
                      <Badge tone="amber">{item.fats}g F</Badge>
                      <span className="text-[11px] text-slate-400">
                        ({item.serving_size} •{' '}
                        {item.source === 'verified_food_db'
                          ? 'Verified Catalog'
                          : 'Estimate'}
                        {item.confidence ? ` • ${item.confidence} confidence` : ''}
                        )
                      </span>
                    </div>
                    {item.estimation_warning && (
                      <p className="mt-1 text-[11px] text-amber-700">
                        {item.estimation_warning}
                      </p>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-3 text-xs">
                <div className="flex flex-wrap gap-2 font-bold">
                  <span>Total: {totals.calories} kcal</span>
                  <span className="text-emerald-700">{totals.protein}g P</span>
                  <span>{totals.carbs}g C</span>
                  <span>{totals.fats}g F</span>
                  <span>{totals.fiber}g Fiber</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" size="sm" onClick={addEmptyItem}>
                    <Plus className="h-3.5 w-3.5" />
                    Add Item
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setAnalysis(null);
                      setEditableItems([]);
                    }}
                  >
                    Discard
                  </Button>
                  <Button
                    size="sm"
                    loading={saving}
                    onClick={handleSaveToLogs}
                    disabled={editableItems.length === 0}
                  >
                    <Save className="h-3.5 w-3.5" />
                    Confirm &amp; Save to Logs
                  </Button>
                </div>
              </div>

              {analysis.suggestions?.length > 0 && (
                <div>
                  <p className="text-xs font-bold uppercase text-slate-500">
                    Healthier Modifications
                  </p>
                  <ul className="mt-1.5 list-disc space-y-1 pl-5 text-xs text-slate-700">
                    {analysis.suggestions.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </Card>
      </div>

      {/* Scan History */}
      {history.length > 0 && (
        <Card>
          <h2 className="text-base font-bold text-slate-900">
            Recent Food Image Scans
          </h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {history.slice(0, 6).map((h) => (
              <div
                key={h.id}
                className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
              >
                <SmartImage
                  src={getFoodImageUrl(
                    h.detected_items?.[0]?.matched_name || h.meal_type,
                    h.meal_type,
                    h.detected_items?.[0]?.image_url
                  )}
                  alt={h.meal_type}
                  className="h-11 w-11 shrink-0 rounded-lg border border-slate-200 object-cover"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between">
                    <span className="font-bold capitalize text-slate-900">
                      {h.meal_type} • {h.total_calories} kcal
                    </span>
                    {h.saved_to_logs && (
                      <span className="inline-flex items-center gap-1 text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Saved
                      </span>
                    )}
                  </div>
                  <p className="mt-1 truncate text-slate-600">
                    {(h.detected_items || [])
                      .map((i) => i.matched_name)
                      .join(', ')}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-400">
                    Score {h.nutrition_score}/100 • {formatDate(h.created_at)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
