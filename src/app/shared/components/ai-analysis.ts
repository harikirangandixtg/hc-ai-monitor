import { Component, computed, input, signal } from '@angular/core';
import { AiAnalysis } from '../../core/models';
import { InfoTipComponent, LocalTimePipe } from './ui';

type Confidence = 'HIGH' | 'MEDIUM' | 'LOW';
/** Lines in a rule-based summary that only talk about the AI service being off (not about the alert). */
const AI_TALK = /\b(AI|LLM|Foundry|model)\b[^.]*\b(unavailable|disabled|not available|not configured|offline|requires?)\b|\b(unavailable|disabled|requires?)\b[^.]*\bAI\b|deterministic rules still apply/i;
const keep = (x: string) => !AI_TALK.test(x);
const sentences = (t: string) => (t.match(/[^.]+(\.|$)/g) ?? []).map(x => x.trim()).filter(Boolean);

/**
 * When the backend's AI service is off it returns a rule-based summary whose text keeps saying "AI analysis unavailable".
 * That reads like a broken feature to end users, so those phrases are removed; the facts about the alert stay.
 */
function cleanFallback(a: AiAnalysis | null): AiAnalysis | null {
  if (!a?.fallback || !a.output) return a;
  const o = a.output;
  const summary = sentences(o.summary.replace(/^\s*AI analysis (is )?(unavailable|disabled)( for)?\s*:?\s*/i, '')).filter(keep).join(' ');
  return {
    ...a,
    output: {
      ...o,
      summary: summary || 'Summary of this alert from the monitoring rules.',
      observed_facts: o.observed_facts.filter(keep),
      possible_causes: o.possible_causes.filter(c => keep(c.cause)),
      impact: o.impact ? sentences(o.impact).filter(keep).join(' ') || undefined : o.impact,
      recommended_actions: o.recommended_actions.filter(x => keep(x.action)),
      unknowns: o.unknowns.filter(keep),
      missing_items: o.missing_items?.filter(keep),
    },
  };
}

const RANK: Record<Confidence, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };
/** IDs and codes inside AI text (ALT-1042, PA-10742, EV-…, POL-…, C2, CORR-…, dates) are shown in monospace so they stand out. */
const TOKEN = /\b(ALT-\d+|PA-\d+|EV-[A-Za-z0-9]+|POL-[A-Z0-9-]+|CORR-[A-Za-z0-9-]+|INT-[A-Z0-9-]+|SYN-[A-Za-z0-9-]+|C\d{1,2}|\d{4}-\d{2}-\d{2})\b/g;

/**
 * AI analysis panel (Foundry structured output, §6.3) — advisory only.
 * Layout: "At a glance" (what happened · most likely cause · what to do first), then the detail in reading order:
 * facts → causes (most likely first) → technical evidence → impact → next steps → what the AI could not confirm.
 */
