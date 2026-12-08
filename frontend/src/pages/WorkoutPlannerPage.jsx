import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Dumbbell,
  Search,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { workoutService } from '../services/workoutService';
import { formatDate, formatGoalLabel } from '../utils/formatters';
import { getExerciseImageUrl } from '../utils/imageMapper';
import SmartImage from '../components/common/SmartImage';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Modal,
  Spinner,
} from '../components/common/UI';
import WorkoutPlanViewer from '../components/workout/WorkoutPlanViewer';

const EXERCISE_PAGE_SIZE = 24;

const TABS = [
  { id: 'planner', label: 'AI Workout Planner', icon: Sparkles },
  { id: 'library', label: 'Exercise Database', icon: Dumbbell },
];

const EQUIPMENT_CHOICES = [
  'bodyweight',
  'dumbbells',
  'resistance_bands',
  'pullup_bar',
  'barbell',
  'kettlebell',
  'gym_machines',
];

export default function WorkoutPlannerPage() {
  const { profile } = useAuth();
  const [activeTab, setActiveTab] = useState('planner');
  const [plans, setPlans] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Exercise Catalog state
  const [catalogItems, setCatalogItems] = useState([]);
  const [catalogTotal, setCatalogTotal] = useState(0);
  const [catalogOffset, setCatalogOffset] = useState(0);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogQuery, setCatalogQuery] = useState('');
  const [catalogCategory, setCatalogCategory] = useState('All');
  const [catalogEquipment, setCatalogEquipment] = useState('All');
  const [exerciseCategories, setExerciseCategories] = useState([]);
  const [exerciseEquipmentList, setExerciseEquipmentList] = useState([]);
  const [detailExercise, setDetailExercise] = useState(null);

  const [form, setForm] = useState({
    fitness_goal: profile?.fitness_goal || 'fat_loss',
    experience_level: profile?.workout_experience || 'beginner',
    available_equipment:
      profile?.available_equipment?.length > 0
        ? profile.available_equipment
        : ['bodyweight'],
    workout_days_per_week: profile?.workout_days_per_week || 4,
    workout_duration_minutes: profile?.workout_duration_minutes || 45,
  });

  const loadPlans = useCallback(async () => {
    setLoading(true);
    try {
      const res = await workoutService.getWorkouts();
      const list = res.data || [];
      setPlans(list);
      if (list.length > 0 && !selectedId) {
        setSelectedId(list[0].id);
      }
    } catch (err) {
      setError(err?.message || 'Failed to load workout plans.');
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  useEffect(() => {
    loadPlans();
  }, [loadPlans]);

  const loadExerciseCatalog = useCallback(
    async (q = catalogQuery, category = catalogCategory, equipment = catalogEquipment, offsetVal = 0) => {
      setCatalogLoading(true);
      try {
        const res = await workoutService.getExerciseCatalog({
          q,
          category: category === 'All' ? '' : category,
          equipment: equipment === 'All' ? '' : equipment,
          limit: EXERCISE_PAGE_SIZE,
          offset: offsetVal,
        });
        setCatalogItems(res.data || []);
        setCatalogTotal(res.meta?.total ?? (res.data || []).length);
        setCatalogOffset(offsetVal);
      } catch (err) {
        setError(err?.message || 'Failed to load exercise database.');
      } finally {
        setCatalogLoading(false);
      }
    },
    [catalogQuery, catalogCategory, catalogEquipment]
  );

  useEffect(() => {
    workoutService
      .getExerciseCategories()
      .then((res) => {
        setExerciseCategories(['All', ...(res.data?.categories || [])]);
        setExerciseEquipmentList(['All', ...(res.data?.equipment || [])]);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (activeTab === 'library') {
      loadExerciseCatalog(catalogQuery, catalogCategory, catalogEquipment, 0);
    }
  }, [activeTab, catalogCategory, catalogEquipment]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleEquipment = (item) => {
    setForm((prev) => {
      const exists = prev.available_equipment.includes(item);
      const next = exists
        ? prev.available_equipment.filter((i) => i !== item)
        : [...prev.available_equipment, item];
      return { ...prev, available_equipment: next.length ? next : ['bodyweight'] };
    });
  };

  const handleGenerate = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setGenerating(true);
    try {
      const res = await workoutService.generateWorkout({
        ...form,
        workout_days_per_week: Number(form.workout_days_per_week),
        workout_duration_minutes: Number(form.workout_duration_minutes),
      });
      const created = res.data;
      setPlans((prev) => [created, ...prev]);
      setSelectedId(created.id);
      setSuccess('AI workout plan generated and saved!');
    } catch (err) {
      setError(err?.message || 'Unable to generate workout plan.');
    } finally {
      setGenerating(false);
    }
  };

  const handleUpdateTitle = async (id, title) => {
    setError('');
    try {
      const res = await workoutService.updateWorkout(id, { title });
      setPlans((prev) => prev.map((p) => (p.id === id ? res.data : p)));
      setSuccess('Workout plan updated.');
    } catch (err) {
      setError(err?.message || 'Failed to update workout title.');
    }
  };

  const handleDelete = async (id) => {
    setDeleting(true);
    setError('');
    try {
      await workoutService.deleteWorkout(id);
      const remaining = plans.filter((p) => p.id !== id);
      setPlans(remaining);
      setSelectedId(remaining[0]?.id || null);
      setSuccess('Workout plan deleted.');
    } catch (err) {
      setError(err?.message || 'Failed to delete workout plan.');
    } finally {
      setDeleting(false);
    }
  };

  const handleCompleteWorkout = async (id, payload) => {
    setCompleting(true);
    setError('');
    try {
      await workoutService.completeWorkout(id, payload);
      setSuccess('Workout completion logged to your progress history!');
    } catch (err) {
      setError(err?.message || 'Failed to log workout completion.');
    } finally {
      setCompleting(false);
    }
  };

  const selectedPlan = plans.find((p) => p.id === selectedId) || null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          AI Workout Planner &amp; Exercise Database
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Generate custom multi-day workouts powered by Groq AI, explore exercise visuals &amp; instructions across muscle groups, and manage your routines.
        </p>
      </div>

      {/* Sub-Tabs */}
      <div className="flex flex-wrap gap-2">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold transition-colors ${
                active
                  ? 'border-emerald-600 bg-emerald-600 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      <Alert type="error" message={error} onDismiss={() => setError('')} />
      <Alert
        type="success"
        message={success}
        onDismiss={() => setSuccess('')}
      />

      {activeTab === 'planner' && (
        <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Generator Form & Saved List */}
        <div className="space-y-6 lg:col-span-4">
          <Card>
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Sparkles className="h-4 w-4 text-emerald-600" />
              Generate New Plan
            </h2>
            <form onSubmit={handleGenerate} className="mt-4 space-y-4">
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
                  <option value="fat_loss">Fat / Weight Loss</option>
                  <option value="muscle_gain">Muscle Gain</option>
                  <option value="strength">Strength</option>
                  <option value="general_fitness">General Fitness</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Experience Level
                </label>
                <select
                  value={form.experience_level}
                  onChange={(e) =>
                    setForm({ ...form, experience_level: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                >
                  <option value="beginner">Beginner</option>
                  <option value="intermediate">Intermediate</option>
                  <option value="advanced">Advanced</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Days / Week
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={7}
                    value={form.workout_days_per_week}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        workout_days_per_week: e.target.value,
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Duration (min)
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={240}
                    value={form.workout_duration_minutes}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        workout_duration_minutes: e.target.value,
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Equipment
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {EQUIPMENT_CHOICES.map((eq) => {
                    const active = form.available_equipment.includes(eq);
                    return (
                      <button
                        key={eq}
                        type="button"
                        onClick={() => toggleEquipment(eq)}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium capitalize ${
                          active
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                            : 'border-slate-200 bg-white text-slate-600'
                        }`}
                      >
                        {active && <Check className="h-3 w-3" />}
                        {eq.replace(/_/g, ' ')}
                      </button>
                    );
                  })}
                </div>
              </div>

              <Button type="submit" loading={generating} className="w-full">
                <Sparkles className="h-4 w-4" />
                {generating ? 'Generating Plan...' : 'Generate AI Workout'}
              </Button>
            </form>
          </Card>

          <Card>
            <h2 className="text-base font-bold text-slate-900">
              Saved Workout Plans ({plans.length})
            </h2>
            {loading ? (
              <Spinner label="Loading plans..." />
            ) : plans.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">
                No saved plans yet. Generate your first routine above.
              </p>
            ) : (
              <div className="mt-3 space-y-2">
                {plans.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedId(p.id)}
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
                      {formatGoalLabel(p.goal)} • {formatDate(p.created_at)}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </Card>
        </div>

        {/* Right: Selected Plan Details */}
        <div className="lg:col-span-8">
          {loading ? (
            <Card>
              <Spinner label="Loading workout plan..." />
            </Card>
          ) : selectedPlan ? (
            <WorkoutPlanViewer
              key={selectedPlan.id}
              plan={selectedPlan}
              onUpdateTitle={handleUpdateTitle}
              onDelete={handleDelete}
              onCompleteWorkout={handleCompleteWorkout}
              deleting={deleting}
              completing={completing}
            />
          ) : (
            <EmptyState
              icon={Dumbbell}
              title="No workout plan selected"
              description="Use the AI Workout Generator on the left to build a personalized training schedule."
            />
          )}
        </div>
      </div>
      )}

      {activeTab === 'library' && (
        <div className="space-y-5">
          <Card padding="p-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                loadExerciseCatalog(catalogQuery, catalogCategory, catalogEquipment, 0);
              }}
              className="flex flex-col gap-3 sm:flex-row"
            >
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={catalogQuery}
                  onChange={(e) => setCatalogQuery(e.target.value)}
                  placeholder="Search exercises (e.g., squat, push-up, dumbbell, pull-up, surya namaskar, plank)..."
                  className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-4 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>
              <select
                aria-label="Filter exercise category"
                value={catalogCategory}
                onChange={(e) => setCatalogCategory(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium capitalize text-slate-700"
              >
                {(exerciseCategories.length ? exerciseCategories : ['All']).map((cat) => (
                  <option key={cat} value={cat}>
                    {cat === 'All' ? 'All Categories' : cat.replace(/_/g, ' ')}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter exercise equipment"
                value={catalogEquipment}
                onChange={(e) => setCatalogEquipment(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium capitalize text-slate-700"
              >
                {(exerciseEquipmentList.length ? exerciseEquipmentList : ['All']).map((eq) => (
                  <option key={eq} value={eq}>
                    {eq === 'All' ? 'All Equipment' : eq.replace(/_/g, ' ')}
                  </option>
                ))}
              </select>
              <Button type="submit" loading={catalogLoading}>
                Search
              </Button>
            </form>

            {exerciseCategories.length > 1 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {exerciseCategories.slice(0, 19).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCatalogCategory(cat)}
                    className={`rounded-full border px-2.5 py-1 text-xs font-medium capitalize transition-colors ${
                      catalogCategory === cat
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {cat === 'All' ? 'All' : cat.replace(/_/g, ' ')}
                  </button>
                ))}
              </div>
            )}
          </Card>

          {catalogLoading ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div
                  key={i}
                  className="h-52 animate-pulse rounded-2xl border border-slate-200 bg-white p-5"
                >
                  <div className="flex gap-3">
                    <div className="h-16 w-16 rounded-xl bg-slate-200" />
                    <div className="flex-1 space-y-2">
                      <div className="h-4 w-3/4 rounded bg-slate-200" />
                      <div className="h-3 w-1/2 rounded bg-slate-100" />
                    </div>
                  </div>
                  <div className="mt-4 h-12 rounded-xl bg-slate-100" />
                </div>
              ))}
            </div>
          ) : catalogItems.length === 0 ? (
            <EmptyState
              icon={Dumbbell}
              title="No matching exercises found"
              description="Try clearing the category or equipment filter, or search another movement."
            />
          ) : (
            <div>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-slate-500">
                <span>
                  Showing {catalogOffset + 1}&ndash;{catalogOffset + catalogItems.length} of{' '}
                  {catalogTotal} exercise(s)
                </span>
                {catalogTotal > EXERCISE_PAGE_SIZE && (
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={catalogOffset === 0 || catalogLoading}
                      onClick={() =>
                        loadExerciseCatalog(
                          catalogQuery,
                          catalogCategory,
                          catalogEquipment,
                          Math.max(0, catalogOffset - EXERCISE_PAGE_SIZE)
                        )
                      }
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      Previous
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={catalogOffset + EXERCISE_PAGE_SIZE >= catalogTotal || catalogLoading}
                      onClick={() =>
                        loadExerciseCatalog(
                          catalogQuery,
                          catalogCategory,
                          catalogEquipment,
                          catalogOffset + EXERCISE_PAGE_SIZE
                        )
                      }
                    >
                      Next
                      <ChevronRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {catalogItems.map((item) => (
                  <Card
                    key={item.id}
                    className="flex cursor-pointer flex-col justify-between transition-shadow hover:shadow-md"
                    padding="p-5"
                  >
                    <div onClick={() => setDetailExercise(item)}>
                      <div className="flex items-start gap-3">
                        <SmartImage
                          src={getExerciseImageUrl(
                            item.name,
                            item.target_muscle || item.category,
                            item.image_url
                          )}
                          kind="exercise"
                          alt={item.name}
                          className="h-16 w-16 shrink-0 rounded-xl border border-slate-100 object-cover"
                        />
                        <div className="min-w-0 flex-1">
                          <h3 className="text-base font-bold text-slate-900">
                            {item.name}
                          </h3>
                          <div className="mt-1 flex flex-wrap gap-1.5 text-[11px]">
                            <Badge tone="emerald">{item.category.replace(/_/g, ' ')}</Badge>
                            <Badge tone="slate">{item.difficulty}</Badge>
                          </div>
                        </div>
                      </div>

                      <p className="mt-3 text-xs text-slate-600">
                        <strong>Target:</strong> {item.target_muscle} •{' '}
                        <strong>Equipment:</strong> {item.equipment.replace(/_/g, ' ')}
                      </p>
                      <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-slate-500">
                        {item.instructions}
                      </p>
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
                      <span className="font-semibold text-emerald-700">
                        {item.secondary_muscles_json?.length
                          ? `Secondary: ${item.secondary_muscles_json.slice(0, 2).join(', ')}`
                          : item.target_muscle}
                      </span>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setDetailExercise(item)}
                      >
                        View Form Guide
                      </Button>
                    </div>
                  </Card>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Exercise Detail Modal */}
      <Modal
        open={Boolean(detailExercise)}
        onClose={() => setDetailExercise(null)}
        title={detailExercise?.name || 'Exercise Guide'}
      >
        {detailExercise && (
          <div className="space-y-4 text-sm">
            <div className="flex items-start gap-4">
              <SmartImage
                src={getExerciseImageUrl(
                  detailExercise.name,
                  detailExercise.target_muscle || detailExercise.category,
                  detailExercise.image_url
                )}
                kind="exercise"
                alt={detailExercise.name}
                className="h-24 w-24 shrink-0 rounded-2xl border border-slate-200 object-cover"
              />
              <div className="space-y-1.5">
                <div className="flex flex-wrap gap-1.5">
                  <Badge tone="emerald">{detailExercise.category.replace(/_/g, ' ')}</Badge>
                  <Badge tone="slate">{detailExercise.difficulty}</Badge>
                  <Badge tone="sky">{detailExercise.equipment.replace(/_/g, ' ')}</Badge>
                </div>
                <p className="text-xs text-slate-600">
                  <strong>Primary Muscle:</strong> {detailExercise.target_muscle}
                  {detailExercise.secondary_muscles_json?.length > 0
                    ? ` • Secondary: ${detailExercise.secondary_muscles_json.join(', ')}`
                    : ''}
                </p>
                {detailExercise.aliases && (
                  <p className="text-xs italic text-slate-500">
                    Also known as: {detailExercise.aliases}
                  </p>
                )}
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-700">
              <p className="mb-1 font-bold uppercase tracking-wider text-slate-500">
                Form &amp; Technique Instructions
              </p>
              {detailExercise.instructions}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
