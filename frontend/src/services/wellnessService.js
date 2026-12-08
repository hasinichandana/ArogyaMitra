import api from './api';

export const wellnessService = {
  async getWaterSummary() {
    return api.get('/wellness/water');
  },

  async addWaterLog(amountMl) {
    return api.post('/wellness/water', { amount_ml: amountMl });
  },

  async deleteWaterLog(logId) {
    return api.delete(`/wellness/water/${logId}`);
  },

  async updateWaterGoal(goalMl) {
    return api.put('/wellness/water/goal', { goal_ml: goalMl });
  },

  async getStepsSummary() {
    return api.get('/wellness/steps');
  },

  async logSteps(payload) {
    return api.post('/wellness/steps', payload);
  },

  async getSleepSummary() {
    return api.get('/wellness/sleep');
  },

  async logSleep(payload) {
    return api.post('/wellness/sleep', payload);
  },

  async getMeasurements() {
    return api.get('/wellness/measurements');
  },

  async addMeasurement(payload) {
    return api.post('/wellness/measurements', payload);
  },

  async getReminders() {
    return api.get('/reminders');
  },

  async updateReminder(payload) {
    return api.put('/reminders', payload);
  },

  async getNotificationHistory() {
    return api.get('/reminders/history');
  },

  async logNotification(payload) {
    return api.post('/reminders/log', payload);
  },
};
