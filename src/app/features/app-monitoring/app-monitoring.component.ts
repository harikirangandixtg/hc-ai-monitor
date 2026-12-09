import { Component, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MonitoringApi } from '../../core/api/api.services';
import { AuthService } from '../../core/auth/auth.service';
import { MonitoringSummary } from '../../core/models';
import { MODULE_ROLES } from '../../core/rbac/rbac';
import { BadgeComponent, LoadingComponent, LocalTimePipe, PageHeaderComponent } from '../../shared/components/ui';

/**
 * Application Monitoring (§18.7): technical telemetry only, from GET /monitoring/summary?minutes=&module= (v1.4).
 * `source` says whether numbers come from Application Insights or this API process's local buffer.
 * Business data (alerts, PA, emails) lives in PostgreSQL and is shown on the other screens.
 */
@Component({
  selector: 'app-app-monitoring',
  standalone: true,
  imports: [DecimalPipe, FormsModule, BadgeComponent, LoadingComponent, LocalTimePipe, PageHeaderComponent],
  styles: [`
    .src { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12.5px; }
    .chip-s { display: inline-flex; align-items: center; gap: 5px; padding: 3px 9px; border-radius: 999px; font-size: 11.5px; font-weight: 600; background: #f2f4f7; color: #475467; }
    .chip-s.on { background: #ecfdf3; color: #067647; } .chip-s.off { background: #fef3f2; color: #b42318; } .chip-s.warn { background: #fffaeb; color: #b54708; }
    .chip-s i { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
    .spark { display: block; }
    .bar-cell { display: flex; align-items: center; gap: 8px; min-width: 140px; }
    .bar-cell .track { flex: 1; height: 6px; border-radius: 3px; background: var(--line); overflow: hidden; }
    .bar-cell .fill { height: 100%; background: #0b6e79; } .bar-cell .fill.crit { background: #d92d20; }
    tr.zero td { color: var(--muted); }
    .sub-h { padding: 14px 16px 6px; font-size: 13px; font-weight: 700; }
  `],
  template: `
    <app-page-header kicker="Operations overview" title="Application Monitoring" subtitle="Technical telemetry: requests, latency, AI Foundry, email provider, custom events and workers">
      <select aria-label="Time window" style="width:auto" [(ngModel)]="minutes" (ngModelChange)="load()">
        @for (w of windows; track w.v) { <option [ngValue]="w.v">{{ w.label }}</option> }
      </select>
      <select aria-label="Module" style="width:auto" [(ngModel)]="module" (ngModelChange)="load()">
        @for (m of modules(); track m.v) { <option [value]="m.v">{{ m.label }}</option> }
      </select>
      <button type="button" class="btn" (click)="load()">Refresh</button>
      <!-- Shown only when the backend returns a real Application Insights deep link. -->
      @if (t()?.deep_link; as link) { <a class="btn pri" [href]="link" target="_blank" rel="noopener">Open Application Insights</a> }
    </app-page-header>

    @if (t(); as s) {
      <div class="src">
        <span class="muted">Source</span>
        <span class="chip-s" [class.on]="s.source === 'application_insights'" [class.warn]="s.source !== 'application_insights'"><i></i>{{ sourceLabel(s.source) }}</span>
        @if (s.telemetry.exporting !== null) { <span class="chip-s" [class.on]="s.telemetry.exporting" [class.off]="!s.telemetry.exporting"><i></i>Export to App Insights {{ s.telemetry.exporting ? 'on' : 'off' }}</span> }
        @if (s.telemetry.read_access !== null) { <span class="chip-s" [class.on]="s.telemetry.read_access" [class.off]="!s.telemetry.read_access"><i></i>Azure read access {{ s.telemetry.read_access ? 'configured' : 'not configured' }}</span> }
        <span class="muted">· last {{ windowLabel(s.minutes) }} · {{ moduleLabel(s.module) }}@if (s.generated_at) { · generated {{ s.generated_at | localTime:'time' }} }</span>
      </div>
      @if (s.note) { <div class="note" role="status">{{ s.note }}</div> }
      @else if (s.source === 'local_buffer') { <div class="note" role="status">Showing this API process's local buffer: numbers cover this process only and reset when it restarts.</div> }

      <div class="grid kpis">
        <div class="card kpi"><div class="lbl">Requests</div><div class="value">{{ s.requests.total | number }}</div><div class="muted">{{ s.requests.failed | number }} failed</div></div>
        <div class="card kpi"><div class="lbl">Failure rate</div><div class="value" [class.tone-crit]="s.requests.failure_pct >= 5" [class.tone-warn]="s.requests.failure_pct > 0 && s.requests.failure_pct < 5">{{ s.requests.total ? (s.requests.failure_pct | number:'1.1-1') + '%' : '—' }}</div><div class="muted">of API requests</div></div>
        <div class="card kpi"><div class="lbl">Latency P95</div><div class="value">{{ ms(s.requests.p95_ms) }}</div><div class="muted">avg {{ ms(s.requests.avg_ms) }}@if (s.requests.p99_ms != null) { · P99 {{ ms(s.requests.p99_ms) }} }</div></div>
        <div class="card kpi"><div class="lbl">AI Foundry</div>
          <div class="value" [class.tone-crit]="s.foundry.failed > 0">{{ s.foundry.calls ? (s.foundry.failure_pct | number:'1.0-1') + '%' : '—' }}</div>
          <div class="muted">failed · {{ s.foundry.failed | number }} of {{ s.foundry.calls | number }} calls · avg {{ ms(s.foundry.avg_ms) }}</div></div>
        <div class="card kpi"><div class="lbl">Email provider</div><div class="value" [class.tone-crit]="s.email_provider.failed > 0">{{ s.email_provider.failed | number }}</div><div class="muted">failures of {{ s.email_provider.calls | number }} sends</div></div>
        @if (s.worker_backlog !== null) {
          <div class="card kpi"><div class="lbl">Worker backlog</div><div class="value" [class.tone-warn]="s.worker_backlog > 0">{{ s.worker_backlog | number }}</div><div class="muted">jobs waiting (latest)</div></div>
        }
      </div>

      <div class="grid two">
        <div class="card flush"><div class="card-head"><h2>Custom events</h2><span class="muted small">counts &amp; trend · {{ s.events.length }} in catalog</span></div><div class="table-wrap"><table>
          <thead><tr><th>Event</th><th>Module</th><th>Count</th><th>Trend</th></tr></thead>
          <tbody>@for (e of s.events; track e.name) {
            <tr [class.zero]="!e.total">
              <td class="mono small" [class.tone-crit]="e.failure && e.total > 0">{{ e.name }}</td>
              <td>@if (e.module) { <app-badge [value]="e.module" /> } @else { <span class="muted small">Platform</span> }</td>
              <td [class.tone-crit]="e.failure && e.total > 0"><b>{{ e.total | number }}</b></td>
              <td>@if (e.points.length > 1) {
                  <svg class="spark" width="140" height="28" viewBox="0 0 140 28" role="img" [attr.aria-label]="e.name + ' trend'"><title>{{ trendTitle(e.points) }}</title><path [attr.d]="spark(e.points)" fill="none" [attr.stroke]="e.failure ? '#d92d20' : '#0b6e79'" stroke-width="2" stroke-linejoin="round"/></svg>
                } @else if (e.points.length === 1) { <span class="muted small" [title]="trendTitle(e.points)">single {{ bucketMinutes() }} bucket</span> }
                @else { <span class="muted small">—</span> }</td>
            </tr>
          } @empty { <tr><td colspan="4" class="muted">No custom events in this window</td></tr> }</tbody>
        </table></div></div>

        <div class="card flush"><div class="card-head"><h2>Processing time</h2><span class="muted small">per operation</span></div><div class="table-wrap"><table>
          <thead><tr><th>Operation</th><th>Count</th><th>Avg</th><th>P95</th></tr></thead>
          <tbody>@for (p of s.processing; track p.key) {
            <tr [class.zero]="!p.count"><td><b>{{ p.label }}</b></td><td>{{ p.count | number }}</td><td class="nowrap">{{ ms(p.avg_ms) }}</td><td class="nowrap">{{ ms(p.p95_ms) }}</td></tr>
          } @empty { <tr><td colspan="4" class="muted">No processing statistics</td></tr> }</tbody>
        </table></div></div>
      </div>

      <div class="grid two">
        <div class="card flush"><div class="card-head"><h2>Slow or failed dependencies</h2><span class="muted small">PostgreSQL · AI Foundry · email provider · HTTP</span></div><div class="table-wrap"><table>
          <thead><tr><th>Dependency</th><th>Type</th><th>Calls</th><th>Failed</th><th>Failure %</th><th>Avg</th><th>P95</th></tr></thead>
          <tbody>@for (d of s.dependencies; track $index) {
            <tr><td class="nowrap"><b>{{ d.name }}</b></td><td class="small muted">{{ d.type || '—' }}</td><td>{{ d.calls | number }}</td><td [class.tone-crit]="d.failed > 0">{{ d.failed | number }}</td>
              <td><div class="bar-cell"><div class="track"><div class="fill crit" [style.width.%]="min(d.failure_pct, 100)"></div></div><span class="small">{{ d.failure_pct | number:'1.0-1' }}%</span></div></td>
              <td class="nowrap">{{ ms(d.avg_ms) }}</td><td class="nowrap">{{ ms(d.p95_ms) }}</td></tr>
          } @empty { <tr><td colspan="7" class="muted">No slow or failed dependencies in this window</td></tr> }</tbody>
        </table></div></div>

        <div class="card flush"><div class="card-head"><h2>Errors</h2></div><div class="table-wrap">
          <div class="sub-h">Exception categories</div>
          <table><thead><tr><th>Category</th><th>Count</th></tr></thead>
          <tbody>@for (e of s.exceptions; track $index) {
            <tr><td class="mono small">{{ e.category }}</td><td><div class="bar-cell"><div class="track"><div class="fill crit" [style.width.%]="share(e.count, maxExc())"></div></div><span class="small">{{ e.count | number }}</span></div></td></tr>
          } @empty { <tr><td colspan="2" class="muted">No exceptions in this window</td></tr> }</tbody></table>
          <div class="sub-h">Failed requests</div>
          <table><thead><tr><th>Request</th><th>Result</th><th>Count</th></tr></thead>
          <tbody>@for (f of s.failed_requests; track $index) {
            <tr><td class="mono small">{{ f.name }}</td><td>{{ f.result_code || '—' }}</td><td>{{ f.count | number }}</td></tr>
          } @empty { <tr><td colspan="3" class="muted">No failed requests listed</td></tr> }</tbody></table>
        </div></div>
      </div>

    } @else if (error()) {
      <div class="alert-box error" role="alert">Telemetry unavailable: {{ error() }}</div>
    } @else { <app-loading /> }`,
})
export class AppMonitoringComponent {
  private monitoring = inject(MonitoringApi);
  private role = inject(AuthService).role();
  readonly windows = [{ v: 15, label: 'Last 15 min' }, { v: 60, label: 'Last 1 hour' }, { v: 360, label: 'Last 6 hours' }, { v: 1440, label: 'Last 24 hours' }];
  /** Module filter limited to what the role can see (the API is module-scoped). */
  modules = computed(() => {
    const r = this.role;
    const all = [{ v: 'ALL', label: 'All modules' }, { v: 'INTERFACE', label: 'Interface' }, { v: 'PRIOR_AUTH', label: 'Prior Auth' }];
    return r === 'ADMIN' ? all : all.filter(m => m.v !== 'ALL' && !!r && MODULE_ROLES[m.v as 'INTERFACE' | 'PRIOR_AUTH'].includes(r));
  });
  minutes = 60;
  module = this.modules()[0]?.v ?? 'ALL';

