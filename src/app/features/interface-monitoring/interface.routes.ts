import { Routes } from '@angular/router';
import { roleGuard } from '../../core/rbac/rbac';

/** POC 1 workspace, lazy-loaded from app.routes (§8.4). */
export const INTERFACE_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'overview' },
  { path: 'overview', data: { crumbs: [{ label: 'Interface Monitoring' }, { label: 'Interface Overview' }] }, loadComponent: () => import('./interface-overview.component').then(m => m.InterfaceOverviewComponent) },
  { path: 'registry', data: { crumbs: [{ label: 'Interface Monitoring' }, { label: 'Interface Registry' }] }, loadComponent: () => import('./interface-registry.component').then(m => m.InterfaceRegistryComponent) },
  { path: 'hl7', loadComponent: () => import('./message-monitor.component').then(m => m.MessageMonitorComponent), data: { protocol: 'HL7_V2', crumbs: [{ label: 'Interface Monitoring' }, { label: 'HL7 Message Monitor' }] } },
  { path: 'fhir-api', loadComponent: () => import('./message-monitor.component').then(m => m.MessageMonitorComponent), data: { protocol: 'API', crumbs: [{ label: 'Interface Monitoring' }, { label: 'FHIR / API Monitor' }] } },
  // Incident Detail reuses the shared alert detail screen.
  { path: 'incidents/:id', data: { crumbs: [{ label: 'Interface Monitoring' }, { label: 'Interface Overview', link: '/interfaces/overview' }] }, loadComponent: () => import('../alerts/alert-detail.component').then(m => m.AlertDetailComponent) },
  { path: 'simulator', canActivate: [roleGuard], data: { roles: ['ADMIN', 'INTERFACE_SUPPORT'], module: 'INTERFACE', crumbs: [{ label: 'Interface Monitoring' }, { label: 'Scenario Simulator' }] },
    loadComponent: () => import('../../shared/components/simulator.component').then(m => m.SimulatorComponent) },
];
