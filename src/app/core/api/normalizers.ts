/**
 * Response normalizers for the FastAPI backend (OpenAPI v1.2.0).
 *
 * The OpenAPI document declares every 200 response as `{}` (no schema), so the exact JSON shape is not
 * published. These functions accept the column names from the guide's database design (§10) plus the most
 * likely alternatives, and convert them into the typed models the screens use.
 * If the backend returns a field under a different name, add that name to the relevant `pick(...)` call:
 * no component needs to change.
 */
import {
  MonitoringSummary,
  AiAnalysis, Alert, AlertDetail, AlertEvent, AppUser, AuditLog, ClinicalEvidence, CriterionResult, DraftPacket,
  EmailAttempt, EmailNotification, EmailStatus, EmailSummary, InterfaceDef, InterfaceEvent, InterfaceOverview, MetricPoint,
  NotificationListItem, NotificationRule, NotificationRuleSettings, Page, PaPolicy, PaRequest, PaRequestDetail, Protocol,
  RelatedEvent, Role, Scenario, SimulationResult, SlaState, WorkflowHistory, ReviewReadiness, InterfaceHealth,
} from '../models';

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

// ---------------------------------------------------------------- primitives
/** First non-null value among the given keys (supports dotted paths like "owner.display_name"). */
export function pick<T = any>(raw: Raw | null | undefined, ...keys: string[]): T | undefined { // eslint-disable-line @typescript-eslint/no-explicit-any
  if (!raw) return undefined;
  for (const k of keys) {
    const v = k.split('.').reduce<any>((o, part) => (o == null ? undefined : o[part]), raw); // eslint-disable-line @typescript-eslint/no-explicit-any
    if (v !== undefined && v !== null && v !== '') return v as T;
  }
  return undefined;
}
const str = (raw: Raw, ...keys: string[]) => { const v = pick(raw, ...keys); return v === undefined ? '' : String(v); };
const num = (raw: Raw, fallback: number, ...keys: string[]) => { const v = Number(pick(raw, ...keys)); return Number.isFinite(v) ? v : fallback; };
const upper = <T extends string>(v: unknown, fallback: T): T => (v ? String(v).toUpperCase().replace(/[\s-]+/g, '_') as T : fallback);
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : v == null ? [] : typeof v === 'string' ? safeJson(v, [v]) : [v]); // eslint-disable-line @typescript-eslint/no-explicit-any
function safeJson<T>(s: string, fallback: T): T { try { const p = JSON.parse(s); return Array.isArray(p) ? p as T : fallback; } catch { return fallback; } }
const obj = (v: unknown): Raw => (v && typeof v === 'object' ? (v as Raw) : typeof v === 'string' ? (() => { try { return JSON.parse(v); } catch { return {}; } })() : {});

/** Unwraps `{data, meta, errors}` (guide §9.5) or returns the body as-is. */
export function unwrap(body: unknown): any { // eslint-disable-line @typescript-eslint/no-explicit-any
  const b = body as Raw;
  return b && typeof b === 'object' && !Array.isArray(b) && 'data' in b && ('meta' in b || 'errors' in b || Object.keys(b).length === 1) ? b['data'] : body;
}

/** Accepts a bare array, `{items,total}`, `{results,count}`, `{data:[...] , meta:{total}}` and similar. */
export function toPage<T>(body: unknown, map: (r: Raw) => T, limit = 50, offset = 0): Page<T> {
  const env = body as Raw;
  const inner = unwrap(body);
  const list = Array.isArray(inner) ? inner : arr(pick(inner, 'items', 'results', 'rows', 'records', 'data', 'alerts', 'requests', 'events', 'logs', 'interfaces', 'notifications', 'policies', 'users', 'scenarios', 'criteria', 'attempts'));
  const total = pick<number>(inner && !Array.isArray(inner) ? inner : {}, 'total', 'count', 'total_count') ?? pick<number>(env, 'meta.total', 'total');
  return { items: list.map(r => map(obj(r))), total: total == null ? null : Number(total), limit: num(inner ?? {}, limit, 'limit'), offset: num(inner ?? {}, offset, 'offset') };
}
export const toList = <T>(body: unknown, map: (r: Raw) => T): T[] => toPage(body, map).items;

/** Human-readable message from FastAPI (`detail`), the guide envelope (`errors[]`) or a plain string. */
export function errorMessage(body: unknown, fallback = 'Request failed'): { message: string; code?: string; retryAfter?: number } {
  const b = obj(body);
  const e0 = arr(b['errors'])[0];
  if (e0) return { message: str(e0, 'message', 'msg', 'detail') || fallback, code: str(e0, 'code'), retryAfter: pick(e0, 'retry_after_seconds') };
  const d = b['detail'];
  if (typeof d === 'string') return { message: d };
  if (Array.isArray(d)) return { message: d.map(x => `${arr(x?.loc).slice(1).join('.')}: ${x?.msg}`).join('; ') || fallback };
  if (d && typeof d === 'object') return { message: str(d, 'message', 'msg', 'detail') || fallback, code: str(d, 'code', 'error'), retryAfter: pick(d, 'retry_after_seconds', 'retry_after') };
  return { message: typeof body === 'string' && body ? body : str(b, 'message', 'error') || fallback };
}

// ---------------------------------------------------------------- auth
const ROLE_ALIASES: Record<string, Role> = {
  ADMIN: 'ADMIN', ADMINISTRATOR: 'ADMIN', INTERFACE_SUPPORT: 'INTERFACE_SUPPORT', INTERFACE: 'INTERFACE_SUPPORT',
  PA_COORDINATOR: 'PA_COORDINATOR', COORDINATOR: 'PA_COORDINATOR', REVIEWER: 'REVIEWER', READ_ONLY: 'READ_ONLY', READONLY: 'READ_ONLY', VIEWER: 'READ_ONLY',
};
export const toRole = (v: unknown): Role => ROLE_ALIASES[upper(v, 'READ_ONLY')] ?? 'READ_ONLY';

