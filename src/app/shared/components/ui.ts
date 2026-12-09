import { Component, Input, Pipe, PipeTransform, input, output } from '@angular/core';
import { DatePipe } from '@angular/common';

/**
 * Maps every status / severity value in Appendix A (plus SendGrid statuses) to a colour class.
 * READY_FOR_STAFF_REVIEW deliberately uses the neutral-positive "teal" tone, never an "approved" green (§8.5).
 */
const TONE: Record<string, string> = {
  CRITICAL: 'crit', HIGH: 'high', WARNING: 'warn', INFO: 'info',
  OPEN: 'high', REOPENED: 'high', ACKNOWLEDGED: 'blue', INVESTIGATING: 'warn', RESOLVED: 'ok', CLOSED: 'info',
  HEALTHY: 'ok', DEGRADED: 'high', DOWN: 'crit', UNKNOWN: 'info',
  SUCCESS: 'ok', ERROR: 'crit', VALIDATION_FAILED: 'warn', TIMEOUT: 'crit',
  MET: 'ok', NOT_MET: 'crit', NOT_APPLICABLE: 'info',
  READY_FOR_STAFF_REVIEW: 'teal', INSUFFICIENT_EVIDENCE: 'high', POLICY_UNKNOWN: 'crit', REVIEW_REQUIRED: 'warn',
  ON_TRACK: 'ok', AT_RISK: 'warn', BREACHED: 'crit',
  RECEIVED: 'info', IN_REVIEW: 'blue', PENDING_DOCUMENTATION: 'warn', SUBMITTED_EXTERNALLY: 'purple', PENDING_PAYER: 'info', COMPLETED: 'info', CANCELLED: 'info',
  QUEUED: 'blue', SENDING: 'blue', SENT: 'ok', ACCEPTED: 'blue', PROCESSED: 'blue', DELIVERED: 'ok', DEFERRED: 'warn',
  RETRYING: 'warn', BLOCKED: 'info', FAILED: 'crit', BOUNCED: 'crit', DROPPED: 'crit',
  INTERFACE: 'blue', PRIOR_AUTH: 'purple', REJECTED: 'crit',
  INITIAL: 'info', AUTO_RETRY: 'info', MANUAL_RESEND: 'purple',
  DRAFT: 'warn', RETURNED: 'high', REVIEWED: 'teal', VERIFIED: 'ok', STALE: 'warn', UNVERIFIED: 'warn',
  AVAILABLE: 'ok', MISSING: 'crit', INCOMPLETE: 'warn',
  LOW: 'info', MEDIUM: 'high',
};

@Component({
  selector: 'app-badge',
  standalone: true,
  template: `<span class="pill" [class]="'pill ' + tone()" [title]="label() || value()">{{ label() || value() }}</span>`,
})
export class BadgeComponent {
  value = input.required<string>();
  label = input<string>('');
  tone() { return TONE[this.value()] ?? 'info'; }
}

@Component({
  selector: 'app-page-header',
  standalone: true,
  template: `
    <div class="page-head">
      <div>
        @if (kicker) { <div class="lbl">{{ kicker }}</div> }
        <h1>{{ title }}</h1>
        @if (subtitle) { <p class="muted">{{ subtitle }}</p> }
      </div>
      <div class="row gap-8 wrap"><ng-content /></div>
    </div>`,
})
export class PageHeaderComponent {
  @Input() kicker = '';
  @Input({ required: true }) title = '';
  @Input() subtitle = '';
}

/** UTC → user's local time, no timezone suffix (team preference). */
@Pipe({ name: 'localTime', standalone: true })
export class LocalTimePipe implements PipeTransform {
  private dp = new DatePipe('en-GB');
  transform(v: string | null | undefined, mode: 'datetime' | 'time' | 'date' = 'datetime'): string {
    if (!v) return '—';
    const fmt = mode === 'time' ? 'HH:mm:ss' : mode === 'date' ? 'dd MMM yyyy' : 'dd MMM, HH:mm';
    return this.dp.transform(v, fmt) ?? '—';
  }
}

@Component({
  selector: 'app-empty',
  standalone: true,
  template: `<div class="empty">{{ text }}</div>`,
})
export class EmptyStateComponent { @Input() text = 'Nothing to show'; }

@Component({
  selector: 'app-loading',
  standalone: true,
  template: `<div class="loader" role="status" aria-live="polite"><span class="spinner" aria-hidden="true"></span>Loading…</div>`,
})
export class LoadingComponent {}

import { inject } from '@angular/core';
import { UsersService } from '../../core/api/api.services';

/** Resolves owner_id / actor_id to a display name using GET /auth/users (cached). */
@Pipe({ name: 'userName', standalone: true, pure: false })
export class UserNamePipe implements PipeTransform {
  private users = inject(UsersService);
  constructor() { this.users.forModule().subscribe(); }
  transform(id: string | null | undefined, name?: string | null, fallback = 'Unassigned'): string {
    return name || this.users.name(id, fallback);
  }
}

/** Prev / next pager for limit + offset APIs. Emits the new offset. */
@Component({
  selector: 'app-pager',
  standalone: true,
  template: `
    <div class="row between wrap gap-8 small" style="padding:10px 16px">
      <span class="muted">{{ from() }}–{{ offset + count }}@if (total !== null) { of {{ total }} }</span>
      <div class="row gap-8">
        <button type="button" class="btn sm" [disabled]="offset === 0" (click)="go.emit(Math.max(0, offset - limit))">Previous</button>
        <button type="button" class="btn sm" [disabled]="!hasNext()" (click)="go.emit(offset + limit)">Next</button>
      </div>
    </div>`,
})
export class PagerComponent {
  @Input() offset = 0;
  @Input() limit = 50;
  @Input() count = 0;
  @Input() total: number | null = null;
  go = output<number>();
  readonly Math = Math;
  from() { return this.count ? this.offset + 1 : 0; }
  hasNext() { return this.total !== null ? this.offset + this.count < this.total : this.count === this.limit; }
}

/** Small ⓘ icon; hover or focus shows a plain-language explanation. Safe inside links (does not navigate). */
@Component({
  selector: 'app-info',
  standalone: true,
  template: `<span class="info-tip" tabindex="0" role="note" [attr.aria-label]="text()" (click)="$event.preventDefault(); $event.stopPropagation()">i<span class="info-pop" [class.left]="align() === 'left'">{{ text() }}</span></span>`,
})
export class InfoTipComponent {
  text = input.required<string>();
  align = input<'right' | 'left'>('right');
}
