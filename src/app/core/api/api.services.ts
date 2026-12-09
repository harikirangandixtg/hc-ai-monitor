/**
 * Typed clients for the FastAPI backend, matching OpenAPI "Healthcare AI Monitoring POC" v1.2.0 exactly
 * (paths, query parameters and request bodies). Responses go through ./normalizers because the OpenAPI
 * document does not publish response schemas.
 */
import { OPEN_PA_STATUSES, PAGE, allPages } from '../utils/paging';
import { Injectable, inject, signal } from '@angular/core';
import { HttpClient, HttpContext, HttpHeaders, HttpParams } from '@angular/common/http';
import { FRESH } from '../http/cache';
import { SILENT } from '../http/loading';
import { Observable, catchError, forkJoin, map, of, shareReplay } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  AiAnalysis, Alert, AlertDetail, AlertFilter, AlertPatch, ApiHealth, AppUser, AuditFilter, AuditLog, CriterionResult,
  DraftPacket, EmailAttempt, EvidenceCreate, InterfaceCreate, InterfaceDef, InterfaceEvent, InterfaceOverview, MetricPoint,
  ModuleCode, MonitoringSummary, NotificationListItem, NotificationRule, NotificationRuleSettings, Page, PaFilter, PaOverview, PaPolicy, PaRequest,
  PaRequestCreate, PaRequestDetail, PaStatus, ResendRequest, Scenario, SimulationRequest, SimulationResult,
} from '../models';
import { newIdempotencyKey } from '../utils/ids';
import * as N from './normalizers';

const API = environment.apiBaseUrl;

/** Drops empty values and builds query params. */
function params(filter: object = {}): HttpParams {
  let p = new HttpParams();
  for (const [k, v] of Object.entries(filter)) if (v !== undefined && v !== null && v !== '') p = p.set(k, String(v));
  return p;
}
/** yyyy-mm-dd (local) → ISO date-time at local start / end of that day. */
export const dayStart = (d?: string) => (d ? new Date(`${d}T00:00:00`).toISOString() : undefined);
export const dayEnd = (d?: string) => (d ? new Date(`${d}T23:59:59.999`).toISOString() : undefined);

@Injectable({ providedIn: 'root' })
export class Api {
  private http = inject(HttpClient);
  /** `fresh` bypasses the local cache and refreshes it; `silent` hides the progress bar (polling). */
  get(url: string, q?: object, opts: { fresh?: boolean; silent?: boolean } = {}): Observable<unknown> {
    const context = new HttpContext().set(FRESH, !!opts.fresh).set(SILENT, !!opts.silent);
    return this.http.get(`${API}${url}`, { params: params(q), context });
  }
  post(url: string, body: unknown = {}, headers?: Record<string, string>): Observable<unknown> {
    return this.http.post(`${API}${url}`, body, { headers: new HttpHeaders(headers ?? {}) });
  }
  patch(url: string, body: unknown): Observable<unknown> { return this.http.patch(`${API}${url}`, body); }
}

// ---------------------------------------------------------------- auth
@Injectable({ providedIn: 'root' })
export class AuthApi {
  private api = inject(Api);
  login(username: string, password: string) { return this.api.post('/auth/login', { username, password }).pipe(map(N.toLogin)); }
  me() { return this.api.get('/auth/me').pipe(map(b => N.toUser(N.unwrap(b) as Record<string, unknown>))); }
  /** Assignable users; `module` limits to users with access to that module. */
  users(module?: ModuleCode) { return this.api.get('/auth/users', { module }).pipe(map(b => N.toList(b, N.toUser))); }
}

/** Caches /auth/users so owner_id / actor_id can be shown as names. */
@Injectable({ providedIn: 'root' })
export class UsersService {
  private auth = inject(AuthApi);
  readonly all = signal<AppUser[]>([]);
  private cache = new Map<string, Observable<AppUser[]>>();
  forModule(module?: ModuleCode): Observable<AppUser[]> {
    const key = module ?? 'ALL';
    if (!this.cache.has(key)) {
      const req = this.auth.users(module).pipe(
        catchError(() => of([] as AppUser[])),
        map(u => { if (!module) this.all.set(u); else this.all.update(a => [...a, ...u.filter(x => !a.some(y => y.id === x.id))]); return u; }),
        shareReplay(1));
      this.cache.set(key, req);
    }
    return this.cache.get(key)!;
  }
  name(id?: string | null, fallback = 'Unassigned') {
    if (!id) return fallback;
    return this.all().find(u => u.id === id || u.username === id)?.display_name ?? id;
  }
}

