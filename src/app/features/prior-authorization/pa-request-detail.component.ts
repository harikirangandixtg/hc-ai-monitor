import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Observable } from 'rxjs';
import { BreadcrumbService } from '../../layout/breadcrumb';
import { PaApi, UsersService } from '../../core/api/api.services';
import { AiAnalysis, AppUser, CriterionResult, DraftPacket, PaRequestDetail, PaStatus } from '../../core/models';
import { AuthService } from '../../core/auth/auth.service';
import { canOperateModule } from '../../core/rbac/rbac';
import { ToastService } from '../../shared/components/toast';
import { BadgeComponent, LoadingComponent, LocalTimePipe, UserNamePipe } from '../../shared/components/ui';
import { AiAnalysisComponent } from '../../shared/components/ai-analysis';

type PatchStatus = Exclude<PaStatus, 'RECEIVED'>;

/**
 * PA Request Detail: GET /pa/requests/{id}, PATCH {owner_id, status, notes, note}, POST /evidence, POST /evaluate,
 * POST /analyze, GET/POST /draft-packet, GET /pa/policies/{policy_id}/versions/{version}.
 */
@Component({
  selector: 'app-pa-request-detail',
  standalone: true,
  imports: [FormsModule, RouterLink, BadgeComponent, LoadingComponent, LocalTimePipe, UserNamePipe, AiAnalysisComponent],
  template: `
    @if (notFound()) {
      <div class="card"><h2>PA request not found</h2><p class="muted">No request matches “{{ id() }}”. <a routerLink="/pa/queue">Back to the work queue</a></p></div>
    } @else {
    @if (d(); as d) {
      <div class="grid two">
        <div class="stack gap-16" style="min-width:0">
          <div class="card flush">
            <div class="card-head"><h2>Evidence checklist · {{ d.request.code }}</h2>
              <div class="row gap-8"><app-badge [value]="d.request.readiness" />
                @if (canOperate()) { <button type="button" class="btn sm" (click)="evaluate()" [disabled]="busy()">Re-evaluate criteria</button> }</div>
            </div>
            @if (crit().length) {
              <div class="table-wrap"><table>
                <thead><tr><th>Criterion</th><th>Required evidence</th><th>Available evidence</th><th>Outcome</th></tr></thead>
                <tbody>
                  @for (c of crit(); track c.criterion_id) {
                    <tr [style.background]="c.outcome === 'MET' ? '' : '#fffaeb'">
                      <td><b class="mono">{{ c.criterion_id }}</b><div>{{ c.text || criterionText(c.criterion_id) }}</div></td>
                      <td class="mono small">{{ (c.required_evidence.length ? c.required_evidence : requiredFor(c.criterion_id)).join(', ') || '—' }}</td>
                      <td>
                        @for (id of c.evidence_ids; track id) { <div><span class="mono">{{ id }}</span> {{ evidenceById(id)?.description }}@if (evidenceById(id)?.evidence_date) { · {{ evidenceById(id)?.evidence_date }} }</div> }
                        @if (!c.evidence_ids.length) { <span class="tone-crit">None supplied</span> }
                      </td>
                      <td><app-badge [value]="c.outcome" /><div class="muted small">{{ c.reason }}</div></td>
                    </tr>
                  }
                </tbody>
              </table></div>
              @if (crit()[0].evaluated_at) { <p class="muted small" style="padding:0 20px 12px">Deterministic evaluation · {{ crit()[0].evaluated_at | localTime }}@if (d.request.policy_version) { · policy v{{ d.request.policy_version }} }</p> }
            } @else if (d.request.readiness === 'POLICY_UNKNOWN') {
              <div class="alert-box warn" style="margin:0 20px 20px">No matching payer policy (POLICY_UNKNOWN). Criteria cannot be evaluated; confirm the policy with the PA operations lead.</div>
            } @else {
              <p class="muted" style="padding:0 20px">Not evaluated yet. Use “Re-evaluate criteria”.</p>
            }

            <div style="padding:0 20px 16px">
              <div class="lbl" style="margin-top:8px">Evidence on file</div>
              <ul>@for (e of d.evidence; track e.id) { <li>@if (e.evidence_type) { <span class="mono">{{ e.evidence_type }}</span> · }{{ e.description || '—' }} · {{ e.evidence_date || 'no date' }} · {{ e.source_label || '—' }} <app-badge [value]="e.availability_status" /></li> } @empty { <li class="muted">None</li> }</ul>
            </div>
            @if (canOperate()) {
              <details style="padding:0 20px 20px"><summary style="cursor:pointer;font-weight:600">Attach evidence</summary>
                <form class="grid form mt-16" (ngSubmit)="attach()">
                  <div class="field"><label for="et">Evidence type</label><input id="et" name="et" list="etypes" [(ngModel)]="ev.evidence_type" minlength="2" maxlength="60" required />
                    <datalist id="etypes">@for (t of evidenceTypes(); track t) { <option [value]="t"></option> }</datalist></div>
                  <div class="field"><label for="es">Summary</label><input id="es" name="es" [(ngModel)]="ev.summary" maxlength="1000" /></div>
                  <div class="field"><label for="eo">Source</label><input id="eo" name="eo" [(ngModel)]="ev.source" maxlength="100" /></div>
                  <div class="field"><label for="dt">Evidence date</label><input id="dt" name="dt" type="date" [(ngModel)]="ev.date" /></div>
                  <div class="field"><label for="ea">Availability</label><select id="ea" name="ea" [(ngModel)]="ev.availability_status"><option>AVAILABLE</option><option>UNAVAILABLE</option></select></div>
                  <div class="field" style="justify-content:flex-end"><button type="submit" class="btn" [disabled]="ev.evidence_type.length < 2 || busy()">Attach</button></div>
                </form>
              </details>
            }
          </div>

          <div class="card ai">
            <div class="card-head"><h2>AI analysis</h2>
              @if (canOperate()) { <button type="button" class="btn sm" (click)="analyze()" [disabled]="analyzing()">{{ analyzing() ? 'Analyzing…' : (ai() ? 'Re-run AI analysis' : 'Run AI analysis') }}</button> }
            </div>
            <app-ai-analysis [analysis]="ai()" />
            @if (canOperate()) {
              <div class="row wrap gap-8 mt-16">
                <button type="button" class="btn" (click)="setStatus('PENDING_DOCUMENTATION', 'Documentation requested')" [disabled]="busy() || d.request.status === 'PENDING_DOCUMENTATION'">Request documentation</button>
                <button type="button" class="btn pri" (click)="createPacket()" [disabled]="busy()">{{ packet() ? 'Regenerate draft packet' : 'Prepare draft packet' }}</button>
              </div>
            }
          </div>
        </div>

        <div class="stack gap-16" style="min-width:0">
          <div class="card">
            <div class="card-head"><h2>Request</h2><app-badge [value]="d.request.sla_state" [label]="'SLA ' + d.request.sla_state" /></div>
            <dl class="kv">
              <dt>Request</dt><dd class="mono">{{ d.request.code }}@if (d.request.priority === 'URGENT') { <span class="pill" [class.crit]="d.request.status !== 'COMPLETED' && d.request.status !== 'CANCELLED'" title="Priority set when the request was created">URGENT</span> }</dd>
              <dt>Procedure</dt><dd>{{ d.request.procedure_code }} · {{ d.request.procedure_description || '—' }}</dd>
              <dt>Patient</dt><dd class="mono">{{ d.request.synthetic_patient_id }}</dd>
              <dt>Payer / plan</dt><dd>{{ d.request.payer }} · {{ d.request.plan_id }}</dd>
              <dt>Diagnosis</dt><dd class="mono">{{ d.request.diagnosis_codes.join(', ') || '—' }}</dd>
              <dt>Created</dt><dd>{{ d.request.created_at | localTime }}</dd>
              <dt>SLA due</dt><dd>{{ d.request.sla_due_at | localTime }}</dd>
              <dt>Status</dt><dd><app-badge [value]="d.request.status" /></dd>
              <dt>Coordinator</dt><dd>{{ d.request.owner_id | userName: d.request.owner }}</dd>
            </dl>
            @if (canOperate()) {
              <div class="grid form">
                <div class="field"><label for="ns">Move to status</label>
                  <select id="ns" [(ngModel)]="nextStatus">@for (s of statuses; track s) { <option [value]="s">{{ s }}</option> }</select></div>
                <div class="field"><label for="nn">Transition note @if (nextStatus === 'SUBMITTED_EXTERNALLY') { (required) }</label><input id="nn" [(ngModel)]="note" maxlength="1000" /></div>
                <div class="field"><label for="ow">Owner</label>
                  <select id="ow" [(ngModel)]="ownerId"><option value="">Unassigned</option>@for (u of owners(); track u.id) { <option [value]="u.id">{{ u.display_name }}</option> }</select></div>
              </div>
              <div class="row wrap gap-8 mt-16">
                <button type="button" class="btn sm" (click)="setStatus(nextStatus, note)" [disabled]="busy() || nextStatus === d.request.status || (nextStatus === 'SUBMITTED_EXTERNALLY' && !note.trim())">Update status</button>
                <button type="button" class="btn sm" (click)="saveOwner()" [disabled]="busy() || ownerId === (d.request.owner_id ?? '')">Save owner</button>
              </div>
            }
          </div>

          <div class="card">
            <div class="card-head"><h2>Policy</h2></div>
            @if (policy(); as p) {
              <dl class="kv">
                <dt>Policy</dt><dd><a class="mono" [routerLink]="['/pa/policies', p.id, 'versions', p.version]">{{ p.id }} · v{{ p.version }}</a></dd>
                <dt>Effective</dt><dd>{{ p.effective_from || '—' }} → {{ p.effective_to || 'open' }}</dd>
                <dt>Scope</dt><dd>{{ p.plan_scope.join(', ') || '—' }} · CPT {{ p.procedure_code }}</dd>
                <dt>Source</dt><dd>{{ p.source_label || '—' }}</dd>
                <dt>Verification</dt><dd><app-badge [value]="p.verification_status" /></dd>
              </dl>
            } @else { <p class="muted">No policy matched.</p> }
          </div>

          <div class="card">
            <h2>Linked alerts</h2>
            @for (a of d.linked_alerts; track a.id) {
              <div class="attempt" style="margin-bottom:8px">
                <div class="row between"><a class="mono" [routerLink]="['/alerts', a.id]"><b>{{ a.code }}</b></a><app-badge [value]="a.severity" /></div>
                <div>{{ a.title }} · <app-badge [value]="a.status" /></div>
                @if (a.email) { <div><app-badge [value]="a.email.status" [label]="'Email ' + a.email.status" /> <a [routerLink]="['/alerts', a.id]" class="small">Email history / resend</a></div> }
              </div>
            } @empty { <p class="muted">No alerts for this request.</p> }
          </div>

          <div class="card">
            <h2>Draft packet</h2>
            @if (packet(); as p) {
              <div class="row between"><a [routerLink]="['/pa/requests', d.request.id, 'packet']">Version {{ p.packet_version }} · {{ p.created_at | localTime }}</a><app-badge [value]="p.status" /></div>
            } @else { <p class="muted">No packet yet.</p> }
          </div>

          <div class="card">
            <h2>Workflow history</h2>
            <div class="timeline">
              @for (h of d.history; track h.id) {
                <div><b>{{ h.to_status }}</b> · {{ h.created_at | localTime }} · {{ h.actor | userName: '' : h.actor }}@if (h.note) { <div class="muted">{{ h.note }}</div> }</div>
              } @empty { <div class="muted">No transitions recorded.</div> }
            </div>
          </div>
        </div>
      </div>
    } @else { <app-loading /> }
    }`,
})
export class PaRequestDetailComponent {
  /** Route param: API id or request_code (falls back to a search). */
  id = input.required<string>();
  private api = inject(PaApi);
  private users = inject(UsersService);
  private auth = inject(AuthService);
  private toast = inject(ToastService);
  private router = inject(Router);
  private crumbs = inject(BreadcrumbService);

