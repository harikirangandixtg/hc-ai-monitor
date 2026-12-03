import { Routes } from '@angular/router';
import { authGuard, roleGuard, MODULE_ROLES } from './core/rbac/rbac';
import { ShellComponent } from './layout/shell.component';

export const routes: Routes = [
  { path: 'login', loadComponent: () => import('./features/auth/login.component').then(m => m.LoginComponent) },
  {
    path: '',
    component: ShellComponent,
    canActivate: [authGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      { path: 'dashboard', data: { crumbs: [{ label: 'Dashboard' }] }, loadComponent: () => import('./features/dashboard/dashboard.component').then(m => m.DashboardComponent) },
      { path: 'alerts', data: { crumbs: [{ label: 'Operations' }, { label: 'Alerts & Incidents' }] }, loadComponent: () => import('./features/alerts/alerts-list.component').then(m => m.AlertsListComponent) },
      { path: 'alerts/:id', data: { crumbs: [{ label: 'Operations' }, { label: 'Alerts & Incidents', link: '/alerts' }] }, loadComponent: () => import('./features/alerts/alert-detail.component').then(m => m.AlertDetailComponent) },
      { path: 'notifications', data: { crumbs: [{ label: 'Operations' }, { label: 'Email Notifications' }] }, loadComponent: () => import('./features/notifications/notifications.component').then(m => m.NotificationsComponent) },
      { path: 'email-simulator', canActivate: [roleGuard], data: { roles: ['ADMIN'], module: 'EMAIL', crumbs: [{ label: 'Operations' }, { label: 'Email Scenarios' }] },
        loadComponent: () => import('./shared/components/simulator.component').then(m => m.SimulatorComponent) },
      { path: 'audit', data: { crumbs: [{ label: 'Operations' }, { label: 'Audit History' }] }, loadComponent: () => import('./features/audit/audit.component').then(m => m.AuditComponent) },
      { path: 'settings', canActivate: [roleGuard], data: { roles: ['ADMIN'], crumbs: [{ label: 'Operations' }, { label: 'Notification Settings' }] },
        loadComponent: () => import('./features/settings/settings.component').then(m => m.SettingsComponent) },
      { path: 'app-monitoring', canActivate: [roleGuard], data: { roles: ['ADMIN', 'INTERFACE_SUPPORT'], crumbs: [{ label: 'Operations' }, { label: 'Application Monitoring' }] },
        loadComponent: () => import('./features/app-monitoring/app-monitoring.component').then(m => m.AppMonitoringComponent) },
      // Lazy-loaded POC workspaces (§8.4, §8.5)
      { path: 'interfaces', canActivate: [roleGuard], data: { roles: MODULE_ROLES.INTERFACE },
        loadChildren: () => import('./features/interface-monitoring/interface.routes').then(m => m.INTERFACE_ROUTES) },
      { path: 'pa', canActivate: [roleGuard], data: { roles: MODULE_ROLES.PRIOR_AUTH },
        loadChildren: () => import('./features/prior-authorization/pa.routes').then(m => m.PA_ROUTES) },
    ],
  },
  { path: '**', redirectTo: '' },
];
