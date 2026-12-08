import api from './api';

export const aiService = {
  async sendMessage({ message, conversation_id = null, include_rag = true }) {
    const body = { message, include_rag };
    if (conversation_id) {
      body.conversation_id = conversation_id;
    }
    return api.post('/ai/chat', body);
  },

  async getChatHistory() {
    return api.get('/ai/chat/history');
  },

  async createConversation(title = 'Fitness Coaching Chat') {
    return api.post('/ai/chat/new', { title });
  },

  async transcribeChatAudio(audioBlob) {
    const formData = new FormData();
    formData.append('audio', audioBlob, 'chat_voice.webm');
    return api.post('/ai/chat/transcribe', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 60000,
    });
  },

  async executeVoiceCommand({ transcript, conversation_context = null }) {
    return api.post(
      '/ai/voice-command',
      { transcript, conversation_context },
      { timeout: 60000 }
    );
  },

  async generateCoaching(payload = { energy_mode: 'normal', recommendation_type: 'daily' }) {
    return api.post('/coach/generate', payload);
  },

  async getCoachingHistory() {
    return api.get('/coach/history');
  },

  async getStreaksAndAchievements() {
    return api.get('/coach/streaks-achievements');
  },
};
