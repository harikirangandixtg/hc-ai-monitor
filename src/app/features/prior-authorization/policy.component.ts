import { Component, effect, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { BreadcrumbService } from '../../layout/breadcrumb';
import { PaApi } from '../../core/api/api.services';
import { PaPolicy } from '../../core/models';
import { BadgeComponent, LoadingComponent, PageHeaderComponent } from '../../shared/components/ui';

/** Synthetic policy library (GET /pa/policies). */
@Component({
  selector: 'app-policy-library',
  standalone: true,
  imports: [FormsModule, RouterLink, BadgeComponent, PageHeaderComponent],
  template: `
    <app-page-header kicker="Prior Authorization" title="Policy Library" subtitle="Synthetic, versioned payer policies with provenance">
      <form class="row gap-8" (ngSubmit)="load()">
        <input name="pid" aria-label="Payer ID" [(ngModel)]="f.payer_id" placeholder="Payer ID" style="width:150px" />
        <input name="cpt" aria-label="Procedure code" [(ngModel)]="f.procedure_code" placeholder="CPT" style="width:110px" />
        <input name="q" aria-label="Search" [(ngModel)]="f.q" placeholder="Search" style="width:180px" />
        <button class="btn" type="submit">Search</button>
      </form>
    </app-page-header>
    <div class="card flush"><div class="table-wrap"><table>
      <thead><tr><th>Policy</th><th>Version</th><th>Payer</th><th>Plan scope</th><th>CPT</th><th>Effective</th><th>Verification</th><th>Criteria</th></tr></thead>
      <tbody>
        @for (p of list(); track p.id + '-' + p.version) {
          <tr><td><a class="mono" [routerLink]="['/pa/policies', p.id, 'versions', p.version]">{{ p.id }}</a></td><td>v{{ p.version }}</td><td>{{ p.payer }}</td>
            <td>{{ p.plan_scope.join(', ') || '—' }}</td><td>{{ p.procedure_code }}</td><td>{{ p.effective_from }} → {{ p.effective_to || 'open' }}</td>
            <td><app-badge [value]="p.verification_status" /></td><td>{{ p.criteria.length }}</td></tr>
        } @empty { <tr><td colspan="8" class="muted">No policies</td></tr> }
      </tbody>
    </table></div></div>`,
})
export class PolicyLibraryComponent {
  private api = inject(PaApi);
  f = { payer_id: '', procedure_code: '', q: '' };
  list = signal<PaPolicy[]>([]);
  constructor() { this.load(); }
  load() { this.api.policies(this.f).subscribe(p => this.list.set(p)); }
}

/** Policy Detail (§8.5): ID/version, scope, effective dates, provenance and synthetic label. */
@Component({
  selector: 'app-policy-detail',
  standalone: true,
  imports: [RouterLink, BadgeComponent, LoadingComponent, PageHeaderComponent],
  template: `
    @if (p(); as p) {
      <app-page-header kicker="Prior Authorization · Policy" [title]="p.id + ' · v' + p.version" [subtitle]="p.payer + ' · CPT ' + p.procedure_code">
        <span class="pill warn">SYNTHETIC / DEMO</span><a class="btn" routerLink="/pa/policies">All policies</a>
      </app-page-header>
      <div class="grid two">
        <div class="card"><h2>Provenance</h2>
          <dl class="kv">
            <dt>Plan scope</dt><dd>{{ p.plan_scope.join(', ') }}</dd>
            <dt>Effective</dt><dd>{{ p.effective_from }} → {{ p.effective_to || 'open' }}</dd>
            <dt>Source</dt><dd>{{ p.source_label }}</dd>
            <dt>Reference</dt><dd class="mono">{{ p.source_reference }}</dd>
            <dt>Verification</dt><dd><app-badge [value]="p.verification_status" /></dd>
          </dl>
        </div>
        <div class="card flush"><div class="card-head"><h2>Criteria</h2></div><div class="table-wrap"><table>
          <thead><tr><th>ID</th><th>Criterion</th><th>Required evidence</th></tr></thead>
          <tbody>@for (c of p.criteria; track c.id) { <tr><td class="mono">{{ c.id }}</td><td>{{ c.text }}</td><td class="mono small">{{ c.required_evidence.join(', ') }}</td></tr> }</tbody>
        </table></div></div>
      </div>
    } @else { <app-loading /> }`,
})
export class PolicyDetailComponent {
  policyId = input.required<string>();
  version = input.required<string>();
  private api = inject(PaApi);
  p = signal<PaPolicy | null>(null);
  private crumbs = inject(BreadcrumbService);
  constructor() { effect(() => this.api.policy(this.policyId(), this.version()).subscribe(p => { this.p.set(p); this.crumbs.setDetail({ label: `${p.id} v${p.version}` }); })); }
}