@Component({
  selector: 'app-ai-analysis',
  standalone: true,
  imports: [InfoTipComponent],
  styles: [`
    :host { display: block; font-size: 13.5px; }
    .glance { border: 1px solid #b9e6df; background: linear-gradient(180deg, #f0fbf9, #fff); border-radius: 12px; padding: 14px 16px; }
    .glance .tag { display: inline-flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: #0b6e79; }
    .fallback { display: flex; align-items: center; gap: 8px; margin-bottom: 12px; padding: 8px 12px; border-radius: 10px; background: #f2f8fd; border: 1px solid #d1e9ff; color: #344054; line-height: 1.45; font-size: 13px; }
    .details-toggle { border: 0; background: none; color: #0b6e79; cursor: pointer; display: block; margin-top: 8px; padding: 0; font-size: 13px; font-weight: 600; }
    .fallback .ic { flex: none; width: 18px; height: 18px; border-radius: 50%; background: #1570ef; color: #fff; display: inline-flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 700; }
    .glance.fb { border-color: #d1e9ff; background: linear-gradient(180deg, #f5faff, #fff); } .glance.fb .tag { color: #175cd3; } .glance.fb dl { border-top-color: #d1e9ff; }
    .glance .summary { margin: 8px 0 12px; font-size: 14.5px; line-height: 1.55; color: var(--ink); }
    .glance dl { display: grid; grid-template-columns: 150px 1fr; gap: 8px 12px; margin: 0; padding-top: 12px; border-top: 1px dashed #b9e6df; }
    .glance dt { font-size: 12px; font-weight: 600; color: var(--muted); }
    .glance dd { margin: 0; line-height: 1.45; }
    section { margin-top: 18px; }
    h3 { display: flex; align-items: center; gap: 8px; font-size: 13.5px; margin: 0 0 2px; }
    h3 .n { width: 20px; height: 20px; border-radius: 6px; background: #eef4f7; color: #0b6e79; font-size: 11px; display: inline-flex; align-items: center; justify-content: center; flex: none; }
    h3 .count { font-weight: 500; color: var(--muted); font-size: 12px; }
    .hint { color: var(--muted); font-size: 12px; margin: 0 0 8px 28px; }
    ul.plain { margin: 0 0 0 28px; padding-left: 16px; } ul.plain li { margin: 4px 0; line-height: 1.5; }
    .more { margin-left: 28px; border: 0; background: none; color: #0b6e79; font-weight: 600; font-size: 12.5px; cursor: pointer; padding: 4px 0; }
    .causes { display: grid; gap: 8px; margin-left: 28px; }
    .cause { border: 1px solid var(--line); border-radius: 10px; padding: 10px 12px; background: #fff; }
    .cause.top { border-color: #14b8a6; box-shadow: 0 0 0 3px rgba(20,184,166,.08); }
    .cause .head { display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; }
    .cause .text { line-height: 1.45; }
    .conf { flex: none; display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; font-weight: 700; white-space: nowrap; }
    .conf .dots { display: inline-flex; gap: 2px; } .conf .dots i { width: 6px; height: 12px; border-radius: 2px; background: var(--line); }
    .conf.HIGH { color: #067647; } .conf.HIGH .dots i { background: #12b76a; }
    .conf.MEDIUM { color: #b54708; } .conf.MEDIUM .dots i:nth-child(-n+2) { background: #f79009; }
    .conf.LOW { color: #475467; } .conf.LOW .dots i:first-child { background: #98a2b3; }
    details.why { margin-top: 6px; } details.why summary { cursor: pointer; font-size: 12px; font-weight: 600; color: #0b6e79; }
    details.why ul { margin: 6px 0 0; padding-left: 18px; color: var(--muted); font-size: 12.5px; } details.why li { margin: 2px 0; }
    .telemetry { display: grid; gap: 6px; margin-left: 28px; }
    .telemetry div { display: flex; gap: 10px; align-items: baseline; flex-wrap: wrap; padding: 8px 10px; background: #f0f7fa; border-left: 3px solid #38bdf8; border-radius: 6px; }
    .impact { margin-left: 28px; padding: 10px 12px; border-left: 3px solid #f79009; background: #fffaeb; border-radius: 6px; line-height: 1.5; }
    ol.steps { margin: 0 0 0 28px; padding: 0; list-style: none; counter-reset: s; display: grid; gap: 6px; }
    ol.steps li { counter-increment: s; display: grid; grid-template-columns: 24px 1fr auto; gap: 8px; align-items: start; padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; line-height: 1.45; }
    ol.steps li::before { content: counter(s); width: 20px; height: 20px; border-radius: 50%; background: #0b6e79; color: #fff; font-size: 11px; font-weight: 700; display: flex; align-items: center; justify-content: center; }
    .appr { font-size: 11px; font-weight: 700; color: #b54708; background: #fffaeb; border: 1px solid #fedf89; border-radius: 999px; padding: 2px 8px; white-space: nowrap; }
    .unknown li { color: #475467; }
    .foot { margin-top: 18px; padding-top: 12px; border-top: 1px solid var(--line); display: grid; gap: 4px; font-size: 12px; color: var(--muted); }
    .foot b { color: #475467; }
    code.tok { font-family: 'JetBrains Mono', monospace; font-size: .92em; background: #f2f4f7; padding: 0 4px; border-radius: 4px; color: #0f1b2d; }
    @media (max-width: 700px) { .glance dl { grid-template-columns: 1fr; } }
  `],
  template: `
    @if (analysis(); as a) {
      @if (a.status !== 'SUCCESS' || !a.output) {
        <div class="muted">No analysis to show yet. Use Re-run AI analysis to generate one.</div>
      } @else {
        @let o = a.output;
        @if (a.fallback) {
          <div class="fallback" role="note">
            <span class="ic" aria-hidden="true">✓</span>
            <span><b>Quick summary</b> built from the alert details and monitoring rules. Use <b>Re-run AI analysis</b> for a fuller AI-written explanation.</span>
            <app-info align="left" [text]="'This summary was put together from the alert data and the monitoring rules. The facts shown come from the records. Re-run AI analysis to get a fuller explanation written by the AI.'" />
          </div>
        }
        <!-- At a glance -->
        <div class="glance" [class.fb]="a.fallback">
          <span class="tag">{{ a.fallback ? 'Quick summary · from monitoring rules' : 'AI summary · advisory' }}</span>
          <p class="summary">@for (s of seg(o.summary); track $index) { @if (s.code) { <code class="tok">{{ s.t }}</code> } @else { {{ s.t }} } }</p>
          @if (causes()[0] || o.recommended_actions[0] || o.missing_items?.length) {
          <dl>
            @if (causes()[0]; as c) {
              <dt>Most likely cause</dt>
              <dd>@for (s of seg(c.cause); track $index) { @if (s.code) { <code class="tok">{{ s.t }}</code> } @else { {{ s.t }} } } <span class="conf" [class]="'conf ' + c.confidence">· {{ confLabel(c.confidence) }}</span></dd>
            }
            @if (o.recommended_actions[0]; as r) {
              <dt>Do this first</dt>
              <dd>@for (s of seg(r.action); track $index) { @if (s.code) { <code class="tok">{{ s.t }}</code> } @else { {{ s.t }} } }@if (r.requires_human_approval) { <span class="appr" style="margin-left:6px">Needs approval</span> }</dd>
            }
            @if (o.missing_items?.length) {
              <dt>Missing</dt><dd>@for (m of o.missing_items; track $index) { <code class="tok">{{ m }}</code> }</dd>
            }
          </dl>
          }
        </div>


      }
    } @else {
      <div class="muted">No AI summary yet. Use Run AI analysis to get one.</div>
    }`,
})
export class AiAnalysisComponent {
  /** Hides placeholder model names such as "disabled" that the backend sends when the AI service is off. */
  /** Model, prompt version and timing, kept out of the footer text and shown on the info icon for support staff. */
  techDetails(a: AiAnalysis) {
    const parts = [a.fallback ? 'Source: rule-based summary' : this.realModel(a.model_deployment) ? `Model: ${a.model_deployment}` : '',
      a.prompt_version ? `Prompt version: ${a.prompt_version}` : '', a.latency_ms ? `Took ${this.seconds(a.latency_ms)}` : ''].filter(Boolean);
    return parts.join('\n');
  }
  realModel(m?: string) { return !!m && !/^(disabled|none|fallback|rules?|stub|mock)$/i.test(m); }
  /** Raw analysis from the API; the panel shows `analysis()`, which removes "AI unavailable" wording from rule-based summaries. */
  raw = input<AiAnalysis | null>(null, { alias: 'analysis' });
  analysis = computed(() => cleanFallback(this.raw()));
  allFacts = signal(false);
  /** Possible causes sorted most likely first. */
  causes = computed(() => [...(this.analysis()?.output?.possible_causes ?? [])]
    .sort((a, b) => (RANK[a.confidence as Confidence] ?? 3) - (RANK[b.confidence as Confidence] ?? 3)));

