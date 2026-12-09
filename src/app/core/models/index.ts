/**
 * Domain models mirroring the PostgreSQL design (§10) and the status values in Appendix A.
 * Timestamps are ISO-8601 UTC strings; Angular converts them to the user's local time.
 */

// ---------- enums / unions ----------
export type Role = 'ADMIN' | 'INTERFACE_SUPPORT' | 'PA_COORDINATOR' | 'REVIEWER' | 'READ_ONLY';
export type ModuleCode = 'INTERFACE' | 'PRIOR_AUTH';
export type ScenarioModule = ModuleCode | 'EMAIL';
export type Severity = 'INFO' | 'WARNING' | 'HIGH' | 'CRITICAL';
export type AlertStatus = 'OPEN' | 'ACKNOWLEDGED' | 'INVESTIGATING' | 'RESOLVED' | 'CLOSED' | 'REOPENED';
export type AlertAction = 'ACKNOWLEDGE' | 'ASSIGN' | 'INVESTIGATE' | 'RESOLVE' | 'CLOSE' | 'REOPEN' | 'ADD_NOTE';
export type InterfaceHealth = 'HEALTHY' | 'DEGRADED' | 'DOWN' | 'UNKNOWN';
export type Protocol = 'HL7_V2' | 'FHIR_R4' | 'REST';
export type EventResult = 'SUCCESS' | 'ERROR' | 'WARNING' | 'VALIDATION_FAILED' | 'TIMEOUT';
export type PaStatus =
  | 'RECEIVED' | 'IN_REVIEW' | 'PENDING_DOCUMENTATION' | 'SUBMITTED_EXTERNALLY'
  | 'PENDING_PAYER' | 'COMPLETED' | 'CANCELLED';
export type CriterionOutcome = 'MET' | 'NOT_MET' | 'UNKNOWN' | 'NOT_APPLICABLE';
export type ReviewReadiness = 'READY_FOR_STAFF_REVIEW' | 'INSUFFICIENT_EVIDENCE' | 'POLICY_UNKNOWN' | 'REVIEW_REQUIRED';
export type SlaState = 'ON_TRACK' | 'AT_RISK' | 'BREACHED';

/** Appendix A values plus the SendGrid-normalised statuses from §19.4. */
export type EmailStatus =
  | 'QUEUED' | 'SENDING' | 'SENT' | 'RETRYING' | 'BLOCKED' | 'FAILED'
  | 'ACCEPTED' | 'PROCESSED' | 'DELIVERED' | 'DEFERRED' | 'BOUNCED' | 'DROPPED';
export type EmailTriggerType = 'INITIAL' | 'AUTO_RETRY' | 'MANUAL_RESEND';

// ---------- API envelope (§9.5) ----------
export interface ApiError { code: string; message: string; retry_after_seconds?: number; }
export interface ApiEnvelope<T> {
  data: T;
  meta: { correlation_id: string; generated_at: string; total?: number };
  errors: ApiError[];
}

// ---------- users ----------
export interface AppUser { id: string; username: string; display_name: string; email: string; role: Role; }
export interface LoginResponse { access_token: string; user: AppUser; expires_at: string; }

// ---------- alerts & email ----------
export interface Alert {
  id: string;                 // API identifier used in /alerts/{alert_id}
  code: string;               // alert_key shown to users, e.g. ALT-1001
  owner_id?: string;
  module_code: ModuleCode;
  source_entity_type: 'INTERFACE' | 'PA_REQUEST';
  source_entity_id: string;   // INT-FHIR-PATIENT-QA / PA-10025
  rule_code: string;
  scenario_id?: string;
  severity: Severity;
  title: string;
  description: string;
  status: AlertStatus;
  owner?: string;
  correlation_id: string;
  first_seen_at: string;
  last_seen_at: string;
  resolved_at?: string;
  email: EmailSummary | null;  // summary of the primary notification
}

export interface EmailSummary {
  notification_id: string;
  provider: 'SendGrid';
  status: EmailStatus;
  attempt_count: number;
  max_retries: number;
  manual_resend_count: number;
  last_resend_at?: string;
  last_error?: string;
}

export interface EmailNotification extends EmailSummary {
  alert_id: string;
  recipient_group: string;
  recipients: string[];
  subject: string;
  template_id: string;
  created_at: string;
  accepted_at?: string;
  delivered_at?: string;
  provider_message_id?: string;
}

export interface EmailAttempt {
  id: string;
  notification_id: string;
  alert_id: string;
  attempt_number: number;
  trigger_type: EmailTriggerType;
  initiated_by?: string;     // null for system worker
  resend_reason?: string;
  recipients: string[];
  provider: 'SendGrid';
  status: EmailStatus;
  api_status_code?: number;  // SendGrid HTTP response (202 = accepted, not delivered)
  provider_message_id?: string;
  error_code?: string;
  error_message?: string;
  is_transient?: boolean;
  queued_at: string;
  accepted_at?: string;
  delivered_at?: string;
}

