import { defineConfig, loadEnv } from 'vite';
import vue from '@vitejs/plugin-vue';

function pageAliases(server) {
  server.middlewares.use((req, res, next) => {
    if (/^\/learning\/goals\.html(?:\?|$)/.test(req.url)) {
      res.writeHead(302, { Location: '/goals' });
      return res.end();
    }
    if (/^\/666\/?(?:\?|$)/.test(req.url)) {
      req.url = req.url.replace(/^\/666\/?/, '/666/index.html');
    }
    next();
  });
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const api = { target: env.API_PROXY_TARGET || 'http://127.0.0.1:3000', changeOrigin: true };

  return {
    plugins: [vue(), { name: 'page-aliases', configureServer: pageAliases, configurePreviewServer: pageAliases }],
    server: {
      host: '0.0.0.0',
      proxy: {
        '/api': api,
        '/account-summary': api,
        '/learning/bootstrap.min.css': api,
      },
    },
    preview: { proxy: { '/api': api, '/learning/bootstrap.min.css': api } },
  };
});
