import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, Check, KeyRound, LogOut, Save, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import api from '../services/api';
import { authService } from '../services/authService';
import { formatDate } from '../utils/formatters';
import { Alert, Button, Card, Modal } from '../components/common/UI';

const EQUIPMENT_OPTIONS = [
  'bodyweight',
  'dumbbells',
  'resistance_bands',
  'pullup_bar',
  'barbell',
  'kettlebell',
  'gym_machines',
];

export default function ProfilePage() {
  const { user, profile, updateProfileState, logout } = useAuth();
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
    daily_food_budget: '',
    available_equipment: ['bodyweight'],
    workout_days_per_week: 4,
    workout_duration_minutes: 45,
    daily_calorie_goal: '',
    daily_protein_goal: '',
    daily_water_goal_ml: '',
    daily_step_goal: '',
    sleep_goal_hours: '',
    preferred_time: 'morning',
    food_restrictions: '',
  });

  const [saving, setSaving] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    if (user || profile) {
      setForm({
        full_name: profile?.full_name || user?.full_name || '',
        age: profile?.age ?? '',
        gender: profile?.gender || '',
        height_cm: profile?.height_cm ?? '',
        weight_kg: profile?.weight_kg ?? '',
        target_weight_kg: profile?.target_weight_kg ?? '',
        fitness_goal: profile?.fitness_goal || 'general_fitness',
        activity_level: profile?.activity_level || 'moderate',
        workout_experience: profile?.workout_experience || 'beginner',
        dietary_preference: profile?.dietary_preference || 'balanced',
        daily_food_budget: profile?.daily_food_budget ?? '',
        available_equipment:
          profile?.available_equipment?.length > 0
            ? profile.available_equipment
            : ['bodyweight'],
        workout_days_per_week: profile?.workout_days_per_week ?? 4,
        workout_duration_minutes: profile?.workout_duration_minutes ?? 45,
        daily_calorie_goal: profile?.daily_calorie_goal ?? '',
        daily_protein_goal: profile?.daily_protein_goal ?? '',
        daily_water_goal_ml: profile?.daily_water_goal_ml ?? '',
        daily_step_goal: profile?.daily_step_goal ?? '',
        sleep_goal_hours: profile?.sleep_goal_hours ?? '',
        preferred_time: profile?.preferences?.preferred_time || 'morning',
        food_restrictions: Array.isArray(profile?.preferences?.food_restrictions)
          ? profile.preferences.food_restrictions.join(', ')
          : '',
      });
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

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setSuccess('');

    try {
      const payload = {
        full_name: form.full_name.trim(),
        age: form.age ? Number(form.age) : null,
        gender: form.gender || null,
        height_cm: form.height_cm ? Number(form.height_cm) : null,
        weight_kg: form.weight_kg ? Number(form.weight_kg) : null,
        target_weight_kg: form.target_weight_kg
          ? Number(form.target_weight_kg)
          : null,
        fitness_goal: form.fitness_goal,
        activity_level: form.activity_level,
        workout_experience: form.workout_experience,
        dietary_preference: form.dietary_preference,
        daily_food_budget: form.daily_food_budget
          ? Number(form.daily_food_budget)
          : null,
        available_equipment: form.available_equipment,
        workout_days_per_week: Number(form.workout_days_per_week),
        workout_duration_minutes: Number(form.workout_duration_minutes),
        daily_calorie_goal: form.daily_calorie_goal
          ? Number(form.daily_calorie_goal)
          : null,
        daily_protein_goal: form.daily_protein_goal
          ? Number(form.daily_protein_goal)
          : null,
        daily_water_goal_ml: form.daily_water_goal_ml
          ? Number(form.daily_water_goal_ml)
          : null,
        daily_step_goal: form.daily_step_goal
          ? Number(form.daily_step_goal)
          : null,
        sleep_goal_hours: form.sleep_goal_hours
          ? Number(form.sleep_goal_hours)
          : null,
        preferences: {
          preferred_time: form.preferred_time,
          food_restrictions: form.food_restrictions
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        },
      };
      const res = await authService.updateProfile(payload);
      updateProfileState(res.data);
      setSuccess('Profile and fitness preferences updated successfully.');
    } catch (err) {
      setError(err?.message || 'Failed to update profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const handleDeleteAccount = async () => {
    setDeletingAccount(true);
    setError('');
    try {
      await api.delete('/auth/me');
      await logout();
      navigate('/register');
    } catch (err) {
      setDeleteModalOpen(false);
      if (err?.status === 404 || err?.status === 405) {
        setError(
          'Account deletion endpoint (DELETE /api/v1/auth/me) is not yet enabled on the backend. You can sign out safely below.'
        );
      } else {
        setError(err?.message || 'Unable to delete account.');
      }
    } finally {
      setDeletingAccount(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Profile & Settings
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Update your biometrics, coaching preferences, and manage your account.
        </p>
      </div>

      <Alert type="error" message={error} onDismiss={() => setError('')} />
      <Alert type="success" message={success} onDismiss={() => setSuccess('')} />

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Editable Profile Form */}
        <Card className="lg:col-span-8">
          <h2 className="text-base font-bold text-slate-900">
            Fitness & Dietary Profile
          </h2>
          <form onSubmit={handleSave} className="mt-5 space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={form.full_name}
                  onChange={(e) =>
                    setForm({ ...form, full_name: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Age
                </label>
                <input
                  type="number"
                  min={13}
                  max={120}
                  value={form.age}
                  onChange={(e) => setForm({ ...form, age: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Height (cm)
                </label>
                <input
                  type="number"
                  min={80}
                  max={260}
                  step="0.5"
                  value={form.height_cm}
                  onChange={(e) =>
                    setForm({ ...form, height_cm: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Current Weight (kg)
                </label>
                <input
                  type="number"
                  min={25}
                  max={400}
                  step="0.1"
                  value={form.weight_kg}
                  onChange={(e) =>
                    setForm({ ...form, weight_kg: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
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
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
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
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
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
                  <option value="weight_loss">Weight Loss / Fat Loss</option>
                  <option value="muscle_gain">Muscle Gain</option>
                  <option value="maintenance">Maintenance</option>
                  <option value="general_fitness">General Fitness</option>
                </select>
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
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Workout Experience
                </label>
                <select
                  value={form.workout_experience}
                  onChange={(e) =>
                    setForm({ ...form, workout_experience: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                >
                  <option value="beginner">Beginner</option>
                  <option value="intermediate">Intermediate</option>
                  <option value="advanced">Advanced</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Activity Level
                </label>
                <select
                  value={form.activity_level}
                  onChange={(e) =>
                    setForm({ ...form, activity_level: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                >
                  <option value="sedentary">Sedentary</option>
                  <option value="lightly_active">Lightly Active</option>
                  <option value="moderate">Moderately Active</option>
                  <option value="very_active">Very Active</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Workout Days / Week
                </label>
                <input
                  type="number"
                  min={1}
                  max={7}
                  value={form.workout_days_per_week}
                  onChange={(e) =>
                    setForm({ ...form, workout_days_per_week: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Workout Duration (min)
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
                      className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-medium capitalize ${
                        active
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                          : 'border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      {active && <Check className="h-3.5 w-3.5" />}
                      {item.replace(/_/g, ' ')}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Food Restrictions (comma-separated)
              </label>
              <input
                type="text"
                value={form.food_restrictions}
                onChange={(e) =>
                  setForm({ ...form, food_restrictions: e.target.value })
                }
                placeholder="e.g., lactose, peanuts"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
              <p className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-600">
                Daily Nutrition & Wellness Targets (Optional — leave blank for auto-calculation)
              </p>
              <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    Calories (kcal)
                  </label>
                  <input
                    type="number"
                    min={900}
                    max={8000}
                    value={form.daily_calorie_goal}
                    onChange={(e) =>
                      setForm({ ...form, daily_calorie_goal: e.target.value })
                    }
                    placeholder="Auto"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    Protein (g)
                  </label>
                  <input
                    type="number"
                    min={20}
                    max={400}
                    value={form.daily_protein_goal}
                    onChange={(e) =>
                      setForm({ ...form, daily_protein_goal: e.target.value })
                    }
                    placeholder="Auto"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    Water (ml)
                  </label>
                  <input
                    type="number"
                    min={500}
                    max={10000}
                    value={form.daily_water_goal_ml}
                    onChange={(e) =>
                      setForm({ ...form, daily_water_goal_ml: e.target.value })
                    }
                    placeholder="Auto"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    Daily Steps
                  </label>
                  <input
                    type="number"
                    min={1000}
                    max={100000}
                    value={form.daily_step_goal}
                    onChange={(e) =>
                      setForm({ ...form, daily_step_goal: e.target.value })
                    }
                    placeholder="8000"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    Sleep (hours)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min={4}
                    max={14}
                    value={form.sleep_goal_hours}
                    onChange={(e) =>
                      setForm({ ...form, sleep_goal_hours: e.target.value })
                    }
                    placeholder="7.5"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end">
              <Button type="submit" loading={saving}>
                <Save className="h-4 w-4" />
                Save Changes
              </Button>
            </div>
          </form>
        </Card>

        {/* Account Settings */}
        <div className="space-y-5 lg:col-span-4">
          <Card>
            <h2 className="text-base font-bold text-slate-900">
              Account Settings
            </h2>
            <dl className="mt-4 space-y-3 text-sm">
              <div>
                <dt className="text-xs text-slate-500">Email</dt>
                <dd className="font-semibold text-slate-900">{user?.email}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Member Since</dt>
                <dd className="font-semibold text-slate-900">
                  {formatDate(user?.created_at)}
                </dd>
              </div>
            </dl>
            <div className="mt-6 space-y-2.5 border-t border-slate-100 pt-4">
              <Link
                to="/change-password"
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50"
              >
                <KeyRound className="h-4 w-4" />
                Change Password
              </Link>
              <Button
                variant="secondary"
                onClick={handleLogout}
                className="w-full"
              >
                <LogOut className="h-4 w-4" />
                Sign Out
              </Button>
              <Button
                variant="danger"
                onClick={() => setDeleteModalOpen(true)}
                className="w-full"
              >
                <Trash2 className="h-4 w-4" />
                Delete Account
              </Button>
            </div>
          </Card>
        </div>
      </div>

      {/* Delete Account Confirmation Modal */}
      <Modal
        open={deleteModalOpen}
        onClose={() => setDeleteModalOpen(false)}
        title="Confirm Account Deletion"
      >
        <div className="flex items-start gap-3 text-sm text-slate-600">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
          <p>
            Are you sure you want to delete your ArogyaMitra account? This will
            permanently erase your workout plans, diet plans, progress logs, and
            AI chat history.
          </p>
        </div>
        <div className="mt-6 flex justify-end gap-2.5">
          <Button
            variant="secondary"
            onClick={() => setDeleteModalOpen(false)}
          >
            Cancel
          </Button>
          <Button
            variant="danger"
            loading={deletingAccount}
            onClick={handleDeleteAccount}
          >
            Yes, Delete My Account
          </Button>
        </div>
      </Modal>
    </div>
  );
}
