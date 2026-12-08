import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Flame,
  Info,
  Mic,
  Minus,
  Plus,
  Scale,
  Search,
  Sparkles,
  Trash2,
  Utensils,
} from 'lucide-react';
import { nutritionService } from '../services/nutritionService';
import { formatCurrencyINR, formatDate } from '../utils/formatters';
import { getFoodImageUrl, scaleFoodPortion } from '../utils/imageMapper';
import SmartImage from '../components/common/SmartImage';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Modal,
} from '../components/common/UI';
import SmartCalorieDashboard from '../components/nutrition/SmartCalorieDashboard';
import FoodImageScanner from '../components/nutrition/FoodImageScanner';
import VoiceFoodLogger from '../components/nutrition/VoiceFoodLogger';

const PAGE_SIZE = 24;

function isContinuousUnit(unit) {
  return unit === 'g' || unit === 'ml';
}

const TABS = [
  { id: 'tracker', label: 'Calorie & Macro Tracker', icon: Flame },
  { id: 'image', label: 'AI Food Image Scanner', icon: Camera },
  { id: 'voice', label: 'Voice Food Logger', icon: Mic },
  { id: 'catalog', label: 'Indian Food Database', icon: Search },
];

export default function NutritionPage() {
  const [activeTab, setActiveTab] = useState('tracker');
  const [summary, setSummary] = useState(null);

  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [categories, setCategories] = useState([]);
  const [foods, setFoods] = useState([]);
  const [totalFoods, setTotalFoods] = useState(0);
  const [offset, setOffset] = useState(0);
  const [foodLogs, setFoodLogs] = useState([]);
  const [quantities, setQuantities] = useState({});
  const [units, setUnits] = useState({});
  const [mealTypes, setMealTypes] = useState({});
  const [customMealInputs, setCustomMealInputs] = useState({});
  const [compareIds, setCompareIds] = useState([]);
  const [detailFood, setDetailFood] = useState(null);

  const [loading, setLoading] = useState(true);
  const [loggingId, setLoggingId] = useState(null);
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [savingCustom, setSavingCustom] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [customForm, setCustomForm] = useState({
    name: '',
    category: 'Custom',
    serving_size: '1 bowl (150g)',
    calories: '',
    protein: '',
    carbohydrates: '',
    fats: '',
    fiber: '0',
    approximate_cost: '0',
  });

  const loadMetadataAndSummary = useCallback(async () => {
    try {
      const [sumRes, catRes, logRes] = await Promise.all([
        nutritionService.getNutritionSummary(),
        nutritionService.getFoodCategories(),
        nutritionService.getFoodLogs(),
      ]);
      setSummary(sumRes.data);
      setCategories(['All', ...(catRes.data || [])]);
      setFoodLogs(logRes.data || []);
    } catch {
      // Handled gracefully
    }
  }, []);

  const getPortionForFood = (food) => {
    const defaultUnit =
      food.base_unit || food.serving_options?.[0]?.unit || 'serving';
    const unit = units[food.id] ?? defaultUnit;
    const defaultQty = isContinuousUnit(unit)
      ? Number(food.serving_grams || 100)
      : Number(food.base_serving_amount || 1);
    const qty = quantities[food.id] ?? defaultQty;
    return scaleFoodPortion(food, qty, unit);
  };

  const runSearch = useCallback(async (searchText, categoryName, nextOffset = 0) => {
    setLoading(true);
    setError('');
    try {
      const res = await nutritionService.searchFoods(
        searchText,
        categoryName,
        PAGE_SIZE,
        nextOffset
      );
      setFoods(res.data || []);
      setTotalFoods(res.meta?.total ?? (res.data || []).length);
      setOffset(nextOffset);
    } catch (err) {
      setError(err?.message || 'Failed to fetch food nutrition data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMetadataAndSummary();
  }, [loadMetadataAndSummary]);

  useEffect(() => {
    runSearch(query, selectedCategory, 0);
  }, [selectedCategory, runSearch]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSubmit = (e) => {
    e.preventDefault();
    runSearch(query, selectedCategory, 0);
  };

  const toggleCompare = (id) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((item) => item !== id);
      if (prev.length >= 3) return [...prev.slice(1), id];
      return [...prev, id];
    });
  };

  const handleLogFood = async (food) => {
    setLoggingId(food.id);
    setError('');
    setSuccess('');
    try {
      const portion = getPortionForFood(food);
      const selectedMeal = mealTypes[food.id] || 'snack';
      const finalMeal =
        selectedMeal === 'custom'
          ? (customMealInputs[food.id] || 'custom meal').trim()
          : selectedMeal;

      const res = await nutritionService.createFoodLog({
        food_item_id: food.id,
        quantity: portion.quantity,
        unit: portion.unit,
        meal_type: finalMeal,
      });
      setFoodLogs((prev) => [res.data, ...prev]);
      setSuccess(
        `Logged ${portion.quantity} ${portion.unit} of ${food.name} (~${portion.estimatedGrams}g) under ${finalMeal}.`
      );
      await loadMetadataAndSummary();
    } catch (err) {
      setError(err?.message || 'Could not log food entry.');
    } finally {
      setLoggingId(null);
    }
  };

  const handleDeleteLog = async (logId) => {
    try {
      await nutritionService.deleteFoodLog(logId);
      setFoodLogs((prev) => prev.filter((l) => l.id !== logId));
      await loadMetadataAndSummary();
    } catch (err) {
      setError(err?.message || 'Failed to delete food log.');
    }
  };

  const handleCreateCustomFood = async (e) => {
    e.preventDefault();
    setSavingCustom(true);
    setError('');
    try {
      const payload = {
        name: customForm.name.trim(),
        category: customForm.category.trim() || 'Custom',
        serving_size: customForm.serving_size.trim(),
        calories: Number(customForm.calories),
        protein: Number(customForm.protein),
        carbohydrates: Number(customForm.carbohydrates),
        fats: Number(customForm.fats),
        fiber: Number(customForm.fiber || 0),
        approximate_cost: Number(customForm.approximate_cost || 0),
      };
      const res = await nutritionService.createCustomFood(payload);
      setCustomModalOpen(false);
      setCustomForm({
        name: '',
        category: 'Custom',
        serving_size: '1 bowl (150g)',
        calories: '',
        protein: '',
        carbohydrates: '',
        fats: '',
        fiber: '0',
        approximate_cost: '0',
      });
      setSuccess(`Added custom food "${res.data.name}" to your catalog!`);
      await Promise.all([
        loadMetadataAndSummary(),
        runSearch(query, selectedCategory),
      ]);
    } catch (err) {
      setError(err?.message || 'Unable to add custom food item.');
    } finally {
      setSavingCustom(false);
    }
  };

  const comparedFoods = foods.filter((f) => compareIds.includes(f.id));

  const logTotals = useMemo(
    () =>
      foodLogs.reduce(
        (acc, l) => ({
          calories: acc.calories + Number(l.calories || 0),
          protein: acc.protein + Number(l.protein || 0),
          carbohydrates: acc.carbohydrates + Number(l.carbohydrates || 0),
          fats: acc.fats + Number(l.fats || 0),
          fiber: acc.fiber + Number(l.fiber || 0),
        }),
        { calories: 0, protein: 0, carbohydrates: 0, fats: 0, fiber: 0 }
      ),
    [foodLogs]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Smart Nutrition & Food Intelligence
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Track daily calories & macros, scan food photos, log meals by voice,
            and search the Indian food catalog.
          </p>
        </div>
        <Button size="sm" onClick={() => setCustomModalOpen(true)}>
          <Plus className="h-4 w-4" />
          Add Custom Food
        </Button>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
              activeTab === id
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Icon className="h-4 w-4" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      <Alert type="error" message={error} onDismiss={() => setError('')} />
      <Alert type="success" message={success} onDismiss={() => setSuccess('')} />

      {activeTab === 'tracker' && (
        <>
          <SmartCalorieDashboard summary={summary} />
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Utensils className="h-4 w-4 text-emerald-600" />
                <h2 className="text-base font-bold text-slate-900">
                  Recent Food Logs ({foodLogs.length})
                </h2>
              </div>
              {foodLogs.length > 0 && (
                <div className="flex flex-wrap gap-2 text-xs">
                  <Badge tone="slate">{Math.round(logTotals.calories)} kcal</Badge>
                  <Badge tone="emerald">{logTotals.protein.toFixed(1)}g P</Badge>
                  <Badge tone="sky">{logTotals.carbohydrates.toFixed(1)}g C</Badge>
                  <Badge tone="amber">{logTotals.fats.toFixed(1)}g F</Badge>
                </div>
              )}
            </div>
            {foodLogs.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">
                No food entries logged yet. Switch to AI Image Scanner, Voice
                Food Logger, or Indian Food Database to log your meals.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-slate-100">
                {foodLogs.slice(0, 12).map((entry) => (
                  <li
                    key={entry.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                  >
                    <div className="flex items-center gap-2.5">
                      <SmartImage
                        src={getFoodImageUrl(entry.food_name, entry.meal_type, entry.image_url)}
                        alt={entry.food_name}
                        className="h-9 w-9 shrink-0 rounded-lg border border-slate-100 object-cover"
                      />
                      <div>
                        <span className="font-bold text-slate-900">
                          {entry.food_name}
                        </span>{' '}
                        <span className="text-slate-500">
                          ({entry.serving_size}
                          {entry.estimated_grams ? ` • ~${Math.round(entry.estimated_grams)}g` : ''} •{' '}
                          <span className="capitalize">{entry.meal_type}</span> •{' '}
                          {formatDate(entry.logged_at)})
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-700">
                        {Math.round(entry.calories)} kcal • {entry.protein}g P
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteLog(entry.id)}
                        className="rounded-lg p-1 text-rose-600 hover:bg-rose-50"
                        title="Delete log"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}

      {activeTab === 'image' && (
        <FoodImageScanner onSavedToLogs={loadMetadataAndSummary} />
      )}

      {activeTab === 'voice' && (
        <VoiceFoodLogger onSavedToLogs={loadMetadataAndSummary} />
      )}

      {activeTab === 'catalog' && (
        <>
          <Card padding="p-4">
            <form onSubmit={handleSubmit} className="flex flex-col gap-3 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search e.g. Idli, Seb (Apple), Kela, Pesarattu, Paneer, Chicken, Dal..."
                  className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-4 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-700"
              >
                {(categories.length ? categories : ['All']).map((cat) => (
                  <option key={cat} value={cat}>
                    {cat === 'All' ? 'All Categories' : cat}
                  </option>
                ))}
              </select>
              <Button type="submit" loading={loading}>
                Search
              </Button>
            </form>
          </Card>

          {comparedFoods.length > 0 && (
            <Card className="border-emerald-200 bg-emerald-50/40">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
                  <Scale className="h-4 w-4 text-emerald-600" />
                  Nutrition Comparison ({comparedFoods.length}/3)
                </h2>
                <Button variant="ghost" size="sm" onClick={() => setCompareIds([])}>
                  Clear
                </Button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-emerald-200 text-xs uppercase text-slate-500">
                      <th className="py-2 pr-4">Food</th>
                      <th className="py-2 pr-4">Serving</th>
                      <th className="py-2 pr-4">Calories</th>
                      <th className="py-2 pr-4">Protein</th>
                      <th className="py-2 pr-4">Carbs</th>
                      <th className="py-2 pr-4">Fats</th>
                      <th className="py-2 pr-4">Fiber</th>
                      <th className="py-2">Cost</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-emerald-100">
                    {comparedFoods.map((item) => {
                      const portion = getPortionForFood(item);
                      const ratio =
                        item.calories > 0 ? portion.calories / item.calories : portion.quantity;
                      return (
                        <tr key={item.id} className="font-medium text-slate-800">
                          <td className="py-2.5 pr-4">
                            <div className="flex items-center gap-2 font-bold">
                              <SmartImage
                                src={getFoodImageUrl(item.name, item.category, item.image_url)}
                                alt={item.name}
                                className="h-8 w-8 rounded-lg object-cover"
                              />
                              <span>{item.name}</span>
                            </div>
                          </td>
                          <td className="py-2.5 pr-4 text-xs text-slate-500">
                            {portion.quantity} {portion.unit} (~{portion.estimatedGrams}g)
                          </td>
                          <td className="py-2.5 pr-4">
                            {Math.round(portion.calories)} kcal
                          </td>
                          <td className="py-2.5 pr-4 text-emerald-700">
                            {portion.protein.toFixed(1)} g
                          </td>
                          <td className="py-2.5 pr-4">
                            {portion.carbohydrates.toFixed(1)} g
                          </td>
                          <td className="py-2.5 pr-4">
                            {portion.fats.toFixed(1)} g
                          </td>
                          <td className="py-2.5 pr-4">
                            {portion.fiber.toFixed(1)} g
                          </td>
                          <td className="py-2.5">
                            {formatCurrencyINR((item.approximate_cost || 0) * ratio)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {loading ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div
                  key={i}
                  className="h-64 animate-pulse rounded-2xl border border-slate-200 bg-white p-5"
                >
                  <div className="flex gap-3">
                    <div className="h-14 w-14 rounded-xl bg-slate-200" />
                    <div className="flex-1 space-y-2">
                      <div className="h-4 w-3/4 rounded bg-slate-200" />
                      <div className="h-3 w-1/2 rounded bg-slate-100" />
                    </div>
                  </div>
                  <div className="mt-5 h-9 rounded-xl bg-slate-100" />
                  <div className="mt-4 grid grid-cols-3 gap-2">
                    <div className="h-12 rounded-lg bg-slate-100" />
                    <div className="h-12 rounded-lg bg-slate-100" />
                    <div className="h-12 rounded-lg bg-slate-100" />
                  </div>
                </div>
              ))}
            </div>
          ) : foods.length === 0 ? (
            <EmptyState
              icon={Sparkles}
              title="No matching foods found"
              description="Try another name/regional alias (like seb, kela, chapati, pesarattu), clear the category filter, or add a custom food item."
            />
          ) : (
            <div>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-slate-500">
                <span>
                  Showing {offset + 1}&ndash;{offset + foods.length} of {totalFoods} food item(s)
                </span>
                {totalFoods > PAGE_SIZE && (
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={offset === 0 || loading}
                      onClick={() => runSearch(query, selectedCategory, Math.max(0, offset - PAGE_SIZE))}
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      Previous
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={offset + PAGE_SIZE >= totalFoods || loading}
                      onClick={() => runSearch(query, selectedCategory, offset + PAGE_SIZE)}
                    >
                      Next
                      <ChevronRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {foods.map((food) => {
                  const portion = getPortionForFood(food);
                  const options =
                    Array.isArray(food.serving_options) && food.serving_options.length > 0
                      ? food.serving_options
                      : [
                          {
                            unit: food.base_unit || 'serving',
                            label: food.serving_size,
                            grams: food.serving_grams || 100,
                          },
                          { unit: 'g', label: 'g (grams)', grams: 1 },
                        ];
                  const mealType = mealTypes[food.id] || 'snack';
                  const isCompared = compareIds.includes(food.id);
                  const step = isContinuousUnit(portion.unit) ? 25 : 0.5;
                  const ratio =
                    food.calories > 0 ? portion.calories / food.calories : portion.quantity;

                  return (
                    <Card
                      key={food.id}
                      className="flex flex-col justify-between"
                      padding="p-5"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3">
                            <SmartImage
                              src={getFoodImageUrl(food.name, food.category, food.image_url)}
                              alt={food.name}
                              className="h-14 w-14 shrink-0 rounded-xl border border-slate-100 object-cover"
                            />
                            <div>
                              <button
                                type="button"
                                onClick={() => setDetailFood(food)}
                                className="text-left text-base font-bold text-slate-900 hover:text-emerald-700"
                              >
                                {food.name}
                              </button>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                                <span className="font-medium text-emerald-700">
                                  {food.category}
                                </span>
                                {food.data_confidence === 'verified' ? (
                                  <Badge tone="emerald">Verified</Badge>
                                ) : food.is_custom ? (
                                  <Badge tone="sky">Custom</Badge>
                                ) : (
                                  <Badge tone="slate">Standard</Badge>
                                )}
                              </div>
                            </div>
                          </div>
                          <Badge tone="emerald">
                            {formatCurrencyINR((food.approximate_cost || 0) * ratio)}
                          </Badge>
                        </div>

                        <p className="mt-2 text-xs text-slate-500">
                          Portion: <strong className="text-slate-700">{portion.quantity} {portion.unit}</strong>{' '}
                          (~{portion.estimatedGrams}g)
                        </p>

                        {/* Minus / Quantity / Plus + Unit Selector */}
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <div className="flex items-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                            <button
                              type="button"
                              aria-label={`Decrease quantity for ${food.name}`}
                              onClick={() => {
                                const minQty = isContinuousUnit(portion.unit) ? 5 : 0.5;
                                const nextQty = Math.max(
                                  minQty,
                                  Math.round((portion.quantity - step) * 100) / 100
                                );
                                setQuantities((prev) => ({ ...prev, [food.id]: nextQty }));
                              }}
                              className="px-2.5 py-1.5 text-slate-700 hover:bg-slate-200"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <input
                              type="number"
                              aria-label={`Quantity for ${food.name}`}
                              step={isContinuousUnit(portion.unit) ? '10' : '0.5'}
                              min={isContinuousUnit(portion.unit) ? 5 : 0.25}
                              max={2000}
                              value={portion.quantity}
                              onChange={(e) =>
                                setQuantities((prev) => ({
                                  ...prev,
                                  [food.id]: Math.max(0.1, Number(e.target.value) || 1),
                                }))
                              }
                              className="w-14 bg-white py-1 text-center text-xs font-bold text-slate-900 focus:outline-none"
                            />
                            <button
                              type="button"
                              aria-label={`Increase quantity for ${food.name}`}
                              onClick={() => {
                                const nextQty = Math.min(
                                  2000,
                                  Math.round((portion.quantity + step) * 100) / 100
                                );
                                setQuantities((prev) => ({ ...prev, [food.id]: nextQty }));
                              }}
                              className="px-2.5 py-1.5 text-slate-700 hover:bg-slate-200"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <select
                            aria-label={`Unit for ${food.name}`}
                            value={portion.unit}
                            onChange={(e) => {
                              const nextUnit = e.target.value;
                              const wasCont = isContinuousUnit(portion.unit);
                              const nextCont = isContinuousUnit(nextUnit);
                              setUnits((prev) => ({ ...prev, [food.id]: nextUnit }));
                              if (!wasCont && nextCont) {
                                setQuantities((prev) => ({
                                  ...prev,
                                  [food.id]: Math.max(25, Math.round(portion.estimatedGrams || 100)),
                                }));
                              } else if (wasCont && !nextCont) {
                                setQuantities((prev) => ({ ...prev, [food.id]: 1 }));
                              }
                            }}
                            className="flex-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium"
                          >
                            {options.map((opt) => (
                              <option key={opt.unit} value={opt.unit}>
                                {opt.label || opt.unit}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="mt-2">
                          <select
                            value={mealType}
                            onChange={(e) =>
                              setMealTypes((prev) => ({
                                ...prev,
                                [food.id]: e.target.value,
                              }))
                            }
                            className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium capitalize"
                          >
                            <option value="breakfast">Breakfast</option>
                            <option value="lunch">Lunch</option>
                            <option value="snack">Snack</option>
                            <option value="dinner">Dinner</option>
                            <option value="custom">Custom Meal...</option>
                          </select>
                        </div>

                        {mealType === 'custom' && (
                          <input
                            type="text"
                            value={customMealInputs[food.id] || ''}
                            onChange={(e) =>
                              setCustomMealInputs((prev) => ({
                                ...prev,
                                [food.id]: e.target.value,
                              }))
                            }
                            placeholder="e.g., Pre-Workout, Late Dinner"
                            className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs"
                          />
                        )}

                        <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                          <div className="rounded-lg bg-slate-50 p-2">
                            <span className="text-slate-500">Calories</span>
                            <p className="font-bold text-slate-900">
                              {Math.round(portion.calories)}
                            </p>
                          </div>
                          <div className="rounded-lg bg-emerald-50 p-2">
                            <span className="text-emerald-700">Protein</span>
                            <p className="font-bold text-emerald-900">
                              {portion.protein.toFixed(1)}g
                            </p>
                          </div>
                          <div className="rounded-lg bg-slate-50 p-2">
                            <span className="text-slate-500">Carbs</span>
                            <p className="font-bold text-slate-900">
                              {portion.carbohydrates.toFixed(1)}g
                            </p>
                          </div>
                          <div className="rounded-lg bg-slate-50 p-2">
                            <span className="text-slate-500">Fats</span>
                            <p className="font-bold text-slate-900">
                              {portion.fats.toFixed(1)}g
                            </p>
                          </div>
                          <div className="rounded-lg bg-slate-50 p-2">
                            <span className="text-slate-500">Fiber</span>
                            <p className="font-bold text-slate-900">
                              {portion.fiber.toFixed(1)}g
                            </p>
                          </div>
                        </div>
                      </div>

                      <div className="mt-4 flex gap-2">
                        <Button
                          size="sm"
                          loading={loggingId === food.id}
                          onClick={() => handleLogFood(food)}
                          className="flex-1"
                        >
                          Log Food
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setDetailFood(food)}
                          title="View full food nutrition details"
                          aria-label={`Details for ${food.name}`}
                        >
                          <Info className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant={isCompared ? 'subtle' : 'secondary'}
                          size="sm"
                          onClick={() => toggleCompare(food.id)}
                        >
                          {isCompared ? 'Comparing' : 'Compare'}
                        </Button>
                      </div>
                    </Card>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}

      {/* Food Details Modal */}
      <Modal
        open={Boolean(detailFood)}
        onClose={() => setDetailFood(null)}
        title={detailFood?.name || 'Food Details'}
      >
        {detailFood && (
          <div className="space-y-4 text-sm">
            <div className="flex items-start gap-4">
              <SmartImage
                src={getFoodImageUrl(detailFood.name, detailFood.category, detailFood.image_url)}
                alt={detailFood.name}
                className="h-20 w-20 shrink-0 rounded-2xl border border-slate-200 object-cover"
              />
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="emerald">{detailFood.category}</Badge>
                  <Badge tone={detailFood.data_confidence === 'verified' ? 'emerald' : 'slate'}>
                    {detailFood.data_source || 'Reference Catalog'} ({detailFood.data_confidence || 'verified'})
                  </Badge>
                </div>
                <p className="text-xs text-slate-600">
                  Base serving: <strong>{detailFood.serving_size}</strong>
                  {detailFood.serving_grams ? ` (~${detailFood.serving_grams}g)` : ''}
                </p>
                {detailFood.aliases && (
                  <p className="text-xs text-slate-500">
                    Aliases: <span className="italic">{detailFood.aliases}</span>
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-xs">
              <div className="rounded-xl bg-slate-50 p-2.5">
                <span className="text-slate-500">Calories</span>
                <p className="text-base font-bold text-slate-900">{detailFood.calories} kcal</p>
              </div>
              <div className="rounded-xl bg-emerald-50 p-2.5">
                <span className="text-emerald-700">Protein</span>
                <p className="text-base font-bold text-emerald-900">{detailFood.protein} g</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-2.5">
                <span className="text-slate-500">Carbohydrates</span>
                <p className="text-base font-bold text-slate-900">{detailFood.carbohydrates} g</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-2.5">
                <span className="text-slate-500">Fats</span>
                <p className="text-base font-bold text-slate-900">{detailFood.fats} g</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-2.5">
                <span className="text-slate-500">Fiber</span>
                <p className="text-base font-bold text-slate-900">{detailFood.fiber || 0} g</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-2.5">
                <span className="text-slate-500">Sugar / Sodium</span>
                <p className="text-sm font-bold text-slate-900">
                  {detailFood.sugar || 0}g / {detailFood.sodium_mg || 0}mg
                </p>
              </div>
            </div>

            {Array.isArray(detailFood.serving_options) && detailFood.serving_options.length > 0 && (
              <div>
                <h4 className="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                  Supported Units & Weights
                </h4>
                <div className="flex flex-wrap gap-1.5">
                  {detailFood.serving_options.map((opt) => (
                    <Badge key={opt.unit} tone="slate">
                      {opt.label || opt.unit} ({opt.grams}g)
                    </Badge>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Custom Food Modal */}
      <Modal
        open={customModalOpen}
        onClose={() => setCustomModalOpen(false)}
        title="Add Custom Food Item"
      >
        <form onSubmit={handleCreateCustomFood} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Food Name
              </label>
              <input
                type="text"
                required
                value={customForm.name}
                onChange={(e) =>
                  setCustomForm({ ...customForm, name: e.target.value })
                }
                placeholder="e.g., Homemade Millet Khichdi"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Category
              </label>
              <input
                type="text"
                required
                value={customForm.category}
                onChange={(e) =>
                  setCustomForm({ ...customForm, category: e.target.value })
                }
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Serving Size
              </label>
              <input
                type="text"
                required
                value={customForm.serving_size}
                onChange={(e) =>
                  setCustomForm({ ...customForm, serving_size: e.target.value })
                }
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Calories (kcal)
              </label>
              <input
                type="number"
                step="0.1"
                min={0}
                required
                value={customForm.calories}
                onChange={(e) =>
                  setCustomForm({ ...customForm, calories: e.target.value })
                }
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Protein (g)
              </label>
              <input
                type="number"
                step="0.1"
                min={0}
                required
                value={customForm.protein}
                onChange={(e) =>
                  setCustomForm({ ...customForm, protein: e.target.value })
                }
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Carbs (g)
              </label>
              <input
                type="number"
                step="0.1"
                min={0}
                required
                value={customForm.carbohydrates}
                onChange={(e) =>
                  setCustomForm({ ...customForm, carbohydrates: e.target.value })
                }
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Fats (g)
              </label>
              <input
                type="number"
                step="0.1"
                min={0}
                required
                value={customForm.fats}
                onChange={(e) =>
                  setCustomForm({ ...customForm, fats: e.target.value })
                }
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Fiber (g)
              </label>
              <input
                type="number"
                step="0.1"
                min={0}
                value={customForm.fiber}
                onChange={(e) =>
                  setCustomForm({ ...customForm, fiber: e.target.value })
                }
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Est. Cost (₹)
              </label>
              <input
                type="number"
                step="0.5"
                min={0}
                value={customForm.approximate_cost}
                onChange={(e) =>
                  setCustomForm({
                    ...customForm,
                    approximate_cost: e.target.value,
                  })
                }
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="secondary"
              onClick={() => setCustomModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" loading={savingCustom}>
              Save Custom Food
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
