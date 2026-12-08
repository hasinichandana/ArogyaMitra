import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  CalendarDays,
  CheckCircle2,
  Clock,
  Edit3,
  History,
  Plus,
  Send,
  Trash2,
} from 'lucide-react';
import { scheduleService } from '../services/scheduleService';
import { workoutService } from '../services/workoutService';
import { wellnessService } from '../services/wellnessService';
import { formatDate, getWeekDatesMondayToSunday } from '../utils/formatters';

const TIMEZONE_OPTIONS = [
  'Asia/Kolkata',
  'UTC',
  'Asia/Dubai',
  'Europe/London',
  'America/New_York',
  'America/Los_Angeles',
];
import {
  Alert,
  Badge,
  Button,
  Card,
  Modal,
  Spinner,
} from '../components/common/UI';

export default function SchedulePage() {
  const [schedule, setSchedule] = useState([]);
  const [workouts, setWorkouts] = useState([]);
  const [reminders, setReminders] = useState([]);
  const [notifHistory, setNotifHistory] = useState([]);
  const [savingReminderType, setSavingReminderType] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [notifPermission, setNotifPermission] = useState(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );

  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [form, setForm] = useState({
    workout_plan_id: '',
    workout_date: new Date().toISOString().split('T')[0],
    status: 'scheduled',
    reminder_time: '07:00',
  });

  const weekDays = useMemo(() => getWeekDatesMondayToSunday(), []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [schedRes, workoutRes, remRes, histRes] = await Promise.all([
        scheduleService.getSchedule(),
        workoutService.getWorkouts(),
        wellnessService.getReminders().catch(() => ({ data: [] })),
        wellnessService.getNotificationHistory().catch(() => ({ data: [] })),
      ]);
      const plans = workoutRes.data || [];
      setSchedule(schedRes.data || []);
      setWorkouts(plans);
      setReminders(remRes.data || []);
      setNotifHistory(histRes.data || []);
      if (plans.length > 0 && !form.workout_plan_id) {
        setForm((prev) => ({ ...prev, workout_plan_id: String(plans[0].id) }));
      }
    } catch (err) {
      setError(err?.message || 'Failed to load workout schedule.');
    } finally {
      setLoading(false);
    }
  }, [form.workout_plan_id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const workoutMap = useMemo(() => {
    const map = {};
    for (const w of workouts) map[w.id] = w;
    return map;
  }, [workouts]);

  const requestNotificationPermission = async () => {
    if (typeof Notification === 'undefined') {
      setError('Browser Notification API is not supported here.');
      return;
    }
    const result = await Notification.requestPermission();
    setNotifPermission(result);
    if (result === 'granted') {
      new Notification('ArogyaMitra Reminders Enabled', {
        body: 'You will receive workout reminders when scheduled.',
      });
    }
  };

  const openAddModal = (dateIso) => {
    setEditingItem(null);
    setForm({
      workout_plan_id: workouts[0]?.id ? String(workouts[0].id) : '',
      workout_date: dateIso || new Date().toISOString().split('T')[0],
      status: 'scheduled',
      reminder_time: '07:00',
    });
    setModalOpen(true);
  };

  const openEditModal = (item) => {
    setEditingItem(item);
    setForm({
      workout_plan_id: String(item.workout_plan_id),
      workout_date: item.workout_date,
      status: item.status,
      reminder_time: item.reminder_time || '07:00',
    });
    setModalOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.workout_plan_id) {
      setError('Please generate or save a workout plan first before scheduling.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const payload = {
        workout_plan_id: Number(form.workout_plan_id),
        workout_date: form.workout_date,
        status: form.status,
        reminder_time: form.reminder_time || null,
      };
      if (editingItem) {
        await scheduleService.updateSchedule(editingItem.id, payload);
        setSuccess('Scheduled workout updated.');
      } else {
        await scheduleService.createSchedule(payload);
        setSuccess('Workout added to your weekly schedule.');
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      setError(err?.message || 'Could not save scheduled workout.');
    } finally {
      setSaving(false);
    }
  };

  const handleMarkComplete = async (item) => {
    setError('');
    try {
      await scheduleService.updateSchedule(item.id, { status: 'completed' });
      await workoutService.completeWorkout(item.workout_plan_id, {
        scheduled_date: item.workout_date,
        completed: true,
        duration_minutes: 45,
      });
      setSuccess('Workout marked complete!');
      await loadData();
    } catch (err) {
      setError(err?.message || 'Failed to update workout status.');
    }
  };

  const handleDelete = async (id) => {
    setError('');
    try {
      await scheduleService.deleteSchedule(id);
      setSchedule((prev) => prev.filter((item) => item.id !== id));
      setSuccess('Removed workout from schedule.');
    } catch (err) {
      setError(err?.message || 'Failed to delete schedule entry.');
    }
  };

  const handleSaveReminder = async (rem) => {
    setSavingReminderType(rem.reminder_type);
    setError('');
    setSuccess('');
    try {
      const res = await wellnessService.updateReminder({
        reminder_type: rem.reminder_type,
        enabled: Boolean(rem.enabled),
        reminder_time: rem.reminder_time || '08:00',
        timezone: rem.timezone || 'Asia/Kolkata',
        label: rem.label || undefined,
      });
      setReminders((prev) =>
        prev.map((item) =>
          item.reminder_type === rem.reminder_type ? res.data : item
        )
      );
      setSuccess(`Saved ${rem.reminder_type} reminder preference.`);
    } catch (err) {
      setError(err?.message || 'Failed to update reminder preference.');
    } finally {
      setSavingReminderType('');
    }
  };

  const handleTestReminder = async (rem) => {
    setError('');
    const title = `ArogyaMitra ${rem.reminder_type.toUpperCase()} Reminder`;
    const body = rem.label || `Time for your ${rem.reminder_type} check-in (${rem.reminder_time}).`;
    try {
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        new Notification(title, { body });
      }
      const res = await wellnessService.logNotification({
        reminder_type: rem.reminder_type,
        title,
        body,
        status:
          typeof Notification !== 'undefined' && Notification.permission === 'granted'
            ? 'sent'
            : 'in_app_logged',
      });
      const histRes = await wellnessService.getNotificationHistory();
      setNotifHistory(histRes.data || []);
      setSuccess(
        res.data?.status === 'deduplicated'
          ? 'Already notified recently (30-min duplicate protection).'
          : 'Reminder dispatched and logged in Notification History.'
      );
    } catch (err) {
      setError(err?.message || 'Could not dispatch reminder.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Weekly Workout Scheduler
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Organize your Monday–Sunday training calendar and enable browser
            workout reminders.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          {notifPermission !== 'unsupported' && (
            <Button
              variant="secondary"
              size="sm"
              onClick={requestNotificationPermission}
            >
              <Bell className="h-4 w-4 text-emerald-600" />
              {notifPermission === 'granted'
                ? 'Reminders Enabled'
                : 'Enable Reminders'}
            </Button>
          )}
          <Button size="sm" onClick={() => openAddModal()}>
            <Plus className="h-4 w-4" />
            Schedule Workout
          </Button>
        </div>
      </div>

      <Alert type="error" message={error} onDismiss={() => setError('')} />
      <Alert type="success" message={success} onDismiss={() => setSuccess('')} />

      {loading ? (
        <Spinner label="Loading weekly calendar..." />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-7">
          {weekDays.map((day) => {
            const dayItems = schedule.filter(
              (s) => s.workout_date === day.iso
            );
            return (
              <Card
                key={day.iso}
                padding="p-4"
                className={
                  day.isToday ? 'border-emerald-400 ring-1 ring-emerald-200' : ''
                }
              >
                <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                  <div>
                    <p className="text-xs font-semibold uppercase text-slate-500">
                      {day.shortDay}
                    </p>
                    <p className="text-base font-bold text-slate-900">
                      {day.dayNumber} {day.monthLabel}
                    </p>
                  </div>
                  {day.isToday && <Badge tone="emerald">Today</Badge>}
                </div>

                <div className="mt-3 space-y-2.5">
                  {dayItems.length === 0 ? (
                    <p className="py-4 text-center text-xs text-slate-400">
                      Rest / Open
                    </p>
                  ) : (
                    dayItems.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs"
                      >
                        <p className="font-bold text-slate-900">
                          {workoutMap[item.workout_plan_id]?.title ||
                            `Plan #${item.workout_plan_id}`}
                        </p>
                        <div className="mt-1 flex items-center justify-between text-slate-500">
                          <span>{item.reminder_time || 'No reminder'}</span>
                          <Badge
                            tone={
                              item.status === 'completed' ? 'emerald' : 'slate'
                            }
                          >
                            {item.status}
                          </Badge>
                        </div>
                        <div className="mt-2.5 flex items-center gap-1.5">
                          {item.status !== 'completed' && (
                            <button
                              type="button"
                              onClick={() => handleMarkComplete(item)}
                              className="rounded-lg bg-emerald-100 p-1 text-emerald-700 hover:bg-emerald-200"
                              title="Mark complete"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            className="rounded-lg bg-slate-200/70 p-1 text-slate-700 hover:bg-slate-200"
                            title="Edit"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(item.id)}
                            className="rounded-lg bg-rose-100 p-1 text-rose-700 hover:bg-rose-200"
                            title="Remove"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => openAddModal(day.iso)}
                  className="mt-3 w-full text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </Button>
              </Card>
            );
          })}
        </div>
      )}

      {/* Multi-Type Smart Reminders & Notification History */}
      {!loading && (
        <div className="grid gap-6 lg:grid-cols-12">
          <Card className="lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Clock className="h-5 w-5 text-emerald-600" />
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Smart Multi-Type Reminders
                  </h2>
                  <p className="text-xs text-slate-500">
                    Customize workout, meal, hydration, sleep, activity, and coach alerts with duplicate protection.
                  </p>
                </div>
              </div>
              <Badge tone={notifPermission === 'granted' ? 'emerald' : 'slate'}>
                Browser: {notifPermission}
              </Badge>
            </div>

            <div className="mt-4 space-y-3">
              {reminders.map((rem) => (
                <div
                  key={rem.reminder_type}
                  className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2.5">
                      <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-bold capitalize text-slate-900">
                        <input
                          type="checkbox"
                          checked={Boolean(rem.enabled)}
                          onChange={(e) =>
                            setReminders((prev) =>
                              prev.map((r) =>
                                r.reminder_type === rem.reminder_type
                                  ? { ...r, enabled: e.target.checked }
                                  : r
                              )
                            )
                          }
                          className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                        />
                        {rem.reminder_type}
                      </label>
                      <Badge tone={rem.enabled ? 'emerald' : 'slate'}>
                        {rem.enabled ? 'Active' : 'Paused'}
                      </Badge>
                    </div>
                    <input
                      type="text"
                      value={rem.label || ''}
                      onChange={(e) =>
                        setReminders((prev) =>
                          prev.map((r) =>
                            r.reminder_type === rem.reminder_type
                              ? { ...r, label: e.target.value }
                              : r
                          )
                        )
                      }
                      placeholder={`Custom ${rem.reminder_type} message`}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="time"
                      value={rem.reminder_time || '08:00'}
                      onChange={(e) =>
                        setReminders((prev) =>
                          prev.map((r) =>
                            r.reminder_type === rem.reminder_type
                              ? { ...r, reminder_time: e.target.value }
                              : r
                          )
                        )
                      }
                      className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"
                    />
                    <select
                      value={rem.timezone || 'Asia/Kolkata'}
                      onChange={(e) =>
                        setReminders((prev) =>
                          prev.map((r) =>
                            r.reminder_type === rem.reminder_type
                              ? { ...r, timezone: e.target.value }
                              : r
                          )
                        )
                      }
                      className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"
                    >
                      {TIMEZONE_OPTIONS.map((tz) => (
                        <option key={tz} value={tz}>
                          {tz}
                        </option>
                      ))}
                    </select>
                    <Button
                      size="sm"
                      loading={savingReminderType === rem.reminder_type}
                      onClick={() => handleSaveReminder(rem)}
                    >
                      Save
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => handleTestReminder(rem)}
                      title="Dispatch & log reminder"
                    >
                      <Send className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card className="lg:col-span-5">
            <div className="flex items-center gap-2">
              <History className="h-5 w-5 text-emerald-600" />
              <h2 className="text-base font-bold text-slate-900">
                Notification History ({notifHistory.length})
              </h2>
            </div>
            {notifHistory.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">
                No reminder notifications logged yet. Click the send icon on any reminder to test delivery.
              </p>
            ) : (
              <ul className="mt-3 max-h-[420px] space-y-2 overflow-y-auto pr-1">
                {notifHistory.map((item) => (
                  <li
                    key={item.id}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900">{item.title}</span>
                      <Badge tone="emerald">{item.status}</Badge>
                    </div>
                    <p className="mt-1 text-slate-600">{item.body}</p>
                    <p className="mt-1 text-[11px] text-slate-400">
                      {item.reminder_type} • {formatDate(item.created_at)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      {/* Modal to add / edit scheduled workout */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingItem ? 'Edit Scheduled Workout' : 'Schedule Workout'}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Workout Plan
            </label>
            <select
              required
              value={form.workout_plan_id}
              onChange={(e) =>
                setForm({ ...form, workout_plan_id: e.target.value })
              }
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              {workouts.length === 0 ? (
                <option value="">No workout plans available — generate one first</option>
              ) : (
                workouts.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.title}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Date
              </label>
              <input
                type="date"
                required
                value={form.workout_date}
                onChange={(e) =>
                  setForm({ ...form, workout_date: e.target.value })
                }
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Reminder Time
              </label>
              <input
                type="time"
                value={form.reminder_time}
                onChange={(e) =>
                  setForm({ ...form, reminder_time: e.target.value })
                }
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Status
            </label>
            <select
              value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value })}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              <option value="scheduled">Scheduled</option>
              <option value="completed">Completed</option>
              <option value="skipped">Skipped</option>
            </select>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              loading={saving}
              disabled={workouts.length === 0}
            >
              <CalendarDays className="h-4 w-4" />
              Save Schedule
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
