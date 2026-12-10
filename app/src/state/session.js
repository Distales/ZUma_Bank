import { reactive } from 'vue';
import { apiRequest } from '../api.js';

export const session = reactive({
  user: null,
  avatarRevision: 0,
  loading: false,
  loaded: false,
  async load() {
    if (this.loading || this.loaded) return;
    this.loading = true;
    try {
      this.user = await apiRequest('/me');
    } catch {
      this.user = null;
    } finally {
      this.loading = false;
      this.loaded = true;
    }
  },
  setUser(user) {
    this.user = user;
    this.loaded = true;
  },
  clear() {
    this.user = null;
    this.loaded = true;
  },
});
