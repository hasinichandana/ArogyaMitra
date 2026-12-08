import api, { clearStoredToken, setStoredToken } from './api';

export const authService = {
  async register({ full_name, email, password }) {
    const res = await api.post('/auth/register', { full_name, email, password });
    if (res?.data?.access_token) {
      setStoredToken(res.data.access_token);
    }
    return res;
  },

  async login({ email, password }) {
    const res = await api.post('/auth/login', { email, password });
    if (res?.data?.access_token) {
      setStoredToken(res.data.access_token);
    }
    return res;
  },

  async logout() {
    try {
      await api.post('/auth/logout');
    } catch {
      // Clear local session even if server token was already expired
    } finally {
      clearStoredToken();
    }
  },

  async changePassword({ current_password, new_password }) {
    const res = await api.post('/auth/change-password', {
      current_password,
      new_password,
    });
    if (res?.data?.access_token) {
      setStoredToken(res.data.access_token);
    }
    return res;
  },

  async forgotPassword({ email }) {
    return api.post('/auth/forgot-password', { email });
  },

  async resetPassword({ token, new_password }) {
    return api.post('/auth/reset-password', { token, new_password });
  },

  async getMe() {
    return api.get('/auth/me');
  },

  async getProfile() {
    return api.get('/profile');
  },

  async updateProfile(profileData) {
    return api.put('/profile', profileData);
  },
};
