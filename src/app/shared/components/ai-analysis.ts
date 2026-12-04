import { Component, input } from '@angular/core';
import { AiAnalysis } from '../../core/models';
import { BadgeComponent, LocalTimePipe } from './ui';

/** Renders the structured Foundry response (§6.3). AI output is shown as advisory text only. */
@Component({
  selector: 'app-ai-analysis',
  standalone: true,
  imports: [BadgeComponent, LocalTimePipe],
  template: `
    @if (analysis(); as a) {
      @if (a.status !== 'SUCCESS' || !a.output) {
        <div class="alert-box warn">AI analysis unavailable{{ a.error_message ? ': ' + a.error_message : '' }}. The alert and rules are unaffected.</div>
      } @else {
        <p class="lead">{{ a.output.summary }}</p>
        @if (a.output.observed_facts.length) {
          <div class="lbl">Observed facts</div>
          <ul>@for (f of a.output.observed_facts; track $index) { <li>{{ f }}</li> }</ul>
        }
        @if (a.output.possible_causes.length) {
          <div class="lbl">Possible causes (hypotheses)</div>
          <div class="stack gap-8 my-8">
            @for (c of a.output.possible_causes; track $index) {
              <div class="cause">
                <div><span>{{ c.cause }}</span>
                  @if (c.signals?.length) { <ul class="signals">@for (sg of c.signals; track $index) { <li>{{ sg }}</li> }</ul> }
                </div>
                <app-badge [value]="c.confidence" />
              </div>
            }
          </div>
        }
        @if (a.output.telemetry_evidence?.length) {
          <div class="lbl">Telemetry evidence</div>
          <ul class="telemetry">@for (t of a.output.telemetry_evidence; track $index) {
            <li><span>{{ t.label }}</span>@if (t.value) { <b>{{ t.value }}</b> }@if (t.source) { <span class="muted small">· {{ t.source === 'application_insights' ? 'Application Insights' : t.source === 'local_buffer' ? 'local buffer' : t.source }}</span> }</li>
          }</ul>
        }
        @if (a.output.impact) {
          <div class="lbl">Impact</div>
          <p class="impact">{{ a.output.impact }}</p>
        }
        @if (a.output.missing_items?.length) {
          <div class="lbl">Missing items</div>
          <ul>@for (m of a.output.missing_items; track $index) { <li class="mono">{{ m }}</li> }</ul>
        }
        @if (a.output.recommended_actions.length) {
          <div class="lbl">Recommended next steps</div>
          <ul>
            @for (r of a.output.recommended_actions; track $index) {
              <li>{{ r.action }} @if (r.requires_human_approval) { <span class="pill warn">needs approval</span> }</li>
            }
          </ul>
        }
        @if (a.output.unknowns.length) {
          <div class="lbl">Unknowns</div>
          <ul>@for (u of a.output.unknowns; track $index) { <li>{{ u }}</li> }</ul>
        }
        <p class="disclaimer divider"><b>Disclaimer:</b> {{ a.output.disclaimer }}</p>
      }
      <div class="muted small">@if (a.model_deployment) {{{ a.model_deployment }} · }prompt {{ a.prompt_version }}@if (a.latency_ms) { · {{ a.latency_ms }} ms } · {{ a.created_at | localTime }}</div>
    } @else {
      <div class="muted">No AI analysis yet.</div>
    }`,
})
export class AiAnalysisComponent {
  analysis = input<AiAnalysis | null>(null);
}