  d = signal<PaRequestDetail | null>(null);
  /** Results returned by the last Re-evaluate, used when the request detail does not include criteria results. */
  private evalResult = signal<{ id: string; items: CriterionResult[] } | null>(null);
  crit = computed(() => { const d = this.d(); if (!d) return []; if (d.criteria.length) return d.criteria; const e = this.evalResult(); return e && e.id === d.request.id ? e.items : []; });
  notFound = signal(false);
  private aiOverride = signal<AiAnalysis | null>(null);
  ai = computed(() => this.aiOverride() ?? this.d()?.ai_analysis ?? null);
  private policyOverride = signal<PaRequestDetail['policy']>(null);
  policy = computed(() => this.d()?.policy ?? this.policyOverride());
  packet = signal<DraftPacket | null>(null);
  owners = signal<AppUser[]>([]);
  busy = signal(false);
  analyzing = signal(false);
  nextStatus: PatchStatus = 'IN_REVIEW';
  note = '';
  ownerId = '';
  readonly statuses: PatchStatus[] = ['IN_REVIEW', 'PENDING_DOCUMENTATION', 'SUBMITTED_EXTERNALLY', 'PENDING_PAYER', 'COMPLETED', 'CANCELLED'];
  ev = { evidence_type: 'treatment_history', summary: '', source: 'EHR extract', date: new Date().toISOString().slice(0, 10), availability_status: 'AVAILABLE' as 'AVAILABLE' | 'UNAVAILABLE' };

