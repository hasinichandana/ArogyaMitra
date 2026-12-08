import api from './api';

export const nutritionService = {
  async searchFoods(query = '', category = '', limit = 36, offset = 0) {
    const params = { q: query, limit, offset };
    if (category && category !== 'All') {
      params.category = category;
    }
    return api.get('/nutrition/search', { params });
  },

  async getFoodCategories() {
    return api.get('/nutrition/categories');
  },

  async createCustomFood(payload) {
    return api.post('/nutrition/foods', payload);
  },

  async getFoodLogs() {
    return api.get('/nutrition/logs');
  },

  async createFoodLog(payload) {
    return api.post('/nutrition/logs', payload);
  },

  async deleteFoodLog(id) {
    return api.delete(`/nutrition/logs/${id}`);
  },

  async getNutritionSummary() {
    return api.get('/nutrition/summary');
  },

  async scanFoodImage(file, mealType = 'lunch', mealHint = '') {
    const formData = new FormData();
    formData.append('image', file);
    formData.append('meal_type', mealType);
    formData.append('meal_hint', mealHint);
    return api.post('/nutrition/scan-image', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 60000,
    });
  },

  async getImageScanHistory() {
    return api.get('/nutrition/scan-history');
  },

  async confirmFoodScan(payload) {
    return api.post('/nutrition/scan-confirm', payload);
  },

  async saveImageScanToLogs(analysisId, payload) {
    return api.post(`/nutrition/scan-history/${analysisId}/save`, payload);
  },

  async transcribeVoiceFood(audioBlob, mealType = 'snack') {
    const formData = new FormData();
    formData.append('audio', audioBlob, 'voice_food.webm');
    formData.append('meal_type', mealType);
    return api.post('/nutrition/voice-transcribe', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 60000,
    });
  },

  async parseVoiceText(transcript, mealType = 'snack') {
    return api.post('/nutrition/voice-parse', { transcript, meal_type: mealType });
  },

  async confirmVoiceLog(payload) {
    return api.post('/nutrition/voice-confirm', payload);
  },

  async generateDietPlan(payload = {}) {
    return api.post('/diet-plans/generate', payload);
  },

  async saveDietPlan(payload) {
    return api.post('/diet-plans/save', payload);
  },

  async getDietPlans() {
    return api.get('/diet-plans');
  },

  async getDietPlanById(id) {
    return api.get(`/diet-plans/${id}`);
  },

  async deleteDietPlan(id) {
    return api.delete(`/diet-plans/${id}`);
  },

  async getMessMenu(params = {}) {
    const cleanParams = {};
    if (params.day) cleanParams.day = params.day;
    if (params.meal_type) cleanParams.meal_type = params.meal_type;
    return api.get('/mess/menu', { params: cleanParams });
  },

  async recommendMessMeals(payload = {}) {
    return api.post('/mess/recommend', payload);
  },

  // Dining-Out Assistant
  async searchDiningOptions(query = '') {
    return api.get('/dining/search', { params: { q: query } });
  },

  async recommendDiningOut(payload) {
    return api.post('/dining/recommend', payload);
  },
};
