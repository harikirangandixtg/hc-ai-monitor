import { ActivatedRoute } from '@angular/router';
import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { InterfaceApi, dayEnd, dayStart } from '../../core/api/api.services';
import { InterfaceDef, InterfaceEvent, Page } from '../../core/models';
import { BadgeComponent, EmptyStateComponent, LocalTimePipe, PageHeaderComponent, PagerComponent } from '../../shared/components/ui';

/**
 * HL7 Message Monitor and FHIR / API Monitor: GET /interface-events with interface_id, protocol, result,
 * ack (ACK|NACK), correlation_id, date_from/date_to, limit/offset.
 */
@Component({
  selector: 'app-message-monitor',
  standalone: true,
  imports: [FormsModule, BadgeComponent, EmptyStateComponent, LocalTimePipe, PageHeaderComponent, PagerComponent],
  template: `
    <app-page-header kicker="Interface Monitoring" [title]="isHl7() ? 'HL7 Message Monitor' : 'FHIR / API Monitor'"
      [subtitle]="isHl7() ? 'Message type, direction, ACK/NACK, validation and sanitized payloads' : 'Endpoint, resource, HTTP status, latency, validation and correlation'" />

    <form class="card" (ngSubmit)="load(0)">
      <div class="grid form">
        <div class="field"><label for="i">Interface</label><select id="i" name="i" [(ngModel)]="f.interface_id"><option value="">All</option>@for (i of interfaces(); track i.id) { <option [value]="i.id">{{ i.code }}</option> }</select></div>
        @if (!isHl7()) { <div class="field"><label for="p">Protocol</label><select id="p" name="p" [(ngModel)]="apiProtocol"><option value="">FHIR + REST</option><option value="FHIR_R4">FHIR R4</option><option value="REST">REST</option></select></div> }
        <div class="field"><label for="r">Result</label><select id="r" name="r" [(ngModel)]="f.result"><option value="">All</option>@for (r of results; track r) { <option [value]="r">{{ r }}</option> }</select></div>
        @if (isHl7()) { <div class="field"><label for="a">ACK</label><select id="a" name="a" [(ngModel)]="f.ack"><option value="">All</option><option value="ACK">ACK</option><option value="NACK">NACK</option></select></div> }
        <div class="field"><label for="df">From date</label><input id="df" name="df" type="date" [(ngModel)]="from" (ngModelChange)="since = null" /></div>
        <div class="field"><label for="dt">To date</label><input id="dt" name="dt" type="date" [(ngModel)]="to" (ngModelChange)="since = null" /></div>
      </div>
      <div class="row end gap-8 mt-16">
        <button type="submit" class="btn pri">Search</button>
      </div>
    </form>

    <div class="grid two">
      <div class="card flush"><div class="table-wrap"><table>
        <thead>
          @if (isHl7()) { <tr><th>Event</th><th>Interface</th><th>Type</th><th>Received</th><th>ACK</th><th>Result</th></tr> }
          @else { <tr><th>Endpoint</th><th>Resource</th><th>HTTP</th><th>Latency</th><th>Result</th></tr> }
        </thead>
        <tbody>
          @for (e of rows(); track e.id) {
            <tr class="clickable" [class.selected]="selected()?.id === e.id" (click)="selected.set(e)">
              @if (isHl7()) {
                <td class="mono">{{ e.id }}</td><td class="mono small">{{ e.interface_code || code(e.interface_id) }}</td><td class="mono">{{ e.message_type || e.event_type }}</td><td class="nowrap">{{ e.occurred_at | localTime }}</td>
                <td>@if (e.ack) { <app-badge [value]="e.ack === 'AA' ? 'SUCCESS' : 'ERROR'" [label]="e.ack === 'AA' ? 'ACK' : 'NACK (' + e.ack + ')'" /> } @else { — }</td>
                <td><app-badge [value]="e.result" [label]="e.result + (e.error_code ? ': ' + e.error_code : '')" /></td>
              } @else {
                <td class="mono">{{ e.endpoint_label || e.event_type }}</td><td>{{ e.resource_type || '—' }}</td>
                <td>@if (e.http_status) { <app-badge [value]="e.http_status >= 400 ? 'ERROR' : 'SUCCESS'" [label]="'' + e.http_status" /> } @else { — }</td>
                <td>{{ e.response_time_ms != null ? e.response_time_ms + ' ms' : '—' }}</td><td><app-badge [value]="e.result" /></td>
              }
            </tr>
          }
        </tbody>
      </table>
      @if (!rows().length) { <app-empty text="No events for these filters" /> }</div>
      <app-pager [offset]="page().offset" [limit]="limit" [count]="rows().length" [total]="shownTotal()" (go)="load($event)" /></div>

      <div class="card">
        @if (selected(); as e) {
          <div class="card-head"><h2>{{ e.id }}</h2><app-badge [value]="e.result" /></div>
          <dl class="kv">
            <dt>Interface</dt><dd class="mono">{{ e.interface_code || code(e.interface_id) }}</dd>
            <dt>Event type</dt><dd class="mono">{{ e.event_type }}</dd>
            <dt>Occurred</dt><dd>{{ e.occurred_at | localTime }}</dd>
            <dt>Error</dt><dd>{{ e.error_code || '—' }}@if (e.error_message) { · {{ e.error_message }} }</dd>
          </dl>
          <div class="lbl">Sanitized payload</div>
          <pre class="code">{{ e.sanitized_payload || 'No payload stored for this event.' }}</pre>
        } @else { <p class="muted">Select an event to see its details.</p> }
      </div>
    </div>`,
})
export class MessageMonitorComponent {
  /** Route data: HL7_V2 or API (FHIR_R4 + REST). */
  protocol = input<'HL7_V2' | 'API'>('HL7_V2');
  private api = inject(InterfaceApi);
  isHl7 = computed(() => this.protocol() === 'HL7_V2');
  readonly results = ['SUCCESS', 'ERROR', 'WARNING', 'VALIDATION_FAILED', 'TIMEOUT'];
  readonly limit = 50;
  f: { interface_id: string; result: string; ack: '' | 'ACK' | 'NACK'; correlation_id: string } = { interface_id: '', result: '', ack: '', correlation_id: '' };
  apiProtocol = '';
  from = ''; to = '';
  /** Exact window start (ISO) when opened from Interface Overview; cleared as soon as the user picks dates. */
  since: string | null = null;
  interfaces = signal<InterfaceDef[]>([]);
  page = signal<Page<InterfaceEvent>>({ items: [], total: null, limit: 50, offset: 0 });
  /** Queue snapshots are periodic queue-depth readings, not messages; the overview does not count them, so they are not listed. */
  snapshotTotal = signal(0);
  private isSnapshot = (e: InterfaceEvent) => /SNAPSHOT/i.test(e.event_type || e.message_type || '');
  rows = computed(() => (this.isHl7() || this.apiProtocol ? this.page().items : this.page().items.filter(e => e.protocol !== 'HL7_V2'))
    .filter(e => !this.isSnapshot(e)));
  /** Message total for the pager, without snapshots unless they are shown. */
  shownTotal = computed(() => { const t = this.page().total; return t == null ? null : Math.max(0, t - this.snapshotTotal()); });
  selected = signal<InterfaceEvent | null>(null);

