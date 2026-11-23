import { createApp } from 'vue';
import { createRouter, createWebHistory } from 'vue-router';
import App from './App.vue';
import LandingView from './views/LandingView.vue';
import AuthView from './views/AuthView.vue';
import DashboardView from './views/DashboardView.vue';
import TransferView from './views/TransferView.vue';
import ActivityView from './views/ActivityView.vue';
import RecipientsView from './views/RecipientsView.vue';
import AdminRequestsView from './views/AdminRequestsView.vue';
import AdminAuditView from './views/AdminAuditView.vue';
import TechnicalView from './views/TechnicalView.vue';
import { session } from './state/session.js';
import { installI18n } from './i18n/index.js';
import './styles.css';

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'home', component: LandingView },
    { path: '/login', name: 'login', component: AuthView, props: { mode: 'login' } },
    { path: '/register', name: 'register', component: AuthView, props: { mode: 'register' } },
    { path: '/recover', name: 'recover', component: AuthView, props: { mode: 'recover' } },
    { path: '/dashboard', name: 'dashboard', component: DashboardView, meta: { shell: true } },
    { path: '/transfer', name: 'transfer', component: TransferView, meta: { shell: true } },
    { path: '/activity', name: 'activity', component: ActivityView, meta: { shell: true } },
    { path: '/recipients', name: 'recipients', component: RecipientsView, meta: { shell: true } },
    { path: '/admin/requests', name: 'admin-requests', component: AdminRequestsView, meta: { shell: true, roles: ['admin', 'superadmin'] } },
    { path: '/admin/audit', name: 'admin-audit', component: AdminAuditView, meta: { shell: true, roles: ['admin', 'superadmin'] } },
    { path: '/technical', name: 'technical', component: TechnicalView, meta: { shell: true, roles: ['superadmin'] } },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
  scrollBehavior: () => ({ top: 0 }),
});

router.beforeEach(async (to) => {
  if (to.meta.shell) {
    await session.load();
    if (!session.user) return { name: 'login', query: { next: to.fullPath } };
    const allowedRoles = to.meta.roles;
    if (allowedRoles && !allowedRoles.includes(session.user.role)) return { name: 'dashboard' };
  }
  return true;
});

const app = createApp(App);
installI18n(app);
app.use(router);
app.mount('#app');
