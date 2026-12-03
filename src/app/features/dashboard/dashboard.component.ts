import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { forkJoin, of, catchError, Observable } from 'rxjs';
import { AlertsApi, AuditApi, DashboardApi, InterfaceApi, PaApi } from '../../core/api/api.services';
import { AuthService } from '../../core/auth/auth.service';
import { MODULE_ROLES } from '../../core/rbac/rbac';
import { Alert, AuditLog, InterfaceDef, Page, PaRequest, PaStatus, ReviewReadiness } from '../../core/models';
import { BadgeComponent, LoadingComponent, LocalTimePipe, PageHeaderComponent, UserNamePipe } from '../../shared/components/ui';

const iso = (d: Date) => d.toISOString();
const localDate = (offset = 0) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - offset); return d; };
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const empty = <T>(): Page<T> => ({ items: [], total: 0, limit: 0, offset: 0 });
const safe = <T>(o: Observable<T>, fallback: T) => o.pipe(catchError(() => of(fallback)));

interface Kpi { label: string; today: string; yesterday: string; sub: string; tone?: string; link: string; }
interface Data {
  todayAlerts: Alert[]; yesterdayAlerts: Alert[]; critical: Alert[]; atRisk: Page<PaRequest>; breached: Page<PaRequest>;
  interfaces: InterfaceDef[]; pa: Page<PaRequest>; resendToday: Page<AuditLog>; resendYesterday: Page<AuditLog>; recent: Page<AuditLog>;
  summary: unknown;
}

/**
 * Dashboard: today vs yesterday built from the list endpoints (alerts by date range, PA by sla_state, interfaces,
 * audit), plus whatever numeric totals GET /dashboard/summary?days=7 returns.
 */
@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [RouterLink, BadgeComponent, LoadingComponent, LocalTimePipe, PageHeaderComponent, UserNamePipe],
  template: `
    <app-page-header kicker="Operations overview" title="Dashboard" [subtitle]="'Today (' + today + ') compared with yesterday (' + yesterday + ')'">
      <button type="button" class="btn" (click)="load(true)">Refresh</button>
    </app-page-header>

    @if (d(); as d) {
      <div class="grid kpis">
        @for (k of kpis(); track k.label) {
          <a class="card kpi" [routerLink]="k.link" style="color:inherit;text-decoration:none">
            <div class="lbl">{{ k.label }}</div>
            <div class="row gap-8" style="align-items:baseline"><span class="value" [class]="'value ' + (k.tone ?? '')">{{ k.today }}</span><span class="muted">today</span></div>
            <div class="muted sub" [title]="k.sub">{{ k.sub }}</div>
            <div class="cmp">Yesterday: <b>{{ k.yesterday }}</b></div>
          </a>
        }
      </div>

      @if (canIf) {
      <div class="card">
        <div class="card-head"><h2>Interface health</h2><a routerLink="/interfaces/overview">Open module</a></div>
        <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:0 24px">
          @for (i of d.interfaces; track i.id) {
            <div class="row between gap-10" style="padding:9px 0;border-bottom:1px solid var(--line-soft)">
              <div><div class="mono" style="font-weight:500">{{ i.code }}</div><div class="muted small">{{ i.protocol }} · {{ i.name }}</div></div>
              <app-badge [value]="i.health" />
            </div>
          } @empty { <p class="muted">No interfaces returned by the API.</p> }
        </div>
      </div>
      }

      <div class="grid three">
        @if (canPa) {
        <div class="card">
          <div class="card-head"><h2>PA pipeline by status</h2><a routerLink="/pa/queue">Work queue</a></div>
          <div class="stack gap-10">
            @for (p of pipeline(); track p.status) {
              <div class="bar"><span>{{ p.status }}</span><div class="track"><div class="fill" [style.width.%]="p.pct"></div></div><b style="text-align:right">{{ p.count }}</b></div>
            }
          </div>
          <div class="row wrap gap-6 mt-16">@for (r of readiness(); track r.key) { <app-badge [value]="r.key" [label]="r.count + ' ' + r.key" /> }</div>
        </div>
        }

        <div class="card">
          <h2>Email delivery · today vs yesterday</h2>
          <table>
            <thead><tr><th>Status</th><th style="text-align:right">Today</th><th style="text-align:right">Yesterday</th></tr></thead>
            <tbody>
              @for (r of emailRows(); track r.key) {
                <tr><td><app-badge [value]="r.key" /></td><td style="text-align:right;font-weight:700">{{ r.today }}</td><td style="text-align:right">{{ r.yesterday }}</td></tr>
              }
            </tbody>
          </table>
          <p class="muted small">Latest email status of alerts created on each day; manual resends from the audit log.</p>
        </div>

        <div class="card">
          <div class="card-head"><h2>Recent activity</h2><a routerLink="/audit">Audit history</a></div>
          @for (a of d.recent.items; track a.id) {
            <div style="display:grid;grid-template-columns:48px minmax(0,1fr);gap:10px;padding:8px 0;border-bottom:1px solid var(--line-soft);font-size:13px">
              <span class="muted">{{ a.created_at | localTime:'time' }}</span>
              <div><span class="mono">{{ a.actor_id | userName: a.actor : 'system' }}</span><div class="muted">{{ a.action }} · {{ a.alert_id || a.entity_id }}</div></div>
            </div>
          } @empty { <p class="muted">No audit entries yet.</p> }
        </div>
      </div>

      @if (summaryStats().length) {
        <div class="card">
          <div class="card-head"><h2>Server summary · last 7 days</h2><span class="muted small">GET /dashboard/summary?days=7</span></div>
          <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px">
            @for (s of summaryStats(); track s.key) {
              <div class="tile" style="background:var(--bg);border-radius:10px;padding:12px"><div class="lbl">{{ s.key }}</div><div style="font-size:22px;font-weight:700">{{ s.value }}</div></div>
            }
          </div>
        </div>
      }
    } @else { <app-loading /> }`,
})
export class DashboardComponent {
  private alerts = inject(AlertsApi);
  private pa = inject(PaApi);
  private ifs = inject(InterfaceApi);
  private audit = inject(AuditApi);
  private dash = inject(DashboardApi);
  readonly today = ymd(localDate(0));
  readonly yesterday = ymd(localDate(1));
  d = signal<Data | null>(null);
  /** Module access for the signed-in role: the API returns 403 for a module the role can't see, so those calls are skipped. */
  private role = inject(AuthService).role();
  readonly canPa = !!this.role && MODULE_ROLES.PRIOR_AUTH.includes(this.role);
  readonly canIf = !!this.role && MODULE_ROLES.INTERFACE.includes(this.role);

