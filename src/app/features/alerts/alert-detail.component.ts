import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { BreadcrumbService } from '../../layout/breadcrumb';
import { AlertsApi, UsersService } from '../../core/api/api.services';
import { AlertDetail, RelatedEvent, AlertPatch, AppUser } from '../../core/models';
import { AuthService } from '../../core/auth/auth.service';
import { MODULE_ROLES, canOperateModule } from '../../core/rbac/rbac';
import { ToastService } from '../../shared/components/toast';
import { BadgeComponent, LoadingComponent, LocalTimePipe, UserNamePipe } from '../../shared/components/ui';
import { AiAnalysisComponent } from '../../shared/components/ai-analysis';
import { EmailHistoryComponent, ResendButtonComponent, ResendEmailConfirmDialogComponent } from '../../shared/components/email';

type Next = { status: NonNullable<AlertPatch['status']>; label: string };
/** Allowed transitions; the API validates them too (OpenAPI AlertPatch.status). */
/** Statuses where the Run / Re-run AI analysis button is hidden. */
const NO_AI_STATUSES = ['RESOLVED', 'CLOSED'];
const NEXT: Record<string, Next[]> = {
  OPEN: [{ status: 'ACKNOWLEDGED', label: 'Acknowledge' }, { status: 'INVESTIGATING', label: 'Start investigating' }],
  REOPENED: [{ status: 'ACKNOWLEDGED', label: 'Acknowledge' }, { status: 'INVESTIGATING', label: 'Start investigating' }, { status: 'RESOLVED', label: 'Resolve' }],
  ACKNOWLEDGED: [{ status: 'INVESTIGATING', label: 'Start investigating' }, { status: 'RESOLVED', label: 'Resolve' }],
  INVESTIGATING: [{ status: 'RESOLVED', label: 'Resolve' }],
  RESOLVED: [{ status: 'CLOSED', label: 'Close' }, { status: 'REOPENED', label: 'Reopen' }],
  CLOSED: [{ status: 'REOPENED', label: 'Reopen' }],
};

/**
 * Alert / Incident detail: GET /alerts/{id}, PATCH /alerts/{id} {status, owner_id, notes},
 * POST /alerts/{id}/analyze, GET /alerts/{id}/email-attempts, POST /alerts/{id}/resend-email.
 */