export interface ResendRequest { reason: string; recipient_override?: string[]; }
export interface ResendResponse { notification: EmailNotification; attempt: EmailAttempt; }

export interface AlertEvent { id: string; event_type: string; detail: string; actor?: string; occurred_at: string; }
export interface RelatedEvent {
  id: string; occurred_at: string; http_status?: number; response_time_ms?: number;
  result?: EventResult; error_code?: string; message_type?: string;
  /** Finding details for rule events (PA findings, SLA checks): e.g. { request_id, overdue_minutes, status }. */
  details?: { key: string; value: string }[];
}
export interface RuleSummary { rule_code: string; name: string; threshold: string; observed: string; }

export interface AiAnalysis {
  id: string;
  entity_type: 'ALERT' | 'PA_REQUEST';
  entity_id: string;
  model_deployment: string;
  /** True when the backend could not reach the AI model and returned its rule-based fallback text (model "disabled", "AI was unavailable"). */
  fallback?: boolean;
  prompt_version: string;
  status: 'SUCCESS' | 'FAILED' | 'UNAVAILABLE';
  latency_ms: number;
  created_at: string;
  output?: {
    summary: string;
    observed_facts: string[];
    possible_causes: { cause: string; confidence: 'LOW' | 'MEDIUM' | 'HIGH'; signals?: string[] }[];
    impact?: string;
    /** Prompt v3: telemetry facts the AI used (request/dependency/Foundry metrics). */
    telemetry_evidence?: { label: string; value: string; source?: string }[];
    recommended_actions: { action: string; requires_human_approval: boolean }[];
    unknowns: string[];
    missing_items?: string[];
    disclaimer: string;
  };
  error_message?: string;
}

export interface AlertDetail {
  alert: Alert;
  rule: RuleSummary;
  related_events: RelatedEvent[];
  sanitized_payload?: string;
  timeline: AlertEvent[];
  ai_analysis: AiAnalysis | null;
  notifications: EmailNotification[];
}

export interface AlertFilter {
  module?: ModuleCode | ''; severity?: Severity | ''; status?: AlertStatus | ''; email_status?: EmailStatus | '';
  owner_id?: string; q?: string; date_from?: string; date_to?: string;
  sort?: string; order?: 'asc' | 'desc'; limit?: number; offset?: number;
}

/** PATCH /alerts/{id} body (OpenAPI AlertPatch). */
export interface AlertPatch { status?: Exclude<AlertStatus, 'OPEN'>; owner_id?: string; notes?: string; }

// ---------- dashboard ----------
export interface DayMetrics {
  date: string;
  new_alerts: number; new_alerts_interface: number; new_alerts_pa: number;
  critical_incidents: number; critical_alert_ids: string[];
  pa_sla_at_risk: number; pa_sla_breached: number;
  interfaces_healthy: number; interfaces_total: number; interfaces_degraded: number; interfaces_down: number;
  email: { delivered: number; accepted: number; failed: number; bounced: number; deferred: number; manual_resend: number; blocked: number };
}
export interface DashboardSummary {
  today: DayMetrics;
  yesterday: DayMetrics;
  interface_health: { interface_code: string; protocol: Protocol; health: InterfaceHealth; note: string }[];
  pa_pipeline: { status: PaStatus; count: number }[];
  pa_readiness: { readiness: ReviewReadiness; count: number }[];
  recent_activity: AuditLog[];
}

// ---------- audit ----------
export interface AuditLog {
  id: string;
  actor_id?: string;
  actor: string;              // display name (resolved from actor_id when the API only returns the id)
  actor_role: Role | 'SYSTEM';
  action: string;
  module_code?: ModuleCode | 'PLATFORM';
  alert_id?: string;
  entity_type: string;
  entity_id: string;
  outcome: 'SUCCESS' | 'REJECTED' | 'FAILED';
  outcome_detail?: string;
  reason?: string;
  before_json?: Record<string, unknown>;
  after_json?: Record<string, unknown>;
  correlation_id: string;
  created_at: string;
}
/** Server-side filters map 1:1 to GET /audit; `module` and `role` are applied client-side (not in the API). */
export interface AuditFilter {
  from?: string; to?: string; action?: string; actor_id?: string; entity_type?: string;
  alert_id?: string; correlation_id?: string; outcome?: string; module?: string; role?: string;
  limit?: number; offset?: number;
}

