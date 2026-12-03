import { Routes } from '@angular/router';
import { roleGuard } from '../../core/rbac/rbac';

/** POC 2 workspace, lazy-loaded from app.routes (§8.5). */
export const PA_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'overview' },
  { path: 'overview', data: { crumbs: [{ label: 'Prior Authorization' }, { label: 'PA Overview' }] }, loadComponent: () => import('./pa-overview.component').then(m => m.PaOverviewComponent) },
  { path: 'queue', data: { crumbs: [{ label: 'Prior Authorization' }, { label: 'PA Work Queue' }] }, loadComponent: () => import('./pa-queue.component').then(m => m.PaQueueComponent) },
  { path: 'requests/:id', data: { crumbs: [{ label: 'Prior Authorization' }, { label: 'PA Work Queue', link: '/pa/queue' }] }, loadComponent: () => import('./pa-request-detail.component').then(m => m.PaRequestDetailComponent) },
  { path: 'requests/:id/packet', data: { crumbs: [{ label: 'Prior Authorization' }, { label: 'PA Work Queue', link: '/pa/queue' }] }, loadComponent: () => import('./draft-packet.component').then(m => m.DraftPacketComponent) },
  { path: 'policies', data: { crumbs: [{ label: 'Prior Authorization' }, { label: 'Policy Library' }] }, loadComponent: () => import('./policy.component').then(m => m.PolicyLibraryComponent) },
  { path: 'policies/:policyId/versions/:version', data: { crumbs: [{ label: 'Prior Authorization' }, { label: 'Policy Library', link: '/pa/policies' }] }, loadComponent: () => import('./policy.component').then(m => m.PolicyDetailComponent) },
  { path: 'simulator', canActivate: [roleGuard], data: { roles: ['ADMIN', 'PA_COORDINATOR'], module: 'PRIOR_AUTH', crumbs: [{ label: 'Prior Authorization' }, { label: 'Scenario Simulator' }] },
    loadComponent: () => import('../../shared/components/simulator.component').then(m => m.SimulatorComponent) },
];
