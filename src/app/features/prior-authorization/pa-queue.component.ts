import { OPEN_PA_STATUSES, PAGE, allPages } from '../../core/utils/paging';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { PaApi, UsersService } from '../../core/api/api.services';
import { AppUser, Page, PaFilter, PaRequest, PaRequestCreate } from '../../core/models';
import { HasRoleDirective } from '../../core/rbac/rbac';
import { ToastService } from '../../shared/components/toast';
import { BadgeComponent, EmptyStateComponent, LocalTimePipe, PageHeaderComponent, PagerComponent, UserNamePipe } from '../../shared/components/ui';

/**
 * PA Work Queue: GET /pa/requests (status, readiness, owner_id, payer_id, procedure_code, sla_state, q, limit, offset)
 * and POST /pa/requests to create a synthetic request.
 */
@Component({
  selector: 'app-pa-queue',
  standalone: true,
  imports: [FormsModule, RouterLink, HasRoleDirective, BadgeComponent, EmptyStateComponent, LocalTimePipe, PageHeaderComponent, PagerComponent, UserNamePipe],
  template: `
    <app-page-header kicker="Prior Authorization" title="PA Work Queue" subtitle="Requests from intake to staff preparation">
      <button type="button" class="btn" (click)="load(page().offset, true)">Refresh</button>
      <button *appHasRole="['ADMIN', 'PA_COORDINATOR']" type="button" class="btn pri" (click)="showNew.set(!showNew())">{{ showNew() ? 'Close' : 'New request' }}</button>
    </app-page-header>

    @if (showNew()) {
      <form class="card" (ngSubmit)="create()">
        <h2>New PA request</h2>
        <div class="grid form">
          <div class="field"><label for="n1">Patient ID</label><input id="n1" name="n1" [(ngModel)]="draft.synthetic_patient_id" placeholder="SYN-PAT-3001" required /></div>
          <div class="field"><label for="n2">Payer ID</label><input id="n2" name="n2" [(ngModel)]="draft.payer_id" required /></div>
          <div class="field"><label for="n3">Plan ID</label><input id="n3" name="n3" [(ngModel)]="draft.plan_id" required /></div>
          <div class="field"><label for="n4">Procedure (CPT)</label><input id="n4" name="n4" [(ngModel)]="draft.procedure_code" placeholder="72148" required /></div>
          <div class="field"><label for="n5">Procedure description</label><input id="n5" name="n5" [(ngModel)]="draft.procedure_description" /></div>
          <div class="field"><label for="n6">Diagnosis codes</label><input id="n6" name="n6" [(ngModel)]="dx" placeholder="M54.50, M51.26" /></div>
          <div class="field"><label for="n7">Priority</label><select id="n7" name="n7" [(ngModel)]="draft.priority"><option>STANDARD</option><option>URGENT</option></select></div>
          <div class="field"><label for="n8">Owner</label><select id="n8" name="n8" [(ngModel)]="draft.owner_id"><option value="">Unassigned</option>@for (u of owners(); track u.id) { <option [value]="u.id">{{ u.display_name }}</option> }</select></div>
        </div>
        @if (!validPatient()) { <p class="small tone-crit">Patient ID must start with SYN- (for example SYN-PAT-3001).</p> }
        <div class="row end mt-16"><button type="submit" class="btn pri" [disabled]="!canCreate()">Create request</button></div>
      </form>
    }

    <form class="card" (ngSubmit)="load(0)">
      <div class="grid form">
        <div class="field"><label for="q">Search</label><input id="q" name="q" [(ngModel)]="f.q" placeholder="PA-, SYN-PAT-, procedure" /></div>
        <div class="field"><label for="s">Status</label><select id="s" name="s" [(ngModel)]="f.status"><option value="">All</option><option value="OPEN">Open (all open statuses)</option>@for (s of statuses; track s) { <option [value]="s">{{ s }}</option> }</select></div>
        <div class="field"><label for="rd">Readiness</label><select id="rd" name="rd" [(ngModel)]="f.readiness"><option value="">All</option>@for (r of readiness; track r) { <option [value]="r">{{ r }}</option> }</select></div>
        <div class="field"><label for="sla">SLA</label><select id="sla" name="sla" [(ngModel)]="f.sla_state"><option value="">All</option><option value="ON_TRACK">On track</option><option value="AT_RISK">At risk</option><option value="BREACHED">Breached</option></select></div>
        <div class="field"><label for="o">Owner</label><select id="o" name="o" [(ngModel)]="f.owner_id"><option value="">All</option>@for (u of owners(); track u.id) { <option [value]="u.id">{{ u.display_name }}</option> }</select></div>
        <div class="field"><label for="p">Payer ID</label><input id="p" name="p" [(ngModel)]="f.payer_id" /></div>
        <div class="field"><label for="c">Procedure code</label><input id="c" name="c" [(ngModel)]="f.procedure_code" /></div>
      </div>
      <div class="row end gap-8 mt-16"><button type="button" class="btn" (click)="reset()">Reset</button><button type="submit" class="btn pri">Search</button></div>
    </form>

    <div class="card flush"><div class="table-wrap"><table>
      <thead><tr><th>Request</th><th>Patient</th><th>Payer / plan</th><th>Procedure (CPT)</th><th>Status</th><th>Owner</th><th>Age</th><th>SLA due</th><th>SLA</th><th>Review readiness</th></tr></thead>
      <tbody>
        @for (r of page().items; track r.id) {
          <tr>
            <td><a class="mono" [routerLink]="['/pa/requests', r.id]"><b>{{ r.code }}</b></a>@if (r.priority === 'URGENT' && r.status !== 'COMPLETED' && r.status !== 'CANCELLED') { <span class="pill crit">URGENT</span> }</td><td class="mono">{{ r.synthetic_patient_id }}</td>
            <td>{{ r.payer }}<div class="muted small">{{ r.plan_id }}</div></td><td>{{ r.procedure_code }} {{ r.procedure_description }}</td>
            <td><app-badge [value]="r.status" /></td><td>{{ r.owner_id | userName: r.owner }}</td><td class="nowrap">{{ age(r.created_at) }}</td>
            <td style="white-space:nowrap">{{ r.sla_due_at | localTime }}</td><td><app-badge [value]="r.sla_state" /></td><td><app-badge [value]="r.readiness" /></td>
          </tr>
        }
      </tbody>
    </table>
    @if (!page().items.length) { <app-empty text="No requests match these filters" /> }</div>
    <app-pager [offset]="page().offset" [limit]="limit" [count]="page().items.length" [total]="page().total" (go)="load($event)" /></div>
    <p class="muted small">READY_FOR_STAFF_REVIEW means the checklist is complete. It never means payer approval.</p>`,
})
export class PaQueueComponent {
  private api = inject(PaApi);
  private users = inject(UsersService);
  private toast = inject(ToastService);
  private router = inject(Router);
  readonly statuses = ['RECEIVED', 'IN_REVIEW', 'PENDING_DOCUMENTATION', 'SUBMITTED_EXTERNALLY', 'PENDING_PAYER', 'COMPLETED', 'CANCELLED'];
  readonly readiness = ['READY_FOR_STAFF_REVIEW', 'INSUFFICIENT_EVIDENCE', 'POLICY_UNKNOWN', 'REVIEW_REQUIRED'];
  readonly limit = 25;
  f: PaFilter = this.blank();
  page = signal<Page<PaRequest>>({ items: [], total: null, limit: 25, offset: 0 });
  owners = signal<AppUser[]>([]);
  showNew = signal(false);
  draft: PaRequestCreate = this.blankDraft();
  dx = '';