// ---------- settings ----------
export interface RecipientGroup {
  id: string; name: string; module_code: ModuleCode; address: string;
  subscriptions: Record<Severity, boolean>;
}
export interface NotificationSettings {
  provider: 'SendGrid';
  from_email: string;
  recipient_groups: RecipientGroup[];
  escalation_minutes: { CRITICAL: number; HIGH: number };
  warning_mode: 'IMMEDIATE' | 'DIGEST';
  send_resolution_email: boolean;
  guardrails: { max_auto_retries: number; backoff_minutes: number[]; max_manual_resends: number; cooldown_seconds: number };
}

// ---------- application monitoring (§18.7) ----------
export interface TelemetrySummary {
  window: string;
  requests: number; failed_requests: number; failure_pct: number;
  avg_ms: number; p95_ms: number;
  exceptions: number; top_exceptions: { type: string; count: number }[];
  dependencies: { name: string; calls: number; failed: number; p95_ms: number }[];
  custom_events: { name: string; count: number }[];
  foundry: { calls: number; failure_pct: number; p95_ms: number };
  sendgrid: { calls: number; failed: number; webhook_lag_s: number };
  portal_url: string;
}

// ---------- interface monitoring ----------
export interface InterfaceDef {
  id: string;                  // API identifier
  code: string;                // interface_code, e.g. INT-HL7-ADT-QA
  name: string;
  protocol: Protocol;
  environment: 'DEV' | 'QA';
  source_label: string;
  target_label: string;
  owner_group: string;
  enabled: boolean;
  thresholds: Record<string, string | number>;
  health: InterfaceHealth;
  stats: { msg_per_hour: number; failure_pct: number; p95_ms: number; queue_depth?: number };
}
export interface InterfaceEvent {
  id: string;                  // IF-EVT-10031
  interface_id: string;
  interface_code?: string;
  event_type: string;
  protocol: Protocol;
  message_type?: string;       // ADT^A01
  direction?: 'INBOUND' | 'OUTBOUND';
  ack?: 'AA' | 'AE' | 'AR';
  resource_type?: string;
  endpoint_label?: string;
  http_status?: number;
  response_time_ms?: number;
  result: EventResult;
  error_code?: string;
  error_message?: string;
  correlation_id: string;
  sanitized_payload?: string;
  occurred_at: string;
}
export interface MetricPoint { bucket_start: string; processed: number; failed: number; p95_ms: number; }

export interface Scenario {
  id: string;                  // IF-003 / PA-001 / EM-001
  module_code: ScenarioModule;
  name: string;
  severity: Severity;
  default_target: string;
  default_count: number;
  expected: string;
}
export interface SimulationRequest { interface_id?: string; event_count?: number; seed?: number; }
export interface SimulationResult {
  run_id: string; scenario_id: string; events_created: number; correlation_id: string;
  alert_id?: string; steps: { stage: string; detail: string }[];
}

// ---------- prior authorization ----------
export interface PaRequest {
  id: string;                  // API identifier
  code: string;                // request_code, e.g. PA-10025
  payer_id?: string;
  owner_id?: string;
  priority?: 'STANDARD' | 'URGENT';
  synthetic_patient_id: string;
  payer: string;
  plan_id: string;
  procedure_code: string;
  procedure_description: string;
  diagnosis_codes: string[];
  status: PaStatus;
  owner?: string;
  created_at: string;
  sla_due_at: string;
  sla_state: SlaState;
  readiness: ReviewReadiness;
  policy_id?: string;
  policy_version?: number;
}
export interface PaPolicy {
  id: string;                  // policy_code / policy_id used in /pa/policies/{policy_id}/versions/{version}
  payer_id?: string;
  payer: string;
  plan_scope: string[];
  procedure_code: string;
  version: number;
  effective_from: string;
  effective_to?: string;
  source_label: string;
  source_reference: string;
  verification_status: 'VERIFIED' | 'UNVERIFIED' | 'STALE';
  synthetic: boolean;
  criteria: { id: string; text: string; required_evidence: string[] }[];
}
export interface ClinicalEvidence {
  id: string; evidence_type: string; description: string; evidence_date?: string; source_label: string;
  availability_status: 'AVAILABLE' | 'MISSING' | 'INCOMPLETE';
}
export interface CriterionResult {
  criterion_id: string; text: string; required_evidence: string[]; outcome: CriterionOutcome;
  reason: string; evidence_ids: string[]; evaluated_at: string;
}
export interface WorkflowHistory { id: string; from_status?: PaStatus; to_status: PaStatus; actor: string; note?: string; created_at: string; }
export interface DraftPacket {
  id: string; request_id: string; packet_version: number; status: 'DRAFT' | 'REVIEWED' | 'RETURNED';
  created_by: string; created_at: string; reviewed_by?: string; reviewed_at?: string; review_notes?: string;
  content: { summary: string; outstanding_items: string[]; disclaimer: string };
}
export interface PaRequestDetail {
  request: PaRequest;
  policy: PaPolicy | null;
  criteria: CriterionResult[];
  evidence: ClinicalEvidence[];
  history: WorkflowHistory[];
  linked_alerts: Alert[];
  ai_analysis: AiAnalysis | null;
  packets: DraftPacket[];
}
export interface PaFilter { status?: string; readiness?: string; owner_id?: string; payer_id?: string; procedure_code?: string; sla_state?: string; q?: string; limit?: number; offset?: number; }
export interface PaOverview {
  total: number; pending: number; sla_at_risk: number; sla_breached: number;
  missing_evidence: number; policy_unknown: number; needs_review: number; ready_for_review: number; recent_alerts: Alert[];
}