export function toUser(r: Raw): AppUser {
  return {
    id: str(r, 'id', 'user_id', 'username'), username: str(r, 'username', 'user_name', 'email'),
    display_name: str(r, 'display_name', 'full_name', 'name', 'username'), email: str(r, 'email'),
    role: toRole(pick(r, 'role', 'role_code', 'roles.0')),
  };
}

export function toLogin(body: unknown): { token: string; user: AppUser | null; expiresAt: string } {
  const r = obj(unwrap(body));
  const token = str(r, 'access_token', 'token', 'jwt', 'id_token');
  const expiresIn = pick<number>(r, 'expires_in');
  const exp = str(r, 'expires_at') || new Date(Date.now() + (expiresIn ? expiresIn * 1000 : 8 * 3600_000)).toISOString();
  const u = pick<Raw>(r, 'user', 'profile');
  return { token, user: u ? toUser(u) : null, expiresAt: exp };
}

// ---------------------------------------------------------------- alerts & email
function toEmailSummary(r: Raw): EmailSummary | null {
  const e = obj(pick(r, 'email', 'email_notification', 'notification', 'notifications.0'));
  const nested = Object.keys(e).length > 0;
  const src = nested ? e : r;
  // Flat alert rows only count as having email when an explicit email_* field is present.
  if (!nested && pick(r, 'email_status', 'current_delivery_status', 'delivery_status') === undefined) return null;
  return {
    notification_id: str(src, 'notification_id', 'id'),
    provider: 'SendGrid',
    status: upper<EmailStatus>(nested ? pick(src, 'current_delivery_status', 'delivery_status', 'status', 'email_status') : pick(src, 'email_status', 'current_delivery_status', 'delivery_status'), 'QUEUED'),
    attempt_count: num(src, 0, 'attempt_count', 'email_attempt_count', 'attempts'),
    max_retries: num(src, 3, 'max_retries'),
    manual_resend_count: num(src, 0, 'manual_resend_count', 'manual_resends'),
    last_resend_at: pick(src, 'last_resend_at'),
    last_error: pick(src, 'last_error', 'email_last_error'),
  };
}

export function toAlert(r: Raw): Alert {
  const id = str(r, 'id', 'alert_id', 'alert_key');
  const module = upper<Alert['module_code']>(pick(r, 'module_code', 'module'), 'INTERFACE');
  return {
    // Backend ids are readable (ALT-1042); alert_key (PA:MISSING_EVIDENCE:PA-10742) is the dedup key, kept only as a fallback label.
    id, code: /^ALT-/i.test(id) ? id : str(r, 'alert_code', 'code', 'alert_key') || id,
    module_code: module,
    source_entity_type: upper(pick(r, 'source_entity_type'), module === 'INTERFACE' ? 'INTERFACE' : 'PA_REQUEST'),
    source_entity_id: str(r, 'source_entity_code', 'source_code', 'interface_code', 'request_code', 'source_entity_id'),
    rule_code: str(r, 'rule_code', 'rule.rule_code'),
    scenario_id: pick(r, 'scenario_id', 'scenario_code'),
    severity: upper(pick(r, 'severity'), 'INFO'),
    title: str(r, 'title', 'name'),
    description: str(r, 'description'),
    status: upper(pick(r, 'status'), 'OPEN'),
    owner_id: pick(r, 'owner_id', 'owner.id'),
    owner: pick(r, 'owner_name', 'owner.display_name', 'owner_display_name', 'owner'),
    correlation_id: str(r, 'correlation_id'),
    first_seen_at: str(r, 'first_seen_at', 'created_at'),
    last_seen_at: str(r, 'last_seen_at', 'updated_at', 'first_seen_at', 'created_at'),
    resolved_at: pick(r, 'resolved_at'),
    email: toEmailSummary(r),
  };
}

export function toAttempt(r: Raw): EmailAttempt {
  const rec = pick(r, 'recipients', 'recipients_json', 'to');
  return {
    id: str(r, 'id', 'attempt_id'),
    notification_id: str(r, 'notification_id'),
    alert_id: str(r, 'alert_id'),
    attempt_number: num(r, 1, 'attempt_number', 'attempt'),
    trigger_type: upper(pick(r, 'trigger_type', 'trigger'), 'INITIAL'),
    initiated_by: pick(r, 'initiated_by_name', 'initiated_by.display_name', 'initiated_by', 'initiated_by_user_id'),
    resend_reason: pick(r, 'resend_reason', 'reason'),
    recipients: arr(rec).map(x => (typeof x === 'string' ? x : str(obj(x), 'email', 'address'))),
    provider: 'SendGrid',
    status: upper(pick(r, 'status', 'delivery_status'), 'QUEUED'),
    api_status_code: pick(r, 'api_status_code', 'provider_status_code', 'http_status', 'smtp_response_code'),
    provider_message_id: pick(r, 'provider_message_id', 'sg_message_id', 'message_id'),
    error_code: pick(r, 'error_code'),
    error_message: pick(r, 'error_message', 'error'),
    is_transient: pick(r, 'is_transient'),
    queued_at: str(r, 'queued_at', 'created_at', 'attempted_at'),
    accepted_at: pick(r, 'accepted_at', 'attempted_at'),
    delivered_at: pick(r, 'delivered_at', 'completed_at'),
  };
}

