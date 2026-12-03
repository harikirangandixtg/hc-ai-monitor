import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { InterfaceApi } from '../../core/api/api.services';
import { InterfaceCreate, InterfaceDef } from '../../core/models';
import { HasRoleDirective } from '../../core/rbac/rbac';
import { ToastService } from '../../shared/components/toast';
import { BadgeComponent, PageHeaderComponent } from '../../shared/components/ui';

/** Interface Registry: GET /interfaces?protocol=&health=, POST /interfaces (InterfaceCreate), PATCH /interfaces/{id} {enabled}. */
@Component({
  selector: 'app-interface-registry',
  standalone: true,
  imports: [FormsModule, HasRoleDirective, BadgeComponent, PageHeaderComponent],
  template: `
    <app-page-header kicker="Interface Monitoring" title="Interface Registry" subtitle="Monitored synthetic interfaces, owners and thresholds">
      <select aria-label="Protocol" style="width:auto" [(ngModel)]="protocol" (ngModelChange)="load()"><option value="">Protocol: All</option><option value="HL7_V2">HL7 v2</option><option value="FHIR_R4">FHIR R4</option><option value="REST">REST</option></select>
      <select aria-label="Health" style="width:auto" [(ngModel)]="health" (ngModelChange)="load()"><option value="">Health: All</option><option>HEALTHY</option><option>DEGRADED</option><option>DOWN</option><option>UNKNOWN</option></select>
      <button *appHasRole="['ADMIN', 'INTERFACE_SUPPORT']" type="button" class="btn pri" (click)="showForm.set(!showForm())">{{ showForm() ? 'Close' : 'Register interface' }}</button>
    </app-page-header>

    @if (showForm()) {
      <form class="card" (ngSubmit)="register()">
        <h2>Register a synthetic interface</h2>
        <div class="grid form">
          <div class="field"><label for="r1">Interface code</label><input id="r1" name="code" [(ngModel)]="draft.interface_code" placeholder="INT-NEW-QA" pattern="[A-Za-z0-9_-]{3,60}" required /></div>
          <div class="field"><label for="r2">Name</label><input id="r2" name="name" [(ngModel)]="draft.name" minlength="3" required /></div>
          <div class="field"><label for="r3">Protocol</label><select id="r3" name="protocol" [(ngModel)]="draft.protocol"><option value="HL7_V2">HL7 v2</option><option value="FHIR_R4">FHIR R4</option><option value="REST">REST</option></select></div>
          <div class="field"><label for="r7">Environment</label><select id="r7" name="env" [(ngModel)]="draft.environment"><option>QA</option><option>DEV</option></select></div>
          <div class="field"><label for="r4">Source label</label><input id="r4" name="src" [(ngModel)]="draft.source_label" /></div>
          <div class="field"><label for="r5">Target label</label><input id="r5" name="tgt" [(ngModel)]="draft.target_label" /></div>
          <div class="field"><label for="r6">Owner group</label><input id="r6" name="owner" [(ngModel)]="draft.owner_group" /></div>
        </div>
        <div class="row end mt-16"><button type="submit" class="btn pri" [disabled]="!valid()">Register</button></div>
      </form>
    }

    <div class="card flush"><div class="table-wrap"><table>
      <thead><tr><th>Interface</th><th>Protocol</th><th>Source → target</th><th>Env</th><th>Owner</th><th>Health</th><th>Thresholds</th><th>Enabled</th></tr></thead>
      <tbody>
        @for (i of list(); track i.id) {
          <tr><td><b class="mono">{{ i.code }}</b><div class="muted small">{{ i.name }}</div></td><td>{{ i.protocol }}</td><td>{{ i.source_label || '—' }} → {{ i.target_label || '—' }}</td>
            <td>{{ i.environment }}</td><td>{{ i.owner_group || '—' }}</td><td><app-badge [value]="i.health" /></td>
            <td class="mono small">{{ thresholds(i) }}</td>
            <td><label class="row gap-6"><input type="checkbox" [checked]="i.enabled" [disabled]="!canEdit" (change)="toggle(i, $any($event.target).checked)" [attr.aria-label]="'Enable ' + i.code" />{{ i.enabled ? 'On' : 'Off' }}</label></td></tr>
        } @empty { <tr><td colspan="8" class="muted">No interfaces</td></tr> }
      </tbody>
    </table></div></div>`,
})
export class InterfaceRegistryComponent {
  private api = inject(InterfaceApi);
  private toast = inject(ToastService);
  readonly canEdit = true; // API enforces RBAC (403 for roles without access)
  list = signal<InterfaceDef[]>([]);
  showForm = signal(false);
  protocol = ''; health = '';
  draft: InterfaceCreate = this.blank();

  constructor() { this.load(); }
  load() { this.api.list({ protocol: this.protocol, health: this.health }).subscribe(l => this.list.set(l)); }
  thresholds(i: InterfaceDef) {
    const flat = (o: object, p = ''): string[] => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? flat(v, `${p}${k}.`) : [`${p}${k}=${v}`]));
    return flat(i.thresholds ?? {}).join(' · ') || '—';
  }
  valid() { return /^[A-Za-z0-9_-]{3,60}$/.test(this.draft.interface_code) && this.draft.name.trim().length >= 3; }
  private blank(): InterfaceCreate { return { interface_code: '', name: '', protocol: 'REST', environment: 'QA', source_label: '', target_label: '', owner_group: 'Interface Support' }; }
  register() {
    this.api.create(this.draft).subscribe(d => { this.toast.success(`${d.code} registered`); this.draft = this.blank(); this.showForm.set(false); this.load(); });
  }
  toggle(i: InterfaceDef, enabled: boolean) {
    this.api.patch(i.id, { enabled }).subscribe({ next: () => { this.toast.success(`${i.code} ${enabled ? 'enabled' : 'disabled'}`); this.load(); }, error: () => this.load() });
  }
}
