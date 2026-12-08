import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { authService } from '../services/authService';
import { clearStoredToken, getStoredToken } from '../services/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sessionMessage, setSessionMessage] = useState('');

  const syncSession = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setUser(null);
      setProfile(null);
      setLoading(false);
      return;
    }

    try {
      const [meRes, profileRes] = await Promise.all([
        authService.getMe(),
        authService.getProfile(),
      ]);
      setUser(meRes.data);
      setProfile(profileRes.data);
    } catch {
      clearStoredToken();
      setUser(null);
      setProfile(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    syncSession();
  }, [syncSession]);

  useEffect(() => {
    const handleAuthExpired = () => {
      clearStoredToken();
      setUser(null);
      setProfile(null);
      setSessionMessage('Your session expired or was signed out. Please sign in again.');
    };
    window.addEventListener('arogyamitra:auth-expired', handleAuthExpired);
    return () => window.removeEventListener('arogyamitra:auth-expired', handleAuthExpired);
  }, []);

  const login = async (credentials) => {
    setSessionMessage('');
    const res = await authService.login(credentials);
    const profileRes = await authService.getProfile().catch(() => ({ data: null }));
    setUser(res.data?.user || null);
    setProfile(profileRes.data || null);
    return res;
  };

  const register = async (payload) => {
    setSessionMessage('');
    const res = await authService.register(payload);
    const profileRes = await authService.getProfile().catch(() => ({ data: null }));
    setUser(res.data?.user || null);
    setProfile(profileRes.data || null);
    return res;
  };

  const changePassword = async (payload) => {
    return authService.changePassword(payload);
  };

  const forgotPassword = async (payload) => {
    return authService.forgotPassword(payload);
  };

  const resetPassword = async (payload) => {
    return authService.resetPassword(payload);
  };

  const logout = async () => {
    await authService.logout();
    setUser(null);
    setProfile(null);
    setSessionMessage('');
  };

  const updateProfileState = (nextProfile, nextUserFullName) => {
    setProfile(nextProfile);
    if (nextUserFullName && user) {
      setUser({ ...user, full_name: nextUserFullName });
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        loading,
        isAuthenticated: Boolean(user),
        sessionMessage,
        clearSessionMessage: () => setSessionMessage(''),
        login,
        register,
        changePassword,
        forgotPassword,
        resetPassword,
        logout,
        refreshSession: syncSession,
        updateProfileState,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider');
  }
  return ctx;
}
