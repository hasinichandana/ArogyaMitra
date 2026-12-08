import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Sparkles } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { authService } from '../services/authService';
import { Alert, BrandLogo, Button, Card } from '../components/common/UI';

const EQUIPMENT_OPTIONS = [
  'bodyweight',
  'dumbbells',
  'resistance_bands',
  'pullup_bar',
  'barbell',
  'kettlebell',
  'gym_machines',
];

export default function OnboardingPage() {
  const { user, profile, updateProfileState } = useAuth();
  const navigate = useNavigate();

  const [form, setForm] = useState({
    full_name: '',
    age: '',
    gender: '',
    height_cm: '',
    weight_kg: '',
    target_weight_kg: '',
    fitness_goal: 'general_fitness',
    activity_level: 'moderate',
    workout_experience: 'beginner',
    dietary_preference: 'balanced',
    daily_food_budget: '200',
    available_equipment: ['bodyweight'],
    workout_days_per_week: 4,
    workout_duration_minutes: 45,
    preferred_time: 'morning',
    food_restrictions: '',
    notes: '',
  });

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (user || profile) {
      setForm((prev) => ({
        ...prev,
        full_name: profile?.full_name || user?.full_name || prev.full_name,
        age: profile?.age ?? prev.age,
        gender: profile?.gender || prev.gender,
        height_cm: profile?.height_cm ?? prev.height_cm,
        weight_kg: profile?.weight_kg ?? prev.weight_kg,
        target_weight_kg: profile?.target_weight_kg ?? prev.target_weight_kg,
        fitness_goal: profile?.fitness_goal || prev.fitness_goal,
        activity_level: profile?.activity_level || prev.activity_level,
        workout_experience: profile?.workout_experience || prev.workout_experience,
        dietary_preference: profile?.dietary_preference || prev.dietary_preference,
        daily_food_budget: profile?.daily_food_budget ?? prev.daily_food_budget,
        available_equipment:
          profile?.available_equipment?.length > 0
            ? profile.available_equipment
            : prev.available_equipment,
        workout_days_per_week:
          profile?.workout_days_per_week ?? prev.workout_days_per_week,
        workout_duration_minutes:
          profile?.workout_duration_minutes ?? prev.workout_duration_minutes,
        preferred_time:
          profile?.preferences?.preferred_time || prev.preferred_time,
        food_restrictions: Array.isArray(profile?.preferences?.food_restrictions)
          ? profile.preferences.food_restrictions.join(', ')
          : '',
        notes: profile?.preferences?.notes || '',
      }));
    }
  }, [user, profile]);

  const toggleEquipment = (item) => {
    setForm((prev) => {
      const exists = prev.available_equipment.includes(item);
      const next = exists
        ? prev.available_equipment.filter((eq) => eq !== item)
        : [...prev.available_equipment, item];
      return { ...prev, available_equipment: next.length ? next : ['bodyweight'] };
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!form.age || !form.height_cm || !form.weight_kg) {
      setError('Please enter your age, height, and current weight.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        full_name: form.full_name.trim(),
        age: Number(form.age),
        gender: form.gender || null,
        height_cm: Number(form.height_cm),
        weight_kg: Number(form.weight_kg),
        target_weight_kg: form.target_weight_kg
          ? Number(form.target_weight_kg)
          : null,
        fitness_goal: form.fitness_goal,
        activity_level: form.activity_level,
        workout_experience: form.workout_experience,
        dietary_preference: form.dietary_preference,
        daily_food_budget: Number(form.daily_food_budget || 0),
        available_equipment: form.available_equipment,
        workout_days_per_week: Number(form.workout_days_per_week),
        workout_duration_minutes: Number(form.workout_duration_minutes),
        preferences: {
          preferred_time: form.preferred_time,
          food_restrictions: form.food_restrictions
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          notes: form.notes.trim(),
        },
      };

      const res = await authService.updateProfile(payload);
      updateProfileState(res.data);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err?.message || 'Failed to save profile preferences.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-3xl">
        <div className="mb-6 flex items-center justify-between">
          <BrandLogo showTagline />
          <Button variant="ghost" onClick={() => navigate('/dashboard')}>
            Skip for now
          </Button>
        </div>

        <Card className="p-6 sm:p-8">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-600">
            <Sparkles className="h-4 w-4" />
            <span>Personalize Your Coaching</span>
          </div>
          <h1 className="mt-1.5 text-2xl font-bold text-slate-900">
            Tell ArogyaMitra about your goals & lifestyle
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Your answers guide our AI workout planner, budget diet generator,
            and fitness mentor. You can update these anytime in Profile.
          </p>

          <Alert type="error" message={error} className="mt-5" />

          <form onSubmit={handleSubmit} className="mt-6 space-y-6">
            {/* Personal & Body Metrics */}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="sm:col-span-2 lg:col-span-3">
                <label className="mb-1 block text-sm font-medium text-slate-700">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={form.full_name}
                  onChange={(e) =>
                    setForm({ ...form, full_name: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">
                  Age (years)
                </label>
                <input
                  type="number"
                  min={13}
                  max={120}
                  required
                  value={form.age}
                  onChange={(e) => setForm({ ...form, age: e.target.value })}
                  placeholder="24"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">
                  Gender (optional)
                </label>
                <select
                  value={form.gender}
                  onChange={(e) => setForm({ ...form, gender: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                >
                  <option value="">Prefer not to say</option>
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                  <option value="non_binary">Non-binary</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">
                  Height (cm)
                </label>
                <input
                  type="number"
                  min={80}
                  max={260}
                  step="0.5"
                  required
                  value={form.height_cm}
                  onChange={(e) =>
                    setForm({ ...form, height_cm: e.target.value })
                  }
                  placeholder="175"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">
                  Current Weight (kg)
                </label>
                <input
                  type="number"
                  min={25}
                  max={400}
                  step="0.1"
                  required
                  value={form.weight_kg}
                  onChange={(e) =>
                    setForm({ ...form, weight_kg: e.target.value })
                  }
                  placeholder="74.5"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">
                  Target Weight (kg)
                </label>
                <input
                  type="number"
                  min={25}
                  max={400}
                  step="0.1"
                  value={form.target_weight_kg}
                  onChange={(e) =>
                    setForm({ ...form, target_weight_kg: e.target.value })
                  }
                  placeholder="69.0"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">
                  Daily Food Budget (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  max={50000}
                  value={form.daily_food_budget}
                  onChange={(e) =>
                    setForm({ ...form, daily_food_budget: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>
            </div>

            {/* Goals & Activity */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">
                  Fitness Goal
                </label>
                <select
                  value={form.fitness_goal}
                  onChange={(e) =>
                    setForm({ ...form, fitness_goal: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                >
                  <option value="weight_loss">Weight Loss / Fat Loss</option>
                  <option value="muscle_gain">Muscle Gain</option>
                  <option value="maintenance">Maintenance</option>
                  <option value="general_fitness">General Fitness</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">
                  Activity Level
                </label>
                <select
                  value={form.activity_level}
                  onChange={(e) =>
                    setForm({ ...form, activity_level: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                >
                  <option value="sedentary">Sedentary (desk job)</option>
                  <option value="lightly_active">Lightly Active</option>
                  <option value="moderate">Moderately Active</option>
                  <option value="very_active">Very Active</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">
                  Workout Experience
                </label>
                <select
                  value={form.workout_experience}
                  onChange={(e) =>
                    setForm({ ...form, workout_experience: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                >
                  <option value="beginner">Beginner</option>
                  <option value="intermediate">Intermediate</option>
                  <option value="advanced">Advanced</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">
                  Dietary Preference
                </label>
                <select
                  value={form.dietary_preference}
                  onChange={(e) =>
                    setForm({ ...form, dietary_preference: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                >
                  <option value="vegetarian">Vegetarian</option>
                  <option value="eggetarian">Eggetarian</option>
                  <option value="non_vegetarian">Non-Vegetarian</option>
                  <option value="vegan">Vegan</option>
                  <option value="balanced">Balanced / Flexible</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">
                  Workout Days / Week
                </label>
                <input
                  type="number"
                  min={1}
                  max={7}
                  value={form.workout_days_per_week}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      workout_days_per_week: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">
                  Workout Duration (minutes)
                </label>
                <input
                  type="number"
                  min={10}
                  max={240}
                  value={form.workout_duration_minutes}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      workout_duration_minutes: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>
            </div>

            {/* Available Equipment */}
            <div>
              <label className="mb-2 block text-sm font-medium text-slate-700">
                Available Equipment
              </label>
              <div className="flex flex-wrap gap-2">
                {EQUIPMENT_OPTIONS.map((item) => {
                  const active = form.available_equipment.includes(item);
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() => toggleEquipment(item)}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold capitalize transition-colors ${
                        active
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {active && <Check className="h-3.5 w-3.5" />}
                      {item.replace(/_/g, ' ')}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Preferences */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">
                  Preferred Workout Time
                </label>
                <select
                  value={form.preferred_time}
                  onChange={(e) =>
                    setForm({ ...form, preferred_time: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                >
                  <option value="morning">Morning</option>
                  <option value="afternoon">Afternoon</option>
                  <option value="evening">Evening</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">
                  Food Restrictions (comma-separated)
                </label>
                <input
                  type="text"
                  value={form.food_restrictions}
                  onChange={(e) =>
                    setForm({ ...form, food_restrictions: e.target.value })
                  }
                  placeholder="e.g., peanuts, lactose"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <Button type="submit" loading={saving} size="lg">
                Save Profile & Enter Dashboard
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
}
