import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Award,
  Calendar,
  CheckCircle2,
  Droplets,
  Flame,
  Footprints,
  Moon,
  Ruler,
  Scale,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { progressService } from '../services/progressService';
import { aiService } from '../services/aiService';
import { wellnessService } from '../services/wellnessService';
import { formatDate } from '../utils/formatters';
import {
  Alert,
  Badge,
  Button,
  Card,
  Spinner,
  StatCard,
} from '../components/common/UI';
import {
  WeightTrendChart,
  WorkoutActivityChart,
} from '../components/progress/ProgressCharts';

export default function ProgressPage() {
  const { refreshProfile } = useAuth();
  const [dashboard, setDashboard] = useState(null);
  const [weights, setWeights] = useState([]);
  const [workouts, setWorkouts] = useState([]);
  const [measurements, setMeasurements] = useState([]);
  const [streakData, setStreakData] = useState({ streaks: null, achievements: [] });
  const [report, setReport] = useState(null);

  const [newWeight, setNewWeight] = useState('');
  const [measForm, setMeasForm] = useState({
    waist_cm: '',
    chest_cm: '',
    hip_cm: '',
    arm_cm: '',
    thigh_cm: '',
    notes: '',
  });
  const [loading, setLoading] = useState(true);
  const [loggingWeight, setLoggingWeight] = useState(false);
  const [savingMeas, setSavingMeas] = useState(false);
  const [loadingReport, setLoadingReport] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadProgress = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [dashRes, weightRes, workoutRes, measRes, achRes] = await Promise.all([
        progressService.getDashboard(),
        progressService.getWeightHistory(),
        progressService.getWorkoutHistory(),
        wellnessService.getMeasurements().catch(() => ({ data: [] })),
        aiService.getStreaksAndAchievements().catch(() => ({
          data: { streaks: null, achievements: [] },
        })),
      ]);
      setDashboard(dashRes.data);
      setWeights(weightRes.data || []);
      setWorkouts(workoutRes.data || []);
      setMeasurements(measRes.data || []);
      setStreakData(achRes.data || { streaks: null, achievements: [] });
    } catch (err) {
      setError(err?.message || 'Failed to load progress data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProgress();
  }, [loadProgress]);

  const monthlyStats = useMemo(() => {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 30);
    const recent = workouts.filter((w) => {
      const d = new Date(w.scheduled_date);
      return w.completed && !Number.isNaN(d.getTime()) && d >= cutoff;
    });
    return {
      count: recent.length,
      minutes: recent.reduce((acc, w) => acc + Number(w.duration_minutes || 0), 0),
    };
  }, [workouts]);

  const handleLogWeight = async (e) => {
    e.preventDefault();
    const val = Number(newWeight);
    if (!val || val < 25 || val > 400) {
      setError('Enter a valid weight between 25 kg and 400 kg.');
      return;
    }
    setLoggingWeight(true);
    setError('');
    setSuccess('');
    try {
      await progressService.logWeight({ weight_kg: val });
      setNewWeight('');
      setSuccess(`Logged weight: ${val} kg`);
      await Promise.all([loadProgress(), refreshProfile()]);
    } catch (err) {
      setError(err?.message || 'Failed to log weight.');
    } finally {
      setLoggingWeight(false);
    }
  };

  const handleGenerateReport = async () => {
    setLoadingReport(true);
    setError('');
    try {
      const res = await progressService.getProgressReport();
      setReport(res.data);
    } catch (err) {
      setError(err?.message || 'Failed to generate AI progress report.');
    } finally {
      setLoadingReport(false);
    }
  };

  const handleLogMeasurement = async (e) => {
    e.preventDefault();
    const payload = {};
    ['waist_cm', 'chest_cm', 'hip_cm', 'arm_cm', 'thigh_cm'].forEach((k) => {
      if (measForm[k] !== '') payload[k] = Number(measForm[k]);
    });
    if (measForm.notes.trim()) payload.notes = measForm.notes.trim();
    if (Object.keys(payload).length === 0) {
      setError('Enter at least one body measurement value in cm.');
      return;
    }
    setSavingMeas(true);
    setError('');
    setSuccess('');
    try {
      await wellnessService.addMeasurement(payload);
      setMeasForm({
        waist_cm: '',
        chest_cm: '',
        hip_cm: '',
        arm_cm: '',
        thigh_cm: '',
        notes: '',
      });
      setSuccess('Body measurements logged successfully.');
      await loadProgress();
    } catch (err) {
      setError(err?.message || 'Failed to save body measurements.');
    } finally {
      setSavingMeas(false);
    }
  };

  if (loading) {
    return <Spinner label="Loading progress analytics..." />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Fitness Progress Tracking
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Monitor weight trends, weekly & monthly training consistency, and
            AI coaching reports.
          </p>
        </div>
        <Button onClick={handleGenerateReport} loading={loadingReport}>
          <Sparkles className="h-4 w-4" />
          {loadingReport ? 'Analyzing Progress...' : 'Generate AI Progress Report'}
        </Button>
      </div>

      <Alert type="error" message={error} onDismiss={() => setError('')} />
      <Alert type="success" message={success} onDismiss={() => setSuccess('')} />

      {/* Summary KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title="Current Weight"
          value={
            dashboard?.current_weight_kg
              ? `${dashboard.current_weight_kg} kg`
              : '—'
          }
          subtitle={
            dashboard?.target_weight_kg
              ? `Target: ${dashboard.target_weight_kg} kg`
              : 'Set target in Profile'
          }
          icon={Scale}
          tone="emerald"
        />
        <StatCard
          title="Weekly Workouts"
          value={dashboard?.weekly_workouts_completed ?? 0}
          subtitle="Completed in last 7 days"
          icon={TrendingUp}
          tone="sky"
        />
        <StatCard
          title="30-Day Activity"
          value={`${monthlyStats.count} sessions`}
          subtitle={`${monthlyStats.minutes} total minutes`}
          icon={Calendar}
          tone="amber"
        />
        <StatCard
          title="Pose Reps Logged"
          value={dashboard?.total_tracked_reps ?? 0}
          subtitle={`${dashboard?.exercise_sessions_count ?? 0} camera sessions`}
          icon={Activity}
          tone="emerald"
        />
      </div>

      {/* AI Progress Report Card */}
      {report && (
        <Card className="border-emerald-200 bg-emerald-50/50">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-700">
            <Sparkles className="h-4 w-4" />
            <span>AI Fitness Progress Report</span>
          </div>
          <p className="mt-2 text-base font-semibold text-slate-900">
            {report.summary}
          </p>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl bg-white p-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                Highlights
              </h3>
              <ul className="mt-2 space-y-1.5 text-sm text-slate-700">
                {(report.highlights || []).map((item, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-xl bg-white p-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Next Focus Areas
              </h3>
              <ul className="mt-2 space-y-1.5 text-sm text-slate-700">
                {(report.focus_areas || []).map((item, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <Target className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <p className="mt-4 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-medium text-white">
            {report.motivational_message}
          </p>
        </Card>
      )}

      {/* Wellness & Habit Snapshots (Today / 7-day) */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Hydration Today</span>
            <Droplets className="h-4 w-4 text-sky-600" />
          </div>
          <p className="mt-2 text-xl font-bold text-slate-900">
            {dashboard?.water_today?.today_ml ?? 0} / {dashboard?.water_today?.goal_ml ?? 2500} ml
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {dashboard?.water_today?.progress_pct ?? 0}% of daily hydration goal
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Steps Today</span>
            <Footprints className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-xl font-bold text-slate-900">
            {(dashboard?.steps_today?.today_steps ?? 0).toLocaleString()}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            Goal: {(dashboard?.steps_today?.daily_goal ?? 8000).toLocaleString()} steps
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Sleep Recovery</span>
            <Moon className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-2 text-xl font-bold text-slate-900">
            {dashboard?.sleep_latest?.latest_sleep_hours ?? '—'} hrs
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            7-day avg: {dashboard?.sleep_latest?.weekly_average_hours ?? 0} hrs / night
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Active Streaks</span>
            <Flame className="h-4 w-4 text-amber-500" />
          </div>
          <p className="mt-2 text-xl font-bold text-slate-900">
            {streakData?.streaks?.current_workout_streak ?? dashboard?.streaks?.current_workout_streak ?? 0}d workout
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {streakData?.streaks?.current_logging_streak ?? dashboard?.streaks?.current_logging_streak ?? 0}d logging • Best {streakData?.streaks?.longest_logging_streak ?? 0}d
          </p>
        </Card>
      </div>

      {/* Achievements & Badges */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Award className="h-5 w-5 text-amber-500" />
            <h2 className="text-base font-bold text-slate-900">
              Achievements & Consistency Badges ({(streakData?.achievements || []).length})
            </h2>
          </div>
          <Badge tone="emerald">
            Verified from stored logs
          </Badge>
        </div>
        {(streakData?.achievements || []).length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">
            Complete workouts, track hydration, log meals, or record steps & sleep to unlock milestone badges automatically.
          </p>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(streakData?.achievements || []).map((badge) => (
              <div
                key={badge.id || badge.badge_code}
                className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/50 p-3"
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500 text-white">
                  <Award className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-900">{badge.title}</p>
                  <p className="text-xs text-slate-600">{badge.description}</p>
                  <p className="mt-1 text-[11px] text-slate-400">
                    Earned {formatDate(badge.earned_at)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Weight Log Form + Charts */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Weight Trend
              </h2>
              <p className="text-xs text-slate-500">
                Log your body weight regularly to track direction
              </p>
            </div>
            <form onSubmit={handleLogWeight} className="flex items-center gap-2">
              <input
                type="number"
                step="0.1"
                min={25}
                max={400}
                required
                value={newWeight}
                onChange={(e) => setNewWeight(e.target.value)}
                placeholder="kg"
                className="w-24 rounded-xl border border-slate-200 px-3 py-1.5 text-sm"
              />
              <Button type="submit" size="sm" loading={loggingWeight}>
                Log Weight
              </Button>
            </form>
          </div>
          <WeightTrendChart
            weightHistory={weights}
            targetWeight={dashboard?.target_weight_kg}
          />
        </Card>

        <Card>
          <div className="mb-4">
            <h2 className="text-base font-bold text-slate-900">
              Workout Activity Minutes
            </h2>
            <p className="text-xs text-slate-500">
              Completed workout duration across recent sessions
            </p>
          </div>
          <WorkoutActivityChart workoutHistory={workouts} />
        </Card>
      </div>

      {/* Tables: Weight History & Workout History */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="text-base font-bold text-slate-900">
            Weight History ({weights.length})
          </h2>
          {weights.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">No weight logs yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {[...weights]
                .reverse()
                .slice(0, 8)
                .map((w) => (
                  <li
                    key={w.id}
                    className="flex items-center justify-between py-2.5 text-sm"
                  >
                    <span className="text-slate-600">
                      {formatDate(w.logged_at)}
                    </span>
                    <span className="font-bold text-slate-900">
                      {w.weight_kg} kg
                    </span>
                  </li>
                ))}
            </ul>
          )}
        </Card>

        <Card>
          <h2 className="text-base font-bold text-slate-900">
            Workout Completion History ({workouts.length})
          </h2>
          {workouts.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">
              No completed workouts logged yet.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {workouts.slice(0, 8).map((log) => (
                <li
                  key={log.id}
                  className="flex items-center justify-between gap-2 py-2.5 text-sm"
                >
                  <div>
                    <p className="font-medium text-slate-900">
                      Plan #{log.workout_plan_id} • {log.duration_minutes} min
                    </p>
                    <p className="text-xs text-slate-500">
                      {formatDate(log.scheduled_date)}
                      {log.notes ? ` — ${log.notes}` : ''}
                    </p>
                  </div>
                  <Badge tone={log.completed ? 'emerald' : 'slate'}>
                    {log.completed ? 'Completed' : 'Logged'}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* Body Measurements Tracker */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-5">
          <div className="flex items-center gap-2">
            <Ruler className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-bold text-slate-900">
              Log Body Measurements (cm)
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Track inches/cm changes alongside scale weight for accurate body recomposition insights.
          </p>
          <form onSubmit={handleLogMeasurement} className="mt-4 space-y-3">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {[
                { key: 'waist_cm', label: 'Waist (cm)' },
                { key: 'chest_cm', label: 'Chest (cm)' },
                { key: 'hip_cm', label: 'Hip (cm)' },
                { key: 'arm_cm', label: 'Arm (cm)' },
                { key: 'thigh_cm', label: 'Thigh (cm)' },
              ].map((f) => (
                <div key={f.key}>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {f.label}
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min={15}
                    max={250}
                    value={measForm[f.key]}
                    onChange={(e) =>
                      setMeasForm((prev) => ({ ...prev, [f.key]: e.target.value }))
                    }
                    placeholder="—"
                    className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-sm"
                  />
                </div>
              ))}
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                Notes (optional)
              </label>
              <input
                type="text"
                value={measForm.notes}
                onChange={(e) =>
                  setMeasForm((prev) => ({ ...prev, notes: e.target.value }))
                }
                placeholder="Morning fasted measurement"
                className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-sm"
              />
            </div>
            <Button type="submit" size="sm" loading={savingMeas}>
              Save Measurements
            </Button>
          </form>
        </Card>

        <Card className="lg:col-span-7">
          <h2 className="text-base font-bold text-slate-900">
            Measurement History ({measurements.length})
          </h2>
          {measurements.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">
              No body measurements recorded yet.
            </p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                <thead>
                  <tr className="text-slate-500">
                    <th className="py-2 pr-3 font-semibold">Date</th>
                    <th className="py-2 pr-3 font-semibold">Waist</th>
                    <th className="py-2 pr-3 font-semibold">Chest</th>
                    <th className="py-2 pr-3 font-semibold">Hip</th>
                    <th className="py-2 pr-3 font-semibold">Arm</th>
                    <th className="py-2 pr-3 font-semibold">Thigh</th>
                    <th className="py-2 font-semibold">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {measurements.slice(0, 10).map((m) => (
                    <tr key={m.id}>
                      <td className="py-2 pr-3 font-medium text-slate-700">
                        {formatDate(m.measured_at)}
                      </td>
                      <td className="py-2 pr-3 text-slate-900">{m.waist_cm ? `${m.waist_cm} cm` : '—'}</td>
                      <td className="py-2 pr-3 text-slate-900">{m.chest_cm ? `${m.chest_cm} cm` : '—'}</td>
                      <td className="py-2 pr-3 text-slate-900">{m.hip_cm ? `${m.hip_cm} cm` : '—'}</td>
                      <td className="py-2 pr-3 text-slate-900">{m.arm_cm ? `${m.arm_cm} cm` : '—'}</td>
                      <td className="py-2 pr-3 text-slate-900">{m.thigh_cm ? `${m.thigh_cm} cm` : '—'}</td>
                      <td className="py-2 text-slate-500">{m.notes || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
