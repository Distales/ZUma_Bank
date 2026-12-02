import { defineConfig, loadEnv } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const api = { target: env.API_PROXY_TARGET || 'http://127.0.0.1:3000', changeOrigin: true };

  return {
    plugins: [vue()],
    server: {
      host: '0.0.0.0',
      proxy: {
        '/api': api,
        '/account-summary': api,
      },
    },
  };
});