@Injectable({ providedIn: 'root' })
export class HealthApi {
  private api = inject(Api);
  /** GET /health returns 503 when the database cannot be queried. */
  check(): Observable<ApiHealth> {
    return this.api.get('/health', undefined, { silent: true }).pipe(
      map(b => { const r = N.unwrap(b) as Record<string, unknown>; return { ok: true, database: String(N.pick(r, 'database', 'db', 'status') ?? 'ok') }; }),
      catchError(e => of({ ok: false, database: 'unreachable', detail: N.errorMessage(e?.error, e?.message).message })));
  }
}

// ---------------------------------------------------------------- dashboard
@Injectable({ providedIn: 'root' })
export class DashboardApi {
  private api = inject(Api);
  /** GET /dashboard/summary?module=&days= (1–90). Returned raw: the dashboard reads known keys and lists the rest. */
  summary(days = 7, module?: ModuleCode, fresh = false) { return this.api.get('/dashboard/summary', { days, module }, { fresh }).pipe(map(N.unwrap)); }
}

// ---------------------------------------------------------------- alerts & email
@Injectable({ providedIn: 'root' })
export class AlertsApi {
  private api = inject(Api);
  list(f: AlertFilter = {}, fresh = false): Observable<Page<Alert>> {
    const q = { limit: 50, offset: 0, sort: 'last_seen_at', order: 'desc', ...f };
    return this.api.get('/alerts', q, { fresh }).pipe(map(b => N.toPage(b, N.toAlert, q.limit, q.offset)));
  }
  get(id: string, fresh = false): Observable<AlertDetail> { return this.api.get(`/alerts/${encodeURIComponent(id)}`, undefined, { fresh }).pipe(map(N.toAlertDetail)); }
  update(id: string, patch: AlertPatch): Observable<Alert> {
    return this.api.patch(`/alerts/${encodeURIComponent(id)}`, patch).pipe(map(b => N.toAlert(N.unwrap(b) as Record<string, unknown>)));
  }
  analyze(id: string): Observable<AiAnalysis | null> { return this.api.post(`/alerts/${encodeURIComponent(id)}/analyze`).pipe(map(b => N.toAi(N.unwrap(b) as Record<string, unknown>))); }
  attempts(id: string, poll = false): Observable<EmailAttempt[]> { return this.api.get(`/alerts/${encodeURIComponent(id)}/email-attempts`, undefined, { fresh: poll, silent: poll }).pipe(map(b => N.toList(b, N.toAttempt))); }
  /** POST /alerts/{id}/resend-email with one Idempotency-Key per user confirmation. */
  resend(id: string, body: ResendRequest, idempotencyKey = newIdempotencyKey()): Observable<EmailAttempt | null> {
    return this.api.post(`/alerts/${encodeURIComponent(id)}/resend-email`, body, { 'Idempotency-Key': idempotencyKey }).pipe(
      map(b => { const r = N.unwrap(b) as Record<string, unknown>; const a = (N.pick(r, 'attempt') ?? r) as Record<string, unknown>; return a && Object.keys(a).length ? N.toAttempt(a) : null; }));
  }
}

@Injectable({ providedIn: 'root' })
export class NotificationsApi {
  private api = inject(Api);
  list(f: { status?: string; module?: string; severity?: string; limit?: number; offset?: number } = {}, fresh = false): Observable<Page<NotificationListItem>> {
    const q = { limit: 50, offset: 0, ...f };
    return this.api.get('/notifications', q, { fresh }).pipe(map(b => N.toPage(b, N.toNotification, q.limit, q.offset)));
  }
  settings(): Observable<NotificationRuleSettings> { return this.api.get('/settings/notifications').pipe(map(N.toRuleSettings)); }
  /** PATCH /settings/notifications updates one module + severity rule (OpenAPI SettingsPatch). */
  patchRule(r: NotificationRule) {
    return this.api.patch('/settings/notifications', {
      module_code: r.module_code, severity: r.severity, recipient_group: r.recipient_group, enabled: r.enabled,
      use_digest: r.use_digest, escalation_minutes: r.escalation_minutes || null,
    });
  }
  sendTest(recipient: string) { return this.api.post('/notifications/test', { recipient }); }
  /** v1.4 notification-scoped routes (same guardrails/scoping as the alert-scoped ones). */
  attempts(notificationId: string, poll = false): Observable<EmailAttempt[]> {
    return this.api.get(`/notifications/${encodeURIComponent(notificationId)}/attempts`, undefined, { fresh: poll, silent: poll }).pipe(map(b => N.toList(b, N.toAttempt)));
  }
  resend(notificationId: string, body: ResendRequest, idempotencyKey = newIdempotencyKey()): Observable<EmailAttempt | null> {
    return this.api.post(`/notifications/${encodeURIComponent(notificationId)}/resend`, body, { 'Idempotency-Key': idempotencyKey }).pipe(
      map(b => { const r = N.unwrap(b) as Record<string, unknown>; const a = (N.pick(r, 'attempt') ?? r) as Record<string, unknown>; return a && Object.keys(a).length ? N.toAttempt(a) : null; }));
  }
}