export function toNotification(r: Raw): NotificationListItem {
  const s = toEmailSummary({ email: r }) as EmailSummary;
  return {
    ...s, notification_id: str(r, 'id', 'notification_id'),
    alert_id: str(r, 'alert_id'), alert_code: /^ALT-/i.test(str(r, 'alert_id')) ? str(r, 'alert_id') : pick(r, 'alert_code', 'alert_key'),
    module_code: pick(r, 'module_code'), severity: pick(r, 'severity'),
    recipient_group: str(r, 'recipient_group'), recipients: arr(pick(r, 'recipients', 'recipients_json')).map(String),
    subject: str(r, 'subject'), template_id: str(r, 'template_id'), created_at: str(r, 'created_at'),
    accepted_at: pick(r, 'accepted_at'), delivered_at: pick(r, 'delivered_at', 'sent_at'), provider_message_id: pick(r, 'provider_message_id'),
  };
}

/** Backend sends status COMPLETED (also accepts SUCCESS/SUCCEEDED); FAILED/ERROR → FAILED; ai_available=false → UNAVAILABLE. */
function aiStatus(s: unknown, hasOutput: boolean, available: unknown): AiAnalysis['status'] {
  if (available === false && !hasOutput) return 'UNAVAILABLE';
  const v = String(s ?? '').toUpperCase();
  if (['COMPLETED', 'SUCCESS', 'SUCCEEDED', 'DONE', 'OK'].includes(v)) return hasOutput ? 'SUCCESS' : 'UNAVAILABLE';
  if (['FAILED', 'ERROR', 'TIMEOUT'].includes(v)) return 'FAILED';
  return hasOutput ? 'SUCCESS' : 'UNAVAILABLE';
}
export function toAi(r: Raw | null | undefined): AiAnalysis | null {
  if (!r || !Object.keys(r).length) return null;
  const out = obj(pick(r, 'output', 'output_json', 'result'));
  const has = Object.keys(out).length > 0;
  const model = str(r, 'model_deployment', 'model');
  // The backend still returns text when the AI model is unreachable (model "disabled", disclaimer "AI was unavailable"):
  // that text is its rule-based fallback, not AI output, and is flagged so the screen can say so.
  const fallback = has && (pick(r, 'ai_available') === false || /^(disabled|none|fallback|rules?|stub|mock)$/i.test(model)
    || /AI (was|is) (unavailable|disabled|not configured)/i.test(str(out, 'disclaimer')));
  return {
    fallback,
    id: str(r, 'id'), entity_type: upper(pick(r, 'entity_type'), 'ALERT'), entity_id: str(r, 'entity_id'),
    model_deployment: model, prompt_version: str(r, 'prompt_version'),
    status: aiStatus(pick(r, 'status'), has, pick(r, 'ai_available')),
    latency_ms: num(r, 0, 'latency_ms'), created_at: str(r, 'created_at'), error_message: pick(r, 'error_message', 'error.message', 'error'),
    output: has ? {
      summary: str(out, 'summary'),
      observed_facts: arr(pick(out, 'observed_facts', 'facts')).map(String),
      possible_causes: arr(pick(out, 'possible_causes', 'causes')).map(c => typeof c === 'string' ? { cause: c, confidence: 'LOW' as const, signals: [] }
        : { cause: str(c, 'description', 'cause', 'hypothesis', 'text'), confidence: upper(pick(c, 'confidence'), 'LOW'), signals: arr(pick(c, 'supporting_signals', 'signals')).map(String) }),
      impact: pick(out, 'impact'),
      telemetry_evidence: arr(pick(out, 'telemetry_evidence', 'telemetry', 'technical_evidence')).map(x => typeof x === 'string'
        ? { label: x, value: '' }
        : { label: str(x, 'metric', 'name', 'label', 'signal', 'description'), value: x['value'] == null ? str(x, 'observation', 'detail') : String(x['value']) + (x['unit'] ? ' ' + x['unit'] : ''), source: pick(x, 'source') }),
      recommended_actions: arr(pick(out, 'recommended_actions', 'next_steps', 'actions')).map(a => typeof a === 'string' ? { action: a, requires_human_approval: true } : { action: str(a, 'action', 'text', 'step'), requires_human_approval: pick(a, 'requires_human_approval') ?? true }),
      unknowns: arr(pick(out, 'unknowns', 'uncertainties')).map(String),
      missing_items: arr(pick(out, 'missing_items', 'missing_evidence')).map(x => typeof x === 'string' ? x : str(x, 'item', 'evidence_type', 'text')),
      disclaimer: str(out, 'disclaimer') || 'AI-assisted analysis; staff verification required.',
    } : undefined,
  };
}

/** Object → "key value · key value"; scalars as text; null → "—". */
function kv(v: unknown): string {
  if (v == null || v === '') return '—';
  if (typeof v === 'object') { const e = Object.entries(v as Raw); return e.length ? e.map(([k, x]) => `${k} ${x}`).join(' · ') : '—'; }
  return String(v);
}
export function toAlertDetail(body: unknown): AlertDetail {
  const r = obj(unwrap(body));
  const a = obj(pick(r, 'alert')) ;
  const alert = toAlert(Object.keys(a).length ? a : r);
  const rule = obj(pick(r, 'rule', 'monitoring_rule'));
  const thr = pick(rule, 'threshold', 'threshold_json');
  return {
    alert,
    rule: {
      rule_code: str(rule, 'rule_code', 'code') || alert.rule_code, name: str(rule, 'name'),
      threshold: kv(thr),
      observed: kv(pick(rule, 'observed', 'observed_value') ?? pick(r, 'observed')),
    },
    related_events: arr(pick(r, 'related_events', 'events', 'interface_events')).map(e => toRelatedEvent(obj(e))),
    sanitized_payload: (() => { const p = pick(r, 'sanitized_payload', 'payload', 'related_events.0.payload_json'); return p == null ? undefined : typeof p === 'string' ? p : JSON.stringify(p, null, 2); })(),
    timeline: arr(pick(r, 'timeline', 'alert_events', 'history')).map(t => toAlertEvent(obj(t))),
    ai_analysis: toAi(obj(pick(r, 'ai_analysis', 'latest_ai_analysis', 'analysis', 'ai_analyses.0'))),
    notifications: arr(pick(r, 'notifications', 'email_notifications')).map(n => toNotification(obj(n))),
  };
}
function toRelatedEvent(e: Raw): RelatedEvent {
  return { id: str(e, 'event_code', 'id'), occurred_at: str(e, 'occurred_at'), http_status: pick(e, 'http_status'), response_time_ms: pick(e, 'response_time_ms'), result: pick(e, 'result') ? upper(pick(e, 'result'), 'ERROR') : undefined, error_code: pick(e, 'error_code'), message_type: pick(e, 'message_type', 'resource_type', 'type'),
    details: Object.entries(obj(pick(e, 'payload', 'payload_json', 'details'))).filter(([, v]) => v != null && v !== '' && typeof v !== 'object').map(([key, value]) => ({ key, value: String(value) })) };
}
function toAlertEvent(t: Raw): AlertEvent {
  const payload = obj(pick(t, 'event_payload'));
  return { id: str(t, 'id'), event_type: str(t, 'event_type', 'type'), detail: str(t, 'detail', 'note', 'notes', 'reason') || str(payload, 'note', 'notes', 'status', 'message'),
    actor: pick(t, 'actor_name', 'actor', 'actor_id') ?? pick(payload, 'actor', 'actor_name'), occurred_at: str(t, 'occurred_at', 'at', 'created_at') };
}

