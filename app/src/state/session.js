import { reactive } from 'vue';
import { apiRequest } from '../api.js';

export const session = reactive({
  user: null,
  loading: false,
  loaded: false,
  async load(force = false) {
    if (this.loading) return;
    if (this.loaded && !force) return;
    this.loading = true;
    try {
      this.user = await apiRequest('/me');
    } catch (error) {
      if (error.status === 401 || error.status === 403) this.user = null;
      else this.user = null;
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
