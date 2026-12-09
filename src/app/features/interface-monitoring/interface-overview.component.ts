import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { DecimalPipe } from '@angular/common';
import { forkJoin } from 'rxjs';
import { AlertsApi, InterfaceApi } from '../../core/api/api.services';
import { Alert, InterfaceDef, InterfaceOverview, MetricPoint, Protocol } from '../../core/models';
import { BadgeComponent, InfoTipComponent, LoadingComponent, LocalTimePipe, PageHeaderComponent } from '../../shared/components/ui';

const LABEL: Record<Protocol, string> = { HL7_V2: 'HL7 v2', FHIR_R4: 'FHIR R4', REST: 'REST APIs' };

/**
 * Interface Overview: GET /interfaces/overview?hours=, GET /interfaces, GET /interfaces/{id}/metrics?hours=,
 * GET /alerts?module=INTERFACE.
 */
@Component({
  selector: 'app-interface-overview',
  standalone: true,
  imports: [FormsModule, RouterLink, DecimalPipe, InfoTipComponent, BadgeComponent, LoadingComponent, LocalTimePipe, PageHeaderComponent],
  template: `
    <app-page-header kicker="Interface Monitoring" title="Interface Overview" subtitle="HL7 v2, FHIR R4 and REST interface traffic">
      <select aria-label="Window" style="width:auto" [(ngModel)]="hours" (ngModelChange)="load()"><option [ngValue]="1">Last 1 h</option><option [ngValue]="6">Last 6 h</option><option [ngValue]="24">Last 24 h</option><option [ngValue]="168">Last 7 days</option></select>
      <a class="btn" routerLink="/interfaces/registry">Registry</a>
    </app-page-header>
    @if (ov(); as o) {
      <div class="grid kpis">
        <div class="card kpi clickable-card" role="link" tabindex="0" (click)="go('/interfaces/registry')" (keydown.enter)="go('/interfaces/registry')">
          <div class="lbl">Interfaces<app-info text="All monitored interfaces and their current health.\nHealthy: messages flowing within limits.\nDegraded: errors or slow responses above the warning limit.\nDown: failing beyond the critical limit.\nNo traffic: no messages received recently, so health can't be judged yet." /></div>
          <div class="value">{{ o.totals.interfaces || interfaces().length }}</div>
          <div class="muted sub">{{ o.totals.healthy }} healthy · {{ o.totals.degraded }} degraded · {{ o.totals.down }} down@if (o.totals.unknown) { · {{ o.totals.unknown }} no traffic }</div>
        </div>
        <div class="card kpi">
          <div class="lbl">Failure rate<app-info text="Share of messages in the selected window that failed (errors, rejections, NACKs or timeouts)." /></div>
          @if (o.totals.events) { <div class="value" [class.tone-crit]="o.totals.failed > 0">{{ (o.totals.failed * 100) / o.totals.events | number:'1.1-1' }}%</div><div class="muted sub">across all protocols</div> }
          @else { <div class="value muted">—</div><div class="muted sub">no messages in this window</div> }
        </div>
        <div class="card kpi clickable-card" role="link" tabindex="0" (click)="go('/alerts', { module: 'INTERFACE' })" (keydown.enter)="go('/alerts', { module: 'INTERFACE' })">
          <div class="lbl">Open interface alerts<app-info align="left" text="Interface alerts not yet resolved or closed. Click the card to open them in Alerts & Incidents." /></div>
          <div class="value">{{ openAlerts().length }}</div><div class="muted sub">{{ critical() }} critical</div>
        </div>
      </div>

      <div class="grid three">
        @for (p of protocols(); track p.protocol) {
          <div class="card clickable-card" role="link" tabindex="0" (click)="openProtocol(p.protocol, o.hours)" (keydown.enter)="openProtocol(p.protocol, o.hours)">
            <div class="card-head"><h2>{{ p.label }}<app-info [text]="'All ' + p.label + ' interfaces together, for the selected window. Status is the worst status among them.\nFailure: share of messages that failed.\nP95 response: 95% of messages were answered faster than this; — means the messages carried no response time.\nClick the card to see these messages.'" /></h2>@if (p.health !== 'UNKNOWN') { <app-badge [value]="p.health" /> } @else if (!p.events) { <app-badge value="UNKNOWN" label="NO TRAFFIC" /> }</div>
            <div class="grid" style="grid-template-columns:repeat(3,minmax(0,1fr))">
              <div><div class="lbl">Messages</div><b style="font-size:18px">{{ p.events | number }}</b></div>
              <div><div class="lbl">Failure</div><b style="font-size:18px">@if (p.events) { {{ p.failure_pct | number:'1.1-1' }}% } @else { — }</b></div>
              <div><div class="lbl">P95 response</div><b style="font-size:18px">@if (p.events && p.p95_ms) { {{ p.p95_ms | number }} ms } @else { — }</b></div>
            </div>
          </div>
        }
      </div>

      @if (o.totals.events) {
      <div class="grid two">
        <div class="card">
          <div class="card-head"><h2>Volume vs failures<app-info text="Messages processed (green) and failed (red) over time for the interface you pick." /></h2>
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
          <div class="card-head"><h2>Top failing interfaces<app-info align="left" text="Interfaces with the highest failure share in the selected window.\nP95 response: 95% of messages were answered faster than this." /></h2></div>
          <div class="table-wrap"><table>
            <thead><tr><th>Interface</th><th>Failures</th><th>Failure %</th><th>P95 response</th></tr></thead>
            <tbody>
              @for (t of topFailing(); track t.interface_id) { <tr><td class="mono">{{ t.interface_code }}</td><td><b>{{ t.failures | number }}</b></td><td>{{ t.failure_pct | number:'1.1-1' }}%</td><td>{{ t.p95_ms | number }} ms</td></tr> }
              @empty { <tr><td colspan="4" class="muted">No failures in this window</td></tr> }
            </tbody>
          </table></div>
        </div>
      </div>
      }

      <div class="card flush">
        <div class="card-head"><h2>Active interface alerts<app-info text="Interface alerts that are still open, newest activity last seen. Click an alert ID for its details and AI analysis." /></h2><a routerLink="/alerts" [queryParams]="{ module: 'INTERFACE' }">All interface alerts</a></div>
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
  protocols = computed(() => {
    const rank: Record<string, number> = { DOWN: 3, DEGRADED: 2, HEALTHY: 1, UNKNOWN: 0 };
    return (this.ov()?.by_protocol ?? []).map(p => {
      // The overview rows may carry no health: use the worst current health of that protocol's interfaces.
      const worst = this.interfaces().filter(i => i.protocol === p.protocol).reduce((w, i) => (rank[i.health] ?? 0) > (rank[w] ?? 0) ? i.health : w, 'UNKNOWN' as string);
      return { ...p, health: p.health !== 'UNKNOWN' ? p.health : worst, label: LABEL[p.protocol] ?? p.protocol };
    });
  });
  topFailing = computed(() => {
    const o = this.ov();
    if (o?.top_failing.length) return o.top_failing;
    return [...this.interfaces()].filter(i => i.stats.failure_pct > 0).sort((a, b) => b.stats.failure_pct - a.stats.failure_pct).slice(0, 5)
      .map(i => ({ interface_id: i.id, interface_code: i.code, failures: 0, failure_pct: i.stats.failure_pct, p95_ms: i.stats.p95_ms }));
  });

  private router = inject(Router);
  constructor() { this.load(); }
  go(path: string, queryParams?: Record<string, string>) { this.router.navigate([path], { queryParams }); }
  /** Opens the message monitor for this protocol with the same rolling window (hours), so the rows match the card. */
  openProtocol(protocol: string, hours: number) {
    if (protocol === 'HL7_V2') this.go('/interfaces/hl7', { hours: String(hours) });
    else this.go('/interfaces/fhir-api', { hours: String(hours), protocol });
  }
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
