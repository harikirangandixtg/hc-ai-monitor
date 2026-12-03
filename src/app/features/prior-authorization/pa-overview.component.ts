import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AlertsApi, PaApi } from '../../core/api/api.services';
import { PaOverview } from '../../core/models';
import { BadgeComponent, LoadingComponent, LocalTimePipe, PageHeaderComponent } from '../../shared/components/ui';

/** PA Overview: computed from GET /pa/requests (limit 200) and GET /alerts?module=PRIOR_AUTH (no overview endpoint in v1.2.0). */
@Component({
  selector: 'app-pa-overview',
  standalone: true,
  imports: [RouterLink, BadgeComponent, LoadingComponent, LocalTimePipe, PageHeaderComponent],
  template: `
    <app-page-header kicker="Prior Authorization" title="PA Overview" subtitle="Synthetic requests, SLA risk and evidence readiness">
      <a class="btn pri" routerLink="/pa/queue">Open work queue</a>
    </app-page-header>
    @if (o(); as o) {
      <div class="grid kpis">
        <a class="card kpi" routerLink="/pa/queue" style="color:inherit"><div class="lbl">Total requests</div><div class="value">{{ o.total }}</div></a>
        <a class="card kpi" routerLink="/pa/queue" style="color:inherit"><div class="lbl">Pending</div><div class="value">{{ o.pending }}</div></a>
        <a class="card kpi" [routerLink]="'/pa/queue'" [queryParams]="{ sla_state: 'AT_RISK' }" style="color:inherit"><div class="lbl">SLA at risk</div><div class="value tone-warn">{{ o.sla_at_risk }}</div></a>
        <a class="card kpi" [routerLink]="'/pa/queue'" [queryParams]="{ sla_state: 'BREACHED' }" style="color:inherit"><div class="lbl">SLA breached</div><div class="value tone-crit">{{ o.sla_breached }}</div></a>
        <div class="card kpi"><div class="lbl">Missing evidence</div><div class="value">{{ o.missing_evidence }}</div></div>
        <div class="card kpi"><div class="lbl">Policy unknown</div><div class="value">{{ o.policy_unknown }}</div></div>
        <div class="card kpi"><div class="lbl">Ready for staff review</div><div class="value">{{ o.ready_for_review }}</div><div class="muted small">checklist complete, not approval</div></div>
      </div>
      <div class="card flush">
        <div class="card-head"><h2>Recent PA alerts</h2><a routerLink="/alerts">All alerts</a></div>
        <div class="table-wrap"><table>
          <thead><tr><th>Alert</th><th>Request</th><th>Severity</th><th>Title</th><th>Status</th><th>Email</th><th>Last seen</th></tr></thead>
          <tbody>
            @for (a of o.recent_alerts; track a.id) {
              <tr><td><a class="mono" [routerLink]="['/alerts', a.id]">{{ a.code }}</a></td><td><a class="mono" [routerLink]="['/pa/requests', a.source_entity_id]">{{ a.source_entity_id }}</a></td>
                <td><app-badge [value]="a.severity" /></td><td>{{ a.title }}</td><td><app-badge [value]="a.status" /></td>
                <td>@if (a.email) { <app-badge [value]="a.email.status" /> }</td><td>{{ a.last_seen_at | localTime }}</td></tr>
            }
          </tbody>
        </table></div>
      </div>
    } @else { <app-loading /> }`,
})
export class PaOverviewComponent {
  o = signal<PaOverview | null>(null);
  constructor() { inject(PaApi).overview(inject(AlertsApi)).subscribe(o => this.o.set(o)); }
}