// ---------------------------------------------------------------- audit
export function toAudit(r: Raw): AuditLog {
  const entityType = upper<string>(pick(r, 'entity_type'), 'ENTITY');
  const entityId = str(r, 'entity_code', 'entity_id');
  return {
    id: str(r, 'id'), actor_id: pick(r, 'actor_id'), actor: str(r, 'actor_name', 'actor.display_name', 'actor') || (pick(r, 'actor_id') ? '' : 'system'),
    actor_role: pick(r, 'actor_role') ? (upper<string>(pick(r, 'actor_role'), '') === 'SYSTEM' ? 'SYSTEM' : toRole(pick(r, 'actor_role'))) : 'SYSTEM',
    action: str(r, 'action'), module_code: pick(r, 'module_code', 'module'),
    alert_id: pick(r, 'alert_id', 'alert_key') ?? (entityType === 'ALERT' ? entityId : undefined),
    entity_type: entityType, entity_id: entityId,
    outcome: upper(pick(r, 'outcome'), 'SUCCESS'), outcome_detail: pick(r, 'outcome_detail', 'detail', 'message'),
    reason: pick(r, 'reason'), before_json: obj(pick(r, 'before_json', 'before')), after_json: obj(pick(r, 'after_json', 'after')),
    correlation_id: str(r, 'correlation_id'), created_at: str(r, 'created_at', 'timestamp'),
  };
}

// ---------------------------------------------------------------- settings
export function toRuleSettings(body: unknown): NotificationRuleSettings {
  const r = unwrap(body);
  const list = Array.isArray(r) ? r : arr(pick(r, 'rules', 'settings', 'items', 'notification_settings'));
  const g = obj(pick(r, 'guardrails', 'limits'));
  return {
    provider: str(obj(r), 'provider') || 'SendGrid',
    guardrails: Object.keys(g).length ? {
      max_auto_retries: num(g, 3, 'max_auto_retries'), backoff_minutes: arr(pick(g, 'backoff_minutes')).map(Number),
      max_manual_resends: num(g, 5, 'max_manual_resends'), cooldown_seconds: num(g, 300, 'cooldown_seconds', 'resend_cooldown_seconds'),
    } : null,
    rules: list.map(x => obj(x)).map(x => ({
      module_code: upper(pick(x, 'module_code'), 'INTERFACE'), severity: upper(pick(x, 'severity'), 'HIGH'),
      recipient_group: arr(pick(x, 'recipient_group', 'recipient_groups', 'recipients')).map(String),
      enabled: pick(x, 'enabled') ?? true, use_digest: pick(x, 'use_digest', 'digest') ?? false,
      escalation_minutes: pick(x, 'escalation_minutes') ?? null,
    } as NotificationRule)),
  };
}

// ---------------------------------------------------------------- interfaces
const HEALTHS: InterfaceHealth[] = ['HEALTHY', 'DEGRADED', 'DOWN', 'UNKNOWN'];
export function toInterface(r: Raw): InterfaceDef {
  const id = str(r, 'id', 'interface_id', 'interface_code');
  const cfg = obj(pick(r, 'configuration_json', 'configuration', 'config'));
  const stats = obj(pick(r, 'stats', 'metrics', 'latest_metrics'));
  const h = upper(pick(r, 'health', 'health_status', 'status'), 'UNKNOWN') as InterfaceHealth;
  return {
    id, code: str(r, 'interface_code', 'code') || id, name: str(r, 'name'),
    protocol: upper<Protocol>(pick(r, 'protocol'), 'REST'), environment: upper(pick(r, 'environment'), 'QA'),
    source_label: str(r, 'source_label'), target_label: str(r, 'target_label'), owner_group: str(r, 'owner_group'),
    enabled: pick(r, 'enabled') ?? true,
    thresholds: (Object.keys(obj(pick(r, 'thresholds'))).length ? obj(pick(r, 'thresholds')) : Object.keys(obj(pick(r, 'effective_thresholds'))).length ? obj(pick(r, 'effective_thresholds')) : obj(pick(cfg, 'thresholds'))) as InterfaceDef['thresholds'],
    health: HEALTHS.includes(h) ? h : 'UNKNOWN',
    stats: {
      msg_per_hour: num(stats, num(r, 0, 'msg_per_hour', 'events_last_hour'), 'msg_per_hour', 'events_per_hour', 'volume'),
      failure_pct: num(stats, num(r, 0, 'failure_pct', 'failure_rate'), 'failure_pct', 'failure_rate', 'error_rate'),
      p95_ms: num(stats, num(r, 0, 'p95_ms', 'p95_latency_ms'), 'p95_ms', 'p95_latency_ms', 'latency_p95_ms'),
      queue_depth: pick(stats, 'queue_depth') ?? pick(r, 'queue_depth'),
    },
  };
}

