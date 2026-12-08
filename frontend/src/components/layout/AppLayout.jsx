import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ttsController } from '../../utils/voiceUtils';
import {
  Activity,
  Bot,
  CalendarDays,
  Camera,
  Droplets,
  Dumbbell,
  LayoutDashboard,
  LogOut,
  Menu,
  QrCode,
  Salad,
  Search,
  Settings,
  TrendingUp,
  Utensils,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { formatGoalLabel } from '../../utils/formatters';
import { Badge, BrandLogo } from '../common/UI';

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/workouts', label: 'AI Workouts', icon: Dumbbell },
  { to: '/schedule', label: 'Schedule', icon: CalendarDays },
  { to: '/form-check', label: 'Form Check', icon: Camera },
  { to: '/nutrition', label: 'Nutrition', icon: Search },
  { to: '/packaged-foods', label: 'Barcode & Labels', icon: QrCode },
  { to: '/diet-plans', label: 'Budget Diet', icon: Salad },
  { to: '/mess-assistant', label: 'Mess Assistant', icon: UtensilsCrossed },
  { to: '/dining-out', label: 'Dining Out', icon: Utensils },
  { to: '/wellness', label: 'Water, Steps & Sleep', icon: Droplets },
  { to: '/progress', label: 'Progress', icon: TrendingUp },
  { to: '/chat', label: 'AI Mentor', icon: Bot },
  { to: '/profile', label: 'Profile & Settings', icon: Settings },
];

export default function AppLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { user, profile, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  // Stop any playing speech whenever the user navigates between pages
  useEffect(() => {
    ttsController.stop();
  }, [location.pathname]);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const renderLinks = () => (
    <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
      {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          onClick={() => setMobileOpen(false)}
          className={({ isActive }) =>
            `flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors ${
              isActive
                ? 'bg-emerald-50 text-emerald-700'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`
          }
        >
          <Icon className="h-4 w-4 shrink-0" />
          <span>{label}</span>
        </NavLink>
      ))}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-slate-50">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex">
        <div className="border-b border-slate-100 px-5 py-4">
          <NavLink to="/dashboard">
            <BrandLogo size="sm" showTagline />
          </NavLink>
        </div>
        {renderLinks()}
        <div className="border-t border-slate-100 p-4">
          <div className="mb-3 rounded-xl bg-slate-50 p-3">
            <p className="truncate text-sm font-semibold text-slate-900">
              {user?.full_name || 'ArogyaMitra User'}
            </p>
            <p className="truncate text-xs text-slate-500">{user?.email}</p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-rose-600 transition-colors hover:bg-rose-50"
          >
            <LogOut className="h-4 w-4" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 flex w-72 flex-col bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <BrandLogo size="sm" />
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                aria-label="Close navigation"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderLinks()}
            <div className="border-t border-slate-100 p-4">
              <button
                type="button"
                onClick={handleLogout}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium text-rose-600 hover:bg-rose-50"
              >
                <LogOut className="h-4 w-4" />
                <span>Sign out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200/80 bg-white/95 px-4 py-3 backdrop-blur sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 lg:hidden">
              <BrandLogo size="sm" />
            </div>
            <div className="hidden items-center gap-2 text-xs font-medium text-slate-500 sm:flex">
              <Activity className="h-4 w-4 text-emerald-600" />
              <span>Goal:</span>
              <Badge tone="emerald">
                {formatGoalLabel(profile?.fitness_goal)}
              </Badge>
            </div>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3">
            <NavLink
              to="/chat"
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
            >
              <Bot className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Ask AI Mentor</span>
            </NavLink>
            <NavLink
              to="/profile"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white"
              title="Profile & Settings"
            >
              {(user?.full_name || 'A').slice(0, 2).toUpperCase()}
            </NavLink>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
