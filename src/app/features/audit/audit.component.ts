import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AuditApi, UsersService } from '../../core/api/api.services';
import { AuditFilter, AuditLog, Page } from '../../core/models';
import { BadgeComponent, EmptyStateComponent, LocalTimePipe, PageHeaderComponent, PagerComponent, UserNamePipe } from '../../shared/components/ui';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d); };

/** Audit History with date and attribute filters (§8.2). */
@Component({
  selector: 'app-audit',
  standalone: true,
  imports: [FormsModule, RouterLink, BadgeComponent, EmptyStateComponent, LocalTimePipe, PageHeaderComponent, PagerComponent, UserNamePipe],
  template: `
    <app-page-header kicker="Operations overview" title="Audit History" subtitle="Immutable record of user actions, AI runs, email deliveries and configuration changes">
      <button type="button" class="btn" (click)="search(page().offset, true)">Refresh</button>
      <button type="button" class="btn" (click)="exportCsv()" [disabled]="!rows().length">Export CSV</button>
    </app-page-header>

    <form class="card" (ngSubmit)="search(0)">
      <div class="row wrap gap-8" style="margin-bottom:16px">
        @for (r of ranges; track r.label) { <button type="button" class="chip" [class.on]="range === r.label" (click)="setRange(r.label, r.from, r.to)">{{ r.label }}</button> }
        <button type="button" class="chip" [class.on]="range === 'Custom'" (click)="range = 'Custom'">Custom range</button>
      </div>
      <div class="grid form">
        <div class="field"><label for="f1">From date</label><input id="f1" name="from" type="date" [(ngModel)]="f.from" (ngModelChange)="range = 'Custom'" /></div>
        <div class="field"><label for="f2">To date</label><input id="f2" name="to" type="date" [(ngModel)]="f.to" (ngModelChange)="range = 'Custom'" /></div>
        <div class="field"><label for="f3">Module</label><select id="f3" name="module" [(ngModel)]="f.module"><option value="">All</option><option value="INTERFACE">Interface</option><option value="PRIOR_AUTH">Prior Auth</option><option value="PLATFORM">Platform</option></select></div>
        <div class="field"><label for="f4">Action</label><select id="f4" name="action" [(ngModel)]="f.action"><option value="">All actions</option>@for (a of actions; track a) { <option [value]="a">{{ a }}</option> }</select></div>
        <div class="field"><label for="f5">Actor</label><select id="f5" name="actor" [(ngModel)]="f.actor_id"><option value="">All actors</option>@for (u of users.all(); track u.id) { <option [value]="u.id">{{ u.display_name }}</option> }</select></div>
        <div class="field"><label for="f10">Entity type</label><select id="f10" name="et" [(ngModel)]="f.entity_type" [disabled]="!!f.alert_id"><option value="">All</option>@for (t of entityTypes; track t) { <option [value]="t">{{ t }}</option> }</select></div>
        <div class="field"><label for="f6">Role</label><select id="f6" name="role" [(ngModel)]="f.role"><option value="">All roles</option>@for (r of roles; track r) { <option [value]="r">{{ r }}</option> }</select></div>
        <div class="field"><label for="f7">Alert ID</label><input id="f7" name="alert_id" [(ngModel)]="f.alert_id" placeholder="ALT-1001" /></div>
        <div class="field"><label for="f8">Correlation ID</label><input id="f8" name="correlation_id" [(ngModel)]="f.correlation_id" placeholder="CORR-9001" /></div>
        <div class="field"><label for="f9">Outcome</label><select id="f9" name="outcome" [(ngModel)]="f.outcome"><option value="">All outcomes</option><option value="SUCCESS">Success</option><option value="REJECTED">Rejected (403 / 409 / 429)</option><option value="BLOCKED">Blocked</option><option value="FAILED">Failed</option></select></div>
      </div>
      <div class="row end gap-8 mt-16"><button type="button" class="btn" (click)="reset()">Reset</button><button type="submit" class="btn pri">Search</button></div>
    </form>

    <div class="muted">{{ page().total ?? rows().length }} results@if (f.module || f.role) { · module / role filtered on this page }</div>
    <div class="grid" style="grid-template-columns:minmax(0,2fr) minmax(300px,1fr)">
      <div class="card flush"><div class="table-wrap"><table>
        <thead><tr><th>Timestamp</th><th>Actor</th><th>Role</th><th>Action</th><th>Alert ID</th><th>Correlation</th><th>Outcome</th></tr></thead>
        <tbody>
          @for (r of rows(); track r.id) {
            <tr class="clickable" [class.selected]="selected()?.id === r.id" (click)="selected.set(r)">
              <td style="white-space:nowrap">{{ r.created_at | localTime }}</td><td class="nowrap">{{ r.actor_id | userName: r.actor : 'system' }}</td><td>{{ r.actor_role }}</td>
              <td class="mono">{{ r.action }}</td>
              <td class="mono">@if (r.alert_id) { <a [routerLink]="['/alerts', r.alert_id]" (click)="$event.stopPropagation()">{{ r.alert_id }}</a> } @else { — }</td>
              <td class="mono">{{ r.correlation_id }}</td>
              <td><app-badge [value]="r.outcome" [label]="r.outcome_detail || r.outcome" /></td>
            </tr>
          }
        </tbody>
      </table>
      @if (!rows().length) { <app-empty text="No audit entries for these filters" /> }</div>
      <app-pager [offset]="page().offset" [limit]="limit" [count]="page().items.length" [total]="page().total" (go)="search($event)" /></div>

      <div class="card">
        <h2>Entry detail</h2>
        @if (selected(); as s) {
          <dl class="kv">
            <dt>Action</dt><dd class="mono">{{ s.action }}</dd>
            <dt>Alert ID</dt><dd class="mono">{{ s.alert_id || '—' }}</dd>
            <dt>Entity</dt><dd class="mono">{{ s.entity_type }} · {{ s.entity_id }}</dd>
            <dt>Actor</dt><dd>{{ s.actor_id | userName: s.actor : 'system' }} ({{ s.actor_role }})</dd>
            <dt>Reason</dt><dd>{{ s.reason || '—' }}</dd>
            <dt>Outcome</dt><dd><app-badge [value]="s.outcome" /> {{ s.outcome_detail }}</dd>
          </dl>
        } @else { <p class="muted">Select a row to see the entry details.</p> }
      </div>
    </div>`,
})
export class AuditComponent {
  private api = inject(AuditApi);
  users = inject(UsersService);
  readonly limit = 50;
  readonly entityTypes = ['ALERT', 'PA_REQUEST', 'INTERFACE', 'NOTIFICATION', 'USER', 'CONFIG', 'SCENARIO'];
  page = signal<Page<AuditLog>>({ items: [], total: null, limit: 50, offset: 0 });
  readonly ranges = [
    { label: 'Today', from: daysAgo(0), to: daysAgo(0) }, { label: 'Yesterday', from: daysAgo(1), to: daysAgo(1) },
    { label: 'Last 7 days', from: daysAgo(6), to: daysAgo(0) }, { label: 'Last 30 days', from: daysAgo(29), to: daysAgo(0) },
  ];
  readonly actions = ['ALERT_CREATED', 'ALERT_ACKNOWLEDGED', 'ALERT_STATUS_CHANGED', 'ALERT_NOTE_ADDED', 'ALERT_EMAIL_SENT', 'ALERT_EMAIL_FAILED',
    'ALERT_EMAIL_DELIVERED', 'ALERT_EMAIL_RESEND_REQUESTED', 'AI_ANALYSIS_COMPLETED', 'PA_CRITERIA_EVALUATED', 'PA_REQUEST_UPDATED',
    'PA_EVIDENCE_ATTACHED', 'DRAFT_PACKET_CREATED', 'DRAFT_PACKET_REVIEWED', 'SYNTHETIC_SCENARIO_EXECUTED', 'NOTIFICATION_SETTINGS_CHANGED', 'USER_SIGNED_IN'];
  readonly roles = ['ADMIN', 'INTERFACE_SUPPORT', 'PA_COORDINATOR', 'REVIEWER', 'READ_ONLY', 'SYSTEM'];
  range = 'Last 7 days';
  f: AuditFilter = this.blank();
  rows = computed(() => this.page().items);
  selected = signal<AuditLog | null>(null);

