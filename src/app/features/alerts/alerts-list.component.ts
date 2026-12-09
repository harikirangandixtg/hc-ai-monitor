import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AlertsApi, dayEnd, dayStart } from '../../core/api/api.services';
import { Alert, AlertFilter, ModuleCode, Page } from '../../core/models';
import { BadgeComponent, EmptyStateComponent, LocalTimePipe, PageHeaderComponent, PagerComponent, UserNamePipe } from '../../shared/components/ui';
import { ResendButtonComponent, ResendEmailConfirmDialogComponent } from '../../shared/components/email';

/** Alerts & Incidents — GET /api/v1/alerts with module/severity/status/email_status/q/date filters and paging. */
@Component({
  selector: 'app-alerts-list',
  standalone: true,
  imports: [FormsModule, RouterLink, BadgeComponent, EmptyStateComponent, LocalTimePipe, PageHeaderComponent, PagerComponent, UserNamePipe, ResendButtonComponent, ResendEmailConfirmDialogComponent],
  template: `
    <app-page-header kicker="Operations overview" title="Alerts & Incidents" subtitle="Interface and Prior Authorization alerts with lifecycle and email delivery status">
      <button type="button" class="btn" (click)="load(page().offset, true)">Refresh</button>
    </app-page-header>

    <form class="card" (ngSubmit)="search()">
      <div class="row wrap gap-8" style="margin-bottom:12px">
        @for (c of chips; track c.value) {
          <button type="button" class="chip" [class.on]="f.module === c.value" (click)="f.module = c.value; search()">{{ c.label }}</button>
        }
      </div>
      <div class="grid form">
        <div class="field"><label for="q">Search</label><input id="q" name="q" [(ngModel)]="f.q" placeholder="Alert ID, title, source" /></div>
        <div class="field"><label for="sev">Severity</label><select id="sev" name="sev" [(ngModel)]="f.severity"><option value="">All</option>@for (s of severities; track s) { <option [value]="s">{{ s }}</option> }</select></div>
        <div class="field"><label for="st">Status</label><select id="st" name="st" [(ngModel)]="f.status"><option value="">All</option>@for (s of statuses; track s) { <option [value]="s">{{ s }}</option> }</select></div>
        <div class="field"><label for="es">Email status</label><select id="es" name="es" [(ngModel)]="f.email_status"><option value="">All</option>@for (s of emailStatuses; track s) { <option [value]="s">{{ s }}</option> }</select></div>
        <div class="field"><label for="df">From date</label><input id="df" name="df" type="date" [(ngModel)]="from" /></div>
        <div class="field"><label for="dt">To date</label><input id="dt" name="dt" type="date" [(ngModel)]="to" /></div>
      </div>
      <div class="row end gap-8 mt-16"><button type="button" class="btn" (click)="reset()">Reset</button><button type="submit" class="btn pri">Search</button></div>
    </form>

    <div class="card flush">
      <div class="table-wrap">
        <table>
          <thead><tr><th>Alert ID</th><th>Module</th><th>Source</th><th>Severity</th><th>Title</th><th>Status</th><th>Owner</th><th>Email delivery</th><th>Updated</th><th>Actions</th></tr></thead>
          <tbody>
            @for (a of page().items; track a.id) {
              <tr>
                <td><a class="mono" [routerLink]="['/alerts', a.id]"><b>{{ a.code }}</b></a></td>
                <td><app-badge [value]="a.module_code" /></td>
                <td class="mono">{{ a.source_entity_id || '—' }}</td>
                <td><app-badge [value]="a.severity" /></td>
                <td style="min-width:220px">{{ a.title }}</td>
                <td><app-badge [value]="a.status" /></td>
                <td>{{ a.owner_id | userName: a.owner }}</td>
                <td>
                  @if (a.email; as e) {
                    <app-badge [value]="e.status" [label]="e.status + (e.status === 'FAILED' || e.status === 'RETRYING' ? ' (' + e.attempt_count + '/' + e.max_retries + ')' : '')" />
                    <div class="muted small">{{ e.attempt_count }} attempt(s) · {{ e.manual_resend_count }} manual</div>
                  } @else { <span class="muted">—</span> }
                </td>
                <td style="white-space:nowrap">{{ a.last_seen_at | localTime }}</td>
                <td><div class="row gap-6">
                  <a class="btn sm" [routerLink]="['/alerts', a.id]">View</a>
                  <app-resend-button [alert]="a" [email]="a.email" (open)="dialogFor.set(a)" />
                </div></td>
              </tr>
            }
          </tbody>
        </table>
        @if (!page().items.length) { <app-empty [text]="loading() ? 'Loading…' : 'No alerts match these filters'" /> }
      </div>
      <app-pager [offset]="page().offset" [limit]="limit" [count]="page().items.length" [total]="page().total" (go)="load($event)" />
    </div>

    @if (dialogFor(); as a) {
      <app-resend-dialog [alert]="a" [email]="a.email!" (cancel)="dialogFor.set(null)" (done)="dialogFor.set(null); load(page().offset)" />
    }`,
})
export class AlertsListComponent {
  private api = inject(AlertsApi);
  readonly severities = ['CRITICAL', 'HIGH', 'WARNING', 'INFO'];
  readonly statuses = ['OPEN', 'ACKNOWLEDGED', 'INVESTIGATING', 'RESOLVED', 'CLOSED', 'REOPENED'];
  readonly emailStatuses = ['QUEUED', 'SENDING', 'SENT', 'ACCEPTED', 'DELIVERED', 'DEFERRED', 'RETRYING', 'FAILED', 'BOUNCED', 'BLOCKED'];
  readonly chips: { value: ModuleCode | ''; label: string }[] = [{ value: '', label: 'All' }, { value: 'INTERFACE', label: 'Interface' }, { value: 'PRIOR_AUTH', label: 'Prior Auth' }];
  readonly limit = 25;
  f: AlertFilter = { module: '', severity: '', status: '', email_status: '', q: '' };
  from = ''; to = '';
  page = signal<Page<Alert>>({ items: [], total: null, limit: 25, offset: 0 });
  loading = signal(true);
  dialogFor = signal<Alert | null>(null);

  constructor() {
    // Filters can arrive in the link (e.g. from the Dashboard cards): ?severity=CRITICAL, ?module=…, ?status=…, ?from=YYYY-MM-DD
    const q = inject(ActivatedRoute).snapshot.queryParamMap;
    this.f = { ...this.f, module: (q.get('module') ?? '') as AlertFilter['module'], severity: (q.get('severity') ?? '') as AlertFilter['severity'],
      status: (q.get('status') ?? '') as AlertFilter['status'], email_status: (q.get('email_status') ?? '') as AlertFilter['email_status'] };
    this.from = q.get('from') ?? ''; this.to = q.get('to') ?? '';
    this.load(0);
  }
  search() { this.load(0); }
  reset() { this.f = { module: '', severity: '', status: '', email_status: '', q: '' }; this.from = this.to = ''; this.load(0); }
  load(offset: number, fresh = false) {
    this.loading.set(true);
    this.api.list({ ...this.f, date_from: dayStart(this.from), date_to: dayEnd(this.to), limit: this.limit, offset }, fresh)
      .subscribe({ next: p => { this.page.set(p); this.loading.set(false); }, error: () => this.loading.set(false) });
  }
}
