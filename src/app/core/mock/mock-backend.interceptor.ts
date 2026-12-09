/**
 * Offline mock of the FastAPI backend, implementing the exact paths, query parameters and request bodies of
 * OpenAPI "Healthcare AI Monitoring POC" v1.2.0. Active only when environment.useMockApi is true.
 *
 * Responses use database-style field names (alert_key, interface_code, request_code, owner_id, output_json,
 * content_json, …), opaque ids, a mix of `{items,total}` and `{data,meta,errors}` bodies, and FastAPI `detail`
 * errors, so the real normalizers are exercised end to end.
 */
import { HttpErrorResponse, HttpInterceptorFn, HttpRequest, HttpResponse } from '@angular/common/http';
import { Observable, delay, dematerialize, materialize, of, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { Alert, AppUser, AuditLog, EmailAttempt, InterfaceDef, InterfaceEvent, ModuleCode, PaPolicy, PaRequest, PaStatus, Role } from '../models';
import { MockDb, USERS, ago } from './mock-db';
import { MODULE_ROLES, ROLE_LABELS, canOperateModule } from '../rbac/rbac';

let db = new MockDb();
const API = environment.apiBaseUrl;
type Raw = Record<string, unknown>;

class Fail { constructor(public status: number, public detail: unknown) {} }
const fail = (status: number, message: string, code?: string, extra: object = {}) => new Fail(status, code ? { code, message, ...extra } : message);

// ---------------------------------------------------------------- helpers
/** Deterministic opaque id so screens must use API ids, not readable codes. */
const uid = (code: string) => {
  let h = 0x811c9dc5;
  for (const c of code) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const hex = (h.toString(16) + 'a3f9c1d2e4b5').padEnd(12, '0');
  return `${hex.slice(0, 8)}-${hex.slice(0, 4)}-4${hex.slice(1, 4)}-9${hex.slice(5, 8)}-${(code.replace(/[^A-Za-z0-9]/g, '').toLowerCase() + '000000000000').slice(0, 12)}`;
};
const userByName = (name?: string) => USERS.find(u => u.display_name === name);
const userId = (name?: string) => userByName(name)?.id ?? null;
const PAYERS: Record<string, string> = { 'Northwind Health': 'PAYER-NW', 'Contoso Care': 'PAYER-CC', 'Fabrikam Mutual': 'PAYER-FM' };
const payerName = (id: string) => Object.entries(PAYERS).find(([, v]) => v === id)?.[0] ?? id;
const q = (req: HttpRequest<unknown>, k: string) => req.params.get(k) ?? '';
const page = <T>(req: HttpRequest<unknown>, list: T[]) => {
  const limit = Math.min(200, Number(q(req, 'limit')) || 50), offset = Number(q(req, 'offset')) || 0;
  return { items: list.slice(offset, offset + limit), total: list.length, limit, offset };
};
const envelope = (data: unknown) => ({ data, meta: { correlation_id: `CORR-MOCK-${Math.floor(Math.random() * 1e5)}`, generated_at: new Date().toISOString() }, errors: [] });
const inRange = (iso: string, req: HttpRequest<unknown>) =>
  (!q(req, 'date_from') || iso >= q(req, 'date_from')) && (!q(req, 'date_to') || iso <= q(req, 'date_to'));

function userFrom(req: HttpRequest<unknown>): AppUser | null {
  const h = req.headers.get('Authorization');
  if (!h?.startsWith('Bearer mock.')) return null;
  try {
    const p = JSON.parse(atob(h.slice('Bearer mock.'.length))) as { sub: string; exp: number };
    if (p.exp < Date.now()) return null;
    const u = USERS.find(x => x.id === p.sub);
    return u ? { id: u.id, username: u.username, display_name: u.display_name, email: u.email, role: u.role } : null;
  } catch { return null; }
}
const operator = (u: AppUser, m: ModuleCode) => canOperateModule(u.role, m);
const audit = (u: AppUser | null, e: Omit<AuditLog, 'id' | 'created_at' | 'actor' | 'actor_role'>) =>
  db.log({ actor: u?.display_name ?? 'system', actor_role: (u?.role ?? 'SYSTEM') as Role | 'SYSTEM', ...e });

// ---------------------------------------------------------------- raw serializers (database-style rows)
const findAlert = (id: string) => db.alerts.find(r => uid(r.alert.id) === id || r.alert.id === id);
const findIf = (id: string) => db.interfaces.find(i => uid(i.code) === id || i.code === id);
const findPa = (id: string) => db.paRequests.find(p => uid(p.code) === id || p.code === id);

function rawAlert(a: Alert): Raw {
  return {
    id: uid(a.id), alert_key: a.id, module_code: a.module_code, source_entity_type: a.source_entity_type,
    source_entity_id: a.module_code === 'PRIOR_AUTH' ? uid(a.source_entity_id) : uid(a.source_entity_id), source_entity_code: a.source_entity_id,
    rule_code: a.rule_code, scenario_id: a.scenario_id, severity: a.severity, title: a.title, description: a.description, status: a.status,
    owner_id: a.owner_id ?? userId(a.owner), correlation_id: a.correlation_id, first_seen_at: a.first_seen_at, last_seen_at: a.last_seen_at, resolved_at: a.resolved_at ?? null,
    email_status: a.email?.status ?? null, email_attempt_count: a.email?.attempt_count ?? 0, manual_resend_count: a.email?.manual_resend_count ?? 0,
    max_retries: a.email?.max_retries ?? 3, last_resend_at: a.email?.last_resend_at ?? null, last_error: a.email?.last_error ?? null,
  };
}
function rawAttempt(t: EmailAttempt): Raw {
  return {
    id: t.id, notification_id: t.notification_id, alert_id: uid(t.alert_id), attempt_number: t.attempt_number, trigger_type: t.trigger_type,
    initiated_by_user_id: userId(t.initiated_by), resend_reason: t.resend_reason ?? null, recipients_json: t.recipients, provider: 'SENDGRID',
    status: t.status, provider_status_code: t.api_status_code ?? null, provider_message_id: t.provider_message_id ?? null, error_code: t.error_code ?? null,
    error_message: t.error_message ?? null, is_transient: t.is_transient ?? null, queued_at: t.queued_at, attempted_at: t.accepted_at ?? null, completed_at: t.delivered_at ?? null,
  };
}
function rawNotification(alertCode: string): Raw | null {
  const n = db.notifications.find(x => x.alert_id === alertCode);
  const a = findAlert(alertCode)?.alert;
  if (!n || !a) return null;
  return {
    id: n.notification_id, alert_id: uid(a.id), alert_key: a.id, module_code: a.module_code, severity: a.severity, recipient_group: n.recipient_group,
    recipients_json: n.recipients, subject: n.subject, provider: 'SENDGRID', status: n.status, attempt_count: n.attempt_count, max_retries: n.max_retries,
    manual_resend_count: n.manual_resend_count, last_resend_at: n.last_resend_at ?? null, last_error: n.last_error ?? null,
    provider_message_id: n.provider_message_id ?? null, created_at: n.created_at, sent_at: n.delivered_at ?? null,
  };
}
function rawAudit(l: AuditLog): Raw {
  const u = userByName(l.actor);
  return {
    id: l.id, actor_id: u?.id ?? null, actor_role: l.actor_role, action: l.action, module_code: l.module_code ?? null,
    entity_type: l.alert_id ? 'ALERT' : l.entity_type, entity_id: l.alert_id ?? l.entity_id, outcome: l.outcome, detail: l.outcome_detail ?? null,
    reason: l.reason ?? null, before_json: l.before_json ?? null, after_json: l.after_json ?? null, correlation_id: l.correlation_id, created_at: l.created_at,
  };
}
function rawInterface(i: InterfaceDef): Raw {
  return {
    id: uid(i.code), interface_code: i.code, name: i.name, protocol: i.protocol, environment: i.environment, source_label: i.source_label,
    target_label: i.target_label, owner_group: i.owner_group, enabled: i.enabled, configuration_json: { thresholds: { default: i.thresholds } },
    health: i.health, stats: { events_per_hour: i.stats.msg_per_hour, failure_rate: i.stats.failure_pct, p95_latency_ms: i.stats.p95_ms, queue_depth: i.stats.queue_depth ?? null },
  };
}
function rawEvent(e: InterfaceEvent): Raw {
  return {
    id: uid(e.id), event_code: e.id, interface_id: uid(e.interface_id), interface_code: e.interface_id, event_type: e.event_type, protocol: e.protocol,
    resource_type: e.resource_type ?? null, endpoint_label: e.endpoint_label ?? null, http_status: e.http_status ?? null, response_time_ms: e.response_time_ms ?? null,
    result: e.result, error_code: e.error_code ?? null, error_message: e.error_message ?? null, correlation_id: e.correlation_id,
    payload_json: { message_type: e.message_type ?? null, direction: e.direction ?? null, ack: e.ack === 'AA' ? 'ACK' : e.ack ? 'NACK' : null },
    sanitized_payload: e.sanitized_payload ?? null, occurred_at: e.occurred_at, synthetic: true,
  };
}
function rawPa(p: PaRequest): Raw {
  return {
    id: uid(p.code), request_code: p.code, synthetic_patient_id: p.synthetic_patient_id, payer_id: PAYERS[p.payer] ?? p.payer, payer_name: p.payer,
    plan_id: p.plan_id, procedure_code: p.procedure_code, procedure_description: p.procedure_description, diagnosis_codes: p.diagnosis_codes,
    status: p.status, owner_id: p.owner_id ?? userId(p.owner), priority: p.priority ?? 'STANDARD', created_at: p.created_at, sla_due_at: p.sla_due_at,
    review_readiness: p.readiness, policy_id: p.policy_id ?? null, policy_version: p.policy_version != null ? String(p.policy_version) : null, synthetic: true,
  };
}
function rawPolicy(p: PaPolicy): Raw {
  return {
    id: uid(`${p.id}-${p.version}`), policy_code: p.id, payer_id: PAYERS[p.payer] ?? p.payer, payer_name: p.payer, plan_scope: p.plan_scope,
    procedure_code: p.procedure_code, version: String(p.version), effective_from: p.effective_from, effective_to: p.effective_to ?? null,
    source_label: p.source_label, source_reference: p.source_reference, verification_status: p.verification_status, synthetic: true,
    policy_json: { criteria: p.criteria.map(c => ({ criterion_id: c.id, text: c.text, required_evidence: c.required_evidence })) },
  };
}
/** Same shape as the real backend: status COMPLETED, output.possible_causes[].description + supporting_signals. */
const rawAi = (a: ReturnType<MockDb['aiForAlert']> | undefined | null) => (a ? {
  ...a, status: a.status === 'SUCCESS' ? 'COMPLETED' : a.status, model: a.model_deployment, error: null, ai_available: a.status !== 'UNAVAILABLE',
  prompt_version: 'v3',
  output: a.output && { ...a.output,
    telemetry_evidence: [{ metric: 'dependency.failure_rate', value: '6.4%', source: 'application_insights' }, { metric: 'requests.p95_ms', value: 612, unit: 'ms', source: 'local_buffer' }],
    possible_causes: a.output.possible_causes.map(c => ({ description: c.cause, confidence: c.confidence, supporting_signals: c.signals ?? ['Derived from the alert rule and related events.'] })) },
} : null);

function refreshSla() {
  for (const p of db.paRequests) {
    const ms = new Date(p.sla_due_at).getTime() - Date.now();
    p.sla_state = ms < 0 ? 'BREACHED' : ms < 4 * 3600_000 ? 'AT_RISK' : 'ON_TRACK';
  }
}

// ---------------------------------------------------------------- routing table
type Handler = (req: HttpRequest<any>, m: RegExpMatchArray, user: AppUser) => unknown; // eslint-disable-line @typescript-eslint/no-explicit-any
const routes: [string, RegExp, Handler, number?][] = [];
const on = (method: string, path: string, h: Handler, status?: number) =>
  routes.push([method, new RegExp('^' + path.replace(/\{[a-z_]+\}/g, '([^/]+)') + '$'), h, status]);

// ---- auth
on('GET', '/auth/me', (_r, _m, u) => u);
on('GET', '/auth/users', (req) => {
  const m = q(req, 'module');
  return envelope(USERS.filter(u => !m || u.role === 'ADMIN' || u.role === 'REVIEWER' || u.role === 'READ_ONLY' || canOperateModule(u.role, m as ModuleCode))
    .filter(u => !m || canOperateModule(u.role, m as ModuleCode))
    .map(({ password, ...u }) => ({ ...u, is_active: true }))); // eslint-disable-line @typescript-eslint/no-unused-vars
});

// ---- dashboard
on('GET', '/dashboard/summary', req => {
  const days = Math.min(90, Math.max(1, Number(q(req, 'days')) || 7));
  const since = ago(days * 1440);
  const alerts = db.alerts.map(r => r.alert).filter(a => a.first_seen_at >= since && (!q(req, 'module') || a.module_code === q(req, 'module')));
  return envelope({
    days,
    alerts: { total: alerts.length, open: alerts.filter(a => a.status === 'OPEN').length, critical: alerts.filter(a => a.severity === 'CRITICAL').length },
    email: { delivered: db.attempts.filter(a => a.status === 'DELIVERED').length, failed: db.attempts.filter(a => a.status === 'FAILED').length },
    pa: { requests: db.paRequests.length, ready_for_staff_review: db.paRequests.filter(p => p.readiness === 'READY_FOR_STAFF_REVIEW').length },
  });
});

// ---- alerts
on('GET', '/alerts', req => {
  const f = (k: string) => q(req, k);
  let list = db.alerts.map(r => r.alert).filter(a =>
    (!f('module') || a.module_code === f('module')) && (!f('severity') || a.severity === f('severity')) && (!f('status') || a.status === f('status')) &&
    (!f('email_status') || a.email?.status === f('email_status')) && (!f('owner_id') || (a.owner_id ?? userId(a.owner)) === f('owner_id')) &&
    (!f('q') || `${a.id} ${a.title} ${a.source_entity_id} ${a.correlation_id}`.toLowerCase().includes(f('q').toLowerCase())) && inRange(a.first_seen_at, req));
  const key = (f('sort') || 'last_seen_at') as keyof Alert;
  list = [...list].sort((a, b) => String(a[key] ?? '').localeCompare(String(b[key] ?? '')) * (f('order') === 'asc' ? 1 : -1));
  const p = page(req, list);
  return { ...p, items: p.items.map(rawAlert) };
});

on('GET', '/alerts/{alert_id}', (_r, m) => {
  const rec = findAlert(m[1]);
  if (!rec) throw fail(404, 'Alert not found');
  const n = rawNotification(rec.alert.id);
  return envelope({
    ...rawAlert(rec.alert),
    rule: { rule_code: rec.rule.rule_code, name: rec.rule.name, threshold: rec.rule.threshold, observed: rec.rule.observed },
    related_events: rec.related_events.map(e => ({ event_code: e.id, ...e, id: uid(e.id) })),
    sanitized_payload: rec.sanitized_payload ?? null,
    alert_events: rec.timeline.map(t => ({ id: t.id, event_type: t.event_type, event_payload: { note: t.detail, actor: t.actor }, occurred_at: t.occurred_at })),
    latest_ai_analysis: rawAi(rec.ai_analysis),
    notifications: n ? [n] : [],
  });
});

const NEXT: Record<string, string[]> = {
  OPEN: ['ACKNOWLEDGED', 'INVESTIGATING'], REOPENED: ['ACKNOWLEDGED', 'INVESTIGATING', 'RESOLVED'], ACKNOWLEDGED: ['INVESTIGATING', 'RESOLVED'],
  INVESTIGATING: ['RESOLVED'], RESOLVED: ['CLOSED', 'REOPENED'], CLOSED: ['REOPENED'],
};
on('PATCH', '/alerts/{alert_id}', (req, m, user) => {
  const rec = findAlert(m[1]);
  if (!rec) throw fail(404, 'Alert not found');
  const a = rec.alert;
  if (!operator(user, a.module_code)) throw fail(403, 'Your role cannot change alerts in this module');
  const b = req.body as { status?: Alert['status']; owner_id?: string | null; notes?: string };
  const before = { status: a.status, owner_id: a.owner_id ?? userId(a.owner) };
  const now = new Date().toISOString();
  if (b.status && b.status !== a.status) {
    if (!NEXT[a.status]?.includes(b.status)) throw fail(409, `Cannot move alert from ${a.status} to ${b.status}`, 'INVALID_TRANSITION');
    a.status = b.status;
    if (b.status === 'RESOLVED') a.resolved_at = now;
    if (b.status === 'ACKNOWLEDGED' && !a.owner_id && !a.owner) a.owner_id = user.id;
    rec.timeline.push({ id: `${a.id}-${Date.now()}`, event_type: b.status, detail: b.notes || b.status, actor: user.id, occurred_at: now });
  }
  if (b.owner_id !== undefined && b.owner_id !== before.owner_id) {
    a.owner_id = b.owner_id || undefined; a.owner = USERS.find(u => u.id === b.owner_id)?.display_name;
    rec.timeline.push({ id: `${a.id}-${Date.now()}-o`, event_type: 'ASSIGNED', detail: `Owner → ${a.owner ?? 'unassigned'}`, actor: user.id, occurred_at: now });
  }
  if (b.notes && !b.status) rec.timeline.push({ id: `${a.id}-${Date.now()}-n`, event_type: 'NOTE', detail: b.notes, actor: user.id, occurred_at: now });
  a.last_seen_at = now;
  audit(user, { action: b.status ? 'ALERT_STATUS_CHANGED' : b.owner_id !== undefined ? 'ALERT_ASSIGNED' : 'ALERT_NOTE_ADDED', module_code: a.module_code, alert_id: a.id, entity_type: 'ALERT', entity_id: a.id,
    outcome: 'SUCCESS', outcome_detail: b.status ?? (b.owner_id !== undefined ? 'owner' : 'note'), reason: b.notes, before_json: before, after_json: { status: a.status, owner_id: a.owner_id ?? null }, correlation_id: a.correlation_id });
  return rawAlert(a);
});

on('POST', '/alerts/{alert_id}/analyze', (_r, m, user) => {
  const rec = findAlert(m[1]);
  if (!rec) throw fail(404, 'Alert not found');
  if (!operator(user, rec.alert.module_code)) throw fail(403, 'Your role cannot run AI analysis for this module');
  rec.ai_analysis = db.aiForAlert(rec.alert);
  rec.timeline.push({ id: `${rec.alert.id}-ai-${Date.now()}`, event_type: 'AI_ANALYSIS', detail: 'AI analysis completed', actor: user.id, occurred_at: new Date().toISOString() });
  audit(user, { action: 'AI_ANALYSIS_COMPLETED', module_code: rec.alert.module_code, alert_id: rec.alert.id, entity_type: 'ALERT', entity_id: rec.alert.id, outcome: 'SUCCESS', outcome_detail: `${rec.ai_analysis.latency_ms} ms`, correlation_id: rec.alert.correlation_id });
  return envelope(rawAi(rec.ai_analysis));
});

on('GET', '/alerts/{alert_id}/email-attempts', (_r, m) => {
  const rec = findAlert(m[1]);
  if (!rec) throw fail(404, 'Alert not found');
  return db.attempts.filter(a => a.alert_id === rec.alert.id).sort((a, b) => a.attempt_number - b.attempt_number).map(rawAttempt);
});

const resendHandler: Handler = (req, m, user) => {
  const rec = findAlert(m[1]);
  if (!rec) throw fail(404, 'Alert not found');
  const a = rec.alert;
  const n = db.notifications.find(x => x.alert_id === a.id);
  const key = req.headers.get('Idempotency-Key') ?? '';
  const body = (req.body ?? {}) as { reason?: string; recipient_override?: string[] };
  const reject = (status: number, message: string, code: string, extra: object = {}) => {
    audit(user, { action: 'ALERT_EMAIL_RESEND_REQUESTED', module_code: a.module_code, alert_id: a.id, entity_type: 'ALERT', entity_id: a.id, outcome: 'REJECTED', outcome_detail: `${status} ${code}`, reason: body.reason, correlation_id: a.correlation_id });
    return fail(status, message, code, extra);
  };
  if (!body.reason || body.reason.length < 3) throw new Fail(422, [{ loc: ['body', 'reason'], msg: 'String should have at least 3 characters', type: 'string_too_short' }]);
  if (!n) throw fail(404, 'No email notification for this alert');
  if (!operator(user, a.module_code)) throw reject(403, 'Your role cannot resend emails for this module', 'FORBIDDEN');
  if (body.recipient_override?.length && user.role !== 'ADMIN') throw reject(403, 'Only Admin can override recipients', 'FORBIDDEN');
  if (key && db.usedIdempotencyKeys.has(key)) throw reject(409, 'This resend was already submitted', 'DUPLICATE_REQUEST');
  if (a.status === 'CLOSED') throw reject(409, 'Alert is CLOSED', 'ALERT_CLOSED');
  if (['QUEUED', 'SENDING', 'RETRYING'].includes(n.status)) throw reject(409, 'A send is already in progress', 'SEND_IN_PROGRESS');
  if (n.manual_resend_count >= db.settings.guardrails.max_manual_resends) throw reject(429, `Maximum of ${db.settings.guardrails.max_manual_resends} manual resends reached`, 'RESEND_CAP_REACHED');
  if (n.last_resend_at) {
    const left = Math.ceil(db.settings.guardrails.cooldown_seconds - (Date.now() - new Date(n.last_resend_at).getTime()) / 1000);
    if (left > 0) throw reject(429, `Cooldown active, retry in ${left} s`, 'COOLDOWN_ACTIVE', { retry_after_seconds: left });
  }
  if (key) db.usedIdempotencyKeys.add(key);
  const now = new Date().toISOString();
  const t: EmailAttempt = {
    id: db.nextAttemptId(), notification_id: n.notification_id, alert_id: a.id, attempt_number: n.attempt_count + 1, trigger_type: 'MANUAL_RESEND',
    initiated_by: user.display_name, resend_reason: body.reason, recipients: body.recipient_override?.length ? body.recipient_override : n.recipients,
    provider: 'SendGrid', status: 'ACCEPTED', api_status_code: 202, provider_message_id: `SG-${Math.random().toString(16).slice(2, 10)}`, queued_at: now, accepted_at: now,
  };
  db.attempts.push(t);
  Object.assign(n, { status: 'ACCEPTED', attempt_count: n.attempt_count + 1, manual_resend_count: n.manual_resend_count + 1, last_resend_at: now, provider_message_id: t.provider_message_id, accepted_at: now });
  db.refreshSummary(a.id);
  audit(user, { action: 'ALERT_EMAIL_RESEND_REQUESTED', module_code: a.module_code, alert_id: a.id, entity_type: 'ALERT', entity_id: a.id, outcome: 'SUCCESS', outcome_detail: 'Accepted by SendGrid (202)', reason: body.reason,
    before_json: { manual_resend_count: n.manual_resend_count - 1 }, after_json: { manual_resend_count: n.manual_resend_count, attempt_number: t.attempt_number }, correlation_id: a.correlation_id });
  // Simulated SendGrid Event Webhook (POST /webhooks/sendgrid/events): processed → delivered.
  setTimeout(() => {
    t.status = 'DELIVERED'; t.delivered_at = new Date().toISOString(); n.status = 'DELIVERED'; n.delivered_at = t.delivered_at; db.refreshSummary(a.id);
    audit(null, { action: 'ALERT_EMAIL_DELIVERED', module_code: a.module_code, alert_id: a.id, entity_type: 'ALERT', entity_id: a.id, outcome: 'SUCCESS', outcome_detail: `delivered · ${t.provider_message_id}`, correlation_id: a.correlation_id });
  }, 4000);
  return { notification: rawNotification(a.id), attempt: rawAttempt(t) };
};
on('POST', '/alerts/{alert_id}/resend-email', resendHandler);

// ---- notifications & settings
on('GET', '/notifications', req => {
  const list = db.alerts.map(r => rawNotification(r.alert.id)).filter((n): n is Raw => !!n).filter(n =>
    (!q(req, 'status') || n['status'] === q(req, 'status')) && (!q(req, 'module') || n['module_code'] === q(req, 'module')) && (!q(req, 'severity') || n['severity'] === q(req, 'severity')))
    .sort((a, b) => String(b['created_at']).localeCompare(String(a['created_at'])));
  return page(req, list);
});

// v1.4 notification-scoped routes: a notification maps 1:1 to an alert, so they delegate to the alert-scoped handlers.
const alertForNotification = (id: string) => { const n = db.notifications.find(x => x.notification_id === id); if (!n) throw fail(404, 'Notification not found'); return n.alert_id; };
on('GET', '/notifications/{notification_id}/attempts', (_r, m) => {
  const alertId = alertForNotification(m[1]);
  return envelope(db.attempts.filter(a => a.alert_id === alertId).sort((a, b) => a.attempt_number - b.attempt_number).map(rawAttempt));
});
on('POST', '/notifications/{notification_id}/resend', (req, m, user) => {
  const alertId = alertForNotification(m[1]);
  return resendHandler(req, [m[0], uid(alertId)] as unknown as RegExpMatchArray, user);
});

// ---- v1.4 technical telemetry — same shape as the real GET /monitoring/summary (local buffer mode)
const EVENT_CATALOG = ['AIAnalysisCompleted', 'AlertCreated', 'EmailSendAttempted', 'FhirApiCheckFailed', 'HL7ProcessingFailed', 'InterfaceCheckCompleted',
  'PolicyLookupFailed', 'PriorAuthorizationAnalysisCompleted', 'SyntheticScenarioExecuted', 'WorkerJobCompleted', 'WorkerJobFailed'];
on('GET', '/monitoring/summary', req => {
  const minutes = Math.min(1440, Math.max(5, Number(q(req, 'minutes')) || 60));
  const module = q(req, 'module') || null;
  const n = Math.min(12, Math.max(2, Math.floor(minutes / 5)));
  const series = (base: number, wobble: number) => Array.from({ length: n }, (_, i) => ({
    bucket: new Date(Math.floor(Date.now() / 300_000) * 300_000 - (n - 1 - i) * 300_000).toISOString(), count: Math.max(0, Math.round(base + Math.sin(i * 1.3) * wobble)) }));
  const trend: { name: string; points: { bucket: string; count: number }[] }[] = [
    { name: 'InterfaceCheckCompleted', points: series(45, 6) }, { name: 'WorkerJobCompleted', points: series(16, 2) },
    { name: 'EmailSendAttempted', points: series(6, 4) }, { name: 'AlertCreated', points: series(5, 4) },
    { name: 'AIAnalysisCompleted', points: series(2, 2) }, { name: 'PriorAuthorizationAnalysisCompleted', points: series(3, 2) },
    { name: 'HL7ProcessingFailed', points: series(1, 1) },
  ].filter(t => !module || module === 'ALL' || (module === 'INTERFACE' ? !/^PriorAuth/.test(t.name) : !/^(Interface|HL7)/.test(t.name)));
  const event_counts = trend.map(t => ({ name: t.name, count: t.points.reduce((s, p) => s + p.count, 0) })).filter(e => e.count > 0).sort((a, b) => b.count - a.count);
  return envelope({
    source: 'local_buffer',
    requests: { count: 24 * Math.ceil(minutes / 60), failed: 1, failure_pct: 4.2, avg_ms: 1633.2, p95_ms: 2969 },
    failed_requests: [{ name: 'POST /api/v1/alerts/{alert_id}/analyze', result_code: '504', count: 1 }],
    exception_categories: [{ category: 'TimeoutError', count: 1 }],
    slow_or_failed_dependencies: [{ name: 'Azure AI Foundry', type: 'foundry', calls: 54, failed: 2, avg_ms: 9400, p95_ms: 14800 }],
    event_counts, event_trend: trend,
    foundry: { calls: 54, failures: 2, avg_latency_ms: 9400 },
    email_provider: { calls: 74, failures: 0 },
    processing: { interface_ms: { count: 207, avg: 42.5, p95: 120 }, pa_ms: { count: 54, avg: 310.4, p95: 820 }, foundry_ms: { count: 54, avg: 9400, p95: 14800 }, worker_job_ms: { count: 74, avg: 23742.5, p95: 33655 } },
    worker_backlog_latest: 0, window_minutes: minutes,
    note: 'Application Insights read access is not configured (LOG_ANALYTICS_WORKSPACE_ID); using process-local telemetry only',
    module, interface_key: null, generated_at: new Date().toISOString(),
    telemetry: { exporting_to_application_insights: false, azure_read_access_configured: false, enabled: false },
    deep_link: '# deep link shown in the Angular Application Monitoring view',
    event_catalog: EVENT_CATALOG, synthetic: true,
  });
});

type MockRule = { module_code: ModuleCode; severity: 'WARNING' | 'HIGH' | 'CRITICAL'; recipient_group: string[]; enabled: boolean; use_digest: boolean; escalation_minutes: number | null };
let rules: MockRule[] = [
  { module_code: 'INTERFACE', severity: 'CRITICAL', recipient_group: ['interface-support', 'if-escalation'], enabled: true, use_digest: false, escalation_minutes: 15 },
  { module_code: 'INTERFACE', severity: 'HIGH', recipient_group: ['interface-support'], enabled: true, use_digest: false, escalation_minutes: 30 },
  { module_code: 'INTERFACE', severity: 'WARNING', recipient_group: ['interface-support'], enabled: true, use_digest: true, escalation_minutes: null },
  { module_code: 'PRIOR_AUTH', severity: 'CRITICAL', recipient_group: ['pa-operations'], enabled: true, use_digest: false, escalation_minutes: 15 },
  { module_code: 'PRIOR_AUTH', severity: 'HIGH', recipient_group: ['pa-operations', 'assigned-coordinator'], enabled: true, use_digest: false, escalation_minutes: 30 },
];
on('GET', '/settings/notifications', () => envelope({ provider: 'SENDGRID', guardrails: db.settings.guardrails, rules }));
on('PATCH', '/settings/notifications', (req, _m, user) => {
  if (user.role !== 'ADMIN') throw fail(403, 'Only Admin can change notification settings');
  const b = req.body as Partial<MockRule> & { recipient_group?: string | string[] };
  if (!b.module_code || !b.severity) throw new Fail(422, [{ loc: ['body', 'module_code'], msg: 'Field required', type: 'missing' }]);
  const idx = rules.findIndex(r => r.module_code === b.module_code && r.severity === b.severity);
  const before = idx >= 0 ? { ...rules[idx] } : null;
  const next: MockRule = { ...(before ?? { module_code: b.module_code, severity: b.severity, recipient_group: [], enabled: true, use_digest: false, escalation_minutes: null }) };
  if (b.recipient_group !== undefined) next.recipient_group = Array.isArray(b.recipient_group) ? b.recipient_group : b.recipient_group ? [b.recipient_group] : [];
  if (b.enabled != null) next.enabled = b.enabled;
  if (b.use_digest != null) next.use_digest = b.use_digest;
  if (b.escalation_minutes !== undefined) next.escalation_minutes = b.escalation_minutes;
  rules = idx >= 0 ? rules.map((r, i) => (i === idx ? next : r)) : [...rules, next];
  audit(user, { action: 'NOTIFICATION_SETTINGS_CHANGED', module_code: 'PLATFORM', entity_type: 'CONFIG', entity_id: `${b.module_code}:${b.severity}`, outcome: 'SUCCESS', before_json: before ?? {}, after_json: next, correlation_id: 'CORR-CFG' });
  return next;
});
on('POST', '/notifications/test', (req, _m, user) => {
  if (user.role !== 'ADMIN') throw fail(403, 'Only Admin can send test emails');
  audit(user, { action: 'TEST_EMAIL_SENT', module_code: 'PLATFORM', entity_type: 'CONFIG', entity_id: (req.body as { recipient: string }).recipient, outcome: 'SUCCESS', outcome_detail: 'Accepted (202)', correlation_id: 'CORR-TEST' });
  return { accepted: true, status_code: 202 };
});

// ---- audit
on('GET', '/audit', req => {
  const f = (k: string) => q(req, k);
  const list = db.audit.map(rawAudit).filter(a =>
    (!f('action') || a['action'] === f('action')) && (!f('actor_id') || a['actor_id'] === f('actor_id')) && (!f('entity_type') || a['entity_type'] === f('entity_type')) &&
    (!f('entity_id') || String(a['entity_id'] ?? '').toUpperCase() === f('entity_id').toUpperCase()) && (!f('outcome') || a['outcome'] === f('outcome')) &&
    (!f('correlation_id') || String(a['correlation_id']).toUpperCase().includes(f('correlation_id').toUpperCase())) && inRange(String(a['created_at']), req));
  return envelope(page(req, list));
});

// ---- interfaces
on('GET', '/interfaces', req => db.interfaces.filter(i => (!q(req, 'protocol') || i.protocol === q(req, 'protocol')) && (!q(req, 'health') || i.health === q(req, 'health'))).map(rawInterface));
on('POST', '/interfaces', (req, _m, user) => {
  if (!operator(user, 'INTERFACE')) throw fail(403, 'Your role cannot register interfaces');
  const b = req.body as { interface_code: string; name: string; protocol: InterfaceDef['protocol']; environment?: string; source_label?: string; target_label?: string; owner_group?: string };
  if (!/^[A-Za-z0-9_-]{3,60}$/.test(b.interface_code ?? '')) throw new Fail(422, [{ loc: ['body', 'interface_code'], msg: 'String should match pattern', type: 'string_pattern_mismatch' }]);
  if (findIf(b.interface_code)) throw fail(409, 'Interface code already exists', 'DUPLICATE');
  const d: InterfaceDef = { id: b.interface_code, code: b.interface_code, name: b.name, protocol: b.protocol, environment: (b.environment ?? 'QA') as 'QA', source_label: b.source_label ?? '', target_label: b.target_label ?? '',
    owner_group: b.owner_group ?? '', enabled: true, thresholds: {}, health: 'UNKNOWN', stats: { msg_per_hour: 0, failure_pct: 0, p95_ms: 0 } };
  db.interfaces.push(d);
  audit(user, { action: 'INTERFACE_REGISTERED', module_code: 'INTERFACE', entity_type: 'INTERFACE', entity_id: d.code, outcome: 'SUCCESS', correlation_id: 'CORR-REG' });
  return rawInterface(d);
}, 201);
on('GET', '/interfaces/overview', req => {
  // Same shape as the real backend (see toInterfaceOverview).
  const hours = Number(q(req, 'hours')) || 24;
  const ev = (i: InterfaceDef) => Math.round(i.stats.msg_per_hour * hours);
  const failed = (i: InterfaceDef) => Math.round((ev(i) * i.stats.failure_pct) / 100);
  const events = db.interfaces.reduce((s, i) => s + ev(i), 0), fails = db.interfaces.reduce((s, i) => s + failed(i), 0);
  const count = (h: string) => db.interfaces.filter(i => i.health === h).length;
  const by_protocol: Record<string, unknown> = {};
  for (const p of ['HL7_V2', 'FHIR_R4', 'REST'] as const) {
    const l = db.interfaces.filter(i => i.protocol === p);
    const e = l.reduce((s, i) => s + ev(i), 0), f = l.reduce((s, i) => s + failed(i), 0);
    by_protocol[p] = { events: e, success: e - f, failed: f, success_rate_pct: e ? ((e - f) * 100) / e : null, p95_ms: Math.max(0, ...l.map(i => i.stats.p95_ms)),
      health: l.some(i => i.health === 'DOWN') ? 'DOWN' : l.some(i => i.health === 'DEGRADED') ? 'DEGRADED' : 'HEALTHY' };
  }
  return envelope({
    window_hours: hours,
    totals: { events, success: events - fails, failed: fails, success_rate_pct: events ? ((events - fails) * 100) / events : null },
    by_protocol,
    health_counts: { HEALTHY: count('HEALTHY'), DEGRADED: count('DEGRADED'), DOWN: count('DOWN'), UNKNOWN: count('UNKNOWN') },
    active_alerts: db.alerts.filter(r => r.alert.module_code === 'INTERFACE' && !['RESOLVED', 'CLOSED'].includes(r.alert.status)).length,
    trend: [], queue: [], queue_total_pending: 0,
    top_failing: [...db.interfaces].filter(i => i.stats.failure_pct > 0).sort((a, b) => b.stats.failure_pct - a.stats.failure_pct).slice(0, 5)
      .map(i => ({ interface_id: uid(i.code), interface_code: i.code, failures: failed(i), failure_rate: i.stats.failure_pct, p95_ms: i.stats.p95_ms })),
    interfaces: db.interfaces.map(rawInterface),
  });
});
on('GET', '/interfaces/{interface_id}', (_r, m) => { const i = findIf(m[1]); if (!i) throw fail(404, 'Interface not found'); return rawInterface(i); });
on('PATCH', '/interfaces/{interface_id}', (req, m, user) => {
  const i = findIf(m[1]);
  if (!i) throw fail(404, 'Interface not found');
  if (!operator(user, 'INTERFACE')) throw fail(403, 'Your role cannot change interfaces');
  const b = req.body as { enabled?: boolean; owner_group?: string; thresholds?: Record<string, Record<string, number>> };
  const before = { enabled: i.enabled, owner_group: i.owner_group };
  if (b.enabled != null) i.enabled = b.enabled;
  if (b.owner_group != null) i.owner_group = b.owner_group;
  if (b.thresholds) i.thresholds = Object.values(b.thresholds)[0] ?? i.thresholds;
  audit(user, { action: 'INTERFACE_UPDATED', module_code: 'INTERFACE', entity_type: 'INTERFACE', entity_id: i.code, outcome: 'SUCCESS', before_json: before, after_json: { enabled: i.enabled, owner_group: i.owner_group }, correlation_id: 'CORR-IF' });
  return rawInterface(i);
});
on('GET', '/interfaces/{interface_id}/metrics', (req, m) => {
  const i = findIf(m[1]);
  if (!i) throw fail(404, 'Interface not found');
  const hours = Math.min(168, Number(q(req, 'hours')) || 6), buckets = 24, size = (hours * 60) / buckets;
  const rows: Raw[] = [];
  for (let k = 0; k < buckets; k++) {
    const t = ago((buckets - k) * size), late = k >= 18 && i.health !== 'HEALTHY';
    const add = (metric_name: string, metric_value: number, unit: string) => rows.push({ id: `${i.code}-${k}-${metric_name}`, interface_id: uid(i.code), metric_name, metric_value, unit, bucket_start: t, bucket_seconds: size * 60 });
    add('messages_processed', 55 + ((k * 7) % 9), 'count');
    add('messages_failed', late ? 14 + k : 1 + (k % 3), 'count');
    add('p95_latency_ms', late ? i.stats.p95_ms : 600 + (k % 4) * 30, 'ms');
  }
  return rows.filter(r => !q(req, 'metric_name') || r['metric_name'] === q(req, 'metric_name'));
});
on('GET', '/interfaces/{interface_id}/incidents', (_r, m) => { const i = findIf(m[1]); return db.alerts.map(r => r.alert).filter(a => a.source_entity_id === i?.code).map(rawAlert); });
on('GET', '/interface-events', req => {
  const f = (k: string) => q(req, k);
  const ifCode = f('interface_id') ? findIf(f('interface_id'))?.code : '';
  const list = db.events.filter(e =>
    (!f('interface_id') || e.interface_id === ifCode) && (!f('protocol') || e.protocol === f('protocol')) && (!f('event_type') || e.event_type === f('event_type')) &&
    (!f('result') || e.result === f('result')) && (!f('correlation_id') || e.correlation_id.toUpperCase().includes(f('correlation_id').toUpperCase())) &&
    (!f('ack') || (f('ack') === 'ACK' ? e.ack === 'AA' : !!e.ack && e.ack !== 'AA')) && inRange(e.occurred_at, req))
    .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
  const p = page(req, list);
  return { ...p, items: p.items.map(rawEvent) };
});
on('POST', '/interface-events', (req, _m, user) => {
  if (!operator(user, 'INTERFACE')) throw fail(403, 'Your role cannot ingest events');
  const b = req.body as Raw;
  const i = findIf(String(b['interface_id']));
  if (!i) throw fail(404, 'Interface not found');
  const e: InterfaceEvent = { id: `IF-EVT-${++db.seq.event}`, interface_id: i.code, event_type: String(b['event_type']), protocol: i.protocol, result: b['result'] as InterfaceEvent['result'],
    http_status: b['http_status'] as number, response_time_ms: b['response_time_ms'] as number, error_code: b['error_code'] as string, correlation_id: String(b['correlation_id'] ?? `CORR-${db.seq.event}`), occurred_at: new Date().toISOString() };
  db.events.unshift(e);
  return rawEvent(e);
}, 201);

// ---- prior authorization
on('GET', '/pa/requests', req => {
  refreshSla();
  const f = (k: string) => q(req, k);
  const list = db.paRequests.filter(p =>
    (!f('status') || p.status === f('status')) && (!f('readiness') || p.readiness === f('readiness')) && (!f('owner_id') || (p.owner_id ?? userId(p.owner)) === f('owner_id')) &&
    (!f('payer_id') || (PAYERS[p.payer] ?? p.payer) === f('payer_id')) && (!f('procedure_code') || p.procedure_code === f('procedure_code')) &&
    (!f('sla_state') || p.sla_state === f('sla_state')) && (!f('q') || `${p.code} ${p.synthetic_patient_id} ${p.procedure_code} ${p.procedure_description}`.toLowerCase().includes(f('q').toLowerCase())));
  return envelope(page(req, list.map(rawPa)));
});
on('POST', '/pa/requests', (req, _m, user) => {
  if (!operator(user, 'PRIOR_AUTH')) throw fail(403, 'Your role cannot create PA requests');
  const b = req.body as Raw;
  if (!/^SYN-[A-Za-z0-9-]{2,40}$/.test(String(b['synthetic_patient_id'] ?? ''))) throw new Fail(422, [{ loc: ['body', 'synthetic_patient_id'], msg: 'String should match pattern ^SYN-', type: 'string_pattern_mismatch' }]);
  const code = `PA-${++db.seq.pa}`, now = new Date().toISOString();
  const p: PaRequest = { id: code, code, synthetic_patient_id: String(b['synthetic_patient_id']), payer: payerName(String(b['payer_id'])), payer_id: String(b['payer_id']), plan_id: String(b['plan_id']),
    procedure_code: String(b['procedure_code']), procedure_description: String(b['procedure_description'] ?? ''), diagnosis_codes: (b['diagnosis_codes'] as string[]) ?? [], status: 'RECEIVED',
    owner_id: (b['owner_id'] as string) || undefined, owner: USERS.find(u => u.id === b['owner_id'])?.display_name, priority: (b['priority'] as 'STANDARD') ?? 'STANDARD', created_at: now,
    sla_due_at: String(b['sla_due_at'] ?? new Date(Date.now() + (b['priority'] === 'URGENT' ? 72 : 168) * 3600_000).toISOString()), sla_state: 'ON_TRACK', readiness: 'REVIEW_REQUIRED' };
  db.paRequests.unshift(p); db.evidence[code] = []; db.history[code] = [{ id: `${code}-H1`, to_status: 'RECEIVED', actor: user.display_name, created_at: now }];
  db.evaluate(code, true);
  audit(user, { action: 'PA_REQUEST_CREATED', module_code: 'PRIOR_AUTH', entity_type: 'PA_REQUEST', entity_id: code, outcome: 'SUCCESS', correlation_id: `CORR-${code}` });
  return rawPa(p);
}, 201);
const paDetail = (id: string) => {
  refreshSla();
  const p = findPa(id);
  if (!p) throw fail(404, 'PA request not found');
  const policy = p.policy_id ? db.policies.find(x => x.id === p.policy_id && x.version === p.policy_version) : undefined;
  return { p, policy };
};
on('GET', '/pa/requests/{request_id}', (_r, m) => {
  const { p, policy } = paDetail(m[1]);
  return envelope({
    request: rawPa(p), policy: policy ? rawPolicy(policy) : null,
    criteria_results: (db.criteria[p.code] ?? []).map(c => ({ ...c, id: `${p.code}-${c.criterion_id}` })),
    clinical_evidence: (db.evidence[p.code] ?? []).map(e => ({ id: e.id, evidence_type: e.evidence_type, description: e.description, evidence_date: e.evidence_date ?? null, source_label: e.source_label, availability_status: e.availability_status === 'MISSING' ? 'UNAVAILABLE' : e.availability_status })),
    workflow_history: (db.history[p.code] ?? []).map(h => ({ id: h.id, from_status: h.from_status ?? null, to_status: h.to_status, actor_id: userId(h.actor) ?? h.actor, note: h.note ?? null, created_at: h.created_at })),
    alerts: db.alerts.map(r => r.alert).filter(a => a.source_entity_id === p.code).map(rawAlert),
    latest_ai_analysis: db.paAi[p.code] ? { ...db.paAi[p.code], output_json: db.paAi[p.code].output, output: undefined } : null,
  });
});
const PATCHABLE: PaStatus[] = ['IN_REVIEW', 'PENDING_DOCUMENTATION', 'SUBMITTED_EXTERNALLY', 'PENDING_PAYER', 'COMPLETED', 'CANCELLED'];
on('PATCH', '/pa/requests/{request_id}', (req, m, user) => {
  const { p } = paDetail(m[1]);
  if (!operator(user, 'PRIOR_AUTH')) throw fail(403, 'Your role cannot update PA requests');
  const b = req.body as { owner_id?: string | null; status?: PaStatus; notes?: string; note?: string; review_readiness?: string };
  if ('review_readiness' in b) throw new Fail(422, [{ loc: ['body', 'review_readiness'], msg: 'review_readiness is derived by /evaluate and cannot be patched', type: 'extra_forbidden' }]);
  if (b.status && !PATCHABLE.includes(b.status)) throw new Fail(422, [{ loc: ['body', 'status'], msg: 'String should match pattern', type: 'string_pattern_mismatch' }]);
  if (b.status === 'SUBMITTED_EXTERNALLY' && !b.note?.trim()) throw new Fail(422, [{ loc: ['body', 'note'], msg: 'A transition note is required for SUBMITTED_EXTERNALLY', type: 'value_error' }]);
  const before = { status: p.status, owner_id: p.owner_id ?? userId(p.owner) };
  const now = new Date().toISOString();
  if (b.owner_id !== undefined) { p.owner_id = b.owner_id || undefined; p.owner = USERS.find(u => u.id === b.owner_id)?.display_name; }
  if (b.status && b.status !== p.status) { db.history[p.code].push({ id: `${p.code}-H${Date.now()}`, from_status: p.status, to_status: b.status, actor: user.display_name, note: b.note, created_at: now }); p.status = b.status; }
  if (b.notes) db.history[p.code].push({ id: `${p.code}-N${Date.now()}`, from_status: p.status, to_status: p.status, actor: user.display_name, note: b.notes, created_at: now });
  audit(user, { action: 'PA_REQUEST_UPDATED', module_code: 'PRIOR_AUTH', entity_type: 'PA_REQUEST', entity_id: p.code, outcome: 'SUCCESS', reason: b.note ?? b.notes, before_json: before, after_json: { status: p.status, owner_id: p.owner_id ?? null }, correlation_id: `CORR-${p.code}` });
  return rawPa(p);
});
on('POST', '/pa/requests/{request_id}/evidence', (req, m, user) => {
  const { p } = paDetail(m[1]);
  if (!operator(user, 'PRIOR_AUTH')) throw fail(403, 'Your role cannot attach evidence');
  const b = req.body as { evidence_type: string; source?: string; evidence_date?: string; summary?: string; availability_status?: 'AVAILABLE' | 'UNAVAILABLE' };
  if (!b.evidence_type || b.evidence_type.length < 2) throw new Fail(422, [{ loc: ['body', 'evidence_type'], msg: 'String should have at least 2 characters', type: 'string_too_short' }]);
  const ev = { id: `EV-${++db.seq.evidence}`, evidence_type: b.evidence_type, description: b.summary ?? '', evidence_date: b.evidence_date?.slice(0, 10), source_label: b.source ?? '', availability_status: (b.availability_status === 'UNAVAILABLE' ? 'MISSING' : 'AVAILABLE') as 'AVAILABLE' };
  (db.evidence[p.code] ??= []).push(ev);
  audit(user, { action: 'PA_EVIDENCE_ATTACHED', module_code: 'PRIOR_AUTH', entity_type: 'PA_REQUEST', entity_id: p.code, outcome: 'SUCCESS', outcome_detail: `${ev.id} ${ev.evidence_type}`, correlation_id: `CORR-${p.code}` });
  return { ...ev, request_id: uid(p.code) };
}, 201);
on('POST', '/pa/requests/{request_id}/evaluate', (_r, m, user) => {
  const { p } = paDetail(m[1]);
  if (!operator(user, 'PRIOR_AUTH')) throw fail(403, 'Your role cannot evaluate PA requests');
  const criteria = db.evaluate(p.code);
  return { review_readiness: p.readiness, criteria };
});
on('POST', '/pa/requests/{request_id}/analyze', (_r, m, user) => {
  const { p, policy } = paDetail(m[1]);
  if (!operator(user, 'PRIOR_AUTH')) throw fail(403, 'Your role cannot run AI analysis');
  const crit = db.criteria[p.code] ?? [];
  const unknown = crit.filter(c => c.outcome !== 'MET');
  const ai = {
    id: `AI-${p.code}-${Date.now()}`, entity_type: 'PA_REQUEST' as const, entity_id: uid(p.code), model_deployment: 'gpt-4.1 (Foundry: hcai-qa)', prompt_version: 'pa-v1.1',
    status: 'SUCCESS' as const, latency_ms: 2800, created_at: new Date().toISOString(),
    output: {
      summary: policy ? `Policy ${policy.id} v${policy.version} has ${crit.length} criteria; ${crit.length - unknown.length} are supported by evidence${unknown.length ? `, ${unknown.map(u => u.criterion_id).join(', ')} cannot be established from the supplied evidence.` : '.'}`
        : 'No matching policy was found for this payer, plan and procedure, so criteria cannot be evaluated.',
      observed_facts: crit.map(c => `${c.criterion_id} ${c.outcome}: ${c.text}`), possible_causes: [],
      recommended_actions: unknown.length || !policy ? [{ action: policy ? 'Request the missing documentation from the ordering provider' : 'Confirm the payer policy with the PA operations lead', requires_human_approval: true }, { action: 'Re-run criteria evaluation once evidence is attached', requires_human_approval: false }]
        : [{ action: 'Prepare the draft packet for staff review', requires_human_approval: true }],
      missing_items: unknown.flatMap(u => u.required_evidence), unknowns: ['Whether records exist outside the supplied evidence'],
      disclaimer: 'AI explains already-evaluated criteria and cannot change outcomes. It never approves, denies or submits a request.',
    },
  };
  db.paAi[p.code] = ai;
  audit(user, { action: 'AI_ANALYSIS_COMPLETED', module_code: 'PRIOR_AUTH', entity_type: 'PA_REQUEST', entity_id: p.code, outcome: 'SUCCESS', outcome_detail: `${ai.latency_ms} ms`, correlation_id: `CORR-${p.code}` });
  return envelope({ ...ai, output_json: ai.output, output: undefined });
});
const rawPacket = (code: string) => {
  const list = db.packets[code] ?? [];
  const k = list[list.length - 1];
  return k ? { id: k.id, request_id: uid(code), packet_version: k.packet_version, status: k.status, created_by: userId(k.created_by) ?? k.created_by, created_by_name: k.created_by, created_at: k.created_at, content_json: k.content } : null;
};
on('POST', '/pa/requests/{request_id}/draft-packet', (_r, m, user) => {
  const { p, policy } = paDetail(m[1]);
  if (!operator(user, 'PRIOR_AUTH')) throw fail(403, 'Your role cannot create draft packets');
  if (!policy) throw fail(409, 'A draft packet needs a matched policy', 'POLICY_UNKNOWN');
  const list = (db.packets[p.code] ??= []);
  list.push({ id: `PKT-${++db.seq.packet}`, request_id: p.code, packet_version: list.length + 1, status: 'DRAFT', created_by: user.display_name, created_at: new Date().toISOString(),
    content: { summary: `${p.procedure_description} (${p.procedure_code}) for ${p.synthetic_patient_id}, ${p.payer} ${p.plan_id}. Policy ${policy.id} v${policy.version}.`,
      outstanding_items: (db.criteria[p.code] ?? []).filter(c => c.outcome !== 'MET').map(c => `${c.criterion_id}: ${c.reason}`),
      disclaimer: 'DRAFT – STAFF REVIEW REQUIRED. Prepared with AI assistance from data. Checklist complete does not mean approved. Submission happens outside this application.' } });
  audit(user, { action: 'DRAFT_PACKET_CREATED', module_code: 'PRIOR_AUTH', entity_type: 'PA_REQUEST', entity_id: p.code, outcome: 'SUCCESS', outcome_detail: `v${list.length} DRAFT`, correlation_id: `CORR-${p.code}` });
  return rawPacket(p.code);
}, 201);
on('GET', '/pa/requests/{request_id}/draft-packet', (_r, m) => { const { p } = paDetail(m[1]); const k = rawPacket(p.code); if (!k) throw fail(404, 'No draft packet for this request'); return k; });
on('GET', '/pa/policies', req => envelope(db.policies.filter(p =>
  (!q(req, 'payer_id') || (PAYERS[p.payer] ?? p.payer) === q(req, 'payer_id')) && (!q(req, 'procedure_code') || p.procedure_code === q(req, 'procedure_code')) &&
  (!q(req, 'q') || `${p.id} ${p.payer} ${p.source_label}`.toLowerCase().includes(q(req, 'q').toLowerCase()))).map(rawPolicy)));
on('GET', '/pa/policies/{policy_id}/versions/{version}', (_r, m) => {
  const p = db.policies.find(x => (x.id === m[1] || uid(`${x.id}-${x.version}`) === m[1]) && String(x.version) === m[2]);
  if (!p) throw fail(404, 'Policy version not found');
  return rawPolicy(p);
});

// ---- simulator
const EMAIL_SCENARIOS = [
  { scenario_id: 'EM-001', module_code: 'EMAIL', name: 'SendGrid 503 then auto-retry succeeds', severity: 'HIGH', expected: 'INITIAL FAILED (transient) → AUTO_RETRY DELIVERED' },
  { scenario_id: 'EM-002', module_code: 'EMAIL', name: 'Permanent bounce (invalid mailbox)', severity: 'HIGH', expected: 'BOUNCED, no auto-retry' },
  { scenario_id: 'EM-003', module_code: 'EMAIL', name: 'Retries exhausted (3/3)', severity: 'CRITICAL', expected: 'FAILED, manual resend available' },
];
on('GET', '/simulations/scenarios', () => envelope([
  ...db.scenarios.map(s => ({ scenario_id: s.id, module_code: s.module_code, name: s.name, severity: s.severity, default_target: s.default_target, event_count: s.default_count, expected: s.expected })),
  ...EMAIL_SCENARIOS,
]));
function newAlert(module: ModuleCode, source: string, severity: Alert['severity'], title: string, scenario: string, corr: string): Alert {
  const now = new Date().toISOString(), code = db.nextAlertId();
  const a: Alert = { id: code, code, module_code: module, source_entity_type: module === 'INTERFACE' ? 'INTERFACE' : 'PA_REQUEST', source_entity_id: source, rule_code: `SCENARIO_${scenario.replace('-', '_')}`,
    scenario_id: scenario, severity, title, description: title, status: 'OPEN', correlation_id: corr, first_seen_at: now, last_seen_at: now, email: null };
  db.alerts.unshift({ alert: a, rule: { rule_code: a.rule_code, name: title, threshold: 'Scenario rule', observed: 'scenario events' }, related_events: [], timeline: [{ id: `${code}-E1`, event_type: 'OPEN', detail: `Scenario ${scenario} · rule fired`, actor: 'system', occurred_at: now }], ai_analysis: null });
  audit(null, { action: 'ALERT_CREATED', module_code: module, alert_id: code, entity_type: 'ALERT', entity_id: code, outcome: 'SUCCESS', outcome_detail: `scenario ${scenario}`, correlation_id: corr });
  return a;
}
function deliverLater(alertCode: string, ms = 5000) {
  setTimeout(() => {
    const n = db.notifications.find(x => x.alert_id === alertCode);
    const t = db.attempts.filter(x => x.alert_id === alertCode).at(-1);
    if (n && t && t.status === 'ACCEPTED') { t.status = 'DELIVERED'; t.delivered_at = new Date().toISOString(); n.status = 'DELIVERED'; n.delivered_at = t.delivered_at; db.refreshSummary(alertCode); }
  }, ms);
}
on('POST', '/simulations/interface/{scenario_id}', (req, m, user) => {
  const sc = db.scenarios.find(s => s.id === m[1] && s.module_code === 'INTERFACE');
  if (!sc) throw fail(404, 'Scenario not found');
  if (!operator(user, 'INTERFACE')) throw fail(403, 'Your role cannot run interface scenarios');
  const b = (req.body ?? {}) as { interface_id?: string | null; event_count?: number | null; seed?: number | null };
  const target = (b.interface_id && findIf(b.interface_id)?.code) || sc.default_target;
  const count = b.event_count || sc.default_count, run = `RUN-0${++db.seq.run}`, corr = `CORR-${run}`;
  audit(user, { action: 'SYNTHETIC_SCENARIO_EXECUTED', module_code: 'INTERFACE', entity_type: 'SCENARIO', entity_id: sc.id, outcome: 'SUCCESS', outcome_detail: run, correlation_id: corr });
  const steps = [{ stage: 'EVENTS', detail: `${count} events ingested for ${target} (seed ${b.seed ?? 42})` }];
  if (sc.severity === 'INFO') return { run_id: run, scenario_id: sc.id, events_created: count, correlation_id: corr, steps: [...steps, { stage: 'RULES', detail: 'No rule fired: healthy baseline' }, { stage: 'EMAIL', detail: 'No email for INFO' }] };
  const a = newAlert('INTERFACE', target, sc.severity, sc.name, sc.id, corr);
  const digest = sc.severity === 'WARNING';
  db.addNotification(a, ['interface-support@example.invalid'], digest ? 'interface-support (digest)' : 'interface-support',
    [{ status: 'ACCEPTED', api_status_code: 202, provider_message_id: `SG-${Math.random().toString(16).slice(2, 10)}`, queued_at: a.first_seen_at, accepted_at: a.first_seen_at }]);
  deliverLater(a.id);
  if (!digest) setTimeout(() => { const r = findAlert(a.id); if (r) r.ai_analysis = db.aiForAlert(a); }, 2500);
  return { run_id: run, scenario_id: sc.id, events_created: count, correlation_id: corr, alert: { id: uid(a.id), alert_key: a.id },
    steps: [...steps, { stage: 'RULE', detail: `Fired: ${sc.expected}` }, { stage: 'ALERT', detail: `${a.id} ${a.severity} created (OPEN) and audited` },
      { stage: 'AI', detail: digest ? 'AI on request only (WARNING)' : 'Foundry analysis queued (async)' }, { stage: 'EMAIL', detail: digest ? 'Added to WARNING digest' : 'INITIAL email accepted by SendGrid (202)' }] };
});
on('POST', '/simulations/pa/{scenario_id}', (_r, m, user) => {
  const sc = db.scenarios.find(s => s.id === m[1] && s.module_code === 'PRIOR_AUTH');
  if (!sc) throw fail(404, 'Scenario not found');
  if (!operator(user, 'PRIOR_AUTH')) throw fail(403, 'Your role cannot run PA scenarios');
  const run = `RUN-0${++db.seq.run}`, corr = `CORR-${run}`, code = `PA-${++db.seq.pa}`, now = new Date().toISOString();
  const payer = sc.id === 'PA-004' ? 'Fabrikam Mutual' : 'Northwind Health', plan = sc.id === 'PA-004' ? 'PLAN-BASIC-03' : 'PLAN-GOLD-01';
  const dueMin = sc.id === 'PA-003' ? -60 : sc.id === 'PA-002' ? 180 : 2880;
  db.paRequests.unshift({ id: code, code, synthetic_patient_id: `SYN-PAT-${3000 + db.seq.pa}`, payer, payer_id: PAYERS[payer], plan_id: plan, procedure_code: sc.id === 'PA-004' ? '74177' : '72148',
    procedure_description: sc.id === 'PA-004' ? 'CT abdomen and pelvis with contrast' : 'MRI lumbar spine without contrast', diagnosis_codes: ['M54.50'], status: 'RECEIVED', created_at: now,
    sla_due_at: new Date(Date.now() + dueMin * 60_000).toISOString(), sla_state: 'ON_TRACK', readiness: 'REVIEW_REQUIRED' });
  const ev = (t: string, d: string) => ({ id: `EV-${++db.seq.evidence}`, evidence_type: t, description: d, source_label: 'EHR extract', availability_status: 'AVAILABLE' as const, evidence_date: now.slice(0, 10) });
  db.evidence[code] = sc.id === 'PA-007' ? [ev('clinical_note', 'Clinical note'), ev('diagnosis', 'Diagnosis M54.50'), ev('treatment_history', 'Physical therapy 6 weeks'), ev('imaging_history', 'No prior MRI')] : [ev('clinical_note', 'Clinical note')];
  db.history[code] = [{ id: `${code}-H1`, to_status: 'RECEIVED', actor: 'system', created_at: now }];
  db.evaluate(code); refreshSla();
  audit(user, { action: 'SYNTHETIC_SCENARIO_EXECUTED', module_code: 'PRIOR_AUTH', entity_type: 'SCENARIO', entity_id: sc.id, outcome: 'SUCCESS', outcome_detail: run, correlation_id: corr });
  const steps = [{ stage: 'PA', detail: `${code} created and evaluated → ${findPa(code)!.readiness}` }];
  if (sc.severity === 'INFO') return { run_id: run, scenario_id: sc.id, correlation_id: corr, request: { id: uid(code), request_code: code }, steps: [...steps, { stage: 'RULES', detail: 'No alert: checklist complete' }] };
  const a = newAlert('PRIOR_AUTH', code, sc.severity, sc.name, sc.id, corr);
  db.addNotification(a, ['pa-operations@example.invalid'], 'pa-operations', [{ status: 'ACCEPTED', api_status_code: 202, provider_message_id: `SG-${Math.random().toString(16).slice(2, 10)}`, queued_at: now, accepted_at: now }]);
  deliverLater(a.id);
  return { run_id: run, scenario_id: sc.id, correlation_id: corr, alert_id: uid(a.id), steps: [...steps, { stage: 'ALERT', detail: `${a.id} ${a.severity} created (OPEN)` }, { stage: 'EMAIL', detail: 'INITIAL email accepted by SendGrid (202)' }] };
});
on('POST', '/simulations/email/{scenario_id}', (_r, m, user) => {
  const sc = EMAIL_SCENARIOS.find(s => s.scenario_id === m[1]);
  if (!sc) throw fail(404, 'Scenario not found');
  if (user.role !== 'ADMIN') throw fail(403, 'Only Admin can run email scenarios');
  const run = `RUN-0${++db.seq.run}`, corr = `CORR-${run}`;
  const a = newAlert('INTERFACE', 'INT-FHIR-PATIENT-QA', sc.severity as Alert['severity'], `Email test: ${sc.name}`, sc.scenario_id, corr);
  const rc = ['interface-support@example.invalid'];
  const f = (code: string, msg: string, transient: boolean, status: number, trig: EmailAttempt['trigger_type']) => ({ status: 'FAILED' as const, api_status_code: status, error_code: code, error_message: msg, is_transient: transient, queued_at: new Date().toISOString(), trigger_type: trig });
  if (sc.scenario_id === 'EM-001') { db.addNotification(a, rc, 'interface-support', [f('SENDGRID_503', 'SendGrid service unavailable (503)', true, 503, 'INITIAL'), { status: 'ACCEPTED', api_status_code: 202, provider_message_id: 'SG-em001', queued_at: new Date().toISOString(), accepted_at: new Date().toISOString(), trigger_type: 'AUTO_RETRY' }]); deliverLater(a.id); }
  if (sc.scenario_id === 'EM-002') { db.addNotification(a, ['nobody@invalid.example'], 'interface-support', [{ status: 'BOUNCED', api_status_code: 202, provider_message_id: 'SG-em002', queued_at: new Date().toISOString(), error_message: '550 mailbox unavailable (synthetic)' }]); }
  if (sc.scenario_id === 'EM-003') { db.addNotification(a, rc, 'interface-support', [f('SENDGRID_503', 'SendGrid 503', true, 503, 'INITIAL'), f('SENDGRID_503', 'SendGrid 503', true, 503, 'AUTO_RETRY'), f('SENDGRID_503', 'SendGrid 503', true, 503, 'AUTO_RETRY')]); const n = db.notifications.at(-1)!; n.status = 'FAILED'; db.refreshSummary(a.id); }
  audit(user, { action: 'SYNTHETIC_SCENARIO_EXECUTED', module_code: 'PLATFORM', entity_type: 'SCENARIO', entity_id: sc.scenario_id, outcome: 'SUCCESS', outcome_detail: run, correlation_id: corr });
  return { run_id: run, scenario_id: sc.scenario_id, correlation_id: corr, alert_id: uid(a.id), steps: [{ stage: 'ALERT', detail: `${a.id} created` }, { stage: 'EMAIL', detail: sc.expected }] };
});
on('POST', '/simulations/reset', (_r, _m, user) => {
  if (user.role !== 'ADMIN') throw fail(403, 'Only Admin can reset demo data');
  const keep = db.audit;
  db = new MockDb();
  db.audit = keep;
  audit(user, { action: 'DEMO_DATA_RESET', module_code: 'PLATFORM', entity_type: 'CONFIG', entity_id: 'demo-data', outcome: 'SUCCESS', correlation_id: 'CORR-RESET' });
  return { reset: true };
});

// ------------------------------------------------------------------ interceptor
export const mockBackendInterceptor: HttpInterceptorFn = (req, next) => {
  if (!environment.useMockApi || !req.url.startsWith(API)) return next(req);
  const path = req.url.slice(API.length).split('?')[0];
  // Demo/test aid: records every request that reached the "server" (cache hits never get here).
  const log = ((globalThis as Record<string, unknown>)['__mockApiCalls'] ??= []) as string[];
  log.push(`${req.method} ${path}`);
  return handle(req, path).pipe(materialize(), delay(path.endsWith('/analyze') ? 1200 : 200), dematerialize());
};

function handle(req: HttpRequest<unknown>, path: string): Observable<HttpResponse<unknown>> {
  try {
    if (req.method === 'POST' && path === '/auth/login') {
      const b = req.body as { username: string; password: string };
      const u = USERS.find(x => x.username === b.username?.trim().toLowerCase() && x.password === b.password);
      if (!u) throw fail(401, 'Invalid username or password');
      audit({ ...u }, { action: 'USER_SIGNED_IN', module_code: 'PLATFORM', entity_type: 'USER', entity_id: u.username, outcome: 'SUCCESS', correlation_id: 'CORR-AUTH' });
      const exp = Date.now() + 8 * 3600_000;
      // Token only: the client then calls GET /auth/me (same as a typical FastAPI OAuth2 login).
      return of(new HttpResponse({ status: 200, body: { access_token: 'mock.' + btoa(JSON.stringify({ sub: u.id, exp })), token_type: 'bearer', expires_in: 8 * 3600 } }));
    }
    if (req.method === 'GET' && path === '/health') return of(new HttpResponse({ status: 200, body: { status: 'ok', database: 'ok', version: '1.4.0' } }));
    const user = userFrom(req);
    if (!user) throw fail(401, 'Not authenticated');
    // Same module read guard as the real API: e.g. Interface Support gets 403 on /pa/*.
    const mod: ModuleCode | null = /^\/(pa|simulations\/pa)(\/|$)/.test(path) ? 'PRIOR_AUTH' : /^\/(interfaces|interface-events|simulations\/interface)(\/|$)/.test(path) ? 'INTERFACE' : null;
    if (path === '/monitoring/summary') {
      const m = q(req, 'module') || 'ALL';
      if (m === 'ALL' ? user.role !== 'ADMIN' : !MODULE_ROLES[m as ModuleCode]?.includes(user.role)) throw fail(403, `Module '${m}' access denied for role '${ROLE_LABELS[user.role]}'`);
    }
    if (mod && !MODULE_ROLES[mod].includes(user.role)) throw fail(403, `Module '${mod}' access denied for role '${ROLE_LABELS[user.role]}'`);
    for (const [method, re, h, status] of routes) {
      const m = path.match(re);
      if (m && method === req.method) return of(new HttpResponse({ status: status ?? 200, body: h(req, m.map(decodeURIComponent) as unknown as RegExpMatchArray, user) }));
    }
    throw fail(404, `Not Found: ${req.method} ${path}`);
  } catch (e) {
    const f = e instanceof Fail ? e : new Fail(500, String(e));
    return throwError(() => new HttpErrorResponse({ status: f.status, url: req.url, error: { detail: f.detail } }));
  }
}
