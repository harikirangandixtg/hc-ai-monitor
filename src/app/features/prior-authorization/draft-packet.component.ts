import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { BreadcrumbService } from '../../layout/breadcrumb';
import { PaApi } from '../../core/api/api.services';
import { DraftPacket, PaRequestDetail } from '../../core/models';
import { AuthService } from '../../core/auth/auth.service';
import { ToastService } from '../../shared/components/toast';
import { BadgeComponent, LoadingComponent, LocalTimePipe } from '../../shared/components/ui';

/**
 * Draft Packet Review: GET /pa/requests/{id}/draft-packet + GET /pa/requests/{id}.
 * v1.2.0 has no packet-review endpoint, so the review outcome is recorded on the request with
 * PATCH /pa/requests/{id} (notes, or status PENDING_DOCUMENTATION with a note when returned).
 * Always labelled DRAFT – STAFF REVIEW REQUIRED; there is no approve / deny / submit control.
 */
@Component({
  selector: 'app-draft-packet',
  standalone: true,
  imports: [FormsModule, RouterLink, BadgeComponent, LoadingComponent, LocalTimePipe],
  template: `
    @if (missing()) {
      <div class="card"><h2>No draft packet yet</h2><p class="muted">Prepare one from the request first. <a [routerLink]="['/pa/requests', id()]">Back to the request</a></p></div>
    } @else {
    @if (packet(); as p) {
      @if (d(); as d) {
        <div class="banner-draft row between wrap gap-10"><b style="font-size:16px;letter-spacing:.02em">DRAFT — STAFF REVIEW REQUIRED</b>
          <span class="small">Created {{ p.created_by ? 'by ' + p.created_by + ' · ' : '' }}{{ p.created_at | localTime }} · not submitted to any payer</span></div>
        <div class="grid two">
          <article class="card" style="padding:32px">
            <div class="lbl">Authorization packet · draft</div>
            <h1 style="font-size:22px;margin:6px 0 20px">{{ d.request.code }} · {{ d.request.procedure_description || d.request.procedure_code }} (CPT {{ d.request.procedure_code }})</h1>
            <h2>1. Request summary</h2><p class="lead">{{ p.content.summary || (d.request.synthetic_patient_id + ' · ' + d.request.payer + ' ' + d.request.plan_id) }}</p>
            <h2>2. Policy reference</h2>
            <p class="lead">@if (d.request.policy_id) { <span class="mono">{{ d.request.policy_id }}</span> v{{ d.request.policy_version }}@if (d.policy) { , effective {{ d.policy.effective_from }}. Source: {{ d.policy.source_label }}. } } @else { No matched policy. }</p>
            <h2>3. Criterion results</h2>
            <div class="table-wrap" style="margin-bottom:18px"><table>
              <thead><tr><th>Criterion</th><th>Outcome</th><th>Evidence</th></tr></thead>
              <tbody>@for (c of d.criteria; track c.criterion_id) { <tr><td>{{ c.criterion_id }} {{ c.text }}</td><td><app-badge [value]="c.outcome" /></td><td class="mono">{{ c.evidence_ids.join(', ') || '—' }}</td></tr> }</tbody>
            </table></div>
            <h2>4. Evidence references</h2>
            <ul>@for (e of d.evidence; track e.id) { <li><span class="mono">{{ e.evidence_type }}</span> {{ e.description }} · {{ e.evidence_date || 'no date' }}</li> }</ul>
            <h2>5. Outstanding items</h2>
            @if (p.content.outstanding_items.length) { <ul>@for (o of p.content.outstanding_items; track o) { <li>{{ o }}</li> }</ul> }
            @else { <p class="lead">None from the checklist. Staff must still verify every reference against source records.</p> }
            <p class="muted small divider">{{ p.content.disclaimer }}</p>
          </article>

          <div class="stack gap-16">
            <div class="card">
              <div class="card-head"><h2>Review controls</h2><app-badge [value]="p.status" /></div>
              @if (canReview()) {
                <div class="stack gap-10">
                  @for (c of checks; track c.label) { <label class="row gap-8"><input type="checkbox" [(ngModel)]="c.done" /> {{ c.label }}</label> }
                  <label class="field-label" for="rn">Reviewer notes</label>
                  <textarea id="rn" [(ngModel)]="notes" maxlength="1000" placeholder="Notes for the coordinator"></textarea>
                  <div class="row wrap gap-8">
                    <button type="button" class="btn" (click)="returnToCoordinator()" [disabled]="busy() || !notes.trim()">Return to coordinator</button>
                    <button type="button" class="btn pri" (click)="markReviewed()" [disabled]="busy() || !allChecked()">Mark reviewed</button>
                  </div>
                  <p class="muted small">Saved to the request's notes and workflow history (no packet-review endpoint in API v1.2.0).</p>
                </div>
              } @else { <p class="muted">Your role can view the packet but not record a review.</p> }
            </div>
            <div class="card" style="background:var(--bg)"><h2>What this screen will not do</h2>
              <ul><li>Approve or deny the request</li><li>Submit to a payer or clearinghouse</li><li>Show an “approved” status</li></ul></div>
          </div>
        </div>
      }
    } @else { <app-loading /> }
    }`,
})
export class DraftPacketComponent {
  id = input.required<string>();
  private api = inject(PaApi);
  private auth = inject(AuthService);
  private toast = inject(ToastService);
  private crumbs = inject(BreadcrumbService);
  d = signal<PaRequestDetail | null>(null);
  packet = signal<DraftPacket | null>(null);
  missing = signal(false);
  busy = signal(false);
  notes = '';
  checks = [
    { label: 'Policy version and effective date verified', done: false },
    { label: 'Each evidence reference checked against source', done: false },
    { label: 'No invented facts or citations in the summary', done: false },
  ];
  canReview = computed(() => this.auth.hasAnyRole(['ADMIN', 'PA_COORDINATOR']));

  constructor() { effect(() => this.load(this.id())); }
  load(id: string) {
    forkJoin([this.api.get(id), this.api.getDraftPacket(id)]).subscribe(([d, p]) => {
      this.d.set(d); this.packet.set(p ?? d.packets.at(-1) ?? null); this.missing.set(!this.packet());
      this.crumbs.setDetail({ label: d.request.code, link: `/pa/requests/${d.request.id}` }, { label: `Draft packet${this.packet() ? ' v' + this.packet()!.packet_version : ''}` });
    });
  }
  allChecked() { return this.checks.every(c => c.done); }
  markReviewed() {
    const v = this.packet()?.packet_version ?? 1;
    this.save({ notes: `Draft packet v${v} reviewed by ${this.auth.user()?.display_name}${this.notes.trim() ? ': ' + this.notes.trim() : ''}` }, 'Review recorded');
  }
  returnToCoordinator() {
    const v = this.packet()?.packet_version ?? 1;
    this.save({ status: 'PENDING_DOCUMENTATION', note: `Draft packet v${v} returned: ${this.notes.trim()}` }, 'Returned to coordinator');
  }
  private save(body: Parameters<PaApi['update']>[1], msg: string) {
    this.busy.set(true);
    this.api.update(this.d()!.request.id, body).subscribe({
      next: () => { this.busy.set(false); this.toast.success(msg); this.notes = ''; this.load(this.id()); },
      error: () => this.busy.set(false),
    });
  }
}