  constructor() { this.load(); }

  /** `fresh` bypasses the local cache (Refresh button); otherwise cached responses are reused. */
  load(fresh = false) {
    const t0 = iso(localDate(0)), y0 = iso(localDate(1));
    forkJoin({
      todayAlerts: safe(this.alerts.list({ date_from: t0, limit: 200 }, fresh), empty<Alert>()),
      yesterdayAlerts: safe(this.alerts.list({ date_from: y0, date_to: t0, limit: 200 }, fresh), empty<Alert>()),
      critical: safe(this.alerts.list({ severity: 'CRITICAL', limit: 200 }, fresh), empty<Alert>()),
      atRisk: !this.canPa ? of(empty<PaRequest>()) : safe(this.pa.list({ sla_state: 'AT_RISK', limit: 200 }, fresh), empty<PaRequest>()),
      breached: !this.canPa ? of(empty<PaRequest>()) : safe(this.pa.list({ sla_state: 'BREACHED', limit: 200 }, fresh), empty<PaRequest>()),
      interfaces: !this.canIf ? of([] as InterfaceDef[]) : safe(this.ifs.list({}, fresh), [] as InterfaceDef[]),
      pa: !this.canPa ? of(empty<PaRequest>()) : safe(this.pa.list({ limit: 200 }, fresh), empty<PaRequest>()),
      resendToday: safe(this.audit.search({ action: 'ALERT_EMAIL_RESEND_REQUESTED', from: this.today, to: this.today, limit: 200 }, fresh), empty<AuditLog>()),
      resendYesterday: safe(this.audit.search({ action: 'ALERT_EMAIL_RESEND_REQUESTED', from: this.yesterday, to: this.yesterday, limit: 200 }, fresh), empty<AuditLog>()),
      recent: safe(this.audit.search({ limit: 6 }, fresh), empty<AuditLog>()),
      summary: safe(this.dash.summary(7, undefined, fresh), null as unknown),
    }).subscribe(r => this.d.set({
      ...r, todayAlerts: r.todayAlerts.items, yesterdayAlerts: r.yesterdayAlerts.items,
      critical: r.critical.items.filter(a => a.status !== 'RESOLVED' && a.status !== 'CLOSED'),
    }));
  }

