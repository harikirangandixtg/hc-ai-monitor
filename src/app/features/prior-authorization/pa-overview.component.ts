import { Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { NgTemplateOutlet } from '@angular/common';
import { AlertsApi, PaApi } from '../../core/api/api.services';
import { PaOverview } from '../../core/models';
import { BadgeComponent, InfoTipComponent, LoadingComponent, LocalTimePipe, PageHeaderComponent } from '../../shared/components/ui';

interface Card { label: string; value: number; sub: string; info: string; tone?: string; query?: Record<string, string>; }

/** PA Overview: counted from every PA request (GET /pa/requests, all pages) and the latest GET /alerts?module=PRIOR_AUTH. */
@Component({
  selector: 'app-pa-overview',
  standalone: true,
  imports: [RouterLink, NgTemplateOutlet, BadgeComponent, InfoTipComponent, LoadingComponent, LocalTimePipe, PageHeaderComponent],
  template: `
    <app-page-header kicker="Prior Authorization" title="PA Overview" subtitle="Requests, deadlines and evidence readiness">
      <button type="button" class="btn" (click)="load(true)">Refresh</button>
      <a class="btn pri" routerLink="/pa/queue">Open work queue</a>
    </app-page-header>
    @if (o(); as o) {
      <h3 class="section-title">Requests &amp; deadlines</h3>
      <div class="grid kpis four">
        @for (c of requestCards(o); track c.label) { <ng-container *ngTemplateOutlet="card; context: { $implicit: c, last: $last }" /> }
      </div>
      <h3 class="section-title">Evidence readiness<app-info text="After Re-evaluate criteria, each request is checked against its payer policy and gets one readiness result. These four cards add up to the requests that have been evaluated." /></h3>
      <div class="grid kpis four">
        @for (c of readinessCards(o); track c.label) { <ng-container *ngTemplateOutlet="card; context: { $implicit: c, last: $last }" /> }
      </div>

      <ng-template #card let-c let-last="last">
        <div class="card kpi clickable-card" role="link" tabindex="0" (click)="open(c)" (keydown.enter)="open(c)">
          <div class="lbl">{{ c.label }}<app-info [text]="c.info" [align]="last ? 'left' : 'right'" /></div>
          <div class="value" [class]="'value ' + (c.tone ?? '')">{{ c.value }}</div>
          <div class="muted sub">{{ c.sub }}</div>
        </div>
      </ng-template>

      <div class="card flush">
        <div class="card-head"><h2>Recent PA alerts<app-info text="The latest Prior Authorization alerts. They come from two places: Re-evaluate criteria (missing evidence, no matching policy, evidence conflict) and the SLA check every 5 minutes (at risk, breached)." /></h2>
          <a routerLink="/alerts" [queryParams]="{ module: 'PRIOR_AUTH' }">All PA alerts</a></div>
        <div class="table-wrap"><table>
          <thead><tr><th>Alert</th><th>Request</th><th>Severity</th><th>Title</th><th>Status</th><th>Email</th><th>Last seen</th></tr></thead>
          <tbody>
            @for (a of o.recent_alerts; track a.id) {
              <tr><td><a class="mono" [routerLink]="['/alerts', a.id]">{{ a.code }}</a></td><td><a class="mono" [routerLink]="['/pa/requests', a.source_entity_id]">{{ a.source_entity_id }}</a></td>
                <td><app-badge [value]="a.severity" /></td><td>{{ a.title }}</td><td><app-badge [value]="a.status" /></td>
                <td>@if (a.email) { <app-badge [value]="a.email.status" /> }</td><td>{{ a.last_seen_at | localTime }}</td></tr>
            } @empty { <tr><td colspan="7" class="muted">No PA alerts yet</td></tr> }
          </tbody>
        </table></div>
      </div>
    } @else { <app-loading /> }`,
  styles: [`.section-title { margin: 4px 0 -4px; font-size: 13px; font-weight: 600; color: #475467; text-transform: uppercase; letter-spacing: .04em; display: flex; align-items: center; }
    .grid.kpis.four { grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); }`],
})
export class PaOverviewComponent {
  private api = inject(PaApi);
  private alerts = inject(AlertsApi);
  private router = inject(Router);
  o = signal<PaOverview | null>(null);
  constructor() { this.load(); }
  load(fresh = false) { this.api.overview(this.alerts, fresh).subscribe(o => this.o.set(o)); }
  open(c: Card) { this.router.navigate(['/pa/queue'], { queryParams: c.query }); }

  requestCards(o: PaOverview): Card[] {
    return [
      { label: 'Total requests', value: o.total, sub: 'all prior authorization requests',
        info: 'Every prior authorization request in the system, in any status.' },
      { label: 'Open', value: o.pending, sub: 'still being worked on', query: { status: 'OPEN' },
        info: 'Requests that are received, in review, waiting for documents or waiting on the payer. Not counted: submitted externally, completed and cancelled.' },
      { label: 'Deadline at risk', value: o.sla_at_risk, tone: 'tone-warn', sub: 'close to the SLA deadline', query: { sla_state: 'AT_RISK' },
        info: 'Open requests close to their SLA deadline. The SLA check runs every 5 minutes and raises a WARNING alert for each one.' },
      { label: 'Deadline breached', value: o.sla_breached, tone: 'tone-crit', sub: 'past the SLA deadline', query: { sla_state: 'BREACHED' },
        info: 'Open requests already past their SLA deadline. The SLA check raises a HIGH alert for each one.' },
    ];
  }
  readinessCards(o: PaOverview): Card[] {
    return [
      { label: 'Missing evidence', value: o.missing_evidence, tone: 'tone-crit', sub: 'documents the policy asks for are missing', query: { readiness: 'INSUFFICIENT_EVIDENCE' },
        info: 'The payer policy needs evidence the request does not have yet (for example therapy history or imaging). Attach it, then Re-evaluate criteria.' },
      { label: 'No matching policy', value: o.policy_unknown, tone: 'tone-warn', sub: 'no payer policy found for this procedure', query: { readiness: 'POLICY_UNKNOWN' },
        info: 'No payer policy in the Policy Library matches this payer, plan and procedure, so the criteria cannot be checked.' },
      { label: 'Needs review', value: o.needs_review, sub: 'conflicting or unclear evidence', query: { readiness: 'REVIEW_REQUIRED' },
        info: 'The checks found something a person must look at, such as conflicting evidence.' },
      { label: 'Ready for staff review', value: o.ready_for_review, tone: 'tone-ok', sub: 'checklist complete, not an approval', query: { readiness: 'READY_FOR_STAFF_REVIEW' },
        info: 'All policy criteria are met by the evidence on file. Staff can prepare the packet. This is not a payer approval.' },
    ];
  }
}
