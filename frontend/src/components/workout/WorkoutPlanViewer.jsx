import { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Edit3,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { formatGoalLabel } from '../../utils/formatters';
import { getExerciseImageUrl } from '../../utils/imageMapper';
import SmartImage from '../common/SmartImage';
import { Badge, Button, Card } from '../common/UI';

export default function WorkoutPlanViewer({
  plan,
  onUpdateTitle,
  onDelete,
  onCompleteWorkout,
  deleting,
  completing,
}) {
  const [editing, setEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState(plan.title);
  const [completedExercises, setCompletedExercises] = useState({});
  const [notes, setNotes] = useState('');
  const [duration, setDuration] = useState(
    plan.plan_json?.duration_minutes || 45
  );

  const schedule = plan.plan_json?.weekly_schedule || [];

  const toggleExercise = (dayIdx, exIdx) => {
    const key = `${plan.id}-${dayIdx}-${exIdx}`;
    setCompletedExercises((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSaveTitle = async () => {
    if (!titleDraft.trim()) return;
    await onUpdateTitle(plan.id, titleDraft.trim());
    setEditing(false);
  };

  return (
    <div className="space-y-5">
      <Card>
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div className="flex-1">
            {editing ? (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  className="w-full max-w-md rounded-xl border border-slate-300 px-3 py-1.5 text-base font-bold focus:border-emerald-500 focus:outline-none"
                />
                <Button size="sm" onClick={handleSaveTitle}>
                  <Save className="h-3.5 w-3.5" />
                  Save
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setTitleDraft(plan.title);
                    setEditing(false);
                  }}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-bold text-slate-900">
                  {plan.title}
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setTitleDraft(plan.title);
                    setEditing(true);
                  }}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  title="Edit plan title"
                >
                  <Edit3 className="h-4 w-4" />
                </button>
              </div>
            )}

            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Badge tone="emerald">{formatGoalLabel(plan.goal)}</Badge>
              <Badge tone="slate" className="capitalize">
                {plan.experience_level}
              </Badge>
              <Badge tone="sky">{schedule.length} day(s)</Badge>
            </div>
          </div>

          <Button
            variant="danger"
            size="sm"
            loading={deleting}
            onClick={() => onDelete(plan.id)}
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete Plan
          </Button>
        </div>

        {/* Complete Workout Controls */}
        <div className="mt-5 flex flex-col gap-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 sm:flex-row sm:items-end">
          <div className="w-full sm:w-36">
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Duration (min)
            </label>
            <input
              type="number"
              min={5}
              max={300}
              value={duration}
              onChange={(e) => setDuration(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
            />
          </div>
          <div className="flex-1">
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Session Notes (optional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., Increased squat weight by 5 kg"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
            />
          </div>
          <Button
            loading={completing}
            onClick={() =>
              onCompleteWorkout(plan.id, {
                duration_minutes: duration,
                notes: notes || null,
                completed: true,
              })
            }
          >
            <CheckCircle2 className="h-4 w-4" />
            Mark Workout Complete
          </Button>
        </div>
      </Card>

      {/* Workout Days */}
      {schedule.map((day, dayIdx) => (
        <Card key={`${day.day}-${dayIdx}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-emerald-600">
                {day.day}
              </p>
              <h3 className="text-lg font-bold text-slate-900">
                {day.workout_title}
              </h3>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <Clock className="h-4 w-4 text-emerald-600" />
              <span>{day.estimated_duration_minutes || 45} min</span>
            </div>
          </div>

          {day.warmup && (
            <p className="mt-3 rounded-xl bg-slate-50 px-3.5 py-2 text-xs text-slate-600">
              <span className="font-semibold text-slate-800">Warm-up:</span>{' '}
              {day.warmup}
            </p>
          )}

          <div className="mt-4 space-y-3">
            {(day.exercises || []).map((ex, exIdx) => {
              const checked =
                Boolean(completedExercises[`${plan.id}-${dayIdx}-${exIdx}`]);
              return (
                <div
                  key={`${ex.exercise_name}-${exIdx}`}
                  className={`rounded-xl border p-4 transition-colors ${
                    checked
                      ? 'border-emerald-300 bg-emerald-50/40'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <label className="flex cursor-pointer items-start gap-3">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleExercise(dayIdx, exIdx)}
                        className="mt-1 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                      />
                      <SmartImage
                        src={getExerciseImageUrl(
                          ex.exercise_name,
                          ex.muscle_group,
                          ex.image_url
                        )}
                        kind="exercise"
                        alt={ex.exercise_name}
                        className="h-14 w-14 shrink-0 rounded-xl border border-slate-100 object-cover"
                      />
                      <div>
                        <p
                          className={`text-sm font-bold ${
                            checked
                              ? 'text-emerald-800 line-through'
                              : 'text-slate-900'
                          }`}
                        >
                          {ex.exercise_name}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {ex.muscle_group} •{' '}
                          <span className="capitalize">{ex.difficulty}</span>
                        </p>
                      </div>
                    </label>

                    <div className="flex shrink-0 flex-wrap gap-1.5 text-xs">
                      <Badge tone="emerald">{ex.sets} sets</Badge>
                      <Badge tone="slate">{ex.repetitions} reps</Badge>
                      <Badge tone="sky">Rest {ex.rest_duration}</Badge>
                    </div>
                  </div>
                  <p className="mt-2 pl-7 text-xs leading-relaxed text-slate-600">
                    {ex.exercise_instructions}
                  </p>
                </div>
              );
            })}
          </div>

          {day.cooldown && (
            <p className="mt-4 rounded-xl bg-slate-50 px-3.5 py-2 text-xs text-slate-600">
              <span className="font-semibold text-slate-800">Cool-down:</span>{' '}
              {day.cooldown}
            </p>
          )}
        </Card>
      ))}
    </div>
  );
}
