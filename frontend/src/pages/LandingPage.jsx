import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Bot,
  CalendarDays,
  Camera,
  CheckCircle2,
  Dumbbell,
  Salad,
  ShieldCheck,
  TrendingUp,
  UtensilsCrossed,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BrandLogo, Button, Card } from '../components/common/UI';

const FEATURES = [
  {
    title: 'AI Workout Planner',
    desc: 'Custom weekly training splits tailored to your goals, equipment, experience, and time budget.',
    icon: Dumbbell,
  },
  {
    title: 'Budget Diet & Mess AI',
    desc: 'Affordable Indian & global meal plans plus smart recommendations straight from your mess menu.',
    icon: Salad,
  },
  {
    title: 'RAG Fitness Mentor',
    desc: 'Conversational coaching grounded in curated exercise science, nutrition, and recovery knowledge.',
    icon: Bot,
  },
  {
    title: 'Browser Pose Form Check',
    desc: 'Real-time local MediaPipe squat rep counting and knee-angle feedback without uploading video.',
    icon: Camera,
  },
  {
    title: 'Weekly Scheduler & Reminders',
    desc: 'Plan Monday–Sunday workouts, track completions, and receive browser workout reminders.',
    icon: CalendarDays,
  },
  {
    title: 'Progress & AI Reports',
    desc: 'Track weight trends, workout completion rates, and AI-generated coaching summaries.',
    icon: TrendingUp,
  },
];

export default function LandingPage() {
  const { isAuthenticated } = useAuth();

  return (
    <div className="min-h-screen bg-white text-slate-900">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-100 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4 sm:px-6 lg:px-8">
          <Link to="/">
            <BrandLogo />
          </Link>
          <nav className="hidden items-center gap-8 text-sm font-medium text-slate-600 md:flex">
            <a href="#features" className="hover:text-emerald-600">
              Features
            </a>
            <a href="#coaching" className="hover:text-emerald-600">
              AI Coaching
            </a>
            <a href="#nutrition" className="hover:text-emerald-600">
              Nutrition & Mess
            </a>
          </nav>
          <div className="flex items-center gap-3">
            {isAuthenticated ? (
              <Link to="/dashboard">
                <Button>
                  Go to Dashboard
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
            ) : (
              <>
                <Link to="/login">
                  <Button variant="ghost">Log in</Button>
                </Link>
                <Link to="/register">
                  <Button>Get Started</Button>
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="border-b border-slate-100 bg-slate-50/70">
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 py-16 sm:px-6 lg:grid-cols-2 lg:px-8 lg:py-24">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-1 text-xs font-semibold text-emerald-700">
              <ShieldCheck className="h-3.5 w-3.5" />
              AI-Powered Fitness & Nutrition Platform
            </span>
            <h1 className="mt-5 text-4xl font-extrabold tracking-tight text-slate-900 sm:text-5xl">
              Personal training, budget nutrition, and AI coaching in{' '}
              <span className="text-emerald-600">one unified workspace.</span>
            </h1>
            <p className="mt-5 text-lg leading-relaxed text-slate-600">
              ArogyaMitra adapts to your body metrics, daily food budget, hostel
              mess menu, and available equipment—generating actionable workouts,
              balanced meal plans, real-time squat form feedback, and
              RAG-backed coaching.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <Link to={isAuthenticated ? '/dashboard' : '/register'}>
                <Button size="lg">
                  Start Free Coaching
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
              <Link to="/login">
                <Button variant="secondary" size="lg">
                  Sign in to Account
                </Button>
              </Link>
            </div>
            <div className="mt-8 flex flex-wrap gap-6 text-sm text-slate-600">
              <span className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                Personalized Workout Splits
              </span>
              <span className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                Budget Meal & Mess AI
              </span>
              <span className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                Local Camera Pose Tracking
              </span>
            </div>
          </div>

          <Card className="border-slate-200 bg-white p-6 shadow-lg">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-emerald-600">
                  Today&apos;s Coaching Snapshot
                </p>
                <h2 className="mt-1 text-lg font-bold text-slate-900">
                  Fat Loss & Strength Foundation
                </h2>
              </div>
              <span className="rounded-xl bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                ₹190/day Plan
              </span>
            </div>
            <div className="mt-5 space-y-4">
              <div className="rounded-xl bg-slate-50 p-4">
                <div className="flex items-center justify-between text-sm font-semibold text-slate-900">
                  <span>Day 1 — Lower Body & Core</span>
                  <span className="text-emerald-600">40 min</span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Bodyweight Squat 3×12 • Reverse Lunges 3×10 • Forearm Plank
                  3×40s
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 p-4">
                <div className="flex items-center justify-between text-sm font-semibold text-slate-900">
                  <span>Mess & Budget Meal Pick</span>
                  <span className="text-emerald-600">68g Protein</span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Poha with Sprouts • Moong Dal & Roti • Paneer Bhurji Dinner
                </p>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
                <p className="text-xs font-semibold text-emerald-800">
                  AI Fitness Mentor
                </p>
                <p className="mt-1 text-sm text-emerald-950">
                  &ldquo;Keep your chest upright and knees tracking over your
                  toes at ~90° depth. Consistency beats intensity.&rdquo;
                </p>
              </div>
            </div>
          </Card>
        </div>
      </section>

      {/* Features Grid */}
      <section id="features" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <p className="text-sm font-semibold uppercase tracking-wider text-emerald-600">
            Platform Modules
          </p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900">
            Everything needed for sustainable fitness & nutrition
          </h2>
          <p className="mt-3 text-slate-600">
            Built for students, professionals, and everyday athletes looking for
            clear structure without expensive guesswork.
          </p>
        </div>

        <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ title, desc, icon: Icon }) => (
            <Card key={title} className="transition-shadow hover:shadow-md">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                <Icon className="h-5 w-5" />
              </div>
              <h3 className="mt-4 text-lg font-bold text-slate-900">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                {desc}
              </p>
            </Card>
          ))}
        </div>
      </section>

      {/* AI Coaching & Nutrition Highlights */}
      <section
        id="coaching"
        className="border-t border-slate-100 bg-slate-50/80 py-16"
      >
        <div
          id="nutrition"
          className="mx-auto grid max-w-7xl gap-8 px-4 sm:px-6 lg:grid-cols-2 lg:px-8"
        >
          <Card>
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white">
                <Bot className="h-5 w-5" />
              </div>
              <h3 className="text-xl font-bold text-slate-900">
                RAG-Grounded AI Fitness Mentor
              </h3>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              Ask about squat depth, progressive overload, budget protein
              sources, or recovery. Responses retrieve verified fitness guidance
              from our knowledge base and adapt to your stored profile.
            </p>
          </Card>
          <Card>
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white">
                <UtensilsCrossed className="h-5 w-5" />
              </div>
              <h3 className="text-xl font-bold text-slate-900">
                Smart Mess & Budget Nutrition
              </h3>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              Search calories and macros across everyday foods, generate
              cost-aware meal plans, and get recommendations strictly from the
              available hostel or canteen mess menu.
            </p>
          </Card>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-4 py-8 text-sm text-slate-500 sm:flex-row sm:px-6 lg:px-8">
          <BrandLogo size="sm" />
          <p className="text-center text-xs text-slate-500">
            General fitness & wellness guidance only — not a substitute for
            medical diagnosis or treatment.
          </p>
          <div className="flex gap-5">
            <Link to="/login" className="hover:text-emerald-600">
              Login
            </Link>
            <Link to="/register" className="hover:text-emerald-600">
              Register
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
