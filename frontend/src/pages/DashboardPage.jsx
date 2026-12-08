import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  Award,
  Bot,
  CalendarDays,
  Camera,
  CheckCircle2,
  Droplets,
  Dumbbell,
  Flame,
  Footprints,
  Moon,
  Plus,
  QrCode,
  RefreshCw,
  Salad,
  Scale,
  Search,
  Sparkles,
  Target,
  Utensils,
  UtensilsCrossed,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { progressService } from '../services/progressService';
import { scheduleService } from '../services/scheduleService';
import { workoutService } from '../services/workoutService';
import { aiService } from '../services/aiService';
import { wellnessService } from '../services/wellnessService';
import { formatDate, formatGoalLabel } from '../utils/formatters';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Spinner,
  StatCard,
} from '../components/common/UI';
import ProgressOverviewChart from '../components/dashboard/ProgressOverviewChart';

const QUICK_MODULES = [
  { to: '/nutrition', label: 'Smart Nutrition', icon: Search, desc: 'Food scan, voice & calories' },
  { to: '/packaged-foods', label: 'Barcode Scanner', icon: QrCode, desc: 'Packaged food labels' },
  { to: '/dining-out', label: 'Dining Out AI', icon: Utensils, desc: 'Smart menu picks' },
  { to: '/wellness', label: 'Water, Steps & Sleep', icon: Droplets, desc: 'Hydration & recovery' },
  { to: '/workouts', label: 'AI Workouts', icon: Dumbbell, desc: 'Generate & log routines' },
  { to: '/diet-plans', label: 'Budget Diet', icon: Salad, desc: 'Cost-aware meal plans' },
  { to: '/mess-assistant', label: 'Mess AI', icon: UtensilsCrossed, desc: 'Best mess choices' },
  { to: '/form-check', label: 'Form Check', icon: Camera, desc: 'Local pose counter' },
  { to: '/schedule', label: 'Scheduler', icon: CalendarDays, desc: 'Calendar & reminders' },
];