@Component({
  selector: 'app-alert-detail',
  standalone: true,
  imports: [FormsModule, RouterLink, BadgeComponent, LoadingComponent, LocalTimePipe, UserNamePipe, AiAnalysisComponent, EmailHistoryComponent, ResendButtonComponent, ResendEmailConfirmDialogComponent],
  template: `
    @if (notFound()) {
      <div class="card"><h2>Alert not found</h2><p class="muted">No alert matches “{{ id() }}”. <a routerLink="/alerts">Back to Alerts & Incidents</a></p></div>
    } @else {
    @if (detail(); as d) {
      <div class="grid two">
        <div class="stack gap-16" style="min-width:0">
          <div class="card">
            <h2>{{ d.alert.code }} · Triggering rule</h2>
            <div class="grid" style="grid-template-columns:repeat(3,minmax(0,1fr));font-size:13px">
              <div><div class="lbl">Rule</div><div class="mono">{{ d.rule.rule_code || '—' }}</div></div>
              <div><div class="lbl">Threshold</div>{{ d.rule.threshold }}</div>
              <div><div class="lbl">Observed</div><b class="tone-crit">{{ d.rule.observed }}</b></div>
            </div>
            <p class="muted small">{{ d.alert.title }} · {{ d.alert.source_entity_id }} · <app-badge [value]="d.alert.severity" /> · owner {{ d.alert.owner_id | userName: d.alert.owner }}
              @if (d.alert.module_code === 'PRIOR_AUTH' && d.alert.source_entity_id && canSeePa()) { · <a [routerLink]="['/pa/requests', d.alert.source_entity_id]">Open PA request</a> }</p>
            @if (d.alert.description && d.alert.description !== d.alert.title) { <p class="lead">{{ d.alert.description }}</p> }
            @if (d.related_events.length) {
              <h2 style="margin-top:18px">Correlated events <span class="muted small" style="font-weight:500">· {{ d.related_events.length }}</span></h2>
              @if (isMessageEvents(d.related_events)) {
                <!-- Interface events: HL7 / FHIR / REST traffic with HTTP status, latency and result -->
                <div class="table-wrap"><table>
                  <thead><tr><th>Event</th><th>Time</th><th>Type / HTTP</th><th>Latency</th><th>Result</th><th>Error</th></tr></thead>
                  <tbody>
                    @for (e of d.related_events; track e.id) {
                      <tr><td class="mono">{{ e.id }}</td><td class="nowrap">{{ e.occurred_at | localTime:'time' }}</td>
                        <td>{{ typeHttp(e) }}</td><td class="nowrap">{{ e.response_time_ms ? e.response_time_ms + ' ms' : '—' }}</td>
                        <td>@if (e.result) { <app-badge [value]="e.result" /> } @else { <span class="muted">—</span> }</td><td class="mono">{{ e.error_code || '—' }}</td></tr>
                    }
                  </tbody>
                </table></div>
              } @else {
                <!-- Rule findings (PA evidence, SLA checks): no traffic metrics, so show what the rule recorded -->
                <p class="muted small" style="margin:0 0 8px">Each row is one time the rule found this condition{{ d.related_events.length > 1 ? ' (the check repeats while it is still true)' : '' }}.</p>
                <div class="table-wrap"><table>
                  <thead><tr><th>Event</th><th>Time</th><th>Finding</th><th>Details</th></tr></thead>
                  <tbody>
                    @for (e of d.related_events; track e.id) {
                      <tr><td class="mono">{{ e.id }}</td><td class="nowrap">{{ e.occurred_at | localTime }}</td>
                        <td>{{ e.message_type || '—' }}</td>
                        <td>@for (k of e.details; track k.key) { <div class="small"><span class="muted">{{ label(k.key) }}:&nbsp;</span><span class="mono">{{ k.value }}</span></div> } @empty { <span class="muted">—</span> }</td></tr>
                    }
                  </tbody>
                </table></div>
              }
            }
            @if (d.sanitized_payload) {
              <details style="margin-top:12px"><summary style="cursor:pointer;font-weight:600">Sanitized payload</summary><pre class="code">{{ d.sanitized_payload }}</pre></details>
            }
          </div>

          <div class="card ai">
            <div class="card-head"><h2>AI analysis</h2>
              @if (canAnalyze()) { <button type="button" class="btn sm" (click)="analyze()" [disabled]="analyzing()">{{ analyzing() ? 'Analyzing…' : (ai() ? 'Re-run AI analysis' : 'Run AI analysis') }}</button> }
            </div>
            <app-ai-analysis [analysis]="ai()" />
          </div>
        </div>

        <div class="stack gap-16" style="min-width:0">
          <div class="card">
            <div class="card-head"><h2>Lifecycle</h2><app-badge [value]="d.alert.status" /></div>
            <div class="timeline">
              @for (t of d.timeline; track t.id) {
                <div class="row gap-10" style="align-items:flex-start"><span class="dot"></span>
                  <div><b>{{ t.event_type }}</b> · {{ t.occurred_at | localTime }}<div class="muted">{{ t.detail }}@if (t.actor) { · {{ t.actor | userName: '' : t.actor }} }</div></div></div>
              } @empty {
                <div class="muted small">First seen {{ d.alert.first_seen_at | localTime }} · last seen {{ d.alert.last_seen_at | localTime }}</div>
              }
            </div>
            @if (canOperate()) {
              <div class="divider mt-16 stack gap-8">
                <div class="grid form">
                  <div class="field"><label for="own">Owner</label>
                    <select id="own" [(ngModel)]="ownerId"><option value="">Unassigned</option>@for (u of assignable(); track u.id) { <option [value]="u.id">{{ u.display_name }}</option> }</select></div>
                  <div class="field"><label for="note">Notes</label><input id="note" [(ngModel)]="note" maxlength="4000" placeholder="Saved with the update" /></div>
                </div>
                <div class="row wrap gap-8">
                  @for (n of nextActions(); track n.status) { <button type="button" class="btn sm" [class.pri]="n.status === 'RESOLVED'" (click)="patch({ status: n.status })" [disabled]="busy()">{{ n.label }}</button> }
                  <button type="button" class="btn sm" (click)="patch({ owner_id: ownerId })" [disabled]="busy() || ownerId === (d.alert.owner_id ?? '')">Save owner</button>
                  <button type="button" class="btn sm" (click)="patch({})" [disabled]="busy() || !note.trim()">Add note</button>
                </div>
              </div>
            }
          </div>

          <div class="card">
            <div class="card-head"><h2>Email delivery history</h2>
              @if (d.alert.email; as e) { <app-badge [value]="e.status" [label]="e.status + ' · ' + e.attempt_count + ' attempts'" /> }</div>
            @if (d.alert.email; as e) {
              <p class="muted small" style="margin-top:-6px">{{ d.notifications.length ? d.notifications[0].recipient_group : 'Recipient group' }} · manual resends used <b>{{ e.manual_resend_count }} of {{ maxResends }}</b>@if (e.last_error) { · last error: {{ e.last_error }} }</p>
              <div class="row gap-8" style="margin-bottom:12px"><app-resend-button [alert]="d.alert" [email]="e" (open)="dialogOpen.set(true)" /></div>
            }
            <app-email-history [alertId]="d.alert.id" [refreshToken]="refresh()" />
          </div>
        </div>
      </div>

      @if (dialogOpen() && d.alert.email) {
        <app-resend-dialog [alert]="d.alert" [email]="d.alert.email" [recipients]="d.notifications.length ? d.notifications[0].recipients : []"
          (cancel)="dialogOpen.set(false)" (done)="dialogOpen.set(false); load()" />
      }
    } @else { <app-loading /> }
    }`,
})
export class AlertDetailComponent {
  /** Route param; may be the API id or the readable alert_key (falls back to a search). */
  id = input.required<string>();
  private api = inject(AlertsApi);
  private users = inject(UsersService);
  private auth = inject(AuthService);
  typeHttp(e: RelatedEvent) { return [e.message_type, e.http_status].filter(x => x != null && x !== '').join(' · ') || '—'; }
  label(key: string) { return key.split('_').join(' '); }
  /** Interface traffic events carry HTTP status, latency or a result; rule findings (PA, SLA) do not. */
  isMessageEvents(events: RelatedEvent[]) { return events.some(e => e.result || e.http_status || e.response_time_ms); }
  canSeePa() { const r = this.auth.role(); return !!r && MODULE_ROLES.PRIOR_AUTH.includes(r); }
  private toast = inject(ToastService);
  private router = inject(Router);
  private crumbs = inject(BreadcrumbService);
  readonly maxResends = 5;