  constructor() {
    const corr = inject(ActivatedRoute).snapshot.queryParamMap.get('correlation_id');
    if (corr) { this.f.correlation_id = corr; this.f.from = daysAgo(29); this.range = 'Last 30 days'; }
    this.users.forModule().subscribe();
    this.search();
  }

  private blank(): AuditFilter { return { from: daysAgo(6), to: daysAgo(0), module: '', action: '', actor_id: '', entity_type: '', role: '', alert_id: '', correlation_id: '', outcome: '' }; }
  setRange(label: string, from: string, to: string) { this.range = label; this.f.from = from; this.f.to = to; this.search(); }
  reset() { this.f = this.blank(); this.range = 'Last 7 days'; this.search(); }
  search(offset = 0, fresh = false) { this.api.search({ ...this.f, limit: this.limit, offset }, fresh).subscribe(p => { this.page.set(p); this.selected.set(p.items[0] ?? null); }); }

  exportCsv() {
    const head = ['created_at', 'actor', 'actor_role', 'action', 'alert_id', 'entity_type', 'entity_id', 'correlation_id', 'outcome', 'outcome_detail', 'reason'];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [head.join(','), ...this.rows().map(r => head.map(h => esc((r as unknown as Record<string, unknown>)[h])).join(','))].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `audit-${this.f.from}-${this.f.to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }
}
