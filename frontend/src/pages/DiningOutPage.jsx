import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Save, Search, Sparkles, Utensils } from 'lucide-react';
import { nutritionService } from '../services/nutritionService';
import { formatCurrencyINR } from '../utils/formatters';
import { getFoodImageUrl } from '../utils/imageMapper';
import SmartImage from '../components/common/SmartImage';
import { Alert, Badge, Button, Card, Spinner } from '../components/common/UI';

export default function DiningOutPage() {
  const [query, setQuery] = useState('');
  const [options, setOptions] = useState([]);
  const [mealName, setMealName] = useState('');
  const [restaurantType, setRestaurantType] = useState('Indian restaurant');
  const [recommendation, setRecommendation] = useState(null);

  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [logging, setLogging] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadOptions = useCallback(async (q = '') => {
    setLoading(true);
    try {
      const res = await nutritionService.searchDiningOptions(q);
      setOptions(res.data || []);
    } catch (err) {
      setError(err?.message || 'Failed to load dining-out meals.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOptions('');
  }, [loadOptions]);

  const handleAnalyze = async (targetMeal) => {
    const chosen = (targetMeal || mealName).trim();
    if (!chosen) {
      setError('Enter or select a restaurant meal to analyze.');
      return;
    }
    setMealName(chosen);
    setAnalyzing(true);
    setError('');
    setSuccess('');
    try {
      const res = await nutritionService.recommendDiningOut({
        meal_name: chosen,
        restaurant_type: restaurantType,
      });
      setRecommendation(res.data);
    } catch (err) {
      setError(err?.message || 'Could not generate dining-out guidance.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleLogMeal = async () => {
    if (!recommendation) return;
    setLogging(true);
    setError('');
    try {
      const est = recommendation.estimated_nutrition;
      await nutritionService.createFoodLog({
        food_name: `${recommendation.meal_name} (Dining Out)`,
        meal_type: 'dinner',
        serving_size: est.serving_size,
        servings_count: 1,
        calories: est.calories,
        protein: est.protein,
        carbohydrates: est.carbohydrates,
        fats: est.fats,
        fiber: est.fiber || 0,
      });
      setSuccess(`Logged "${recommendation.meal_name}" to your food logs!`);
    } catch (err) {
      setError(err?.message || 'Could not log restaurant meal.');
    } finally {
      setLogging(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Healthy Dining-Out Assistant
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Evaluate restaurant meals against your remaining daily calories &
          protein, discover balanced side dishes and swaps, and log directly.
        </p>
      </div>

      <Alert type="error" message={error} onDismiss={() => setError('')} />
      <Alert type="success" message={success} onDismiss={() => setSuccess('')} />

      <Card>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleAnalyze();
          }}
          className="grid gap-3 md:grid-cols-12"
        >
          <div className="md:col-span-6">
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Restaurant Meal
            </label>
            <input
              type="text"
              value={mealName}
              onChange={(e) => setMealName(e.target.value)}
              placeholder="e.g., Tandoori Chicken with Roti, Paneer Tikka, Masala Dosa"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
            />
          </div>
          <div className="md:col-span-4">
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Venue / Cuisine
            </label>
            <input
              type="text"
              value={restaurantType}
              onChange={(e) => setRestaurantType(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
            />
          </div>
          <div className="flex items-end md:col-span-2">
            <Button type="submit" loading={analyzing} className="w-full">
              <Sparkles className="h-4 w-4" />
              Analyze
            </Button>
          </div>
        </form>
      </Card>

      {recommendation && (
        <Card className="border-emerald-200 bg-emerald-50/40">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase text-emerald-700">
                Dining-Out Guidance (Estimated Nutrition)
              </p>
              <h2 className="mt-1 text-xl font-bold text-slate-900">
                {recommendation.meal_name}
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                {recommendation.fit_with_remaining_budget}
              </p>
            </div>
            <Button loading={logging} onClick={handleLogMeal}>
              <Save className="h-4 w-4" />
              Log Restaurant Meal
            </Button>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div className="rounded-xl bg-white p-3 text-xs">
              <span className="text-slate-500">Est. Calories</span>
              <p className="text-base font-bold text-slate-900">
                {recommendation.estimated_nutrition.calories} kcal
              </p>
            </div>
            <div className="rounded-xl bg-white p-3 text-xs">
              <span className="text-emerald-700">Protein</span>
              <p className="text-base font-bold text-emerald-900">
                {recommendation.estimated_nutrition.protein} g
              </p>
            </div>
            <div className="rounded-xl bg-white p-3 text-xs">
              <span className="text-slate-500">Carbs</span>
              <p className="text-base font-bold text-slate-900">
                {recommendation.estimated_nutrition.carbohydrates} g
              </p>
            </div>
            <div className="rounded-xl bg-white p-3 text-xs">
              <span className="text-slate-500">Fats</span>
              <p className="text-base font-bold text-slate-900">
                {recommendation.estimated_nutrition.fats} g
              </p>
            </div>
            <div className="rounded-xl bg-white p-3 text-xs">
              <span className="text-slate-500">Remaining Today</span>
              <p className="text-base font-bold text-slate-900">
                {recommendation.remaining_daily_calories} kcal
              </p>
            </div>
          </div>

          <p className="mt-4 rounded-xl bg-white px-4 py-3 text-sm text-slate-800">
            <strong>Portion Guidance:</strong> {recommendation.portion_guidance}
          </p>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl bg-white p-4 text-xs">
              <h3 className="font-bold uppercase text-emerald-700">
                Recommended Side Dishes
              </h3>
              <ul className="mt-2 space-y-1.5 text-slate-700">
                {(recommendation.recommended_sides || []).map((s, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    <span>{s}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-xl bg-white p-4 text-xs">
              <h3 className="font-bold uppercase text-slate-600">
                Healthier Swaps
              </h3>
              <ul className="mt-2 space-y-1.5 text-slate-700">
                {(recommendation.healthier_swaps || []).map((s, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <Utensils className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
                    <span>{s}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Card>
      )}

      {/* Searchable Catalog Options */}
      <Card>
        <div className="mb-4 flex items-center gap-3">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                loadOptions(e.target.value);
              }}
              placeholder="Browse restaurant & bowl dishes..."
              className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-4 text-sm"
            />
          </div>
        </div>

        {loading ? (
          <Spinner label="Loading dining options..." />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {options.slice(0, 18).map((item) => (
              <div
                key={item.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 p-4"
              >
                <div className="flex items-start gap-3">
                  <SmartImage
                    src={getFoodImageUrl(item.name, item.category, item.image_url)}
                    alt={item.name}
                    className="h-12 w-12 shrink-0 rounded-xl border border-slate-100 object-cover"
                  />
                  <div className="flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-bold text-slate-900">
                        {item.name}
                      </h3>
                      <Badge tone="emerald">
                        {formatCurrencyINR(item.approximate_cost)}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {item.serving_size} • {item.calories} kcal • {item.protein}g P
                    </p>
                  </div>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => handleAnalyze(item.name)}
                  className="mt-3 w-full"
                >
                  Check Fit & Swaps
                </Button>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
