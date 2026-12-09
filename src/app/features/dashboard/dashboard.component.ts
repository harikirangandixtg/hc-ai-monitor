import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { forkJoin, of, catchError, Observable } from 'rxjs';
import { PAGE, allPages } from '../../core/utils/paging';
import { AlertsApi, AuditApi, InterfaceApi, PaApi } from '../../core/api/api.services';
import { AuthService } from '../../core/auth/auth.service';
import { MODULE_ROLES } from '../../core/rbac/rbac';
import { Alert, AuditLog, InterfaceDef, Page, PaRequest, PaStatus, ReviewReadiness } from '../../core/models';
import { InfoTipComponent, BadgeComponent, LoadingComponent, LocalTimePipe, PageHeaderComponent, UserNamePipe } from '../../shared/components/ui';

const iso = (d: Date) => d.toISOString();
const localDate = (offset = 0) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - offset); return d; };
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const empty = <T>(): Page<T> => ({ items: [], total: 0, limit: 0, offset: 0 });
const safe = <T>(o: Observable<T>, fallback: T) => o.pipe(catchError(() => of(fallback)));
const cap = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');
const PA_LABELS: Record<string, string> = { RECEIVED: 'Received', IN_REVIEW: 'In review', PENDING_DOCUMENTATION: 'Waiting for documents',
  SUBMITTED_EXTERNALLY: 'Submitted to payer', PENDING_PAYER: 'Waiting on payer' };
const READY_LABELS: Record<string, string> = { INSUFFICIENT_EVIDENCE: 'Missing evidence', POLICY_UNKNOWN: 'No matching policy',
  REVIEW_REQUIRED: 'Needs review', READY_FOR_STAFF_REVIEW: 'Ready for staff review' };   // the API's maximum page size
interface Kpi { label: string; today: string; yesterday: string; sub: string; tone?: string; link: string; query?: Record<string, string>; info: string;
  refs?: { id: string; code: string }[]; more?: number; }
interface Data {
  todayAlerts: Alert[]; yesterdayAlerts: Alert[]; critical: Alert[];
  interfaces: InterfaceDef[]; pa: Page<PaRequest>; resendToday: Page<AuditLog>; resendYesterday: Page<AuditLog>; recent: Page<AuditLog>;
}

/**
 * Dashboard: today vs yesterday built from the list endpoints (alerts by date range, PA by sla_state, interfaces,
 * audit).
 */
