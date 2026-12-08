import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Flame, Utensils } from 'lucide-react';
import { formatShortDate } from '../../utils/formatters';
import { Badge, Card } from '../common/UI';

function ProgressBar({ label, current, goal, unit = 'g', tone = 'emerald' }) {
  const pct = goal > 0 ? Math.min(100, Math.round((current / goal) * 100)) : 0;
  const barColors = {
    emerald: 'bg-emerald-600',
    sky: 'bg-sky-500',
    amber: 'bg-amber-500',
    slate: 'bg-slate-700',
  };

  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-xs">
        <span className="font-semibold text-slate-700">{label}</span>
        <span className="text-slate-600">
          <strong className="text-slate-900">{current}</strong> / {goal} {unit} ({pct}%)
        </span>
      </div>
      <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
        <div
          className={`h-full rounded-full transition-all ${barColors[tone] || barColors.emerald}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export default function SmartCalorieDashboard({ summary }) {
  if (!summary) return null;

  const { goals, consumed, remaining_calories, meal_wise, weekly_history } = summary;
  const chartData = (weekly_history || []).map((d) => ({
    date: formatShortDate(d.date),
    calories: d.calories,
    goal: goals.calories,
  }));

  return (
    <div className="space-y-6">
      {/* Top Calorie Overview */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card padding="p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Daily Calorie Goal
          </p>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {goals.calories} kcal
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {goals.biometrics_complete
              ? 'Calculated from your verified profile'
              : 'Baseline estimate (complete Profile for Mifflin-St Jeor)'}
          </p>
        </Card>

        <Card padding="p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Calories Consumed Today
          </p>
          <p className="mt-2 text-2xl font-bold text-emerald-700">
            {Math.round(consumed.calories)} kcal
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Weekly average: {Math.round(summary.weekly_average_calories || 0)} kcal/day
          </p>
        </Card>

        <Card padding="p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Remaining Calories
          </p>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {Math.round(remaining_calories)} kcal
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Fiber today: {consumed.fiber}g / {goals.fiber}g target
          </p>
        </Card>
      </div>

      {/* Macro Bars + Meal-Wise Breakdown */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-6">
          <div className="mb-4 flex items-center gap-2">
            <Flame className="h-4 w-4 text-emerald-600" />
            <h2 className="text-base font-bold text-slate-900">
              Today&apos;s Macro Progress
            </h2>
          </div>
          <div className="space-y-4">
            <ProgressBar
              label="Protein"
              current={consumed.protein}
              goal={goals.protein}
              tone="emerald"
            />
            <ProgressBar
              label="Carbohydrates"
              current={consumed.carbohydrates}
              goal={goals.carbohydrates}
              tone="sky"
            />
            <ProgressBar
              label="Fats"
              current={consumed.fats}
              goal={goals.fats}
              tone="amber"
            />
            <ProgressBar
              label="Dietary Fiber"
              current={consumed.fiber}
              goal={goals.fiber}
              tone="slate"
            />
          </div>
        </Card>

        <Card className="lg:col-span-6">
          <div className="mb-4 flex items-center gap-2">
            <Utensils className="h-4 w-4 text-emerald-600" />
            <h2 className="text-base font-bold text-slate-900">
              Meal-Wise Breakdown
            </h2>
          </div>
          {meal_wise.length === 0 ? (
            <p className="text-sm text-slate-500">
              No meals logged today yet. Use Food Search, Image Scanner, or
              Voice Logger to add meals.
            </p>
          ) : (
            <div className="space-y-2.5">
              {meal_wise.map((m) => (
                <div
                  key={m.meal_type}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <p className="font-bold capitalize text-slate-900">
                      {m.meal_type}
                    </p>
                    <p className="text-slate-500">{m.items_count} item(s)</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Badge tone="slate">{Math.round(m.calories)} kcal</Badge>
                    <Badge tone="emerald">{m.protein}g P</Badge>
                    <Badge tone="sky">{m.carbohydrates}g C</Badge>
                    <Badge tone="amber">{m.fats}g F</Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Weekly Calorie Chart */}
      <Card>
        <div className="mb-4">
          <h2 className="text-base font-bold text-slate-900">
            7-Day Calorie Intake History
          </h2>
          <p className="text-xs text-slate-500">
            Calculated directly from your saved food logs
          </p>
        </div>
        <div className="h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="date" tick={{ fontSize: 12, fill: '#64748b' }} />
              <YAxis tick={{ fontSize: 12, fill: '#64748b' }} />
              <Tooltip
                contentStyle={{
                  borderRadius: '12px',
                  border: '1px solid #e2e8f0',
                  fontSize: '12px',
                }}
                formatter={(val) => [`${val} kcal`, 'Calories']}
              />
              <Bar dataKey="calories" fill="#059669" radius={[8, 8, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>
    </div>
  );
}