  constructor() {
    // Filters can arrive in the link (e.g. from Interface Overview): ?from=YYYY-MM-DD, ?result=
    const q = inject(ActivatedRoute).snapshot.queryParamMap;
    this.from = q.get('from') ?? ''; this.f.result = q.get('result') ?? ''; this.apiProtocol = q.get('protocol') ?? '';
    // ?hours=24 (from Interface Overview): use the exact same rolling window as the overview card, to the minute.
    const h = Number(q.get('hours'));
    if (h > 0) { this.since = new Date(Date.now() - h * 3600_000).toISOString(); }
    this.api.list().subscribe(l => this.interfaces.set(this.isHl7() ? l.filter(i => i.protocol === 'HL7_V2') : l.filter(i => i.protocol !== 'HL7_V2')));
    effect(() => { this.protocol(); this.load(0); });
  }
  code(id: string) { return this.interfaces().find(i => i.id === id)?.code ?? id; }

  load(offset: number) {
    const protocol = this.isHl7() ? 'HL7_V2' : this.apiProtocol;
    const q = { ...this.f, protocol, date_from: this.since ?? dayStart(this.from), date_to: dayEnd(this.to) };
    // Count snapshots in the same window, so the total shown matches the overview's message count.
    this.api.events({ ...q, event_type: 'QUEUE_SNAPSHOT', limit: 1, offset: 0 }).subscribe({ next: s => this.snapshotTotal.set(s.items.length && !this.isSnapshot(s.items[0]) ? 0 : s.total ?? s.items.length)  /* 0 if the API ignored event_type */, error: () => this.snapshotTotal.set(0) });
    this.api.events({ ...q, limit: this.limit, offset }).subscribe(p => {
      this.page.set(p);
      const r = this.rows();
      this.selected.set(r.find(e => e.sanitized_payload) ?? r[0] ?? null);
    });
  }
}
