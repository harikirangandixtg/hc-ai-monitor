import { Component, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { forkJoin, of, catchError } from 'rxjs';
import { HealthApi, InterfaceApi, NotificationsApi } from '../../core/api/api.services';
import { ApiHealth, InterfaceOverview, NotificationListItem } from '../../core/models';
import { BadgeComponent, LoadingComponent, LocalTimePipe, PageHeaderComponent } from '../../shared/components/ui';
import { environment } from '../../../environments/environment';

/**
 * Application / system health (§18.7). v1.2.0 exposes no telemetry endpoint, so this screen combines
 * GET /health (API + database), GET /interfaces/overview and GET /notifications, and deep-links to Application Insights.
 */
@Component({
  selector: 'app-app-monitoring',
  standalone: true,
  imports: [DecimalPipe, BadgeComponent, LoadingComponent, LocalTimePipe, PageHeaderComponent],
  template: `
    <app-page-header kicker="Operations overview" title="Application Monitoring" subtitle="API, database, monitoring pipeline and email delivery health">
      <button type="button" class="btn" (click)="load(true)">Refresh</button>
      <a class="btn pri" [href]="portal" target="_blank" rel="noopener">Open Application Insights</a>
    </app-page-header>
    @if (health(); as h) {
      <div class="grid kpis">
        <div class="card kpi"><div class="lbl">API</div><div class="value" [class.tone-ok]="h.ok" [class.tone-crit]="!h.ok">{{ h.ok ? 'Up' : 'Down' }}</div><div class="muted">GET /health · checked {{ checkedAt() | localTime:'time' }}</div></div>
        <div class="card kpi"><div class="lbl">Database</div><div class="value" [class.tone-ok]="h.ok" [class.tone-crit]="!h.ok">{{ h.ok ? 'OK' : 'Error' }}</div><div class="muted">{{ h.detail || h.database }}</div></div>
        @if (ov(); as o) {
          <div class="card kpi"><div class="lbl">Interface events · {{ o.hours }} h</div><div class="value">{{ o.totals.events | number }}</div><div class="muted">{{ o.totals.failed | number }} failed</div></div>
          <div class="card kpi"><div class="lbl">Interfaces</div><div class="value">{{ o.totals.healthy }} / {{ o.totals.interfaces }}</div><div class="muted">{{ o.totals.degraded }} degraded · {{ o.totals.down }} down</div></div>
        }
        <div class="card kpi"><div class="lbl">Email backlog</div><div class="value" [class.tone-warn]="backlog() > 0">{{ backlog() }}</div><div class="muted">queued, sending or retrying</div></div>
      </div>
      <div class="grid two">
        <div class="card flush"><div class="card-head"><h2>Email notifications by status</h2></div><div class="table-wrap"><table>
          <thead><tr><th>Status</th><th>Count</th></tr></thead>
          <tbody>@for (s of byStatus(); track s.status) { <tr><td><app-badge [value]="s.status" /></td><td>{{ s.count }}</td></tr> } @empty { <tr><td colspan="2" class="muted">No notifications</td></tr> }</tbody>
        </table></div></div>
        <div class="card flush"><div class="card-head"><h2>Latest failures</h2></div><div class="table-wrap"><table>
          <thead><tr><th>Alert</th><th>Status</th><th>Attempts</th><th>Last error</th></tr></thead>
          <tbody>@for (n of failures(); track n.notification_id) { <tr><td class="mono">{{ n.alert_code || n.alert_id }}</td><td><app-badge [value]="n.status" /></td><td>{{ n.attempt_count }}</td><td class="small">{{ n.last_error || '—' }}</td></tr> } @empty { <tr><td colspan="4" class="muted">No failed notifications</td></tr> }</tbody>
        </table></div></div>
      </div>
      <p class="muted small">Request rates, exceptions and dependency timings live in Application Insights (no telemetry API in v1.2.0).</p>
    } @else { <app-loading /> }`,
})
export class AppMonitoringComponent {
  private healthApi = inject(HealthApi);
  private ifApi = inject(InterfaceApi);
  private notif = inject(NotificationsApi);
  readonly portal = environment.appInsightsPortalUrl;
  health = signal<ApiHealth | null>(null);
  ov = signal<InterfaceOverview | null>(null);
  notes = signal<NotificationListItem[]>([]);
  checkedAt = signal(new Date().toISOString());
  byStatus = computed(() => {
    const m = new Map<string, number>();
    for (const n of this.notes()) m.set(n.status, (m.get(n.status) ?? 0) + 1);
    return [...m.entries()].map(([status, count]) => ({ status, count })).sort((a, b) => b.count - a.count);
  });
  backlog = computed(() => this.notes().filter(n => ['QUEUED', 'SENDING', 'RETRYING'].includes(n.status)).length);
  failures = computed(() => this.notes().filter(n => ['FAILED', 'BOUNCED', 'DROPPED'].includes(n.status)).slice(0, 8));

  constructor() { this.load(); }
  load(fresh = false) {
    forkJoin({
      h: this.healthApi.check(),
      o: this.ifApi.overview(24, fresh).pipe(catchError(() => of(null))),
      n: this.notif.list({ limit: 200 }, fresh).pipe(catchError(() => of(null))),
    }).subscribe(({ h, o, n }) => { this.health.set(h); this.ov.set(o); this.notes.set(n?.items ?? []); this.checkedAt.set(new Date().toISOString()); });
  }
}