/** v1.4 technical telemetry (Application Insights / local buffer). Always fetched fresh: it is live data. */
@Injectable({ providedIn: 'root' })
export class MonitoringApi {
  private api = inject(Api);
  summary(minutes = 60, module = 'ALL'): Observable<MonitoringSummary> {
    return this.api.get('/monitoring/summary', { minutes, module }, { fresh: true }).pipe(map(b => N.toMonitoringSummary(b, minutes, module)));
  }
}

// ---------------------------------------------------------------- audit
@Injectable({ providedIn: 'root' })
export class AuditApi {
  private api = inject(Api);
  search(f: AuditFilter, fresh = false): Observable<Page<AuditLog>> {
    const alert = f.alert_id?.trim();
    const q = {
      action: f.action, actor_id: f.actor_id, outcome: f.outcome, correlation_id: f.correlation_id?.trim(),
      entity_type: alert ? 'ALERT' : f.entity_type, entity_id: alert,
      date_from: dayStart(f.from), date_to: dayEnd(f.to), limit: f.limit ?? 50, offset: f.offset ?? 0,
    };
    return this.api.get('/audit', q, { fresh }).pipe(map(b => {
      const page = N.toPage(b, N.toAudit, q.limit, q.offset);
      // module / role are not API filters: applied to the returned page only.
      page.items = page.items.filter(a => (!f.module || a.module_code === f.module) && (!f.role || a.actor_role === f.role));
      return page;
    }));
  }
}

// ---------------------------------------------------------------- interface monitoring
@Injectable({ providedIn: 'root' })
export class InterfaceApi {
  private api = inject(Api);
  list(f: { protocol?: string; health?: string } = {}, fresh = false) { return this.api.get('/interfaces', f, { fresh }).pipe(map(b => N.toList(b, N.toInterface))); }
  overview(hours = 24, fresh = false): Observable<InterfaceOverview> { return this.api.get('/interfaces/overview', { hours }, { fresh }).pipe(map(b => N.toInterfaceOverview(b, hours))); }
  get(id: string) { return this.api.get(`/interfaces/${encodeURIComponent(id)}`).pipe(map(b => N.toInterface(N.unwrap(b) as Record<string, unknown>))); }
  create(def: InterfaceCreate) { return this.api.post('/interfaces', def).pipe(map(b => N.toInterface(N.unwrap(b) as Record<string, unknown>))); }
  patch(id: string, body: { enabled?: boolean; owner_group?: string; thresholds?: Record<string, Record<string, number>> }) {
    return this.api.patch(`/interfaces/${encodeURIComponent(id)}`, body).pipe(map(b => N.toInterface(N.unwrap(b) as Record<string, unknown>)));
  }
  metrics(id: string, hours = 6, metric_name?: string): Observable<MetricPoint[]> {
    return this.api.get(`/interfaces/${encodeURIComponent(id)}/metrics`, { hours, metric_name }).pipe(map(N.toMetrics));
  }
  incidents(id: string) { return this.api.get(`/interfaces/${encodeURIComponent(id)}/incidents`).pipe(map(b => N.toList(b, N.toAlert))); }
  events(f: { interface_id?: string; protocol?: string; event_type?: string; result?: string; correlation_id?: string; ack?: 'ACK' | 'NACK' | ''; date_from?: string; date_to?: string; limit?: number; offset?: number }, fresh = false): Observable<Page<InterfaceEvent>> {
    const q = { limit: 50, offset: 0, ...f };
    return this.api.get('/interface-events', q, { fresh }).pipe(map(b => N.toPage(b, N.toInterfaceEvent, q.limit, q.offset)));
  }
}

@Injectable({ providedIn: 'root' })
export class SimulationApi {
  private api = inject(Api);
  scenarios(): Observable<Scenario[]> { return this.api.get('/simulations/scenarios').pipe(map(b => N.toList(b, N.toScenario))); }
  run(module: 'interface' | 'pa' | 'email', scenarioId: string, req: SimulationRequest = {}): Observable<SimulationResult> {
    const body = module === 'interface' ? { interface_id: req.interface_id || null, event_count: req.event_count || null, seed: req.seed ?? null } : undefined;
    return this.api.post(`/simulations/${module}/${encodeURIComponent(scenarioId)}`, body).pipe(map(b => N.toSimResult(b, scenarioId)));
  }
  /** Admin only: clears generated demo data and reseeds; audit history is kept. */
  reset() { return this.api.post('/simulations/reset'); }
}

