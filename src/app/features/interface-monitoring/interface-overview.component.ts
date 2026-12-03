import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { DecimalPipe } from '@angular/common';
import { forkJoin } from 'rxjs';
import { AlertsApi, InterfaceApi } from '../../core/api/api.services';
import { Alert, InterfaceDef, InterfaceOverview, MetricPoint, Protocol } from '../../core/models';
import { BadgeComponent, LoadingComponent, LocalTimePipe, PageHeaderComponent } from '../../shared/components/ui';

const LABEL: Record<Protocol, string> = { HL7_V2: 'HL7 v2', FHIR_R4: 'FHIR R4', REST: 'REST APIs' };

/**
 * Interface Overview: GET /interfaces/overview?hours=, GET /interfaces, GET /interfaces/{id}/metrics?hours=,
 * GET /alerts?module=INTERFACE.
 */
@Component({
  selector: 'app-interface-overview',
  standalone: true,
  imports: [FormsModule, RouterLink, DecimalPipe, BadgeComponent, LoadingComponent, LocalTimePipe, PageHeaderComponent],
  template: `
    <app-page-header kicker="Interface Monitoring" title="Interface Overview" subtitle="Simulated HL7 v2, FHIR R4 and REST traffic">
      <select aria-label="Window" style="width:auto" [(ngModel)]="hours" (ngModelChange)="load()"><option [ngValue]="1">Last 1 h</option><option [ngValue]="6">Last 6 h</option><option [ngValue]="24">Last 24 h</option><option [ngValue]="168">Last 7 days</option></select>
      <a class="btn" routerLink="/interfaces/registry">Registry</a>
    </app-page-header>
    @if (ov(); as o) {
      <div class="grid kpis">
        <div class="card kpi"><div class="lbl">Interfaces</div><div class="value">{{ o.totals.interfaces || interfaces().length }}</div><div class="muted">{{ o.totals.healthy }} healthy · {{ o.totals.degraded }} degraded · {{ o.totals.down }} down@if (o.totals.unknown) { · {{ o.totals.unknown }} unknown }</div></div>
        <div class="card kpi"><div class="lbl">Events · {{ windowLabel(o.hours) }}</div><div class="value">{{ o.totals.events | number }}</div><div class="muted">{{ o.totals.failed | number }} failed</div></div>
        <div class="card kpi"><div class="lbl">Failure rate</div>@if (o.totals.events) { <div class="value" [class.tone-crit]="o.totals.failed > 0">{{ (o.totals.failed * 100) / o.totals.events | number:'1.1-1' }}%</div><div class="muted">across all protocols</div> }
          @else { <div class="value muted">—</div><div class="muted">no events in this window</div> }</div>
        <div class="card kpi"><div class="lbl">Open interface alerts</div><div class="value">{{ openAlerts().length }}</div><div class="muted">{{ critical() }} critical</div></div>
      </div>

      @if (!o.totals.events) {
        <div class="note" role="status">
          <b>No interface traffic in the {{ windowLabel(o.hours) }} window.</b> The API returned 0 events{{ o.totals.unknown ? ' and ' + o.totals.unknown + ' interfaces with UNKNOWN health' : '' }}.
          Health, failure rates, trends and alerts appear once events are ingested.
          Try a longer window.
        </div>
      }
      <div class="grid three">
        @for (p of protocols(); track p.protocol) {
          <div class="card">
            <div class="card-head"><h2>{{ p.label }}</h2><app-badge [value]="p.health" /></div>
            <div class="grid" style="grid-template-columns:repeat(3,minmax(0,1fr))">
              <div><div class="lbl">Events</div><b style="font-size:18px">{{ p.events | number }}</b></div>
              <div><div class="lbl">Failure</div><b style="font-size:18px">{{ p.failure_pct | number:'1.1-1' }}%</b></div>
              <div><div class="lbl">p95</div><b style="font-size:18px">{{ p.p95_ms | number }} ms</b></div>
            </div>
          </div>
        }
      </div>

      <div class="grid two">
        <div class="card">
          <div class="card-head"><h2>Volume vs failures</h2>
            <select aria-label="Interface for trend" style="width:auto" [(ngModel)]="trendFor" (ngModelChange)="loadTrend()">
              @for (i of interfaces(); track i.id) { <option [value]="i.id">{{ i.code }}</option> }
            </select>
          </div>
          @if (metrics().length) {
            <svg role="img" aria-label="Processed and failed per bucket" viewBox="0 0 700 160" style="width:100%;height:180px">
              <line x1="0" y1="150" x2="700" y2="150" stroke="#e3e8ef" />
              <polyline fill="none" stroke="#0b6e79" stroke-width="2.5" [attr.points]="line('processed')" />
              <polyline fill="none" stroke="#d92d20" stroke-width="2.5" [attr.points]="line('failed')" />
            </svg>
            <div class="row between small muted"><span>{{ metrics()[0].bucket_start | localTime }}</span><span>{{ metrics()[metrics().length - 1].bucket_start | localTime }}</span></div>
            <div class="row gap-16 small"><span style="color:#0b6e79">━ processed</span><span style="color:#d92d20">━ failed</span></div>
          } @else { <p class="muted">No metrics for this interface in the last {{ hours }} h.</p> }
        </div>
        <div class="card flush">
          <div class="card-head"><h2>Top failing interfaces</h2></div>
          <div class="table-wrap"><table>
            <thead><tr><th>Interface</th><th>Failures</th><th>Failure %</th><th>p95</th></tr></thead>
            <tbody>
              @for (t of topFailing(); track t.interface_id) { <tr><td class="mono">{{ t.interface_code }}</td><td><b>{{ t.failures | number }}</b></td><td>{{ t.failure_pct | number:'1.1-1' }}%</td><td>{{ t.p95_ms | number }} ms</td></tr> }
              @empty { <tr><td colspan="4" class="muted">No failures in this window</td></tr> }
            </tbody>
          </table></div>
        </div>
      </div>

      <div class="card flush">
        <div class="card-head"><h2>Active interface alerts</h2><a routerLink="/alerts">All alerts</a></div>
        <div class="table-wrap"><table>
          <thead><tr><th>Alert</th><th>Interface</th><th>Severity</th><th>Title</th><th>Status</th><th>Email</th><th>Last seen</th></tr></thead>
          <tbody>
            @for (a of openAlerts(); track a.id) {
              <tr><td><a class="mono" [routerLink]="['/interfaces/incidents', a.id]">{{ a.code }}</a></td><td class="mono">{{ a.source_entity_id }}</td>
                <td><app-badge [value]="a.severity" /></td><td>{{ a.title }}</td><td><app-badge [value]="a.status" /></td>
                <td>@if (a.email) { <app-badge [value]="a.email.status" /> }</td><td>{{ a.last_seen_at | localTime }}</td></tr>
            } @empty { <tr><td colspan="7" class="muted">No open interface alerts</td></tr> }
          </tbody>
        </table></div>
      </div>
    } @else { <app-loading /> }`,
})
export class InterfaceOverviewComponent {
  private ifApi = inject(InterfaceApi);
  private alertsApi = inject(AlertsApi);
  hours = 24;
  trendFor = '';
  ov = signal<InterfaceOverview | null>(null);
  interfaces = signal<InterfaceDef[]>([]);
  alerts = signal<Alert[]>([]);
  metrics = signal<MetricPoint[]>([]);