  canOperate = computed(() => canOperateModule(this.auth.role(), 'PRIOR_AUTH'));
  /** Evidence types required by the matched policy, offered as suggestions. */
  evidenceTypes = computed(() => [...new Set((this.policy()?.criteria ?? []).flatMap(c => c.required_evidence).concat(['clinical_note', 'diagnosis', 'treatment_history', 'imaging_history', 'imaging_report', 'referral']))]);

  constructor() {
    this.users.forModule('PRIOR_AUTH').subscribe(u => this.owners.set(u));
    effect(() => { this.aiOverride.set(null); this.load(this.id()); });
  }

  load(id = this.d()?.request.id ?? this.id()) {
    this.api.get(id).subscribe({
      next: d => {
        this.notFound.set(false); this.d.set(d); this.crumbs.setDetail({ label: d.request.code }); this.ownerId = d.request.owner_id ?? '';
        this.nextStatus = d.request.status === 'RECEIVED' ? 'IN_REVIEW' : (d.request.status as PatchStatus);
        if (!d.policy && d.request.policy_id && d.request.policy_version) this.api.policy(d.request.policy_id, d.request.policy_version).subscribe(p => this.policyOverride.set(p));
        if (d.packets.length) this.packet.set(d.packets[d.packets.length - 1]); else this.api.getDraftPacket(d.request.id).subscribe(p => this.packet.set(p));
      },
      error: () => this.api.list({ q: id, limit: 5 }).subscribe(p => {
        const hit = p.items.find(r => r.code.toUpperCase() === id.toUpperCase() || r.id === id);
        if (hit && hit.id !== id) this.router.navigate(['/pa/requests', hit.id], { replaceUrl: true }); else this.notFound.set(true);
      }),
    });
  }