  constructor() {
    // Filters can arrive in the link (e.g. from PA Overview cards): ?sla_state=, ?readiness=, ?status=
    const q = inject(ActivatedRoute).snapshot.queryParamMap;
    this.f.sla_state = q.get('sla_state') ?? '';
    this.f.readiness = (q.get('readiness') ?? '') as PaFilter['readiness'];
    this.f.status = (q.get('status') ?? '') as PaFilter['status'];
    this.users.forModule('PRIOR_AUTH').subscribe(u => this.owners.set(u));
    this.load(0);
  }
  private blank(): PaFilter { return { q: '', status: '', readiness: '', sla_state: '', owner_id: '', payer_id: '', procedure_code: '' }; }
  private blankDraft(): PaRequestCreate { return { synthetic_patient_id: 'SYN-PAT-', payer_id: '', plan_id: '', procedure_code: '', procedure_description: '', priority: 'STANDARD', owner_id: '' }; }
  reset() { this.f = this.blank(); this.load(0); }
  load(offset: number, fresh = false) {
    // "Open" spans several statuses and the API filters one status at a time, so read all matching requests and page here.
    if ((this.f.status as string) === 'OPEN') {
      allPages(o => this.api.list({ ...this.f, status: '', limit: PAGE, offset: o }, fresh)).subscribe(p => {
        const open = p.items.filter(r => OPEN_PA_STATUSES.includes(r.status));
        this.page.set({ items: open.slice(offset, offset + this.limit), total: open.length, limit: this.limit, offset });
      });
      return;
    }
    this.api.list({ ...this.f, limit: this.limit, offset }, fresh).subscribe(p => this.page.set(p));
  }

  validPatient() { return /^SYN-[A-Za-z0-9-]{2,40}$/.test(this.draft.synthetic_patient_id); }
  canCreate() { return this.validPatient() && !!this.draft.payer_id && !!this.draft.plan_id && this.draft.procedure_code.length >= 3; }
  create() {
    const body: PaRequestCreate = { ...this.draft, diagnosis_codes: this.dx.split(',').map(x => x.trim()).filter(Boolean), owner_id: this.draft.owner_id || undefined };
    this.api.create(body).subscribe(r => {
      this.toast.success(`${r.code} created`);
      this.draft = this.blankDraft(); this.dx = ''; this.showNew.set(false);
      this.router.navigate(['/pa/requests', r.id]);
    });
  }
  age(iso: string) {
    if (!iso) return '—';
    const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
    const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60);
    return d ? `${d}d ${h}h` : h ? `${h}h ${m % 60}m` : `${m}m`;
  }
}