export function toInterfaceEvent(r: Raw): InterfaceEvent {
  const payload = pick(r, 'sanitized_payload', 'payload_json', 'payload');
  const ack = upper<string>(pick(r, 'ack', 'ack_code', 'payload_json.ack'), '');
  return {
    id: str(r, 'event_code', 'id'), interface_id: str(r, 'interface_id'), interface_code: pick(r, 'interface_code'),
    event_type: str(r, 'event_type'), protocol: upper(pick(r, 'protocol'), 'REST'),
    message_type: pick(r, 'message_type', 'payload_json.message_type'), direction: pick(r, 'direction', 'payload_json.direction'),
    ack: (ack === 'ACK' ? 'AA' : ack === 'NACK' ? 'AE' : (ack || undefined)) as InterfaceEvent['ack'],
    resource_type: pick(r, 'resource_type'), endpoint_label: pick(r, 'endpoint_label'),
    http_status: pick(r, 'http_status'), response_time_ms: pick(r, 'response_time_ms'),
    result: upper(pick(r, 'result'), 'SUCCESS'), error_code: pick(r, 'error_code'), error_message: pick(r, 'error_message'),
    correlation_id: str(r, 'correlation_id'),
    sanitized_payload: payload == null ? undefined : typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2),
    occurred_at: str(r, 'occurred_at', 'created_at'),
  };
}

/** Accepts either pre-bucketed points or raw interface_metrics rows (metric_name / metric_value / bucket_start). */
export function toMetrics(body: unknown): MetricPoint[] {
  const rows = toList(body, r => r);
  if (rows.length && pick(rows[0], 'metric_name') !== undefined) {
    const by = new Map<string, MetricPoint>();
    for (const r of rows) {
      const t = str(r, 'bucket_start');
      const p = by.get(t) ?? { bucket_start: t, processed: 0, failed: 0, p95_ms: 0 };
      const name = str(r, 'metric_name').toLowerCase(); const v = num(r, 0, 'metric_value', 'value');
      if (/fail|error|nack/.test(name)) p.failed += v; else if (/p95|latency/.test(name)) p.p95_ms = Math.max(p.p95_ms, v); else if (/count|volume|processed|messages|requests/.test(name)) p.processed += v;
      by.set(t, p);
    }
    return [...by.values()].sort((a, b) => a.bucket_start.localeCompare(b.bucket_start));
  }
  return rows.map(r => ({ bucket_start: str(r, 'bucket_start', 'timestamp'), processed: num(r, 0, 'processed', 'count', 'volume'), failed: num(r, 0, 'failed', 'failures', 'errors'), p95_ms: num(r, 0, 'p95_ms', 'p95') }));
}

/**
 * GET /interfaces/overview. Real backend shape (confirmed):
 * { data: { window_hours, totals: { events, success, failed, success_rate_pct }, by_protocol: { HL7_V2: {...}, ... },
 *   health_counts: { HEALTHY, DEGRADED, DOWN, UNKNOWN }, active_alerts, trend: [], queue: [], queue_total_pending,
 *   top_failing: [], interfaces: [...] }, meta, errors }
 * Older/alternative field names are still accepted.
 */
export function toInterfaceOverview(body: unknown, hours: number): InterfaceOverview {
  const r = obj(unwrap(body));
  const t = obj(pick(r, 'totals', 'summary'));
  const hc = obj(pick(r, 'health_counts'));
  const ifs = arr(pick(r, 'interfaces')).map(x => obj(x));
  const events = num(t, num(r, 0, 'events', 'total_events'), 'events', 'total_events');
  const failed = num(t, num(r, 0, 'failed', 'failed_events'), 'failed', 'failed_events');
  const rate = pick<number | null>(t, 'success_rate_pct');
  // by_protocol arrives as an object keyed by protocol ({ HL7_V2: {...} }) or as an array of rows.
  const bp = pick<unknown>(r, 'by_protocol', 'protocols');
  const protoRows: Raw[] = Array.isArray(bp) ? bp.map(x => obj(x))
    : Object.entries(obj(bp)).map(([protocol, v]) => ({ protocol, ...obj(v) }));
  return {
    hours: num(r, hours, 'window_hours', 'hours'),
    totals: {
      interfaces: num(t, num(r, ifs.length, 'interfaces_count', 'total_interfaces'), 'interfaces', 'total'),
      healthy: num(hc, num(t, num(r, 0, 'healthy'), 'healthy'), 'HEALTHY', 'healthy'),
      degraded: num(hc, num(t, num(r, 0, 'degraded'), 'degraded'), 'DEGRADED', 'degraded'),
      down: num(hc, num(t, num(r, 0, 'down'), 'down'), 'DOWN', 'down'),
      unknown: num(hc, 0, 'UNKNOWN', 'unknown'),
      events, failed,
      success_rate_pct: rate == null ? (events ? ((events - failed) * 100) / events : null) : Number(rate),
    },
    active_alerts: pick(r, 'active_alerts'),
    queue_total_pending: pick(r, 'queue_total_pending'),
    by_protocol: protoRows.map(p => {
      const e = num(p, 0, 'events', 'count', 'volume', 'total');
      const f = num(p, 0, 'failed', 'failures');
      const sr = pick<number | null>(p, 'success_rate_pct');
      return {
        protocol: upper<Protocol>(pick(p, 'protocol'), 'REST'), health: upper(pick(p, 'health', 'health_status', 'status'), 'UNKNOWN'),
        events: e,
        failure_pct: num(p, sr != null ? 100 - Number(sr) : e ? (f * 100) / e : 0, 'failure_pct', 'failure_rate'),
        p95_ms: num(p, 0, 'p95_ms', 'p95_latency_ms', 'latency_p95_ms'),
      };
    }),
    top_failing: arr(pick(r, 'top_failing', 'top_failing_interfaces')).map(x => obj(x)).map(x => ({
      interface_id: str(x, 'interface_id', 'id', 'interface_code'), interface_code: str(x, 'interface_code', 'code', 'interface_id'),
      failures: num(x, 0, 'failures', 'failed', 'count'), failure_pct: num(x, 0, 'failure_pct', 'failure_rate'), p95_ms: num(x, 0, 'p95_ms', 'p95_latency_ms'),
    })),
  };
}