// ---------------------------------------------------------------- prior authorization
@Injectable({ providedIn: 'root' })
export class PaApi {
  private api = inject(Api);
  list(f: PaFilter = {}, fresh = false): Observable<Page<PaRequest>> {
    const q = { limit: 50, offset: 0, ...f };
    return this.api.get('/pa/requests', q, { fresh }).pipe(map(b => N.toPage(b, N.toPaRequest, q.limit, q.offset)));
  }
  create(body: PaRequestCreate) { return this.api.post('/pa/requests', body).pipe(map(b => N.toPaRequest(N.unwrap(b) as Record<string, unknown>))); }
  get(id: string, fresh = false): Observable<PaRequestDetail> { return this.api.get(`/pa/requests/${encodeURIComponent(id)}`, undefined, { fresh }).pipe(map(N.toPaDetail)); }
  /** review_readiness is not patchable; it is derived by /evaluate. `note` is required for SUBMITTED_EXTERNALLY. */
  update(id: string, body: { owner_id?: string; status?: Exclude<PaStatus, 'RECEIVED'>; notes?: string; note?: string }) {
    return this.api.patch(`/pa/requests/${encodeURIComponent(id)}`, body).pipe(map(b => N.toPaRequest(N.unwrap(b) as Record<string, unknown>)));
  }
  addEvidence(id: string, body: EvidenceCreate) { return this.api.post(`/pa/requests/${encodeURIComponent(id)}/evidence`, body); }
  evaluate(id: string): Observable<CriterionResult[]> { return this.api.post(`/pa/requests/${encodeURIComponent(id)}/evaluate`).pipe(map(b => N.toList(b, N.toCriterion))); }
  analyze(id: string): Observable<AiAnalysis | null> { return this.api.post(`/pa/requests/${encodeURIComponent(id)}/analyze`).pipe(map(b => N.toAi(N.unwrap(b) as Record<string, unknown>))); }
  createDraftPacket(id: string): Observable<DraftPacket> {
    return this.api.post(`/pa/requests/${encodeURIComponent(id)}/draft-packet`).pipe(map(b => N.toPacket(N.unwrap(b) as Record<string, unknown>)));
  }
  /** Latest draft packet, or null when none exists yet (404). */
  getDraftPacket(id: string): Observable<DraftPacket | null> {
    return this.api.get(`/pa/requests/${encodeURIComponent(id)}/draft-packet`).pipe(
      map(b => { const r = N.unwrap(b) as Record<string, unknown> | null; return r && Object.keys(r).length ? N.toPacket(r) : null; }),
      catchError(() => of(null)));
  }
  policies(f: { payer_id?: string; procedure_code?: string; q?: string } = {}): Observable<PaPolicy[]> { return this.api.get('/pa/policies', f).pipe(map(b => N.toList(b, N.toPolicy))); }
  policy(id: string, version: number | string): Observable<PaPolicy> {
    return this.api.get(`/pa/policies/${encodeURIComponent(id)}/versions/${encodeURIComponent(String(version))}`).pipe(map(b => N.toPolicy(N.unwrap(b) as Record<string, unknown>)));
  }
  /** No overview endpoint in v1.2.0: computed from the request list plus PA alerts. */
  /** No overview endpoint: counts every PA request (all pages, not just the first 200) plus the latest 5 PA alerts. */
  overview(alerts: AlertsApi, fresh = false): Observable<PaOverview> {
    return forkJoin([allPages(o => this.list({ limit: PAGE, offset: o }, fresh)), alerts.list({ module: 'PRIOR_AUTH', limit: 5 }, fresh)]).pipe(map(([p, a]) => {
      const r = p.items;
      const open = r.filter(x => !['COMPLETED', 'CANCELLED'].includes(x.status));
      return {
        total: r.length,
        pending: r.filter(x => OPEN_PA_STATUSES.includes(x.status)).length,
        sla_at_risk: open.filter(x => x.sla_state === 'AT_RISK').length, sla_breached: open.filter(x => x.sla_state === 'BREACHED').length,
        missing_evidence: r.filter(x => x.readiness === 'INSUFFICIENT_EVIDENCE').length, policy_unknown: r.filter(x => x.readiness === 'POLICY_UNKNOWN').length,
        needs_review: r.filter(x => x.readiness === 'REVIEW_REQUIRED').length,
        ready_for_review: r.filter(x => x.readiness === 'READY_FOR_STAFF_REVIEW').length, recent_alerts: a.items,
      };
    }));
  }
}
