import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Analytics } from '@vercel/analytics/react';
import { AuthProvider } from './context/AuthContext';
import AppLayout from './components/layout/AppLayout';
import ProtectedRoute from './components/layout/ProtectedRoute';
import { Spinner } from './components/common/UI';

import LandingPage from './pages/LandingPage';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import ForgotPasswordPage from './pages/ForgotPasswordPage';
import ResetPasswordPage from './pages/ResetPasswordPage';
import OnboardingPage from './pages/OnboardingPage';
import { useAuth } from './context/AuthContext';

function PublicOnlyRoute({ children }) {
  const { isAuthenticated, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <Spinner label="Checking your session..." />
      </div>
    );
  }
  if (isAuthenticated) {
    return <Navigate to="/dashboard" replace />;
  }
  return children;
}

const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const WorkoutPlannerPage = lazy(() => import('./pages/WorkoutPlannerPage'));
const ExerciseFormPage = lazy(() => import('./pages/ExerciseFormPage'));
const NutritionPage = lazy(() => import('./pages/NutritionPage'));
const DietPlannerPage = lazy(() => import('./pages/DietPlannerPage'));
const MessAssistantPage = lazy(() => import('./pages/MessAssistantPage'));
const BarcodeComparisonPage = lazy(() => import('./pages/BarcodeComparisonPage'));
const DiningOutPage = lazy(() => import('./pages/DiningOutPage'));
const WellnessTrackerPage = lazy(() => import('./pages/WellnessTrackerPage'));
const SchedulePage = lazy(() => import('./pages/SchedulePage'));
const ProgressPage = lazy(() => import('./pages/ProgressPage'));
const ChatPage = lazy(() => import('./pages/ChatPage'));
const ProfilePage = lazy(() => import('./pages/ProfilePage'));
const ChangePasswordPage = lazy(() => import('./pages/ChangePasswordPage'));

function RouteLoader() {
  return (
    <div className="flex min-h-[45vh] items-center justify-center">
      <Spinner label="Loading module..." />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Suspense fallback={<RouteLoader />}>
          <Routes>
            {/* Public Routes */}
            <Route path="/" element={<LandingPage />} />
            <Route
              path="/login"
              element={
                <PublicOnlyRoute>
                  <LoginPage />
                </PublicOnlyRoute>
              }
            />
            <Route
              path="/register"
              element={
                <PublicOnlyRoute>
                  <RegisterPage />
                </PublicOnlyRoute>
              }
            />
            <Route
              path="/forgot-password"
              element={
                <PublicOnlyRoute>
                  <ForgotPasswordPage />
                </PublicOnlyRoute>
              }
            />
            <Route
              path="/reset-password"
              element={
                <PublicOnlyRoute>
                  <ResetPasswordPage />
                </PublicOnlyRoute>
              }
            />

            {/* Authenticated Onboarding */}
            <Route
              path="/onboarding"
              element={
                <ProtectedRoute>
                  <OnboardingPage />
                </ProtectedRoute>
              }
            />

            {/* Protected Dashboard Shell */}
            <Route
              element={
                <ProtectedRoute>
                  <AppLayout />
                </ProtectedRoute>
              }
            >
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/workouts" element={<WorkoutPlannerPage />} />
              <Route path="/form-check" element={<ExerciseFormPage />} />
              <Route path="/nutrition" element={<NutritionPage />} />
              <Route path="/diet-plans" element={<DietPlannerPage />} />
              <Route path="/mess-assistant" element={<MessAssistantPage />} />
              <Route path="/packaged-foods" element={<BarcodeComparisonPage />} />
              <Route path="/dining-out" element={<DiningOutPage />} />
              <Route path="/wellness" element={<WellnessTrackerPage />} />
              <Route path="/schedule" element={<SchedulePage />} />
              <Route path="/progress" element={<ProgressPage />} />
              <Route path="/chat" element={<ChatPage />} />
              <Route path="/profile" element={<ProfilePage />} />
              <Route path="/change-password" element={<ChangePasswordPage />} />
            </Route>

            {/* Fallback */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
        <Analytics />
      </BrowserRouter>
    </AuthProvider>
  );
}
