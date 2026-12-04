import { Component, DestroyRef, computed, effect, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { interval } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import { Alert, EmailAttempt, EmailSummary } from '../../core/models';
import { AuthService } from '../../core/auth/auth.service';
import { resendState } from '../../core/rbac/rbac';
import { AlertsApi, NotificationsApi } from '../../core/api/api.services';
import { errorMessage } from '../../core/api/normalizers';
import { mmss, newIdempotencyKey } from '../../core/utils/ids';
import { BadgeComponent, LocalTimePipe, UserNamePipe } from './ui';
import { environment } from '../../../environments/environment';
import { ToastService } from './toast';

/** Ticks every second so cooldown countdowns stay live. */
function nowSignal() {
  const now = signal(Date.now());
  interval(1000).pipe(takeUntilDestroyed(inject(DestroyRef))).subscribe(() => now.set(Date.now()));
  return now;
}

/**
 * Resend Email button with RBAC + guardrail state (§8.3). Shows a live cooldown countdown and a
 * permission tooltip when disabled. Emits `open` so the parent shows the confirmation dialog.
 */
@Component({
  selector: 'app-resend-button',
  standalone: true,
  template: `
    @if (state().cooldownRemaining > 0) {
      <button type="button" class="btn" disabled [title]="state().reason">Resend in {{ countdown() }}</button>
    } @else {
      <button type="button" class="btn" [disabled]="!state().allowed" [title]="state().reason" (click)="open.emit()">Resend Email</button>
    }`,
})
export class ResendButtonComponent {
  alert = input.required<Alert>();
  email = input.required<EmailSummary | null>();
  open = output<void>();
  private auth = inject(AuthService);
  private now = nowSignal();
  state = computed(() => resendState(this.auth.role(), this.alert(), this.email(), this.now()));
  countdown = computed(() => mmss(this.state().cooldownRemaining));
}

/**
 * ResendEmailConfirmDialogComponent (§8.3). Generates ONE Idempotency-Key per dialog so double clicks
 * or retries of the same confirmation cannot send twice.
 */
@Component({
  selector: 'app-resend-dialog',
  standalone: true,
  imports: [FormsModule, BadgeComponent],
  template: `
    <div class="overlay" (click)="cancel.emit()">
      <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="resendTitle" (click)="$event.stopPropagation()">
        <h2 id="resendTitle">Resend alert email?</h2>
        <p class="muted small">This sends a new SendGrid email for an existing alert. Your name and reason are recorded in the audit log.</p>
        <dl class="kv">
          <dt>Alert</dt><dd><b class="mono">{{ alert().code }}</b> · <app-badge [value]="alert().module_code" /> <app-badge [value]="alert().severity" /></dd>
          <dt>Recipients</dt><dd class="mono">{{ recipients().join(', ') || 'Original recipient group' }}</dd>
          <dt>Last delivery</dt><dd><app-badge [value]="email().status" /> · attempt #{{ email().attempt_count }}</dd>
          <dt>Last error</dt><dd>{{ email().last_error || 'None' }}</dd>
          <dt>Manual resends</dt><dd><b>{{ email().manual_resend_count }} of {{ max }}</b> used · {{ cooldown }} s cooldown after this</dd>
        </dl>
        <label for="resendReason" class="field-label">Reason for resend (required)</label>
        <textarea id="resendReason" rows="3" [(ngModel)]="reason" maxlength="500" placeholder="e.g. On-call engineer did not receive the original email"></textarea>
        @if (error()) { <div class="alert-box error" role="alert">{{ error() }}</div> }
        <div class="row end gap-8 mt-16">
          <button type="button" class="btn" (click)="cancel.emit()" [disabled]="busy()">Cancel</button>
          <button type="button" class="btn pri" (click)="confirm()" [disabled]="busy() || reason.trim().length < 5">
            {{ busy() ? 'Sending…' : 'Confirm & Send Email' }}
          </button>
        </div>
      </div>
    </div>`,
})
export class ResendEmailConfirmDialogComponent {
  alert = input.required<Alert>();
  email = input.required<EmailSummary>();
  recipients = input<string[]>([]);
  done = output<EmailAttempt | null>();
  cancel = output<void>();

  private api = inject(AlertsApi);
  private toast = inject(ToastService);
  private readonly idempotencyKey = newIdempotencyKey();
  readonly max = environment.emailMaxManualResends;
  readonly cooldown = environment.emailResendCooldownSeconds;
  reason = '';
  busy = signal(false);
  error = signal('');

  confirm() {
    this.busy.set(true);
    this.error.set('');
    this.api.resend(this.alert().id, { reason: this.reason.trim() }, this.idempotencyKey).subscribe({
      next: a => { this.toast.success(a ? `Resend accepted · attempt #${a.attempt_number} ${a.status}` : 'Resend accepted'); this.done.emit(a); },
      error: (e: HttpErrorResponse) => {
        const err = errorMessage(e.error, 'Resend failed');
        this.error.set(`${e.status} ${err.code ? err.code + ': ' : ''}${err.message}${err.retryAfter ? ` (retry in ${err.retryAfter} s)` : ''}`);
        this.busy.set(false);
      },
    });
  }
}

/** Email Delivery History panel (§8.2, §19.7). Polls while a send is still in flight. */
@Component({
  selector: 'app-email-history',
  standalone: true,
  imports: [BadgeComponent, LocalTimePipe, UserNamePipe],
  template: `
    <div class="stack gap-10">
      @for (a of attempts(); track a.id) {
        <div class="attempt">
          <div class="row between wrap gap-8">
            <b>#{{ a.attempt_number }} · {{ a.trigger_type }}</b>
            <app-badge [value]="a.status" />
          </div>
          <div class="muted small">{{ a.initiated_by | userName: '' : 'system worker' }} · queued {{ a.queued_at | localTime:'time' }}
            @if (a.accepted_at) { · accepted {{ a.accepted_at | localTime:'time' }} }
            @if (a.delivered_at) { · delivered {{ a.delivered_at | localTime:'time' }} }
          </div>
          <div class="small">To {{ a.recipients.join(', ') }}</div>
          @if (a.resend_reason) { <div class="small">Reason: {{ a.resend_reason }}</div> }
          <div class="mono small">
            {{ a.provider }} @if (a.api_status_code) { · HTTP {{ a.api_status_code }} }
            @if (a.provider_message_id) { · {{ a.provider_message_id }} }
            @if (a.error_message) { · {{ a.error_message }} @if (a.is_transient) { (transient) } }
          </div>
        </div>
      } @empty { <div class="muted small">No delivery attempts yet.</div> }
    </div>`,
})
export class EmailHistoryComponent {
  /** GET /alerts/{alertId}/email-attempts, or GET /notifications/{notificationId}/attempts when notificationId is set (v1.4). */
  alertId = input<string>('');
  notificationId = input<string>('');
  refreshToken = input(0);
  private api = inject(AlertsApi);
  private notifApi = inject(NotificationsApi);
  attempts = signal<EmailAttempt[]>([]);

  constructor() {
    effect(() => { this.refreshToken(); this.load(); });
    // While a send is in flight, poll the API directly (bypassing the cache) until the webhook settles it.
    interval(5000).pipe(takeUntilDestroyed()).subscribe(() => {
      if (this.attempts().some(a => ['QUEUED', 'SENDING', 'ACCEPTED', 'PROCESSED', 'DEFERRED'].includes(a.status))) this.load(true);
    });
  }
  private load(poll = false) {
    const nid = this.notificationId(), aid = this.alertId();
    if (!nid && !aid) return;
    (nid ? this.notifApi.attempts(nid, poll) : this.api.attempts(aid, poll)).subscribe(a => this.attempts.set(a));
  }
}