@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [RouterLink, InfoTipComponent, BadgeComponent, LoadingComponent, LocalTimePipe, PageHeaderComponent, UserNamePipe],
  template: `
    <app-page-header kicker="Operations overview" title="Dashboard" [subtitle]="'Today (' + today + ') compared with yesterday (' + yesterday + ')'">
      <button type="button" class="btn" (click)="load(true)">Refresh</button>
    </app-page-header>

    @if (d(); as d) {
      <div class="grid kpis">
        @for (k of kpis(); track k.label) {
          <div class="card kpi clickable-card" role="link" tabindex="0" (click)="open(k)" (keydown.enter)="open(k)">
            <div class="lbl">{{ k.label }}<app-info [text]="k.info" [align]="$last ? 'left' : 'right'" /></div>
            <div class="row gap-8" style="align-items:baseline"><span class="value" [class]="'value ' + (k.tone ?? '')">{{ k.today }}</span><span class="muted">today</span></div>
            @if (k.refs) {
              <div class="muted sub">
                @for (r of k.refs; track r.id) { <a class="mono ref" [routerLink]="['/alerts', r.id]" (click)="$event.stopPropagation()" [title]="'Open ' + r.code">{{ r.code }}</a> }
                @if (k.more) { <span class="more">+{{ k.more }} more</span> }
                @if (!k.refs.length) { None open }
              </div>
            } @else { <div class="muted sub" [title]="k.sub">{{ k.sub }}</div> }
            <div class="cmp">@if (k.yesterday) { Yesterday: <b>{{ k.yesterday }}</b> } @else { <span class="muted">Current status</span> }</div>
          </div>
        }
      </div>

      @if (canIf) {
      <div class="card">
        <div class="card-head"><h2>Interface health<app-info text="Current status of each monitored interface, worked out by the backend from its recent messages.
Healthy: messages flowing within limits.
Degraded: errors or slow responses above the warning limit.
Down: failing or silent beyond the critical limit.
Unknown: no messages received in the window, so it can't be judged yet." /></h2><a routerLink="/interfaces/overview">Open module</a></div>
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
          <div class="card-head"><h2>PA pipeline by status<app-info text="How many open prior-authorization requests are at each step, across all requests (completed and cancelled are not shown).
The tags below show evidence readiness: whether each request has what the payer policy asks for." /></h2><a routerLink="/pa/queue">Work queue</a></div>
          <div class="stack gap-10">
            @for (p of pipeline(); track p.status) {
              <div class="bar"><span [title]="p.status">{{ p.label }}</span><div class="track"><div class="fill" [style.width.%]="p.pct"></div></div><b style="text-align:right">{{ p.count }}</b></div>
            }
          </div>
          <div class="row wrap gap-6 mt-16">@for (r of readiness(); track r.key) { <app-badge [value]="r.key" [label]="r.count + ' ' + r.label" /> }</div>
        </div>
        }

        <div class="card">
          <h2>Email delivery · today vs yesterday<app-info text="Latest email status of the alert emails for alerts created each day.
Delivered / Accepted: sent to or taken by the mail provider.
Deferred / Retrying: temporary problem, will retry.
Failed / Bounced: not delivered.
Manual resend: a user resent the email.
Blocked: a resend that was refused (for example, no permission or a duplicate)." /></h2>
          <table>
            <thead><tr><th>Status</th><th style="text-align:right">Today</th><th style="text-align:right">Yesterday</th></tr></thead>
            <tbody>
              @for (r of emailRows(); track r.key) {
                <tr><td><app-badge [value]="r.key" [label]="r.label" /></td><td style="text-align:right;font-weight:700">{{ r.today }}</td><td style="text-align:right">{{ r.yesterday }}</td></tr>
              }
            </tbody>
          </table>
        </div>

        <div class="card">
          <div class="card-head"><h2>Recent activity<app-info align="left" text="The latest actions recorded in the audit log: alerts created by the rules, AI analyses requested, emails sent, status changes and sign-ins." /></h2><a routerLink="/audit">Audit history</a></div>
          @for (a of d.recent.items; track a.id) {
            <div style="display:grid;grid-template-columns:48px minmax(0,1fr);gap:10px;padding:8px 0;border-bottom:1px solid var(--line-soft);font-size:13px">
              <span class="muted">{{ a.created_at | localTime:'time' }}</span>
              <div><span class="mono">{{ a.actor_id | userName: a.actor : 'system' }}</span><div class="muted">{{ a.action }} · {{ a.alert_id || a.entity_id }}</div></div>
            </div>
          } @empty { <p class="muted">No audit entries yet.</p> }
        </div>
      </div>

    } @else { <app-loading /> }`,
})
export class DashboardComponent {
  private alerts = inject(AlertsApi);
  private pa = inject(PaApi);
  private ifs = inject(InterfaceApi);
  private audit = inject(AuditApi);
  readonly today = ymd(localDate(0));
  readonly yesterday = ymd(localDate(1));
  d = signal<Data | null>(null);
  /** Module access for the signed-in role: the API returns 403 for a module the role can't see, so those calls are skipped. */
  private role = inject(AuthService).role();
  readonly canPa = !!this.role && MODULE_ROLES.PRIOR_AUTH.includes(this.role);
  readonly canIf = !!this.role && MODULE_ROLES.INTERFACE.includes(this.role);

  private router = inject(Router);
  constructor() { this.load(); }
  /** Card click opens the related list, pre-filtered where the list supports it. */
  open(k: Kpi) { this.router.navigate([k.link], { queryParams: k.query }); }

  /** `fresh` bypasses the local cache (Refresh button); otherwise cached responses are reused. */
  load(fresh = false) {
    const t0 = iso(localDate(0)), y0 = iso(localDate(1));
    forkJoin({
      todayAlerts: safe(allPages(o => this.alerts.list({ date_from: t0, limit: PAGE, offset: o }, fresh)), empty<Alert>()),
      yesterdayAlerts: safe(allPages(o => this.alerts.list({ date_from: y0, date_to: t0, limit: PAGE, offset: o }, fresh)), empty<Alert>()),
      critical: safe(allPages(o => this.alerts.list({ severity: 'CRITICAL', limit: PAGE, offset: o }, fresh)), empty<Alert>()),
      interfaces: !this.canIf ? of([] as InterfaceDef[]) : safe(this.ifs.list({}, fresh), [] as InterfaceDef[]),
      pa: !this.canPa ? of(empty<PaRequest>()) : safe(allPages(o => this.pa.list({ limit: PAGE, offset: o }, fresh)), empty<PaRequest>()),
      resendToday: safe(allPages(o => this.audit.search({ action: 'ALERT_EMAIL_RESEND_REQUESTED', from: this.today, to: this.today, limit: PAGE, offset: o }, fresh)), empty<AuditLog>()),
      resendYesterday: safe(allPages(o => this.audit.search({ action: 'ALERT_EMAIL_RESEND_REQUESTED', from: this.yesterday, to: this.yesterday, limit: PAGE, offset: o }, fresh)), empty<AuditLog>()),
      recent: safe(this.audit.search({ limit: 6 }, fresh), empty<AuditLog>()),
    }).subscribe(r => this.d.set({
      ...r, todayAlerts: r.todayAlerts.items, yesterdayAlerts: r.yesterdayAlerts.items,
      critical: r.critical.items.filter(a => a.status !== 'RESOLVED' && a.status !== 'CLOSED'),
    }));
  }