// ---------------------------------------------------------------- prior authorization
function slaState(r: Raw): SlaState {
  const s = pick<string>(r, 'sla_state', 'sla_status');
  if (s) return upper(s, 'ON_TRACK');
  const due = pick<string>(r, 'sla_due_at');
  if (!due) return 'ON_TRACK';
  const ms = new Date(due).getTime() - Date.now();
  return ms < 0 ? 'BREACHED' : ms < 4 * 3600_000 ? 'AT_RISK' : 'ON_TRACK';
}
export function toPaRequest(r: Raw): PaRequest {
  const id = str(r, 'id', 'request_id', 'request_code');
  return {
    id, code: str(r, 'request_code', 'code') || id,
    synthetic_patient_id: str(r, 'synthetic_patient_id'), payer_id: pick(r, 'payer_id'), payer: str(r, 'payer_name', 'payer.name', 'payer', 'payer_id'),
    plan_id: str(r, 'plan_id'), procedure_code: str(r, 'procedure_code'), procedure_description: str(r, 'procedure_description'),
    diagnosis_codes: arr(pick(r, 'diagnosis_codes')).map(String), status: upper(pick(r, 'status'), 'RECEIVED'),
    owner_id: pick(r, 'owner_id', 'owner.id'), owner: pick(r, 'owner_name', 'owner.display_name'), priority: pick(r, 'priority'),
    created_at: str(r, 'created_at'), sla_due_at: str(r, 'sla_due_at'), sla_state: slaState(r),
    readiness: upper<ReviewReadiness>(pick(r, 'review_readiness', 'readiness'), 'REVIEW_REQUIRED'),
    policy_id: pick(r, 'policy_code', 'policy_id'), policy_version: pick(r, 'policy_version') != null ? Number(pick(r, 'policy_version')) : undefined,
  };
}

export function toPolicy(r: Raw): PaPolicy {
  const pj = obj(pick(r, 'policy_json'));
  return {
    id: str(r, 'policy_code', 'policy_id', 'id'), payer_id: pick(r, 'payer_id'), payer: str(r, 'payer_name', 'payer', 'payer_id'),
    plan_scope: arr(pick(r, 'plan_scope')).map(String), procedure_code: str(r, 'procedure_code'), version: num(r, 1, 'version', 'policy_version'),
    effective_from: str(r, 'effective_from').slice(0, 10), effective_to: pick<string>(r, 'effective_to')?.slice(0, 10),
    source_label: str(r, 'source_label'), source_reference: str(r, 'source_reference'),
    verification_status: upper(pick(r, 'verification_status'), 'UNVERIFIED'), synthetic: pick(r, 'synthetic') ?? true,
    criteria: arr(pick(r, 'criteria', 'policy_json.criteria') ?? pick(pj, 'criteria')).map(c => obj(c)).map(c => ({
      id: str(c, 'criterion_id', 'id', 'code'), text: str(c, 'text', 'description', 'name'), required_evidence: arr(pick(c, 'required_evidence', 'evidence_types')).map(String),
    })),
  };
}

export function toEvidence(r: Raw): ClinicalEvidence {
  return {
    id: str(r, 'evidence_code', 'id'), evidence_type: str(r, 'evidence_type', 'type', 'evidence_kind', 'category', 'kind'), description: str(r, 'description', 'summary'),
    evidence_date: pick<string>(r, 'evidence_date')?.slice(0, 10), source_label: str(r, 'source_label', 'source'),
    availability_status: (() => { const a = upper<string>(pick(r, 'availability_status'), 'AVAILABLE'); return (a === 'UNAVAILABLE' ? 'MISSING' : a) as ClinicalEvidence['availability_status']; })(),
  };
}

export function toCriterion(r: Raw): CriterionResult {
  return {
    criterion_id: str(r, 'criterion_id', 'criterion_code', 'id'), text: str(r, 'text', 'criterion_text', 'description'),
    required_evidence: arr(pick(r, 'required_evidence')).map(String), outcome: upper(pick(r, 'outcome'), 'UNKNOWN'),
    reason: str(r, 'reason'), evidence_ids: arr(pick(r, 'evidence_ids')).map(String), evaluated_at: str(r, 'evaluated_at'),
  };
}

export function toPacket(r: Raw): DraftPacket {
  const c = obj(pick(r, 'content', 'content_json'));
  return {
    id: str(r, 'id'), request_id: str(r, 'request_id'), packet_version: num(r, 1, 'packet_version', 'version'),
    status: upper(pick(r, 'status'), 'DRAFT'), created_by: str(r, 'created_by_name', 'created_by'), created_at: str(r, 'created_at'),
    reviewed_by: pick(r, 'reviewed_by'), reviewed_at: pick(r, 'reviewed_at'), review_notes: pick(r, 'review_notes'),
    content: {
      summary: str(c, 'summary', 'request_summary'),
      outstanding_items: arr(pick(c, 'outstanding_items', 'missing_items')).map(x => (typeof x === 'string' ? x : str(obj(x), 'text', 'item', 'reason'))),
      disclaimer: str(c, 'disclaimer') || 'DRAFT – STAFF REVIEW REQUIRED. Submission happens outside this application.',
    },
  };
}

