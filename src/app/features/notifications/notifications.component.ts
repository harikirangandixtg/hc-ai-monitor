import { Component, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { AlertsApi, NotificationsApi } from '../../core/api/api.services';
import { allPages, PAGE } from '../../core/utils/paging';
import { NotificationListItem, Page } from '../../core/models';
import { AuthService } from '../../core/auth/auth.service';
import { canOperateModule } from '../../core/rbac/rbac';
import { errorMessage } from '../../core/api/normalizers';
import { newIdempotencyKey } from '../../core/utils/ids';
import { ToastService } from '../../shared/components/toast';
import { EmailHistoryComponent } from '../../shared/components/email';
import { BadgeComponent, EmptyStateComponent, LocalTimePipe, PageHeaderComponent, PagerComponent } from '../../shared/components/ui';

/** Email Notifications: GET /notifications?status=&module=&severity=&limit=&offset= */
@Component({
  selector: 'app-notifications',
  standalone: true,
  imports: [FormsModule, RouterLink, EmailHistoryComponent, BadgeComponent, EmptyStateComponent, LocalTimePipe, PageHeaderComponent, PagerComponent],
  template: `
    <app-page-header kicker="Operations overview" title="Email Notifications" subtitle="Every alert email and its SendGrid delivery state">
      <button type="button" class="btn" (click)="load(page().offset, true)">Refresh</button>
      <select aria-label="Module" style="width:auto" [(ngModel)]="f.module" (ngModelChange)="load(0)"><option value="">Module: All</option><option value="INTERFACE">Interface</option><option value="PRIOR_AUTH">Prior Auth</option></select>
      <select aria-label="Severity" style="width:auto" [(ngModel)]="f.severity" (ngModelChange)="load(0)"><option value="">Severity: All</option>@for (s of severities; track s) { <option [value]="s">{{ s }}</option> }</select>
      <select aria-label="Status" style="width:auto" [(ngModel)]="f.status" (ngModelChange)="load(0)"><option value="">Status: All</option><option value="FAILED_TODAY">Failed today (failed, bounced or dropped)</option>@for (s of statuses; track s) { <option [value]="s">{{ s }}</option> }</select>
    </app-page-header>
    <div class="card flush"><div class="table-wrap"><table>
      <thead><tr><th>Alert</th><th>Module</th><th>Severity</th><th>Subject</th><th>Recipient group</th><th>Status</th><th>Attempts</th><th>Manual resends</th><th>Last error</th><th>Created</th><th></th></tr></thead>
      <tbody>
        @for (n of page().items; track n.notification_id) {
          <tr>
            <td><a class="mono" [routerLink]="['/alerts', n.alert_id]">{{ n.alert_code || n.alert_id }}</a></td>
            <td>@if (n.module_code) { <app-badge [value]="n.module_code" /> }</td><td>@if (n.severity) { <app-badge [value]="n.severity" /> }</td>
            <td style="min-width:240px">{{ n.subject || '—' }}</td><td>{{ n.recipient_group || '—' }}</td><td><app-badge [value]="n.status" /></td>
            <td>{{ n.attempt_count }} / {{ n.max_retries }}</td><td>{{ n.manual_resend_count }}</td><td class="small">{{ n.last_error || '—' }}</td>
            <td style="white-space:nowrap">{{ n.created_at | localTime }}</td>
            <td><button type="button" class="btn sm" [attr.aria-expanded]="open() === n.notification_id" (click)="toggle(n)">{{ open() === n.notification_id ? 'Hide' : 'History' }}</button></td>
          </tr>
          @if (open() === n.notification_id) {
            <tr class="expand"><td colspan="11">
              <div class="grid two" style="padding:6px 4px 10px">
                <div><div class="lbl" style="margin-bottom:8px">Delivery attempts · GET /notifications/:id/attempts</div>
                  <app-email-history [notificationId]="n.notification_id" [refreshToken]="refresh()" /></div>
                <div>
                  @if (canResend(n)) {
                    <div class="lbl" style="margin-bottom:8px">Resend · POST /notifications/:id/resend</div>
                    <label for="rr" class="small">Reason</label>
                    <textarea id="rr" rows="3" [(ngModel)]="reason" placeholder="Why is this email being resent? (min 3 characters)"></textarea>
                    @if (resendError()) { <div class="alert-box error small" role="alert" style="margin-top:8px">{{ resendError() }}</div> }
                    <div class="row gap-8" style="margin-top:10px">
                      <button type="button" class="btn pri" [disabled]="busy() || reason.trim().length < 3" (click)="resend(n)">{{ busy() ? 'Sending…' : 'Resend email' }}</button>
                      <span class="muted small">Cooldown, manual-resend cap and in-flight checks are enforced by the API.</span>
                    </div>
                  } @else { <p class="muted small">Your role cannot resend emails for this module.</p> }
                </div>
              </div>
            </td></tr>
          }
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
  private alerts = inject(AlertsApi);
  constructor() {
    // ?status=FAILED_TODAY comes from the Dashboard's Email failures card.
    this.f.status = inject(ActivatedRoute).snapshot.queryParamMap.get('status') ?? '';
    this.load(0);
  }
  private auth = inject(AuthService);
  private toast = inject(ToastService);
  open = signal<string | null>(null);
  refresh = signal(0);
  busy = signal(false);
  resendError = signal('');
  reason = '';
  /** One Idempotency-Key per opened resend form: a double click or retry of the same submission is not sent twice. */
  private key = newIdempotencyKey();

  toggle(n: NotificationListItem) {
    this.open.set(this.open() === n.notification_id ? null : n.notification_id);
    this.reason = ''; this.resendError.set(''); this.key = newIdempotencyKey();
  }
  canResend(n: NotificationListItem) { return !!n.module_code && canOperateModule(this.auth.role(), n.module_code); }
  resend(n: NotificationListItem) {
    this.busy.set(true); this.resendError.set('');
    this.api.resend(n.notification_id, { reason: this.reason.trim() }, this.key).subscribe({
      next: a => {
        this.busy.set(false); this.reason = ''; this.key = newIdempotencyKey();
        this.toast.success(a ? `Resend accepted · attempt #${a.attempt_number} ${a.status}` : 'Resend accepted');
        this.refresh.update(v => v + 1); this.load(this.page().offset, true);
      },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.resendError.set(errorMessage(e.error, 'Resend failed').message); },
    });
  }
  load(offset: number, fresh = false) {
    if (this.f.status === 'FAILED_TODAY') {
      // Same rule as the Dashboard card: alerts created today whose latest email failed, bounced or was dropped.
      const today = new Date(); today.setHours(0, 0, 0, 0);
      const failed = ['FAILED', 'BOUNCED', 'DROPPED'];
      forkJoin([
        allPages(o => this.alerts.list({ date_from: today.toISOString(), module: this.f.module as never, severity: this.f.severity as never, limit: PAGE, offset: o }, fresh)),
        allPages(o => this.api.list({ module: this.f.module, severity: this.f.severity, limit: PAGE, offset: o }, fresh), n => n.notification_id),
      ]).subscribe(([a, n]) => {
        const keys = new Set(a.items.filter(x => failed.includes(x.email?.status ?? '')).flatMap(x => [x.id, x.code]));
        const rows = n.items.filter(x => keys.has(x.alert_id) || keys.has(x.alert_code ?? ''));
        this.page.set({ items: rows.slice(offset, offset + this.limit), total: rows.length, limit: this.limit, offset });
      });
      return;
    }
    this.api.list({ ...this.f, limit: this.limit, offset }, fresh).subscribe(p => this.page.set(p));
  }
}
