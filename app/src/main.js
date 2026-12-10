import { createApp, watchEffect } from 'vue';
import { createRouter, createWebHistory } from 'vue-router';
import App from './App.vue';
import LandingView from './views/LandingView.vue';
import { session } from './state/session.js';
import { t } from './i18n/index.js';
import './styles.css';

const AuthView = () => import('./views/AuthView.vue');
const client = { shell: true, roles: ['client'] };
const admin = { shell: true, roles: ['admin', 'superadmin'] };

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'home', component: LandingView },
    { path: '/login', name: 'login', component: AuthView, props: { mode: 'login' }, meta: { title: 'auth.login' } },
    { path: '/register', name: 'register', component: AuthView, props: { mode: 'register' }, meta: { title: 'auth.register' } },
    { path: '/recover', name: 'recover', component: AuthView, props: { mode: 'recover' }, meta: { title: 'auth.recover' } },
    { path: '/dashboard', name: 'dashboard', component: () => import('./views/DashboardView.vue'), meta: { ...client, title: 'nav.dashboard' } },
    { path: '/transfer', name: 'transfer', component: () => import('./views/TransferView.vue'), meta: { ...client, title: 'nav.transfer' } },
    { path: '/activity', name: 'activity', component: () => import('./views/ActivityView.vue'), meta: { ...client, title: 'nav.activity' } },
    { path: '/recipients', name: 'recipients', component: () => import('./views/RecipientsView.vue'), meta: { ...client, title: 'nav.recipients' } },
    { path: '/goals', name: 'goals', component: () => import('./views/GoalsView.vue'), meta: { ...client, title: 'goals.title' } },
    { path: '/products', name: 'products', component: () => import('./views/ProductsView.vue'), meta: { ...client, title: 'nav.products' } },
    { path: '/profile', name: 'profile', component: () => import('./views/ProfileView.vue'), meta: { shell: true, title: 'profile.title' } },
    { path: '/admin/requests', name: 'admin-requests', component: () => import('./views/AdminRequestsView.vue'), meta: { ...admin, title: 'nav.requests' } },
    { path: '/admin/audit', name: 'admin-audit', component: () => import('./views/AdminAuditView.vue'), meta: { ...admin, title: 'nav.audit' } },
    { path: '/technical', name: 'technical', component: () => import('./views/TechnicalView.vue'), meta: { shell: true, roles: ['superadmin'], title: 'nav.technical' } },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
  scrollBehavior: () => ({ top: 0 }),
});

router.beforeEach(async (to) => {
  if (to.meta.shell) {
    await session.load();
    if (!session.user) return { name: 'login', query: { next: to.fullPath } };
    const allowedRoles = to.meta.roles;
    if (allowedRoles && !allowedRoles.includes(session.user.role)) {
      if (session.user.role === 'superadmin') return { name: 'technical' };
      if (session.user.role === 'admin') return { name: 'admin-requests' };
      if (session.user.role === 'client') return { name: 'dashboard' };
      return { name: 'home' };
    }
  }
  return true;
});

const app = createApp(App);
app.use(router);
watchEffect(() => {
  const key = router.currentRoute.value.meta.title;
  document.title = key ? `${t(key)} · ZUma Bank` : t('brand.siteTitle');
});
app.mount('#app');