  t = signal<MonitoringSummary | null>(null);
  error = signal('');
  maxExc = computed(() => Math.max(1, ...(this.t()?.exceptions ?? []).map(e => e.count)));
  /** Trend bucket size, from the first two buckets of any series (the API uses 5-minute buckets). */
  bucketMinutes = computed(() => {
    const pts = this.t()?.events.find(e => e.points.length > 1)?.points;
    const m = pts ? Math.round((new Date(pts[1].at).getTime() - new Date(pts[0].at).getTime()) / 60000) : 5;
    return `${m > 0 ? m : 5}-min`;
  });

  constructor() { this.load(); }

  load() {
    this.t.set(null); this.error.set('');
    this.monitoring.summary(this.minutes, this.module).subscribe({
      next: data => this.t.set(data),
      error: e => this.error.set(e?.status === 403 ? 'your role cannot view this module' : (e?.error?.detail ?? e?.message ?? 'request failed')),
    });
  }

  ms(v: number | null) {
    if (v == null) return '—';
    if (v >= 1000) return `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)} s`;
    return v < 10 && v % 1 ? `${v.toFixed(1)} ms` : `${Math.round(v)} ms`;
  }
  min(a: number, b: number) { return Math.min(a, b); }
  share(v: number, max: number) { return Math.round((v * 100) / max); }
  sourceLabel(s: string) { return s === 'application_insights' ? 'Application Insights' : s === 'local_buffer' ? 'Local buffer' : s; }
  moduleLabel(m: string) { return m === 'INTERFACE' ? 'Interface' : m === 'PRIOR_AUTH' ? 'Prior Auth' : 'All modules'; }
  windowLabel(m: number) { return m >= 60 && m % 60 === 0 ? `${m / 60} h` : `${m} min`; }
  trendTitle(points: { at: string; count: number }[]) {
    return points.map(p => `${new Date(p.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}: ${p.count}`).join('\n');
  }
  /** Sparkline path for a trend series (oldest → newest). */
  spark(points: { count: number }[]) {
    const max = Math.max(1, ...points.map(p => p.count)); const step = 140 / Math.max(1, points.length - 1);
    return points.map((p, i) => `${i ? 'L' : 'M'}${(i * step).toFixed(1)} ${(26 - (p.count / max) * 24).toFixed(1)}`).join(' ');
  }
}
