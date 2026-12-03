import { Directive, Input, TemplateRef, ViewContainerRef, effect, inject, signal } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../auth/auth.service';
import { Alert, EmailSummary, ModuleCode, Role } from '../models';
import { environment } from '../../../environments/environment';

export const ROLE_LABELS: Record<Role, string> = {
  ADMIN: 'Admin',
  INTERFACE_SUPPORT: 'Interface Support',
  PA_COORDINATOR: 'PA Coordinator',
  REVIEWER: 'Reviewer',
  READ_ONLY: 'Read Only',
};

/** Roles allowed into each workspace. Admin sees everything. */
export const MODULE_ROLES: Record<ModuleCode, Role[]> = {
  INTERFACE: ['ADMIN', 'INTERFACE_SUPPORT', 'REVIEWER', 'READ_ONLY'],
  PRIOR_AUTH: ['ADMIN', 'PA_COORDINATOR', 'REVIEWER', 'READ_ONLY'],
};

/** Roles that may change alert / PA workflow state. */
export const OPERATOR_ROLES: Role[] = ['ADMIN', 'INTERFACE_SUPPORT', 'PA_COORDINATOR'];

/** Module-scoped operator check (§8.3): Admin = all, Interface Support = INTERFACE, PA Coordinator = PRIOR_AUTH. */
export function canOperateModule(role: Role | null, module: ModuleCode): boolean {
  if (role === 'ADMIN') return true;
  if (role === 'INTERFACE_SUPPORT') return module === 'INTERFACE';
  if (role === 'PA_COORDINATOR') return module === 'PRIOR_AUTH';
  return false;
}

export interface ResendState { allowed: boolean; reason: string; cooldownRemaining: number; }

/**
 * Client-side mirror of the resend guardrails (§7.4, §8.3) used to enable/disable the button.
 * The API enforces the same rules and returns 403/409/429 if the UI is bypassed.
 */
export function resendState(role: Role | null, alert: Alert, email: EmailSummary | null, now = Date.now()): ResendState {
  const no = (reason: string, cooldownRemaining = 0): ResendState => ({ allowed: false, reason, cooldownRemaining });
  if (!email) return no('No email notification exists for this alert');
  if (!canOperateModule(role, alert.module_code)) return no('Your role cannot resend emails for this module');
  if (alert.status === 'CLOSED') return no('Alert is CLOSED');
  if (email.status === 'QUEUED' || email.status === 'SENDING' || email.status === 'RETRYING') return no('A send is already in progress');
  if (email.manual_resend_count >= environment.emailMaxManualResends) return no(`All ${environment.emailMaxManualResends} manual resends used`);
  if (email.last_resend_at) {
    const elapsed = (now - new Date(email.last_resend_at).getTime()) / 1000;
    const remaining = Math.ceil(environment.emailResendCooldownSeconds - elapsed);
    if (remaining > 0) return no('Cooldown active', remaining);
  }
  return { allowed: true, reason: 'Resend email', cooldownRemaining: 0 };
}

export const authGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  return auth.isAuthenticated() ? true : inject(Router).createUrlTree(['/login']);
};

/** Route guard: `canActivate: [roleGuard], data: { roles: [...] }` */
export const roleGuard: CanActivateFn = route => {
  const roles = (route.data?.['roles'] as Role[] | undefined) ?? [];
  const auth = inject(AuthService);
  return roles.length === 0 || auth.hasAnyRole(roles) ? true : inject(Router).createUrlTree(['/dashboard']);
};

/** Structural directive: `<button *appHasRole="['ADMIN']">` */
@Directive({ selector: '[appHasRole]', standalone: true })
export class HasRoleDirective {
  private tpl = inject(TemplateRef<unknown>);
  private vcr = inject(ViewContainerRef);
  private auth = inject(AuthService);
  private roles = signal<Role[]>([]);
  private shown = false;

  @Input() set appHasRole(roles: Role[]) { this.roles.set(roles); }

  constructor() {
    effect(() => {
      const ok = this.auth.hasAnyRole(this.roles());
      if (ok && !this.shown) { this.vcr.createEmbeddedView(this.tpl); this.shown = true; }
      if (!ok && this.shown) { this.vcr.clear(); this.shown = false; }
    });
  }
}