export function toPaDetail(body: unknown): PaRequestDetail {
  const r = obj(unwrap(body));
  const req = obj(pick(r, 'request')) ;
  const request = toPaRequest(Object.keys(req).length ? req : r);
  const pol = obj(pick(r, 'policy'));
  const packet = obj(pick(r, 'draft_packet', 'packet'));
  return {
    request,
    policy: Object.keys(pol).length ? toPolicy(pol) : null,
    criteria: arr(pick(r, 'criteria', 'criteria_results', 'pa_criteria_results')).map(c => toCriterion(obj(c))),
    evidence: arr(pick(r, 'evidence', 'clinical_evidence')).map(e => toEvidence(obj(e))),
    history: arr(pick(r, 'history', 'workflow_history', 'pa_workflow_history')).map(h => obj(h)).map(h => ({
      id: str(h, 'id'), from_status: pick(h, 'from_status'), to_status: upper(pick(h, 'to_status', 'status'), 'RECEIVED'),
      actor: str(h, 'actor_name', 'actor', 'actor_id') || 'system', note: pick(h, 'note'), created_at: str(h, 'created_at'),
    } as WorkflowHistory)),
    linked_alerts: arr(pick(r, 'linked_alerts', 'alerts')).map(a => toAlert(obj(a))),
    ai_analysis: toAi(obj(pick(r, 'ai_analysis', 'latest_ai_analysis', 'analysis'))),
    packets: arr(pick(r, 'packets', 'draft_packets')).map(p => toPacket(obj(p))).concat(Object.keys(packet).length ? [toPacket(packet)] : []),
  };
}

// ---------------------------------------------------------------- simulator
export function toScenario(r: Raw): Scenario {
  const id = str(r, 'scenario_id', 'id', 'code');
  const mod = upper<string>(pick(r, 'module_code', 'module'), id.startsWith('PA') ? 'PRIOR_AUTH' : id.startsWith('IF') ? 'INTERFACE' : 'EMAIL');
  return {
    id, module_code: (mod === 'PA' ? 'PRIOR_AUTH' : mod === 'EMAIL_DELIVERY' ? 'EMAIL' : mod) as Scenario['module_code'],
    name: str(r, 'name', 'title', 'description'), severity: upper(pick(r, 'severity', 'expected_severity'), 'INFO'),
    default_target: str(r, 'default_target', 'interface_code', 'target'), default_count: num(r, 1, 'default_count', 'event_count'),
    expected: str(r, 'expected', 'expected_detection', 'expected_result'),
  };
}
export function toSimResult(body: unknown, scenarioId: string): SimulationResult {
  const r = obj(unwrap(body));
  const steps = arr(pick(r, 'steps', 'pipeline', 'log'));
  const alertId = pick<string>(r, 'alert_id', 'alert.id', 'alert_key', 'alerts.0.id', 'alerts.0');
  return {
    run_id: str(r, 'run_id', 'id') || '—', scenario_id: str(r, 'scenario_id') || scenarioId,
    events_created: num(r, 0, 'events_created', 'event_count', 'events'), correlation_id: str(r, 'correlation_id'),
    alert_id: alertId ? String(alertId) : undefined,
    steps: steps.length
      ? steps.map(s => (typeof s === 'string' ? { stage: 'STEP', detail: s } : { stage: upper(pick(obj(s), 'stage', 'step'), 'STEP'), detail: str(obj(s), 'detail', 'message', 'description') }))
      : Object.entries(r).filter(([, v]) => typeof v !== 'object').map(([k, v]) => ({ stage: k.toUpperCase(), detail: String(v) })),
  };
}

// ---------------------------------------------------------------- technical monitoring (v1.4)
const nn = (raw: Raw, ...keys: string[]): number | null => { const v = pick(raw, ...keys); const n = Number(v); return v == null || !Number.isFinite(n) ? null : n; };
/** Failure % from *_pct fields (already percent), a 0–1 `failure_rate`, or failed / total. */
const pct = (failed: number, total: number, raw: Raw) => {
  const p = nn(raw, 'failure_pct', 'failure_rate_pct', 'error_pct');
  if (p != null) return p;
  const rate = nn(raw, 'failure_rate', 'error_rate');
  if (rate != null) return rate <= 1 ? rate * 100 : rate;
  return total ? (failed * 100) / total : 0;
};
/** Rows sent either as an array or as an object keyed by name ({ PostgreSQL: {...} }). */
const rows = (v: unknown, keyName: string): Raw[] => Array.isArray(v) ? v.map(x => obj(x)) : Object.entries(obj(v)).map(([k, x]) => (typeof x === 'object' && x ? { [keyName]: k, ...(x as Raw) } : { [keyName]: k, count: x }));

/** Module of a custom event, from its name (InterfaceCheckCompleted, HL7ProcessingFailed, PolicyLookupFailed, ...). */
function eventModule(name: string): 'INTERFACE' | 'PRIOR_AUTH' | null {
  if (/^(Interface|HL7|Fhir)/i.test(name)) return 'INTERFACE';
  if (/^(PriorAuth|Policy|Pa[A-Z])/i.test(name)) return 'PRIOR_AUTH';
  return null;
}
const PROCESSING_LABELS: Record<string, string> = {
  interface_ms: 'Interface processing', pa_ms: 'PA processing', foundry_ms: 'AI Foundry call', worker_job_ms: 'Worker job',
};

/**
 * GET /monitoring/summary. Mapping confirmed against the real v1.4 response:
 * { source, window_minutes, module, note, generated_at, deep_link,
 *   requests: { count, failed, failure_pct, avg_ms, p95_ms }, failed_requests: [], exception_categories: [],
 *   slow_or_failed_dependencies: [], event_counts: [{ name, count }], event_trend: [{ name, points: [{ bucket, count }] }],
 *   foundry: { calls, failures, avg_latency_ms }, email_provider: { calls, failures },
 *   processing: { interface_ms|pa_ms|foundry_ms|worker_job_ms: { count, avg, p95 } }, worker_backlog_latest,
 *   telemetry: { exporting_to_application_insights, azure_read_access_configured, enabled }, event_catalog: [...] }
 * Alternative field names are still accepted.
 */
