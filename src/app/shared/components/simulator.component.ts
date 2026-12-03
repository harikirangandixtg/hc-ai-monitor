import { Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { InterfaceApi, SimulationApi } from '../../core/api/api.services';
import { InterfaceDef, Scenario, ScenarioModule, SimulationResult } from '../../core/models';
import { HasRoleDirective } from '../../core/rbac/rbac';
import { BadgeComponent, PageHeaderComponent } from './ui';
import { ToastService } from './toast';

const STAGE_TONE: Record<string, string> = { EVENTS: 'info', RULES: 'ok', RULE: 'high', ALERT: 'high', PA: 'purple', AI: 'purple', EMAIL: 'blue' };
const TITLES: Record<ScenarioModule, string> = { INTERFACE: 'Interface Monitoring', PRIOR_AUTH: 'Prior Authorization', EMAIL: 'Email delivery' };

/**
 * Scenario Simulator for all three scenario groups:
 * POST /simulations/interface/{id} {interface_id, event_count, seed}, POST /simulations/pa/{id}, POST /simulations/email/{id};
 * POST /simulations/reset (Admin) reseeds the demo baseline.
 */
@Component({
  selector: 'app-simulator',
  standalone: true,
  imports: [FormsModule, RouterLink, HasRoleDirective, BadgeComponent, PageHeaderComponent],
  template: `
    <app-page-header [kicker]="title()" title="Scenario Simulator" subtitle="Replay the documented synthetic scenarios against the API">
      <button *appHasRole="['ADMIN']" type="button" class="btn" (click)="reset()" [disabled]="running()">Reset demo data</button>
    </app-page-header>
    <div class="grid two">
      <div class="card">
        <h2>Choose a scenario</h2>
        <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:10px">
          @for (s of scenarios(); track s.id) {
            <button type="button" class="scenario" [class.on]="s.id === selected()?.id" (click)="pick(s)">
              <div class="row between gap-6"><b class="mono">{{ s.id }}</b><app-badge [value]="s.severity" /></div>
              <div class="small" style="margin-top:6px;line-height:1.4">{{ s.name }}</div>
            </button>
          } @empty { <p class="muted">No {{ title() }} scenarios returned by GET /simulations/scenarios.</p> }
        </div>
      </div>
      <div class="stack gap-16">
        <div class="card">
          <h2>Run settings</h2>
          @if (selected(); as s) {
            @if (module() === 'INTERFACE') {
              <div class="grid form">
                <div class="field"><label for="t">Interface</label>
                  <select id="t" [(ngModel)]="interfaceId"><option value="">Scenario default</option>@for (i of interfaces(); track i.id) { <option [value]="i.id">{{ i.code }}</option> }</select></div>
                <div class="field"><label for="c">Event count (1–500)</label><input id="c" type="number" min="1" max="500" [(ngModel)]="count" /></div>
                <div class="field"><label for="seed">Random seed</label><input id="seed" type="number" [(ngModel)]="seed" /></div>
              </div>
            } @else { <p class="muted small">This scenario runs with its built-in synthetic data.</p> }
            <div class="row gap-8 mt-16"><button type="button" class="btn pri" (click)="run(s)" [disabled]="running()">{{ running() ? 'Running…' : 'Run ' + s.id }}</button></div>
            @if (s.expected) { <p class="muted small">Expected detection: {{ s.expected }}</p> }
          } @else { <p class="muted">Select a scenario.</p> }
        </div>
        <div class="card">
          <h2>Result</h2>
          @if (result(); as r) {
            <div class="stack gap-8">
              @for (st of r.steps; track $index) {
                <div class="row gap-10" style="align-items:flex-start"><span class="pill" [class]="'pill ' + tone(st.stage)" style="min-width:64px;text-align:center">{{ st.stage }}</span><span>{{ st.detail }}</span></div>
              }
            </div>
            <p class="small mt-16">Run <span class="mono">{{ r.run_id }}</span>@if (r.correlation_id) { · correlation <span class="mono">{{ r.correlation_id }}</span> }
              @if (r.alert_id) { · <a [routerLink]="['/alerts', r.alert_id]">Open alert</a> }</p>
          } @else { <p class="muted">No run yet.</p> }
        </div>
      </div>
    </div>`,
})
export class SimulatorComponent {
  /** From route data: INTERFACE, PRIOR_AUTH or EMAIL. */
  module = input<ScenarioModule>('INTERFACE');
  private api = inject(SimulationApi);
  private ifApi = inject(InterfaceApi);
  private toast = inject(ToastService);
  title = computed(() => TITLES[this.module()]);
  all = signal<Scenario[]>([]);
  interfaces = signal<InterfaceDef[]>([]);
  scenarios = computed(() => this.all().filter(s => s.module_code === this.module()));
  selected = signal<Scenario | null>(null);
  result = signal<SimulationResult | null>(null);
  running = signal(false);
  interfaceId = ''; count = 20; seed = 42;

  constructor() {
    this.api.scenarios().subscribe(s => { this.all.set(s); const first = this.scenarios()[0]; if (first) this.pick(first); });
    this.ifApi.list().subscribe({ next: l => this.interfaces.set(l), error: () => { /* optional */ } });
  }
  tone(stage: string) { return STAGE_TONE[stage] ?? 'info'; }
  pick(s: Scenario) {
    this.selected.set(s); this.count = s.default_count || 20; this.result.set(null);
    this.interfaceId = this.interfaces().find(i => i.code === s.default_target)?.id ?? '';
  }
  run(s: Scenario) {
    const kind = this.module() === 'INTERFACE' ? 'interface' : this.module() === 'PRIOR_AUTH' ? 'pa' : 'email';
    this.running.set(true);
    this.api.run(kind, s.id, { interface_id: this.interfaceId, event_count: this.count, seed: this.seed })
      .subscribe({ next: r => { this.result.set(r); this.running.set(false); }, error: () => this.running.set(false) });
  }
  reset() {
    this.running.set(true);
    this.api.reset().subscribe({ next: () => { this.running.set(false); this.result.set(null); this.toast.success('Demo data reset to the seeded baseline'); }, error: () => this.running.set(false) });
  }
}