  kpis = computed<Kpi[]>(() => {
    const d = this.d();
    if (!d) return [];
    const fails = (a: Alert[]) => a.filter(x => ['FAILED', 'BOUNCED', 'DROPPED'].includes(x.email?.status ?? '')).length;
    const crit = (a: Alert[]) => a.filter(x => x.severity === 'CRITICAL').length;
    const all: (Kpi | false)[] = [
      { label: 'New alerts', today: `${d.todayAlerts.length}`, yesterday: `${d.yesterdayAlerts.length}`, link: '/alerts', query: { from: this.today },
        info: 'Alerts the monitoring rules created today (since midnight), split by module. Yesterday shows the same count for the previous day.',
        sub: `${d.todayAlerts.filter(a => a.module_code === 'INTERFACE').length} Interface · ${d.todayAlerts.filter(a => a.module_code === 'PRIOR_AUTH').length} Prior Auth` },
      { label: 'Critical incidents', today: `${d.critical.length}`, yesterday: `${crit(d.yesterdayAlerts)} raised`, tone: 'tone-crit', link: '/alerts', query: { severity: 'CRITICAL' },
        refs: d.critical.slice(0, 3).map(a => ({ id: a.id, code: a.code })), more: Math.max(0, d.critical.length - 3),
        info: 'Critical alerts that are still open (not resolved or closed), whatever day they were raised. Yesterday shows how many critical alerts were raised that day.',
        sub: d.critical.slice(0, 3).map(a => a.code).join(' · ') || 'None open' },
      { label: 'Email failures', today: `${fails(d.todayAlerts)}`, yesterday: `${fails(d.yesterdayAlerts)}`, sub: 'failed, bounced or dropped', tone: 'tone-crit', link: '/notifications', query: { status: 'FAILED_TODAY' },
        info: 'Alert emails for today\'s alerts that did not reach the recipient: failed, bounced or dropped by the mail provider.' },
    ];
    return all.filter((k): k is Kpi => !!k);
  });

  pipeline = computed(() => {
    const items = this.d()?.pa.items ?? [];
    const statuses: PaStatus[] = ['RECEIVED', 'IN_REVIEW', 'PENDING_DOCUMENTATION', 'SUBMITTED_EXTERNALLY', 'PENDING_PAYER'];
    const counts = statuses.map(s => ({ status: s, label: PA_LABELS[s], count: items.filter(p => p.status === s).length }));
    const max = Math.max(1, ...counts.map(c => c.count));
    return counts.map(c => ({ ...c, pct: Math.round((c.count * 100) / max) }));
  });

  readiness = computed(() => {
    const items = this.d()?.pa.items ?? [];
    return (['INSUFFICIENT_EVIDENCE', 'POLICY_UNKNOWN', 'REVIEW_REQUIRED', 'READY_FOR_STAFF_REVIEW'] as ReviewReadiness[])
      .map(k => ({ key: k, label: READY_LABELS[k], count: items.filter(p => p.readiness === k).length }));
  });

  emailRows = computed(() => {
    const d = this.d();
    if (!d) return [];
    const c = (a: Alert[], s: string[]) => a.filter(x => s.includes(x.email?.status ?? '')).length;
    const rows: [string, string[]][] = [['DELIVERED', ['DELIVERED', 'SENT']], ['ACCEPTED', ['ACCEPTED', 'PROCESSED', 'QUEUED', 'SENDING']], ['DEFERRED', ['DEFERRED']],
      ['RETRYING', ['RETRYING']], ['FAILED', ['FAILED', 'DROPPED']], ['BOUNCED', ['BOUNCED']]];
    return [
      ...rows.map(([key, s]) => ({ key, label: cap(key), today: c(d.todayAlerts, s), yesterday: c(d.yesterdayAlerts, s) })),
      { key: 'MANUAL_RESEND', label: 'Manual resend', today: d.resendToday.items.filter(a => a.outcome === 'SUCCESS').length, yesterday: d.resendYesterday.items.filter(a => a.outcome === 'SUCCESS').length },
      { key: 'BLOCKED', label: 'Resend blocked', today: d.resendToday.items.filter(a => a.outcome !== 'SUCCESS').length, yesterday: d.resendYesterday.items.filter(a => a.outcome !== 'SUCCESS').length },
    ];
  });
}