  detail = signal<AlertDetail | null>(null);
  private aiOverride = signal<import('../../core/models').AiAnalysis | null>(null);
  ai = computed(() => this.aiOverride() ?? this.detail()?.ai_analysis ?? null);
  notFound = signal(false);
  assignable = signal<AppUser[]>([]);
  dialogOpen = signal(false);
  analyzing = signal(false);
  busy = signal(false);
  refresh = signal(0);
  note = '';
  ownerId = '';

  canOperate = computed(() => { const d = this.detail(); return !!d && canOperateModule(this.auth.role(), d.alert.module_code); });
  /** AI analysis can be run only while the alert is being worked: not once it is RESOLVED or CLOSED (Reopen brings it back). */
  canAnalyze = computed(() => this.canOperate() && !NO_AI_STATUSES.includes(this.detail()?.alert.status ?? ''));
  nextActions = computed(() => NEXT[this.detail()?.alert.status ?? ''] ?? []);

  constructor() { effect(() => { this.aiOverride.set(null); this.load(this.id()); }); }

  load(id = this.detail()?.alert.id ?? this.id()) {
    this.api.get(id).subscribe({
      next: d => {
        this.notFound.set(false); this.detail.set(d); this.crumbs.setDetail({ label: d.alert.code }); this.ownerId = d.alert.owner_id ?? ''; this.refresh.update(v => v + 1);
        this.users.forModule(d.alert.module_code).subscribe(u => this.assignable.set(u));
      },
      // Typed or searched alert_key (e.g. ALT-1001) that is not the API id: resolve via the list endpoint.
      error: () => this.api.list({ q: id, limit: 5 }).subscribe(p => {
        const hit = p.items.find(a => a.code.toUpperCase() === id.toUpperCase() || a.id === id);
        if (hit && hit.id !== id) this.router.navigate(['/alerts', hit.id], { replaceUrl: true }); else this.notFound.set(true);
      }),
    });
  }

  patch(body: AlertPatch) {
    const d = this.detail();
    if (!d) return;
    this.busy.set(true);
    const payload: AlertPatch = { ...body, ...(this.note.trim() ? { notes: this.note.trim() } : {}) };
    this.api.update(d.alert.id, payload).subscribe({
      next: a => { this.toast.success(body.status ? `${d.alert.code} → ${a.status}` : body.owner_id !== undefined ? `${d.alert.code} owner updated` : `${d.alert.code} note added`); this.note = ''; this.busy.set(false); this.load(); },
      error: () => this.busy.set(false),
    });
  }

  analyze() {
    const d = this.detail();
    if (!d) return;
    this.analyzing.set(true);
    this.api.analyze(d.alert.id).subscribe({
      next: ai => { this.analyzing.set(false); this.aiOverride.set(ai); this.load(); },
      error: () => this.analyzing.set(false),
    });
  }
}