  kpis = computed<Kpi[]>(() => {
    const d = this.d();
    if (!d) return [];
    const n = (p: Page<unknown>) => p.total ?? p.items.length;
    const fails = (a: Alert[]) => a.filter(x => ['FAILED', 'BOUNCED', 'DROPPED'].includes(x.email?.status ?? '')).length;
    const healthy = d.interfaces.filter(i => i.health === 'HEALTHY').length;
    const crit = (a: Alert[]) => a.filter(x => x.severity === 'CRITICAL').length;
    const all: (Kpi | false)[] = [
      { label: 'New alerts', today: `${d.todayAlerts.length}`, yesterday: `${d.yesterdayAlerts.length}`, link: '/alerts',
        sub: `${d.todayAlerts.filter(a => a.module_code === 'INTERFACE').length} Interface · ${d.todayAlerts.filter(a => a.module_code === 'PRIOR_AUTH').length} Prior Auth` },
      { label: 'Critical incidents', today: `${d.critical.length}`, yesterday: `${crit(d.yesterdayAlerts)} raised`, tone: 'tone-crit', link: '/alerts',
        sub: d.critical.slice(0, 3).map(a => a.code).join(' · ') || 'None open' },
      this.canPa && { label: 'PA SLA at risk / breached', today: `${n(d.atRisk)} / ${n(d.breached)}`, yesterday: '—', sub: 'Prior Authorization (current)', tone: 'tone-warn', link: '/pa/queue' },
      this.canIf && { label: 'Interfaces healthy', today: `${healthy} / ${d.interfaces.length}`, yesterday: '—', tone: 'tone-ok', link: '/interfaces/overview',
        sub: `${d.interfaces.filter(i => i.health === 'DEGRADED').length} degraded · ${d.interfaces.filter(i => i.health === 'DOWN').length} down` },
      { label: 'Email failures', today: `${fails(d.todayAlerts)}`, yesterday: `${fails(d.yesterdayAlerts)}`, sub: 'failed, bounced or dropped', tone: 'tone-crit', link: '/notifications' },
    ];
    return all.filter((k): k is Kpi => !!k);
  });

  pipeline = computed(() => {
    const items = this.d()?.pa.items ?? [];
    const statuses: PaStatus[] = ['RECEIVED', 'IN_REVIEW', 'PENDING_DOCUMENTATION', 'SUBMITTED_EXTERNALLY', 'PENDING_PAYER'];
    const counts = statuses.map(s => ({ status: s, count: items.filter(p => p.status === s).length }));
    const max = Math.max(1, ...counts.map(c => c.count));
    return counts.map(c => ({ ...c, pct: Math.round((c.count * 100) / max) }));
  });

  readiness = computed(() => {
    const items = this.d()?.pa.items ?? [];
    return (['INSUFFICIENT_EVIDENCE', 'POLICY_UNKNOWN', 'REVIEW_REQUIRED', 'READY_FOR_STAFF_REVIEW'] as ReviewReadiness[])
      .map(k => ({ key: k, count: items.filter(p => p.readiness === k).length }));
  });

  emailRows = computed(() => {
    const d = this.d();
    if (!d) return [];
    const c = (a: Alert[], s: string[]) => a.filter(x => s.includes(x.email?.status ?? '')).length;
    const rows: [string, string[]][] = [['DELIVERED', ['DELIVERED', 'SENT']], ['ACCEPTED', ['ACCEPTED', 'PROCESSED', 'QUEUED', 'SENDING']], ['DEFERRED', ['DEFERRED']],
      ['RETRYING', ['RETRYING']], ['FAILED', ['FAILED', 'DROPPED']], ['BOUNCED', ['BOUNCED']]];
    return [
      ...rows.map(([key, s]) => ({ key, today: c(d.todayAlerts, s), yesterday: c(d.yesterdayAlerts, s) })),
      { key: 'MANUAL_RESEND', today: d.resendToday.items.filter(a => a.outcome === 'SUCCESS').length, yesterday: d.resendYesterday.items.filter(a => a.outcome === 'SUCCESS').length },
      { key: 'BLOCKED', today: d.resendToday.items.filter(a => a.outcome !== 'SUCCESS').length, yesterday: d.resendYesterday.items.filter(a => a.outcome !== 'SUCCESS').length },
    ];
  });

  /** Flattens numeric fields of /dashboard/summary (shape not published) into labelled tiles. */
  summaryStats = computed(() => {
    const out: { key: string; value: number }[] = [];
    const walk = (o: unknown, prefix: string) => {
      if (!o || typeof o !== 'object' || out.length >= 16) return;
      for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
        const key = (prefix ? `${prefix} · ` : '') + k.replace(/_/g, ' ');
        if (typeof v === 'number') out.push({ key, value: v });
        else if (v && typeof v === 'object' && !Array.isArray(v) && prefix.split('·').length < 2) walk(v, key);
      }
    };
    walk(this.d()?.summary, '');
    return out;
  });
}
