import api from './api';

export const progressService = {
  async getDashboard() {
    return api.get('/progress/dashboard');
  },

  async logWeight(payload) {
    return api.post('/progress/weight', payload);
  },

  async getWeightHistory() {
    return api.get('/progress/weight-history');
  },

  async getWorkoutHistory() {
    return api.get('/progress/workout-history');
  },

  async getProgressReport() {
    return api.get('/progress/report');
  },
};