  openAlerts = computed(() => this.alerts().filter(a => a.status !== 'CLOSED' && a.status !== 'RESOLVED'));
  critical = computed(() => this.openAlerts().filter(a => a.severity === 'CRITICAL').length);

  /** Uses by_protocol from the overview endpoint; falls back to aggregating the interface list. */
  protocols = computed(() => (this.ov()?.by_protocol ?? []).map(p => ({ ...p, label: LABEL[p.protocol] ?? p.protocol })));
  topFailing = computed(() => {
    const o = this.ov();
    if (o?.top_failing.length) return o.top_failing;
    return [...this.interfaces()].filter(i => i.stats.failure_pct > 0).sort((a, b) => b.stats.failure_pct - a.stats.failure_pct).slice(0, 5)
      .map(i => ({ interface_id: i.id, interface_code: i.code, failures: 0, failure_pct: i.stats.failure_pct, p95_ms: i.stats.p95_ms }));
  });

  constructor() { this.load(); }
  windowLabel(h: number) { return h >= 168 && h % 24 === 0 ? `last ${h / 24} days` : `last ${h} h`; }

  load() {
    forkJoin([this.ifApi.overview(this.hours), this.ifApi.list(), this.alertsApi.list({ module: 'INTERFACE', limit: 100 })]).subscribe(([o, i, a]) => {
      this.ov.set(withListFallback(o, i)); this.interfaces.set(i); this.alerts.set(a.items);
      if (!this.trendFor) this.trendFor = this.topFailing()[0]?.interface_id ?? i[0]?.id ?? '';
      this.loadTrend();
    });
  }
  loadTrend() { if (this.trendFor) this.ifApi.metrics(this.trendFor, Math.min(this.hours, 168)).subscribe(m => this.metrics.set(m)); }

  line(key: 'processed' | 'failed') {
    const pts = this.metrics();
    const max = Math.max(1, ...pts.map(p => Math.max(p.processed, p.failed)));
    return pts.map((p, i) => `${Math.round((i * 700) / Math.max(1, pts.length - 1))},${Math.round(150 - (p[key] * 140) / max)}`).join(' ');
  }
}

/**
 * The overview endpoint's response has no schema in the OpenAPI spec. Where it leaves health counts or the
 * per-protocol rows empty, fill them from GET /interfaces (each interface carries its own health and stats).
 * Event counts are never estimated: they only come from the overview response.
 */
function withListFallback(o: InterfaceOverview, list: InterfaceDef[]): InterfaceOverview {
  if (!list.length) return o;
  const t = { ...o.totals };
  if (!t.interfaces) t.interfaces = list.length;
  if (!t.healthy && !t.degraded && !t.down) {
    t.healthy = list.filter(i => i.health === 'HEALTHY').length;
    t.degraded = list.filter(i => i.health === 'DEGRADED').length;
    t.down = list.filter(i => i.health === 'DOWN').length;
    if (!t.unknown) t.unknown = list.filter(i => i.health === 'UNKNOWN').length;
  }
  const rank: Record<string, number> = { DOWN: 3, DEGRADED: 2, UNKNOWN: 1, HEALTHY: 0 };
  const protocolsMissing = !o.by_protocol.length || o.by_protocol.every(p => p.health === 'UNKNOWN' && !p.events);
  const by_protocol = !protocolsMissing ? o.by_protocol : [...new Set(list.map(i => i.protocol))].map(protocol => {
    const g = list.filter(i => i.protocol === protocol);
    const fromApi = o.by_protocol.find(p => p.protocol === protocol);
    return {
      protocol,
      health: g.reduce((w, i) => (rank[i.health] ?? 1) > (rank[w] ?? 1) ? i.health : w, 'HEALTHY' as InterfaceDef['health']),
      events: fromApi?.events ?? 0,
      failure_pct: fromApi?.failure_pct || Math.max(0, ...g.map(i => i.stats.failure_pct)),
      p95_ms: fromApi?.p95_ms || Math.max(0, ...g.map(i => i.stats.p95_ms)),
    };
  });
  return { ...o, totals: t, by_protocol };
}
