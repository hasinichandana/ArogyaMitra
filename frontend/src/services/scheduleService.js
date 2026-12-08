import api from './api';

export const scheduleService = {
  async getSchedule() {
    return api.get('/schedule');
  },

  async createSchedule(payload) {
    return api.post('/schedule', payload);
  },

  async updateSchedule(id, payload) {
    return api.put(`/schedule/${id}`, payload);
  },

  async deleteSchedule(id) {
    return api.delete(`/schedule/${id}`);
  },
};
