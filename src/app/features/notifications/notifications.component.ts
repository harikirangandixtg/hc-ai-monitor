import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { NotificationsApi } from '../../core/api/api.services';
import { NotificationListItem, Page } from '../../core/models';
import { BadgeComponent, EmptyStateComponent, LocalTimePipe, PageHeaderComponent, PagerComponent } from '../../shared/components/ui';

/** Email Notifications: GET /notifications?status=&module=&severity=&limit=&offset= */
@Component({
  selector: 'app-notifications',
  standalone: true,
  imports: [FormsModule, RouterLink, BadgeComponent, EmptyStateComponent, LocalTimePipe, PageHeaderComponent, PagerComponent],
  template: `
    <app-page-header kicker="Operations overview" title="Email Notifications" subtitle="Every alert email and its SendGrid delivery state">
      <button type="button" class="btn" (click)="load(page().offset, true)">Refresh</button>
      <select aria-label="Module" style="width:auto" [(ngModel)]="f.module" (ngModelChange)="load(0)"><option value="">Module: All</option><option value="INTERFACE">Interface</option><option value="PRIOR_AUTH">Prior Auth</option></select>
      <select aria-label="Severity" style="width:auto" [(ngModel)]="f.severity" (ngModelChange)="load(0)"><option value="">Severity: All</option>@for (s of severities; track s) { <option [value]="s">{{ s }}</option> }</select>
      <select aria-label="Status" style="width:auto" [(ngModel)]="f.status" (ngModelChange)="load(0)"><option value="">Status: All</option>@for (s of statuses; track s) { <option [value]="s">{{ s }}</option> }</select>
    </app-page-header>
    <div class="card flush"><div class="table-wrap"><table>
      <thead><tr><th>Alert</th><th>Module</th><th>Severity</th><th>Subject</th><th>Recipient group</th><th>Status</th><th>Attempts</th><th>Manual resends</th><th>Last error</th><th>Created</th></tr></thead>
      <tbody>
        @for (n of page().items; track n.notification_id) {
          <tr>
            <td><a class="mono" [routerLink]="['/alerts', n.alert_id]">{{ n.alert_code || n.alert_id }}</a></td>
            <td>@if (n.module_code) { <app-badge [value]="n.module_code" /> }</td><td>@if (n.severity) { <app-badge [value]="n.severity" /> }</td>
            <td style="min-width:240px">{{ n.subject || '—' }}</td><td>{{ n.recipient_group || '—' }}</td><td><app-badge [value]="n.status" /></td>
            <td>{{ n.attempt_count }} / {{ n.max_retries }}</td><td>{{ n.manual_resend_count }}</td><td class="small">{{ n.last_error || '—' }}</td>
            <td style="white-space:nowrap">{{ n.created_at | localTime }}</td>
          </tr>
        }
      </tbody>
    </table>
    @if (!page().items.length) { <app-empty text="No notifications" /> }</div>
    <app-pager [offset]="page().offset" [limit]="limit" [count]="page().items.length" [total]="page().total" (go)="load($event)" /></div>`,
})
export class NotificationsComponent {
  private api = inject(NotificationsApi);
  readonly severities = ['CRITICAL', 'HIGH', 'WARNING'];
  readonly statuses = ['QUEUED', 'SENDING', 'SENT', 'ACCEPTED', 'DELIVERED', 'DEFERRED', 'RETRYING', 'FAILED', 'BOUNCED', 'DROPPED', 'BLOCKED'];
  readonly limit = 50;
  f = { module: '', severity: '', status: '' };
  page = signal<Page<NotificationListItem>>({ items: [], total: null, limit: 50, offset: 0 });
  constructor() { this.load(0); }
  load(offset: number, fresh = false) { this.api.list({ ...this.f, limit: this.limit, offset }, fresh).subscribe(p => this.page.set(p)); }
}