  evidenceById(id: string) { return this.d()?.evidence.find(e => e.id === id); }
  criterionText(id: string) { return this.policy()?.criteria.find(c => c.id === id)?.text ?? ''; }
  requiredFor(id: string) { return this.policy()?.criteria.find(c => c.id === id)?.required_evidence ?? []; }

  private run<T>(obs: Observable<T>, msg: string, after?: (v: T) => void) {
    this.busy.set(true);
    obs.subscribe({ next: v => { this.busy.set(false); this.toast.success(msg); if (after) after(v); else this.load(); }, error: () => this.busy.set(false) });
  }
  private rid() { return this.d()!.request.id; }
  evaluate() {
    const id = this.rid();
    this.busy.set(true);
    this.api.evaluate(id).subscribe({
      next: items => {
        this.busy.set(false);
        this.evalResult.set({ id, items });
        const met = items.filter(c => c.outcome === 'MET').length;
        this.toast.success(items.length ? `Criteria re-evaluated · ${met} of ${items.length} met` : 'Criteria re-evaluated');
        this.load();   // refresh readiness, alerts and history
      },
      error: () => this.busy.set(false),
    });
  }
  setStatus(status: PatchStatus, note: string) { this.run(this.api.update(this.rid(), { status, note: note.trim() || undefined }), `Status → ${status}`, () => { this.note = ''; this.load(); }); }
  saveOwner() { this.run(this.api.update(this.rid(), { owner_id: this.ownerId || undefined }), 'Owner updated'); }
  attach() {
    const e = this.ev;
    this.run(this.api.addEvidence(this.rid(), {
      evidence_type: e.evidence_type.trim(), summary: e.summary || undefined, source: e.source || undefined,
      evidence_date: e.date ? new Date(`${e.date}T00:00:00`).toISOString() : undefined, availability_status: e.availability_status,
    }), 'Evidence attached. Re-evaluate criteria to update the checklist.', () => { this.ev.summary = ''; this.load(); });
  }
  analyze() {
    this.analyzing.set(true);
    this.api.analyze(this.rid()).subscribe({ next: ai => { this.analyzing.set(false); this.aiOverride.set(ai); this.load(); }, error: () => this.analyzing.set(false) });
  }
  createPacket() {
    this.run(this.api.createDraftPacket(this.rid()), 'Draft packet created', () => this.router.navigate(['/pa/requests', this.rid(), 'packet']));
  }
}
