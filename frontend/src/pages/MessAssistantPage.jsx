import { useCallback, useEffect, useMemo, useState } from 'react';
import { Search, Sparkles, UtensilsCrossed } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { nutritionService } from '../services/nutritionService';
import { formatCurrencyINR, getTodayWeekday } from '../utils/formatters';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Spinner,
} from '../components/common/UI';

const DAYS = [
  'All',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

const MEAL_TYPES = ['all', 'breakfast', 'lunch', 'snacks', 'dinner'];

export default function MessAssistantPage() {
  const { profile } = useAuth();
  const [menu, setMenu] = useState([]);
  const [selectedDay, setSelectedDay] = useState(getTodayWeekday());
  const [mealFilter, setMealFilter] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [maxBudget, setMaxBudget] = useState(profile?.daily_food_budget || 180);

  const [recommendation, setRecommendation] = useState(null);
  const [loadingMenu, setLoadingMenu] = useState(true);
  const [loadingRec, setLoadingRec] = useState(false);
  const [error, setError] = useState('');

  const fetchMenu = useCallback(async () => {
    setLoadingMenu(true);
    setError('');
    try {
      const params = {};
      if (selectedDay !== 'All') params.day = selectedDay;
      if (mealFilter !== 'all') params.meal_type = mealFilter;
      const res = await nutritionService.getMessMenu(params);
      setMenu(res.data || []);
    } catch (err) {
      setError(err?.message || 'Failed to load mess menu.');
    } finally {
      setLoadingMenu(false);
    }
  }, [selectedDay, mealFilter]);

  useEffect(() => {
    fetchMenu();
  }, [fetchMenu]);

  const filteredMenu = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return menu;
    return menu.filter((item) =>
      item.food_name.toLowerCase().includes(q)
    );
  }, [menu, searchTerm]);

  const groupedByMeal = useMemo(() => {
    const groups = { breakfast: [], lunch: [], snacks: [], dinner: [] };
    for (const item of filteredMenu) {
      const key = item.meal_type.toLowerCase();
      if (!groups[key]) groups[key] = [];
      groups[key].push(item);
    }
    return groups;
  }, [filteredMenu]);

  const handleRecommend = async () => {
    setLoadingRec(true);
    setError('');
    try {
      const payload = {
        available_day: selectedDay === 'All' ? getTodayWeekday() : selectedDay,
        meal_type: mealFilter === 'all' ? null : mealFilter,
        dietary_preference: profile?.dietary_preference || 'balanced',
        max_budget: Number(maxBudget) || 180,
        fitness_goal: profile?.fitness_goal || 'general_fitness',
      };
      const res = await nutritionService.recommendMessMeals(payload);
      setRecommendation(res.data);
    } catch (err) {
      setError(err?.message || 'Could not generate mess recommendations.');
    } finally {
      setLoadingRec(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            AI Mess Assistant
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Browse available hostel/canteen meals and get goal-aligned
            recommendations strictly from today&apos;s menu.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="number"
            min={20}
            max={5000}
            value={maxBudget}
            onChange={(e) => setMaxBudget(e.target.value)}
            className="w-24 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
            aria-label="Max budget INR"
          />
          <Button onClick={handleRecommend} loading={loadingRec}>
            <Sparkles className="h-4 w-4" />
            Recommend Mess Meals
          </Button>
        </div>
      </div>

      <Alert type="error" message={error} onDismiss={() => setError('')} />

      {/* AI Mess Recommendations */}
      {recommendation && (
        <Card className="border-emerald-200 bg-emerald-50/50">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                Recommended From Available Menu
              </p>
              <p className="mt-1 text-sm font-medium text-slate-800">
                {recommendation.summary}
              </p>
            </div>
            <div className="flex gap-2">
              <Badge tone="emerald">
                {Math.round(recommendation.total_calories)} kcal
              </Badge>
              <Badge tone="sky">{recommendation.total_protein}g protein</Badge>
              <Badge tone="slate">
                {formatCurrencyINR(recommendation.total_cost)}
              </Badge>
            </div>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(recommendation.recommendations || []).map((rec) => (
              <div
                key={rec.id}
                className="rounded-xl border border-emerald-200 bg-white p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-bold text-slate-900">
                    {rec.food_name}
                  </p>
                  <Badge tone="emerald" className="capitalize">
                    {rec.meal_type}
                  </Badge>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {rec.calories} kcal • {rec.protein}g protein •{' '}
                  {formatCurrencyINR(rec.approximate_cost)}
                </p>
                <p className="mt-2 text-xs text-emerald-800">{rec.reason}</p>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Filters */}
      <Card padding="p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search mess dishes (e.g., Paneer, Eggs, Dal, Idli)..."
              className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-4 text-sm focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              value={selectedDay}
              onChange={(e) => setSelectedDay(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              {DAYS.map((day) => (
                <option key={day} value={day}>
                  {day}
                </option>
              ))}
            </select>
            <select
              value={mealFilter}
              onChange={(e) => setMealFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm capitalize"
            >
              {MEAL_TYPES.map((type) => (
                <option key={type} value={type} className="capitalize">
                  {type === 'all' ? 'All Meals' : type}
                </option>
              ))}
            </select>
          </div>
        </div>
      </Card>

      {/* Categorized Sections */}
      {loadingMenu ? (
        <Spinner label="Loading mess menu..." />
      ) : filteredMenu.length === 0 ? (
        <EmptyState
          icon={UtensilsCrossed}
          title="No mess menu items match"
          description="Try selecting a different day or clearing your search filter."
        />
      ) : (
        <div className="space-y-6">
          {Object.entries(groupedByMeal).map(([mealType, items]) => {
            if (!items || items.length === 0) return null;
            return (
              <div key={mealType}>
                <h2 className="mb-3 text-base font-bold capitalize text-slate-900">
                  {mealType}
                </h2>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {items.map((item) => (
                    <Card key={item.id} padding="p-4">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm font-bold text-slate-900">
                          {item.food_name}
                        </h3>
                        <Badge tone="emerald">
                          {formatCurrencyINR(item.approximate_cost)}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        {item.available_day} • {item.serving_size}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
                        <Badge tone="slate">{item.calories} kcal</Badge>
                        <Badge tone="emerald">{item.protein}g P</Badge>
                        <Badge tone="sky">{item.carbohydrates}g C</Badge>
                        <Badge tone="amber">{item.fats}g F</Badge>
                      </div>
                    </Card>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
