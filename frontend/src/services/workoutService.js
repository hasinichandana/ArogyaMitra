import api from './api';

export const workoutService = {
  async generateWorkout(payload = {}) {
    return api.post('/workouts/generate', payload);
  },

  async saveWorkoutPlan(payload) {
    return api.post('/workouts/save', payload);
  },

  async getWorkouts() {
    return api.get('/workouts');
  },

  async getWorkoutById(id) {
    return api.get(`/workouts/${id}`);
  },

  async updateWorkout(id, payload) {
    return api.put(`/workouts/${id}`, payload);
  },

  async deleteWorkout(id) {
    return api.delete(`/workouts/${id}`);
  },

  async completeWorkout(id, payload = {}) {
    return api.post(`/workouts/${id}/complete`, payload);
  },

  async logExerciseSession(payload) {
    return api.post('/exercise/sessions', payload);
  },

  async getExerciseSessions() {
    return api.get('/exercise/sessions');
  },

  async getExerciseCatalog(params = {}) {
    return api.get('/exercise/catalog', { params });
  },

  async getExerciseCategories() {
    return api.get('/exercise/categories');
  },
};