  confLabel(c: string) { return c === 'HIGH' ? 'High confidence' : c === 'MEDIUM' ? 'Medium confidence' : 'Low confidence'; }
  sourceLabel(s: string) { return s === 'application_insights' ? 'Application Insights' : s === 'local_buffer' ? 'local buffer' : s; }
  seconds(ms: number) { return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`; }
  /** Section numbers stay in sequence when optional sections are absent. */
  num(section: 'facts' | 'causes' | 'telemetry' | 'impact' | 'steps' | 'unknowns') {
    const o = this.analysis()?.output; if (!o) return '';
    const order = [!!o.observed_facts.length, !!o.possible_causes.length, !!o.telemetry_evidence?.length, !!o.impact, !!o.recommended_actions.length, !!o.unknowns.length];
    const idx = { facts: 0, causes: 1, telemetry: 2, impact: 3, steps: 4, unknowns: 5 }[section];
    return String(order.slice(0, idx + 1).filter(Boolean).length);
  }
  /** Splits text into plain and code segments (IDs, criteria, dates) — rendered as text, never as HTML. */
  seg(text: string | undefined | null): { t: string; code: boolean }[] {
    const s = text ?? ''; const out: { t: string; code: boolean }[] = []; let last = 0;
    for (const m of s.matchAll(TOKEN)) { if (m.index! > last) out.push({ t: s.slice(last, m.index), code: false }); out.push({ t: m[0], code: true }); last = m.index! + m[0].length; }
    if (last < s.length) out.push({ t: s.slice(last), code: false });
    return out;
  }
}
