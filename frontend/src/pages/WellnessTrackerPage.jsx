import { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Bell, Droplets, Footprints, Moon, Trash2 } from 'lucide-react';
import { wellnessService } from '../services/wellnessService';
import { formatShortDate } from '../utils/formatters';
import { Alert, Badge, Button, Card, Spinner } from '../components/common/UI';

export default function WellnessTrackerPage() {
  const [water, setWater] = useState(null);
  const [steps, setSteps] = useState(null);
  const [sleep, setSleep] = useState(null);
  const [loading, setLoading] = useState(true);

  const [customWaterMl, setCustomWaterMl] = useState('350');
  const [waterGoalDraft, setWaterGoalDraft] = useState('');
  const [waterReminderEnabled, setWaterReminderEnabled] = useState(false);

  const [stepCount, setStepCount] = useState('');
  const [stepSource, setStepSource] = useState('manual');
  const [stepDevice, setStepDevice] = useState('');

  const [sleepHours, setSleepHours] = useState('');
  const [sleepQuality, setSleepQuality] = useState('4');
  const [sleepSource, setSleepSource] = useState('manual');

  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [wRes, stRes, slRes, remRes] = await Promise.all([
        wellnessService.getWaterSummary(),
        wellnessService.getStepsSummary(),
        wellnessService.getSleepSummary(),
        wellnessService.getReminders(),
      ]);
      setWater(wRes.data);
      setWaterGoalDraft(String(wRes.data?.goal_ml || 2500));
      setSteps(stRes.data);
      setSleep(slRes.data);
      const waterRem = (remRes.data || []).find((r) => r.reminder_type === 'water');
      if (waterRem) setWaterReminderEnabled(waterRem.enabled);
    } catch (err) {
      setError(err?.message || 'Failed to load wellness trackers.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleQuickWater = async (ml) => {
    setError('');
    try {
      await wellnessService.addWaterLog(ml);
      setSuccess(`Logged +${ml} ml water.`);
      await loadAll();
    } catch (err) {
      setError(err?.message || 'Failed to log water.');
    }
  };

  const handleUpdateWaterGoal = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await wellnessService.updateWaterGoal(Number(waterGoalDraft));
      setSuccess('Hydration goal updated.');
      await loadAll();
    } catch (err) {
      setError(err?.message || 'Failed to update hydration goal.');
    }
  };

  const handleToggleWaterReminder = async () => {
    try {
      const next = !waterReminderEnabled;
      await wellnessService.updateReminder({
        reminder_type: 'water',
        enabled: next,
        reminder_time: '10:30',
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata',
      });
      setWaterReminderEnabled(next);
      setSuccess(next ? 'Hydration reminders enabled.' : 'Hydration reminders paused.');
    } catch (err) {
      setError(err?.message || 'Could not update reminder preference.');
    }
  };

  const handleLogSteps = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await wellnessService.logSteps({
        steps: Number(stepCount),
        source: stepSource,
        device_name: stepSource === 'wearable_sync' ? stepDevice.trim() || 'Wearable Sync' : null,
      });
      setStepCount('');
      setSuccess('Steps logged!');
      await loadAll();
    } catch (err) {
      setError(err?.message || 'Failed to log steps.');
    }
  };

  const handleLogSleep = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await wellnessService.logSleep({
        duration_hours: Number(sleepHours),
        quality_rating: Number(sleepQuality),
        source: sleepSource,
      });
      setSleepHours('');
      setSuccess('Sleep duration logged!');
      await loadAll();
    } catch (err) {
      setError(err?.message || 'Failed to log sleep.');
    }
  };

  if (loading) return <Spinner label="Loading Water, Steps & Sleep trackers..." />;

  const waterChart = (water?.weekly_history || []).map((d) => ({
    date: formatShortDate(d.date),
    ml: d.amount_ml,
  }));
  const stepChart = (steps?.weekly_history || []).map((d) => ({
    date: formatShortDate(d.date),
    steps: d.steps,
  }));
  const sleepChart = (sleep?.weekly_history || []).map((d) => ({
    date: formatShortDate(d.date),
    hours: d.duration_hours,
  }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Hydration, Steps & Sleep Tracker
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Track daily water intake, step counts (manual or wearable-synced), and
          sleep recovery.
        </p>
      </div>

      <Alert type="error" message={error} onDismiss={() => setError('')} />
      <Alert type="success" message={success} onDismiss={() => setSuccess('')} />

      {/* WATER TRACKER */}
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Droplets className="h-5 w-5 text-sky-600" />
              <h2 className="text-lg font-bold text-slate-900">Water Tracker</h2>
            </div>
            <p className="mt-1 text-xs text-slate-500">{water?.goal_note}</p>
          </div>
          <Button variant="secondary" size="sm" onClick={handleToggleWaterReminder}>
            <Bell className="h-4 w-4 text-emerald-600" />
            {waterReminderEnabled ? 'Water Reminder: ON' : 'Enable Water Reminder'}
          </Button>
        </div>

        <div className="mt-4 grid gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-6">
            <div className="rounded-xl bg-sky-50/70 p-4">
              <div className="flex justify-between text-sm font-bold text-slate-900">
                <span>
                  {water?.today_ml || 0} / {water?.goal_ml || 2500} ml
                </span>
                <span className="text-sky-700">{water?.progress_pct || 0}%</span>
              </div>
              <div className="mt-2 h-3 w-full overflow-hidden rounded-full bg-white">
                <div
                  className="h-full rounded-full bg-sky-500 transition-all"
                  style={{ width: `${water?.progress_pct || 0}%` }}
                />
              </div>
              <p className="mt-1.5 text-xs text-slate-600">
                Remaining: {water?.remaining_ml || 0} ml
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              {[250, 500, 750].map((amt) => (
                <Button
                  key={amt}
                  variant="secondary"
                  size="sm"
                  onClick={() => handleQuickWater(amt)}
                >
                  +{amt} ml
                </Button>
              ))}
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={50}
                  max={5000}
                  value={customWaterMl}
                  onChange={(e) => setCustomWaterMl(e.target.value)}
                  className="w-24 rounded-xl border border-slate-200 px-3 py-1.5 text-sm"
                />
                <Button size="sm" onClick={() => handleQuickWater(Number(customWaterMl))}>
                  Add ml
                </Button>
              </div>
            </div>

            <form onSubmit={handleUpdateWaterGoal} className="flex items-center gap-2 text-xs">
              <label className="font-semibold text-slate-600">Custom Goal (ml):</label>
              <input
                type="number"
                min={500}
                max={10000}
                value={waterGoalDraft}
                onChange={(e) => setWaterGoalDraft(e.target.value)}
                className="w-24 rounded-xl border border-slate-200 px-2.5 py-1.5 text-sm"
              />
              <Button type="submit" variant="ghost" size="sm">
                Update Goal
              </Button>
            </form>

            {water?.logs?.length > 0 && (
              <ul className="max-h-36 space-y-1.5 overflow-y-auto text-xs">
                {water.logs.slice(0, 6).map((l) => (
                  <li
                    key={l.id}
                    className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-1.5"
                  >
                    <span className="font-medium text-slate-800">{l.amount_ml} ml</span>
                    <div className="flex items-center gap-2 text-slate-500">
                      <span>{new Date(l.logged_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                      <button
                        type="button"
                        onClick={async () => {
                          await wellnessService.deleteWaterLog(l.id);
                          await loadAll();
                        }}
                        className="text-rose-600 hover:text-rose-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="h-56 lg:col-span-6">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={waterChart}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="date" tick={{ fontSize: 12, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 12, fill: '#64748b' }} />
                <Tooltip formatter={(val) => [`${val} ml`, 'Water']} />
                <Bar dataKey="ml" fill="#0284c7" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </Card>

      {/* STEPS & SLEEP TRACKING */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Steps */}
        <Card>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Footprints className="h-5 w-5 text-emerald-600" />
              <h2 className="text-base font-bold text-slate-900">Steps Tracker</h2>
            </div>
            <Badge tone="emerald">
              {steps?.today_steps || 0} / {steps?.daily_goal || 8000} steps
            </Badge>
          </div>

          <form onSubmit={handleLogSteps} className="mt-4 grid gap-2.5 sm:grid-cols-3">
            <input
              type="number"
              min={0}
              max={200000}
              required
              value={stepCount}
              onChange={(e) => setStepCount(e.target.value)}
              placeholder="Steps e.g. 6500"
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
            <select
              value={stepSource}
              onChange={(e) => setStepSource(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              <option value="manual">Manual Entry</option>
              <option value="wearable_sync">Wearable Sync</option>
            </select>
            <Button type="submit" size="sm">
              Log Steps
            </Button>
          </form>

          {stepSource === 'wearable_sync' && (
            <input
              type="text"
              value={stepDevice}
              onChange={(e) => setStepDevice(e.target.value)}
              placeholder="Device name (e.g., Apple Watch, Fitbit, Mi Band)"
              className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs"
            />
          )}

          <div className="mt-4 h-48 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stepChart}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip />
                <Bar dataKey="steps" fill="#059669" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          {steps?.logs?.length > 0 && (
            <ul className="mt-3 space-y-1 text-xs text-slate-600">
              {steps.logs.slice(0, 3).map((s) => (
                <li key={s.id} className="flex justify-between">
                  <span>{s.step_date}: <strong>{s.steps}</strong> steps</span>
                  <Badge tone={s.source === 'wearable_sync' ? 'sky' : 'slate'}>
                    {s.source === 'wearable_sync' ? (s.device_name || 'Wearable') : 'Manual'}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {/* Sleep */}
        <Card>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Moon className="h-5 w-5 text-slate-800" />
              <h2 className="text-base font-bold text-slate-900">Sleep Tracker</h2>
            </div>
            <Badge tone="slate">
              Avg: {sleep?.weekly_average_hours || 0}h / {sleep?.sleep_goal_hours || 7.5}h goal
            </Badge>
          </div>

          <form onSubmit={handleLogSleep} className="mt-4 grid gap-2.5 sm:grid-cols-4">
            <input
              type="number"
              step="0.25"
              min={0.5}
              max={24}
              required
              value={sleepHours}
              onChange={(e) => setSleepHours(e.target.value)}
              placeholder="Hours (7.5)"
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
            <select
              value={sleepQuality}
              onChange={(e) => setSleepQuality(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              <option value="5">Quality: 5/5</option>
              <option value="4">Quality: 4/5</option>
              <option value="3">Quality: 3/5</option>
              <option value="2">Quality: 2/5</option>
              <option value="1">Quality: 1/5</option>
            </select>
            <select
              value={sleepSource}
              onChange={(e) => setSleepSource(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              <option value="manual">Manual</option>
              <option value="wearable_sync">Wearable</option>
            </select>
            <Button type="submit" size="sm">
              Log Sleep
            </Button>
          </form>

          <div className="mt-4 h-48 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={sleepChart}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip formatter={(val) => [`${val} hrs`, 'Sleep']} />
                <Bar dataKey="hours" fill="#334155" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          {sleep?.logs?.length > 0 && (
            <ul className="mt-3 space-y-1 text-xs text-slate-600">
              {sleep.logs.slice(0, 3).map((s) => (
                <li key={s.id} className="flex justify-between">
                  <span>{s.sleep_date}: <strong>{s.duration_hours} hrs</strong></span>
                  <Badge tone={s.source === 'wearable_sync' ? 'sky' : 'slate'}>
                    {s.source === 'wearable_sync' ? 'Wearable' : 'Manual'}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
