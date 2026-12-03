import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { forkJoin } from 'rxjs';
import { NotificationsApi } from '../../core/api/api.services';
import { NotificationRule, NotificationRuleSettings } from '../../core/models';
import { ToastService } from '../../shared/components/toast';
import { BadgeComponent, LoadingComponent, PageHeaderComponent } from '../../shared/components/ui';
import { environment } from '../../../environments/environment';

type EditableRule = NotificationRule & { recipients: string; dirty: boolean };
const SEVERITIES: NotificationRule['severity'][] = ['CRITICAL', 'HIGH', 'WARNING'];
const MODULES: NotificationRule['module_code'][] = ['INTERFACE', 'PRIOR_AUTH'];

/**
 * Notification Settings (Admin): GET /settings/notifications and one PATCH per changed module + severity rule
 * (OpenAPI SettingsPatch: module_code, severity, recipient_group, enabled, use_digest, escalation_minutes).
 */
@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [FormsModule, BadgeComponent, LoadingComponent, PageHeaderComponent],
  template: `
    <app-page-header kicker="Operations overview" title="Notification Settings" subtitle="Who is emailed for each module and severity, digest and escalation timing">
      <input aria-label="Test recipient" [(ngModel)]="testRecipient" style="width:260px" placeholder="approved test mailbox" />
      <button type="button" class="btn" (click)="sendTest()" [disabled]="!testRecipient">Send test email</button>
      <button type="button" class="btn pri" (click)="save()" [disabled]="saving() || !dirtyCount()">Save {{ dirtyCount() || '' }} change(s)</button>
    </app-page-header>

    @if (rules(); as rules) {
      <div class="card flush">
        <div class="card-head"><h2>Routing rules</h2><span class="muted small">Recipient groups: comma separated</span></div>
        <div class="table-wrap"><table>
          <thead><tr><th>Module</th><th>Severity</th><th>Enabled</th><th style="min-width:280px">Recipient group(s)</th><th>Digest</th><th>Escalate after (min)</th></tr></thead>
          <tbody>
            @for (r of rules; track r.module_code + r.severity) {
              <tr [style.background]="r.dirty ? '#fffaeb' : ''">
                <td><app-badge [value]="r.module_code" /></td><td><app-badge [value]="r.severity" /></td>
                <td><input type="checkbox" [attr.aria-label]="r.module_code + ' ' + r.severity + ' enabled'" [(ngModel)]="r.enabled" (ngModelChange)="r.dirty = true" /></td>
                <td><input [attr.aria-label]="r.module_code + ' ' + r.severity + ' recipients'" [(ngModel)]="r.recipients" (ngModelChange)="r.dirty = true" /></td>
                <td><input type="checkbox" [attr.aria-label]="r.module_code + ' ' + r.severity + ' digest'" [(ngModel)]="r.use_digest" (ngModelChange)="r.dirty = true" /></td>
                <td><input type="number" min="1" max="10080" style="width:110px" [attr.aria-label]="r.module_code + ' ' + r.severity + ' escalation'" [(ngModel)]="r.escalation_minutes" (ngModelChange)="r.dirty = true" /></td>
              </tr>
            }
          </tbody>
        </table></div>
        <p class="muted small" style="padding:12px 20px">INFO alerts never send email. Provider: {{ provider() }}.</p>
      </div>

      <div class="card">
        <h2>Delivery guardrails <span class="pill info">read only</span></h2>
        <dl class="kv">
          <dt>Auto retries</dt><dd>{{ g().max_auto_retries }} (transient errors only)</dd>
          <dt>Backoff</dt><dd>{{ g().backoff_minutes.join(' → ') || '1 → 5 → 15' }} min</dd>
          <dt>Manual resends</dt><dd>{{ g().max_manual_resends }} per alert</dd>
          <dt>Cooldown</dt><dd>{{ g().cooldown_seconds }} s</dd>
        </dl>
        <p class="muted small">Set in backend configuration and Key Vault, not on this screen.</p>
      </div>
    } @else { <app-loading /> }`,
})
export class SettingsComponent {
  private api = inject(NotificationsApi);
  private toast = inject(ToastService);
  rules = signal<EditableRule[] | null>(null);
  provider = signal('SendGrid');
  g = signal<NonNullable<NotificationRuleSettings['guardrails']>>({
    max_auto_retries: environment.emailMaxAutoRetries, backoff_minutes: [1, 5, 15],
    max_manual_resends: environment.emailMaxManualResends, cooldown_seconds: environment.emailResendCooldownSeconds,
  });
  saving = signal(false);
  testRecipient = '';

  constructor() { this.load(); }

  dirtyCount() { return (this.rules() ?? []).filter(r => r.dirty).length; }

  load() {
    this.api.settings().subscribe(s => {
      this.provider.set(s.provider);
      if (s.guardrails) this.g.set(s.guardrails);
      // Show every module × severity row, even ones the API has not stored yet.
      const rows: EditableRule[] = [];
      for (const m of MODULES) for (const sev of SEVERITIES) {
        const r = s.rules.find(x => x.module_code === m && x.severity === sev)
          ?? { module_code: m, severity: sev, recipient_group: [], enabled: false, use_digest: sev === 'WARNING', escalation_minutes: null };
        rows.push({ ...r, recipients: r.recipient_group.join(', '), dirty: false });
      }
      this.rules.set(rows);
    });
  }

  save() {
    const changed = (this.rules() ?? []).filter(r => r.dirty);
    this.saving.set(true);
    forkJoin(changed.map(r => this.api.patchRule({ ...r, recipient_group: r.recipients.split(',').map(x => x.trim()).filter(Boolean) }))).subscribe({
      next: () => { this.saving.set(false); this.toast.success(`${changed.length} rule(s) saved`); this.load(); },
      error: () => this.saving.set(false),
    });
  }

  sendTest() { this.api.sendTest(this.testRecipient).subscribe(() => this.toast.success('Test email requested')); }
}