export default function DashboardPage() {
  const { user, profile } = useAuth();
  const [dashboard, setDashboard] = useState(null);
  const [weightHistory, setWeightHistory] = useState([]);
  const [schedule, setSchedule] = useState([]);
  const [workouts, setWorkouts] = useState([]);
  const [aiInsight, setAiInsight] = useState(null);
  const aiInsightSetRef = useRef(false);

  const [loading, setLoading] = useState(true);
  const [aiLoading, setAiLoading] = useState(false);
  const [waterQuickAdding, setWaterQuickAdding] = useState(false);
  const [completingId, setCompletingId] = useState(null);
  const [error, setError] = useState('');

  const loadDashboardData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [dashRes, weightRes, schedRes, workoutRes, coachHistRes] = await Promise.all([
        progressService.getDashboard(),
        progressService.getWeightHistory(),
        scheduleService.getSchedule(),
        workoutService.getWorkouts(),
        aiService.getCoachingHistory().catch(() => ({ data: [] })),
      ]);
      setDashboard(dashRes.data);
      setWeightHistory(weightRes.data || []);
      setSchedule(schedRes.data || []);
      setWorkouts(workoutRes.data || []);
      if ((coachHistRes.data || []).length > 0 && !aiInsightSetRef.current) {
        aiInsightSetRef.current = true;
        setAiInsight(coachHistRes.data[0]);
      }
    } catch (err) {
      setError(err?.message || 'Unable to load dashboard metrics.');
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchAiMotivation = async () => {
    setAiLoading(true);
    try {
      const res = await aiService.generateCoaching({
        energy_mode: 'normal',
        recommendation_type: 'daily',
      });
      setAiInsight(res.data);
    } catch (err) {
      setError(err?.message || 'Could not generate AI coaching insight.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleQuickAddWater = async () => {
    setWaterQuickAdding(true);
    setError('');
    try {
      await wellnessService.addWaterLog(250);
      await loadDashboardData();
    } catch (err) {
      setError(err?.message || 'Could not log water.');
    } finally {
      setWaterQuickAdding(false);
    }
  };

  useEffect(() => {
    loadDashboardData();
  }, [loadDashboardData]);

  const workoutMap = useMemo(() => {
    const map = {};
    for (const w of workouts) {
      map[w.id] = w;
    }
    return map;
  }, [workouts]);

  const todayIso = new Date().toISOString().split('T')[0];
  const todaysSchedule = schedule.find((s) => s.workout_date === todayIso);
  const upcomingSchedules = schedule
    .filter((s) => s.workout_date >= todayIso)
    .slice(0, 5);

  const handleMarkScheduledComplete = async (schedItem) => {
    setCompletingId(schedItem.id);
    try {
      await scheduleService.updateSchedule(schedItem.id, { status: 'completed' });
      await workoutService.completeWorkout(schedItem.workout_plan_id, {
        scheduled_date: schedItem.workout_date,
        completed: true,
        duration_minutes: profile?.workout_duration_minutes || 45,
      });
      await loadDashboardData();
    } catch (err) {
      setError(err?.message || 'Failed to mark scheduled workout complete.');
    } finally {
      setCompletingId(null);
    }
  };

  if (loading) {
    return <Spinner label="Loading your fitness dashboard..." />;
  }

  return (
    <div className="space-y-6">
      {/* Header Welcome */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">
            Welcome back, {user?.full_name?.split(' ')[0] || 'Athlete'}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Active Goal:{' '}
            <span className="font-semibold text-emerald-700">
              {formatGoalLabel(dashboard?.fitness_goal || profile?.fitness_goal)}
            </span>{' '}
            • Stay consistent this week.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/nutrition">
            <Button variant="secondary" size="sm">
              <Utensils className="h-4 w-4" />
              Log Food
            </Button>
          </Link>
          <Button
            variant="secondary"
            size="sm"
            loading={waterQuickAdding}
            onClick={handleQuickAddWater}
          >
            <Droplets className="h-4 w-4 text-sky-600" />
            +250 ml Water
          </Button>
          <Link to="/workouts">
            <Button variant="secondary" size="sm">
              <Dumbbell className="h-4 w-4" />
              New Workout
            </Button>
          </Link>
          <Link to="/progress">
            <Button size="sm">
              <Scale className="h-4 w-4" />
              Log Weight
            </Button>
          </Link>
        </div>
      </div>

      <Alert type="error" message={error} onDismiss={() => setError('')} />

      {/* Top KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title="Current Weight"
          value={
            dashboard?.current_weight_kg
              ? `${dashboard.current_weight_kg} kg`
              : 'Not logged'
          }
          subtitle={
            dashboard?.weight_change_kg !== null &&
            dashboard?.weight_change_kg !== undefined
              ? `${dashboard.weight_change_kg > 0 ? '+' : ''}${dashboard.weight_change_kg} kg since start`
              : 'Log weight to track changes'
          }
          icon={Scale}
          tone="emerald"
        />
        <StatCard
          title="Target Weight"
          value={
            dashboard?.target_weight_kg
              ? `${dashboard.target_weight_kg} kg`
              : 'Not set'
          }
          subtitle={formatGoalLabel(dashboard?.fitness_goal)}
          icon={Target}
          tone="sky"
        />
        <StatCard
          title="Weekly Workouts"
          value={`${dashboard?.weekly_workouts_completed ?? 0} / ${profile?.workout_days_per_week ?? 4}`}
          subtitle={`${dashboard?.total_workouts_completed ?? 0} total completed`}
          icon={Flame}
          tone="amber"
        />
        <StatCard
          title="Schedule Completion"
          value={`${dashboard?.schedule_completion_rate_pct ?? 0}%`}
          subtitle={`${dashboard?.total_workout_minutes ?? 0} total active min`}
          icon={Activity}
          tone="emerald"
        />
      </div>

      {/* Daily Wellness & Nutrition Telemetry */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Calories & Protein
            </span>
            <Flame className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-lg font-bold text-slate-900">
            {Math.round(dashboard?.nutrition_today?.calories_consumed ?? 0)} /{' '}
            {Math.round(dashboard?.nutrition_today?.calorie_goal ?? 2000)} kcal
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {Math.round(dashboard?.nutrition_today?.calories_remaining ?? 0)} kcal left • Protein{' '}
            {Math.round(dashboard?.nutrition_today?.protein_consumed ?? 0)} /{' '}
            {Math.round(dashboard?.nutrition_today?.protein_goal ?? 100)} g
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Water Hydration
            </span>
            <Droplets className="h-4 w-4 text-sky-600" />
          </div>
          <p className="mt-2 text-lg font-bold text-slate-900">
            {dashboard?.water_today?.today_ml ?? 0} / {dashboard?.water_today?.goal_ml ?? 2500} ml
          </p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-sky-500 transition-all"
              style={{ width: `${Math.min(100, dashboard?.water_today?.progress_pct ?? 0)}%` }}
            />
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Steps Today
            </span>
            <Footprints className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-lg font-bold text-slate-900">
            {(dashboard?.steps_today?.today_steps ?? 0).toLocaleString()} steps
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {dashboard?.steps_today?.progress_pct ?? 0}% of {(dashboard?.steps_today?.daily_goal ?? 8000).toLocaleString()} goal
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Sleep & Streaks
            </span>
            <Moon className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-2 text-lg font-bold text-slate-900">
            {dashboard?.sleep_latest?.latest_sleep_hours ?? '—'} hrs sleep
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {dashboard?.streaks?.current_workout_streak ?? 0}d workout •{' '}
            {dashboard?.streaks?.current_logging_streak ?? 0}d log streak
          </p>
        </Card>
      </div>

      {/* AI Motivational Coaching Banner */}
      <Card className="border-emerald-200 bg-emerald-50/50">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                {aiInsight?.title || 'AI Motivational Coach'}
              </p>
              <p className="mt-1 text-sm font-medium text-slate-800">
                {aiInsight?.message ||
                  `You have completed ${dashboard?.weekly_workouts_completed ?? 0} workout(s) this week. Small daily wins compound into lasting strength!`}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              loading={aiLoading}
              onClick={fetchAiMotivation}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {aiInsight ? 'Refresh Coach' : 'Get Daily Coach Note'}
            </Button>
            <Link to="/chat">
              <Button size="sm" variant="ghost">
                <Bot className="h-3.5 w-3.5" />
                Open Coach
              </Button>
            </Link>
          </div>
        </div>
      </Card>

      {/* Main Split: Today's Workout + Chart */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Today's Scheduled Workout & Upcoming */}
        <div className="space-y-6 lg:col-span-5">
          <Card>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                Today&apos;s Scheduled Workout
              </h2>
              <Badge
                tone={
                  todaysSchedule?.status === 'completed' ? 'emerald' : 'slate'
                }
              >
                {todaysSchedule ? todaysSchedule.status : 'No session'}
              </Badge>
            </div>

            {todaysSchedule ? (
              <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <p className="text-sm font-bold text-slate-900">
                  {workoutMap[todaysSchedule.workout_plan_id]?.title ||
                    `Workout Plan #${todaysSchedule.workout_plan_id}`}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Date: {formatDate(todaysSchedule.workout_date)}
                  {todaysSchedule.reminder_time
                    ? ` • Reminder at ${todaysSchedule.reminder_time}`
                    : ''}
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  {todaysSchedule.status !== 'completed' ? (
                    <Button
                      size="sm"
                      loading={completingId === todaysSchedule.id}
                      onClick={() => handleMarkScheduledComplete(todaysSchedule)}
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      Mark Complete
                    </Button>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                      <CheckCircle2 className="h-4 w-4" />
                      Completed for today!
                    </span>
                  )}
                  <Link to="/workouts">
                    <Button variant="secondary" size="sm">
                      View Exercises
                    </Button>
                  </Link>
                </div>
              </div>
            ) : (
              <div className="mt-4">
                <EmptyState
                  icon={CalendarDays}
                  title="Nothing scheduled for today"
                  description="Schedule one of your AI workout plans or generate a new split."
                  action={
                    <Link to="/schedule">
                      <Button size="sm">Open Scheduler</Button>
                    </Link>
                  }
                />
              </div>
            )}
          </Card>

          <Card>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                Today&apos;s Meal Summary
              </h2>
              <Link
                to="/nutrition"
                className="text-xs font-semibold text-emerald-600 hover:text-emerald-700"
              >
                + Log food
              </Link>
            </div>
            {Object.keys(dashboard?.nutrition_today?.meal_wise || {}).length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">
                No meals logged today yet. Scan a plate, speak a meal, or search the food database.
              </p>
            ) : (
              <div className="mt-3 grid grid-cols-2 gap-2">
                {Object.entries(dashboard?.nutrition_today?.meal_wise || {}).map(([meal, stats]) => (
                  <div
                    key={meal}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs"
                  >
                    <p className="font-bold capitalize text-slate-800">
                      {meal.replace(/_/g, ' ')}
                    </p>
                    <p className="mt-0.5 font-semibold text-emerald-700">
                      {Math.round(stats.calories || 0)} kcal
                    </p>
                    <p className="text-[11px] text-slate-500">
                      P {Math.round(stats.protein || 0)}g • C {Math.round(stats.carbs || 0)}g • F {Math.round(stats.fats || 0)}g
                    </p>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {(dashboard?.recent_achievements || []).length > 0 && (
            <Card>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Award className="h-4 w-4 text-amber-500" />
                  <h2 className="text-base font-bold text-slate-900">
                    Recent Achievements
                  </h2>
                </div>
                <Link
                  to="/progress"
                  className="text-xs font-semibold text-emerald-600 hover:text-emerald-700"
                >
                  View all
                </Link>
              </div>
              <div className="mt-3 space-y-2">
                {dashboard.recent_achievements.map((a) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between rounded-xl border border-amber-200/80 bg-amber-50/50 px-3 py-2 text-xs"
                  >
                    <span className="font-semibold text-slate-900">{a.title}</span>
                    <Badge tone="amber">Unlocked</Badge>
                  </div>
                ))}
              </div>
            </Card>
          )}

          <Card>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                Upcoming Schedule
              </h2>
              <Link
                to="/schedule"
                className="text-xs font-semibold text-emerald-600 hover:text-emerald-700"
              >
                Manage all
              </Link>
            </div>
            {upcomingSchedules.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">
                No upcoming workouts scheduled yet.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-slate-100">
                {upcomingSchedules.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between py-2.5 text-sm"
                  >
                    <div>
                      <p className="font-medium text-slate-800">
                        {workoutMap[item.workout_plan_id]?.title ||
                          `Plan #${item.workout_plan_id}`}
                      </p>
                      <p className="text-xs text-slate-500">
                        {formatDate(item.workout_date)}
                      </p>
                    </div>
                    <Badge
                      tone={item.status === 'completed' ? 'emerald' : 'slate'}
                    >
                      {item.status}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        {/* Weight Progress Chart + Quick Module Access */}
        <div className="space-y-6 lg:col-span-7">
          <Card>
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Weight Progress Trend
                </h2>
                <p className="text-xs text-slate-500">
                  Recent weight check-ins synced with your fitness profile
                </p>
              </div>
              <Link
                to="/progress"
                className="text-xs font-semibold text-emerald-600 hover:text-emerald-700"
              >
                Full analytics
              </Link>
            </div>
            <ProgressOverviewChart weightHistory={weightHistory} />
          </Card>

          <Card>
            <h2 className="text-base font-bold text-slate-900">
              Quick Access Modules
            </h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {QUICK_MODULES.map(({ to, label, icon: Icon, desc }) => (
                <Link
                  key={to}
                  to={to}
                  className="group flex items-start gap-3 rounded-xl border border-slate-200/80 p-3.5 transition-all hover:border-emerald-300 hover:bg-emerald-50/40"
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 group-hover:bg-emerald-600 group-hover:text-white">
                    <Icon className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      {label}
                    </p>
                    <p className="text-xs text-slate-500">{desc}</p>
                  </div>
                </Link>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