// ---------- additions for the v1.2.0 API contract ----------
/** A page of results. `total` is null when the API does not report it. */
export interface Page<T> { items: T[]; total: number | null; limit: number; offset: number; }

/** One routing rule per module + severity (GET/PATCH /settings/notifications). */
export interface NotificationRule {
  module_code: ModuleCode;
  severity: 'WARNING' | 'HIGH' | 'CRITICAL';
  recipient_group: string[];
  enabled: boolean;
  use_digest: boolean;
  escalation_minutes: number | null;
}
export interface NotificationRuleSettings { rules: NotificationRule[]; guardrails: NotificationSettings['guardrails'] | null; provider: string; }

/** GET /notifications list item. */
export interface NotificationListItem extends EmailNotification { alert_code?: string; module_code?: ModuleCode; severity?: Severity; }

/** GET /interfaces/overview?hours= */
export interface InterfaceOverview {
  hours: number;
  totals: { interfaces: number; healthy: number; degraded: number; down: number; unknown: number; events: number; failed: number; success_rate_pct: number | null };
  active_alerts?: number;
  queue_total_pending?: number;
  by_protocol: { protocol: Protocol; health: InterfaceHealth; events: number; failure_pct: number; p95_ms: number }[];
  top_failing: { interface_id: string; interface_code: string; failures: number; failure_pct: number; p95_ms: number }[];
}

export interface ApiHealth { ok: boolean; database: string; detail?: string; }

/** POST /pa/requests */
export interface PaRequestCreate {
  synthetic_patient_id: string; payer_id: string; plan_id: string; procedure_code: string; procedure_description?: string;
  diagnosis_codes?: string[]; priority?: 'STANDARD' | 'URGENT'; sla_due_at?: string; owner_id?: string;
}
/** POST /pa/requests/{id}/evidence */
export interface EvidenceCreate {
  evidence_type: string; source?: string; evidence_date?: string; summary?: string; availability_status?: 'AVAILABLE' | 'UNAVAILABLE';
}
/** POST /interfaces */
export interface InterfaceCreate {
  interface_code: string; name: string; protocol: Protocol; environment?: string; source_label?: string; target_label?: string; owner_group?: string;
}

/**
 * GET /monitoring/summary?minutes=&module= (v1.4). Technical telemetry from Application Insights,
 * or the API process's local buffer when Azure read access is not configured (`source`).
 */
export interface MonitoringSummary {
  source: string;                 // application_insights | local_buffer
  minutes: number;
  module: string;                 // ALL | INTERFACE | PRIOR_AUTH
  generated_at?: string;
  note?: string;
  deep_link?: string;             // only used when it is a real URL
  telemetry: { exporting: boolean | null; read_access: boolean | null; enabled: boolean | null };
  requests: { total: number; failed: number; failure_pct: number; avg_ms: number | null; p50_ms: number | null; p95_ms: number | null; p99_ms: number | null };
  failed_requests: { name: string; count: number; result_code?: string }[];
  exceptions: { category: string; count: number }[];
  dependencies: { name: string; type: string; calls: number; failed: number; failure_pct: number; avg_ms: number | null; p95_ms: number | null }[];
  /** event_counts merged with event_trend (and the event_catalog, so expected events with no activity show as 0). */
  events: { name: string; module: 'INTERFACE' | 'PRIOR_AUTH' | null; failure: boolean; total: number; points: { at: string; count: number }[] }[];
  foundry: { calls: number; failed: number; failure_pct: number; avg_ms: number | null; p95_ms: number | null };
  email_provider: { calls: number; failed: number; failure_pct: number; last_error?: string; errors: { code: string; count: number }[] };
  processing: { key: string; label: string; count: number; avg_ms: number | null; p95_ms: number | null }[];
  worker_backlog: number | null;
}