export function toMonitoringSummary(body: unknown, minutes: number, module: string): MonitoringSummary {
  const r = obj(unwrap(body));
  const rq = obj(pick(r, 'requests', 'request_stats', 'http_requests'));
  const total = num(rq, 0, 'count', 'total', 'requests', 'request_count');
  const failed = num(rq, 0, 'failed', 'failures', 'failed_count', 'errors');
  const proc = obj(pick(r, 'processing'));
  const fd = obj(pick(r, 'foundry', 'ai_foundry', 'foundry_stats'));
  const fdMs = obj(proc['foundry_ms']);
  const fdCalls = num(fd, 0, 'calls', 'count', 'total'); const fdFailed = num(fd, 0, 'failures', 'failed', 'errors');
  const em = obj(pick(r, 'email_provider', 'email', 'sendgrid'));
  const emCalls = num(em, 0, 'calls', 'count', 'total', 'attempts'); const emFailed = num(em, 0, 'failures', 'failed', 'errors');
  const tel = obj(pick(r, 'telemetry'));
  const bool = (v: unknown) => (typeof v === 'boolean' ? v : null);

  // events: counts + trend + catalog (expected events with no activity in the window show as 0)
  const counts = rows(pick(r, 'event_counts', 'custom_events', 'events'), 'name');
  const trend = rows(pick(r, 'event_trend', 'event_trends', 'trends'), 'name');
  const names = [...new Set([...counts.map(c => str(c, 'name', 'event')), ...trend.map(t => str(t, 'name', 'event')), ...arr(pick(r, 'event_catalog')).map(String)])].filter(Boolean);
  const events = names.map(name => {
    const c = counts.find(x => str(x, 'name', 'event') === name);
    const t = trend.find(x => str(x, 'name', 'event') === name);
    const points = arr(pick(t ?? {}, 'points', 'series', 'buckets')).map(p => obj(p)).map(p => ({ at: str(p, 'bucket', 'at', 'time', 'timestamp'), count: num(p, 0, 'count', 'value') }));
    return { name, module: eventModule(name), failure: /Failed$/i.test(name), total: c ? num(c, 0, 'count', 'total') : points.reduce((s, p) => s + p.count, 0), points };
  }).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));

  const deep = str(r, 'deep_link');
  return {
    source: str(r, 'source') || 'unknown', minutes: num(r, minutes, 'window_minutes', 'minutes'), module: str(r, 'module') || module,
    generated_at: pick(r, 'generated_at'), note: pick(r, 'note', 'message', 'warning'), deep_link: /^https?:\/\//.test(deep) ? deep : undefined,
    telemetry: { exporting: bool(tel['exporting_to_application_insights']), read_access: bool(tel['azure_read_access_configured']), enabled: bool(tel['enabled']) },
    requests: {
      total, failed, failure_pct: pct(failed, total, rq),
      avg_ms: nn(rq, 'avg_ms', 'avg_duration_ms', 'mean_ms'), p50_ms: nn(rq, 'p50_ms', 'median_ms'), p95_ms: nn(rq, 'p95_ms'), p99_ms: nn(rq, 'p99_ms'),
    },
    failed_requests: rows(pick(r, 'failed_requests'), 'name').map(x => ({ name: str(x, 'name', 'operation', 'operation_name', 'route', 'url'), count: num(x, 1, 'count', 'total'), result_code: pick(x, 'result_code', 'status_code', 'status') })),
    exceptions: rows(pick(r, 'exception_categories', 'top_exceptions', 'exceptions'), 'category')
      .map(x => ({ category: str(x, 'category', 'type', 'name', 'exception_type', 'problem_id'), count: num(x, 0, 'count', 'total', 'occurrences') })),
    dependencies: rows(pick(r, 'slow_or_failed_dependencies', 'dependencies', 'slow_dependencies'), 'name').map(x => {
      const c = num(x, 0, 'calls', 'count', 'total'); const f = num(x, 0, 'failed', 'failures', 'errors');
      return { name: str(x, 'name', 'target', 'dependency', 'type'), type: str(x, 'type', 'dependency_type', 'kind'), calls: c, failed: f,
        failure_pct: pct(f, c, x), avg_ms: nn(x, 'avg_ms', 'avg_duration_ms', 'avg_latency_ms', 'mean_ms'), p95_ms: nn(x, 'p95_ms', 'p95_duration_ms') };
    }),
    events,
    foundry: { calls: fdCalls, failed: fdFailed, failure_pct: pct(fdFailed, fdCalls, fd),
      avg_ms: nn(fd, 'avg_latency_ms', 'avg_ms', 'avg_duration_ms') ?? nn(fdMs, 'avg'), p95_ms: nn(fd, 'p95_latency_ms', 'p95_ms') ?? nn(fdMs, 'p95') },
    email_provider: { calls: emCalls, failed: emFailed, failure_pct: pct(emFailed, emCalls, em), last_error: pick(em, 'last_error', 'last_error_message'),
      errors: rows(pick(em, 'errors_by_code', 'failures_by_code', 'error_codes'), 'code').map(x => ({ code: str(x, 'code', 'error_code', 'status'), count: num(x, 0, 'count', 'total') })) },
    processing: Object.entries(proc).map(([key, v]) => ({ key, label: PROCESSING_LABELS[key] ?? key.replace(/_ms$/, '').replace(/_/g, ' '),
      count: num(obj(v), 0, 'count'), avg_ms: nn(obj(v), 'avg', 'avg_ms'), p95_ms: nn(obj(v), 'p95', 'p95_ms') })),
    worker_backlog: nn(r, 'worker_backlog_latest', 'worker_backlog'),
  };
}
