import { useCallback, useEffect, useState } from 'react';
import { Salad, ShoppingBag, Sparkles, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { nutritionService } from '../services/nutritionService';
import { formatCurrencyINR, formatDate, formatGoalLabel } from '../utils/formatters';
import { getFoodImageUrl } from '../utils/imageMapper';
import SmartImage from '../components/common/SmartImage';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Spinner,
} from '../components/common/UI';

export default function DietPlannerPage() {
  const { profile } = useAuth();
  const [plans, setPlans] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [activeDayIndex, setActiveDayIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [form, setForm] = useState({
    plan_period: 'daily',
    budget_period: 'daily',
    budget_amount: profile?.daily_food_budget || 200,
    dietary_preference: profile?.dietary_preference || 'vegetarian',
    fitness_goal: profile?.fitness_goal || 'fat_loss',
    number_of_meals: 4,
    portion_scale: 1.0,
    hostel_friendly: false,
    food_restrictions: Array.isArray(profile?.preferences?.food_restrictions)
      ? profile.preferences.food_restrictions.join(', ')
      : '',
  });

  const loadDietPlans = useCallback(async () => {
    setLoading(true);
    try {
      const res = await nutritionService.getDietPlans();
      const list = res.data || [];
      setPlans(list);
      if (list.length > 0 && !selectedId) {
        setSelectedId(list[0].id);
      }
    } catch (err) {
      setError(err?.message || 'Failed to load diet plans.');
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  useEffect(() => {
    loadDietPlans();
  }, [loadDietPlans]);

  const handleGenerate = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setGenerating(true);

    const rawBudget = Number(form.budget_amount || 200);
    const dailyBudget =
      form.budget_period === 'weekly'
        ? Math.max(20, Math.round(rawBudget / 7))
        : Math.max(20, rawBudget);

    try {
      const res = await nutritionService.generateDietPlan({
        plan_period: form.plan_period,
        daily_budget: dailyBudget,
        dietary_preference: form.dietary_preference,
        fitness_goal: form.fitness_goal,
        number_of_meals: Number(form.number_of_meals),
        portion_scale: Number(form.portion_scale),
        hostel_friendly: Boolean(form.hostel_friendly),
        food_restrictions: form.food_restrictions
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      });
      const created = res.data;
      setPlans((prev) => [created, ...prev]);
      setSelectedId(created.id);
      setActiveDayIndex(0);
      setSuccess(
        `AI ${form.plan_period === 'weekly' ? 'weekly' : 'daily'} meal plan generated and saved!`
      );
    } catch (err) {
      setError(err?.message || 'Failed to generate diet plan.');
    } finally {
      setGenerating(false);
    }
  };

  const handleDelete = async (id) => {
    setDeleting(true);
    setError('');
    try {
      await nutritionService.deleteDietPlan(id);
      const remaining = plans.filter((p) => p.id !== id);
      setPlans(remaining);
      setSelectedId(remaining[0]?.id || null);
      setSuccess('Diet plan deleted.');
    } catch (err) {
      setError(err?.message || 'Failed to delete diet plan.');
    } finally {
      setDeleting(false);
    }
  };

  const selectedPlan = plans.find((p) => p.id === selectedId) || null;
  const weeklyDays = selectedPlan?.plan_json?.weekly_plan || [];
  const activeDay = weeklyDays.length > 0 ? weeklyDays[activeDayIndex] || weeklyDays[0] : null;
  const displayedMeals = activeDay ? activeDay.meals : selectedPlan?.plan_json?.meals || [];
  const displayedTotals = activeDay ? activeDay.day_totals : selectedPlan?.plan_json?.daily_totals;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Smart Meal & Budget Diet Planner
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Generate daily or 7-day Indian meal plans with hostel/mess options,
          portion scaling, substitutions, and grocery lists.
        </p>
      </div>

      <Alert type="error" message={error} onDismiss={() => setError('')} />
      <Alert type="success" message={success} onDismiss={() => setSuccess('')} />

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Generator + Saved Plans */}
        <div className="space-y-6 lg:col-span-4">
          <Card>
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Sparkles className="h-4 w-4 text-emerald-600" />
              Create Personalized Plan
            </h2>
            <form onSubmit={handleGenerate} className="mt-4 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Plan Duration
                  </label>
                  <select
                    value={form.plan_period}
                    onChange={(e) =>
                      setForm({ ...form, plan_period: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                  >
                    <option value="daily">1-Day Plan</option>
                    <option value="weekly">7-Day Weekly Plan</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Portion Scale
                  </label>
                  <select
                    value={form.portion_scale}
                    onChange={(e) =>
                      setForm({ ...form, portion_scale: Number(e.target.value) })
                    }
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                  >
                    <option value={0.75}>0.75× Light</option>
                    <option value={1}>1.0× Standard</option>
                    <option value={1.25}>1.25× Active</option>
                    <option value={1.5}>1.5× High Calorie</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Budget Period
                  </label>
                  <select
                    value={form.budget_period}
                    onChange={(e) =>
                      setForm({ ...form, budget_period: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                  >
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Budget (₹)
                  </label>
                  <input
                    type="number"
                    min={20}
                    max={50000}
                    required
                    value={form.budget_amount}
                    onChange={(e) =>
                      setForm({ ...form, budget_amount: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Dietary Preference
                </label>
                <select
                  value={form.dietary_preference}
                  onChange={(e) =>
                    setForm({ ...form, dietary_preference: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                >
                  <option value="vegetarian">Vegetarian</option>
                  <option value="eggetarian">Eggetarian</option>
                  <option value="non_vegetarian">Non-Vegetarian</option>
                  <option value="vegan">Vegan</option>
                  <option value="balanced">Balanced</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Fitness Goal
                  </label>
                  <select
                    value={form.fitness_goal}
                    onChange={(e) =>
                      setForm({ ...form, fitness_goal: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                  >
                    <option value="fat_loss">Fat Loss</option>
                    <option value="muscle_gain">Muscle Gain</option>
                    <option value="maintenance">Maintenance</option>
                    <option value="general_fitness">General Fitness</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Meals / Day
                  </label>
                  <input
                    type="number"
                    min={2}
                    max={7}
                    value={form.number_of_meals}
                    onChange={(e) =>
                      setForm({ ...form, number_of_meals: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={form.hostel_friendly}
                  onChange={(e) =>
                    setForm({ ...form, hostel_friendly: e.target.checked })
                  }
                  className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                />
                Prioritize hostel & mess-friendly quick meals
              </label>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Allergies / Restrictions (comma-separated)
                </label>
                <input
                  type="text"
                  value={form.food_restrictions}
                  onChange={(e) =>
                    setForm({ ...form, food_restrictions: e.target.value })
                  }
                  placeholder="e.g., dairy, gluten, peanuts"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>

              <Button type="submit" loading={generating} className="w-full">
                <Sparkles className="h-4 w-4" />
                {generating ? 'Generating Meal Plan...' : 'Generate AI Diet Plan'}
              </Button>
            </form>
          </Card>

          <Card>
            <h2 className="text-base font-bold text-slate-900">
              Saved Meal Plans ({plans.length})
            </h2>
            {loading ? (
              <Spinner label="Loading diet plans..." />
            ) : plans.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">
                No saved meal plans yet.
              </p>
            ) : (
              <div className="mt-3 space-y-2">
                {plans.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(p.id);
                      setActiveDayIndex(0);
                    }}
                    className={`w-full rounded-xl border p-3 text-left transition-colors ${
                      p.id === selectedId
                        ? 'border-emerald-500 bg-emerald-50/70'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <p className="truncate text-sm font-semibold text-slate-900">
                      {p.title}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {p.plan_json?.plan_period === 'weekly' ? '7-Day' : 'Daily'} •{' '}
                      {formatCurrencyINR(p.budget)}/day • {formatDate(p.created_at)}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </Card>
        </div>

        {/* Selected Meal Plan Details */}
        <div className="space-y-5 lg:col-span-8">
          {loading ? (
            <Card>
              <Spinner label="Loading diet plan..." />
            </Card>
          ) : selectedPlan ? (
            <>
              <Card>
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h2 className="text-xl font-bold text-slate-900">
                      {selectedPlan.title}
                    </h2>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Badge tone="emerald">
                        Daily Budget: {formatCurrencyINR(selectedPlan.budget)}
                      </Badge>
                      {selectedPlan.plan_json?.weekly_estimated_cost && (
                        <Badge tone="sky">
                          Est. Weekly:{' '}
                          {formatCurrencyINR(
                            selectedPlan.plan_json.weekly_estimated_cost
                          )}
                        </Badge>
                      )}
                      <Badge tone="slate" className="capitalize">
                        {selectedPlan.plan_json?.dietary_preference || 'balanced'}
                      </Badge>
                      <Badge tone="slate">
                        {formatGoalLabel(selectedPlan.plan_json?.fitness_goal)}
                      </Badge>
                    </div>
                  </div>
                  <Button
                    variant="danger"
                    size="sm"
                    loading={deleting}
                    onClick={() => handleDelete(selectedPlan.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </Button>
                </div>

                {weeklyDays.length > 0 && (
                  <div className="mt-4 flex flex-wrap gap-1.5 border-t border-slate-100 pt-3">
                    {weeklyDays.map((d, idx) => (
                      <button
                        key={d.day}
                        type="button"
                        onClick={() => setActiveDayIndex(idx)}
                        className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${
                          idx === activeDayIndex
                            ? 'bg-emerald-600 text-white'
                            : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {d.day}
                      </button>
                    ))}
                  </div>
                )}

                {displayedTotals && (
                  <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-5">
                    <div className="rounded-xl bg-slate-50 p-3">
                      <p className="text-xs text-slate-500">Calories</p>
                      <p className="text-base font-bold text-slate-900">
                        {Math.round(displayedTotals.calories)} kcal
                      </p>
                    </div>
                    <div className="rounded-xl bg-emerald-50 p-3">
                      <p className="text-xs text-emerald-700">Protein</p>
                      <p className="text-base font-bold text-emerald-900">
                        {displayedTotals.protein_g} g
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3">
                      <p className="text-xs text-slate-500">Carbs</p>
                      <p className="text-base font-bold text-slate-900">
                        {displayedTotals.carbohydrates_g} g
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3">
                      <p className="text-xs text-slate-500">Fats</p>
                      <p className="text-base font-bold text-slate-900">
                        {displayedTotals.fat_g} g
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3">
                      <p className="text-xs text-slate-500">Est. Cost</p>
                      <p className="text-base font-bold text-slate-900">
                        {formatCurrencyINR(displayedTotals.approximate_cost)}
                      </p>
                    </div>
                  </div>
                )}
              </Card>

              <div className="grid gap-4 sm:grid-cols-2">
                {displayedMeals.map((meal, idx) => (
                  <Card key={`${meal.meal_type}-${idx}`} padding="p-5">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                      <h3 className="text-base font-bold text-slate-900">
                        {meal.meal_type}
                      </h3>
                      <Badge tone="emerald">
                        {formatCurrencyINR(meal.approximate_cost)}
                      </Badge>
                    </div>

                    <ul className="mt-3 space-y-2 text-sm text-slate-800">
                      {(meal.food_items || []).map((food, fIdx) => (
                        <li key={fIdx} className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <SmartImage
                              src={getFoodImageUrl(food, meal.meal_type)}
                              alt={food}
                              className="h-9 w-9 shrink-0 rounded-lg border border-slate-100 object-cover"
                            />
                            <span className="font-medium">{food}</span>
                          </div>
                          {meal.serving_sizes?.[fIdx] && (
                            <span className="shrink-0 text-xs text-slate-500">
                              {meal.serving_sizes[fIdx]}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>

                    <div className="mt-4 flex flex-wrap gap-2 text-xs">
                      <Badge tone="slate">
                        {Math.round(meal.estimated_calories)} kcal
                      </Badge>
                      <Badge tone="emerald">{meal.protein}g P</Badge>
                      <Badge tone="sky">{meal.carbohydrates}g C</Badge>
                      <Badge tone="amber">{meal.fat}g F</Badge>
                    </div>

                    <p className="mt-3 text-xs leading-relaxed text-slate-600">
                      {meal.preparation_instructions}
                    </p>

                    {meal.substitutions?.length > 0 && (
                      <p className="mt-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600">
                        <strong>Swaps:</strong> {meal.substitutions.join(' • ')}
                      </p>
                    )}
                  </Card>
                ))}
              </div>

              {(selectedPlan.plan_json?.grocery_items?.length > 0 ||
                selectedPlan.plan_json?.grocery_list?.length > 0) && (
                <Card>
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ShoppingBag className="h-4 w-4 text-emerald-600" />
                      <h3 className="text-base font-bold text-slate-900">
                        Grocery List &amp; Cost Breakdown
                      </h3>
                    </div>
                    <Badge tone="emerald">
                      Total:{' '}
                      {formatCurrencyINR(
                        selectedPlan.plan_json?.grocery_total_cost ??
                          selectedPlan.plan_json?.weekly_estimated_cost ??
                          0
                      )}
                    </Badge>
                  </div>
                  {selectedPlan.plan_json?.grocery_items?.length > 0 ? (
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {selectedPlan.plan_json.grocery_items.map((g, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                        >
                          <span className="font-medium text-slate-800">{g.item}</span>
                          <span className="font-bold text-emerald-700">
                            {formatCurrencyINR(g.estimated_cost_inr)}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {selectedPlan.plan_json.grocery_list.map((g, idx) => (
                        <Badge key={idx} tone="slate">
                          {g}
                        </Badge>
                      ))}
                    </div>
                  )}
                </Card>
              )}
            </>
          ) : (
            <EmptyState
              icon={Salad}
              title="No diet plan selected"
              description="Enter your daily or weekly food budget on the left to generate a personalized meal plan."
            />
          )}
        </div>
      </div>
    </div>
  );
}
