/* eslint-disable max-len */
/**
 * In-memory dataset for demo/offline mode (environment.useMockApi).
 * All identifiers, payers and patients are fictional. Times are relative to "now" so the dashboard's
 * today / yesterday split always has data.
 */
import {
  AiAnalysis, Alert, AlertEvent, AppUser, AuditLog, ClinicalEvidence, CriterionResult, DraftPacket, EmailAttempt,
  EmailNotification, InterfaceDef, InterfaceEvent, NotificationSettings, PaPolicy, PaRequest, RelatedEvent, RuleSummary,
  Scenario, TelemetrySummary, WorkflowHistory,
} from '../models';

export const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
export const ahead = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

export const USERS: (AppUser & { password: string })[] = [
  { id: 'u1', username: 'admin', password: 'demo', display_name: 'Demo Admin', email: 'admin@example.invalid', role: 'ADMIN' },
  { id: 'u2', username: 'rmenon', password: 'demo', display_name: 'R. Menon', email: 'rmenon@example.invalid', role: 'INTERFACE_SUPPORT' },
  { id: 'u3', username: 'siyer', password: 'demo', display_name: 'S. Iyer', email: 'siyer@example.invalid', role: 'PA_COORDINATOR' },
  { id: 'u6', username: 'mdas', password: 'demo', display_name: 'M. Das', email: 'mdas@example.invalid', role: 'PA_COORDINATOR' },
  { id: 'u4', username: 'reviewer', password: 'demo', display_name: 'K. Rao', email: 'krao@example.invalid', role: 'REVIEWER' },
  { id: 'u5', username: 'viewer', password: 'demo', display_name: 'Read Only User', email: 'viewer@example.invalid', role: 'READ_ONLY' },
];

export interface AlertRecord {
  alert: Alert;
  rule: RuleSummary;
  related_events: RelatedEvent[];
  sanitized_payload?: string;
  timeline: AlertEvent[];
  ai_analysis: AiAnalysis | null;
}

export class MockDb {
  seq = { alert: 1010, event: 10100, attempt: 500, audit: 9000, notif: 300, pa: 10050, packet: 20, run: 150, evidence: 400 };

  interfaces: InterfaceDef[] = ([
    { id: 'INT-HL7-ADT-QA', name: 'ADT feed', protocol: 'HL7_V2', environment: 'QA', source_label: 'SYN-ADT', target_label: 'SYN-EHR', owner_group: 'Interface Support', enabled: true, thresholds: { nack_per_5m: 3 }, health: 'HEALTHY', stats: { msg_per_hour: 1284, failure_pct: 0.3, p95_ms: 120, queue_depth: 4 } },
    { id: 'INT-HL7-ORU-QA', name: 'Lab results ORU', protocol: 'HL7_V2', environment: 'QA', source_label: 'SYN-LAB', target_label: 'SYN-EHR', owner_group: 'Interface Support', enabled: true, thresholds: { queue_max: 100, oldest_max_min: 10 }, health: 'HEALTHY', stats: { msg_per_hour: 860, failure_pct: 0.1, p95_ms: 140, queue_depth: 18 } },
    { id: 'INT-FHIR-PATIENT-QA', name: 'FHIR Patient', protocol: 'FHIR_R4', environment: 'QA', source_label: 'Portal', target_label: 'FHIR Patient', owner_group: 'Integration Team', enabled: true, thresholds: { http_5xx_per_5m: 5 }, health: 'DEGRADED', stats: { msg_per_hour: 2210, failure_pct: 7.1, p95_ms: 8500 } },
    { id: 'INT-FHIR-OBS-QA', name: 'FHIR Observation', protocol: 'FHIR_R4', environment: 'QA', source_label: 'Portal', target_label: 'FHIR Observation', owner_group: 'Integration Team', enabled: true, thresholds: { validation_per_10m: 5 }, health: 'HEALTHY', stats: { msg_per_hour: 1530, failure_pct: 0.4, p95_ms: 640 } },
    { id: 'INT-LAB-RESULTS-API', name: 'Lab Results API', protocol: 'REST', environment: 'QA', source_label: 'EHR', target_label: 'Lab Results', owner_group: 'App Support', enabled: true, thresholds: { health_check_failures: 3 }, health: 'DOWN', stats: { msg_per_hour: 420, failure_pct: 38, p95_ms: 30000 } },
    { id: 'INT-SCHED-API', name: 'Scheduling API', protocol: 'REST', environment: 'QA', source_label: 'Portal', target_label: 'Scheduling', owner_group: 'App Support', enabled: true, thresholds: { p95_ms: 3000 }, health: 'HEALTHY', stats: { msg_per_hour: 640, failure_pct: 0, p95_ms: 410 } },
  ] as Omit<InterfaceDef, 'code'>[]).map(i => ({ ...i, code: i.id }));

  events: InterfaceEvent[] = [
    { id: 'IF-EVT-10031', interface_id: 'INT-FHIR-PATIENT-QA', event_type: 'FHIR_API_RESPONSE', protocol: 'FHIR_R4', resource_type: 'Patient', endpoint_label: '/fhir/Patient', http_status: 500, response_time_ms: 8500, result: 'ERROR', error_code: 'DOWNSTREAM_TIMEOUT', correlation_id: 'CORR-9001', occurred_at: ago(42), sanitized_payload: '{ "resourceType": "Patient", "endpoint_label": "/fhir/Patient", "http_status": 500, "error_code": "DOWNSTREAM_TIMEOUT", "synthetic": true }' },
    { id: 'IF-EVT-10029', interface_id: 'INT-FHIR-PATIENT-QA', event_type: 'FHIR_API_RESPONSE', protocol: 'FHIR_R4', resource_type: 'Patient', endpoint_label: '/fhir/Patient', http_status: 500, response_time_ms: 8120, result: 'ERROR', error_code: 'DOWNSTREAM_TIMEOUT', correlation_id: 'CORR-9001', occurred_at: ago(43) },
    { id: 'IF-EVT-10028', interface_id: 'INT-FHIR-PATIENT-QA', event_type: 'FHIR_API_RESPONSE', protocol: 'FHIR_R4', resource_type: 'Patient', endpoint_label: '/fhir/Patient', http_status: 200, response_time_ms: 690, result: 'SUCCESS', correlation_id: 'CORR-9003', occurred_at: ago(44) },
    { id: 'IF-EVT-10024', interface_id: 'INT-FHIR-OBS-QA', event_type: 'FHIR_VALIDATION', protocol: 'FHIR_R4', resource_type: 'Observation', endpoint_label: '/fhir/Observation', http_status: 422, response_time_ms: 410, result: 'VALIDATION_FAILED', error_code: 'OperationOutcome: value[x] invalid', correlation_id: 'CORR-9006', occurred_at: ago(50), sanitized_payload: '{ "resourceType": "OperationOutcome", "issue": [{ "severity": "error", "code": "invalid", "diagnostics": "Observation.value[x]: unit missing (synthetic)" }] }' },
    { id: 'IF-EVT-10022', interface_id: 'INT-LAB-RESULTS-API', event_type: 'API_RESPONSE', protocol: 'REST', endpoint_label: '/api/lab-results', http_status: 504, response_time_ms: 30000, result: 'TIMEOUT', error_code: 'CONNECTION_TIMEOUT', correlation_id: 'CORR-9010', occurred_at: ago(31) },
    { id: 'IF-EVT-10020', interface_id: 'INT-SCHED-API', event_type: 'API_RESPONSE', protocol: 'REST', endpoint_label: '/api/schedule', http_status: 200, response_time_ms: 3410, result: 'WARNING', error_code: 'SLOW_RESPONSE', correlation_id: 'CORR-9012', occurred_at: ago(70) },
    { id: 'IF-EVT-10019', interface_id: 'INT-HL7-ADT-QA', event_type: 'QUEUE_SNAPSHOT', protocol: 'HL7_V2', result: 'WARNING', correlation_id: '', occurred_at: ago(80) },
    { id: 'IF-EVT-10018', interface_id: 'INT-HL7-ADT-QA', event_type: 'HL7_MESSAGE', protocol: 'HL7_V2', message_type: 'ADT^A01', direction: 'INBOUND', ack: 'AE', result: 'VALIDATION_FAILED', error_code: 'PID-3 missing', correlation_id: 'CORR-8990', occurred_at: ago(85), sanitized_payload: 'MSH|^~\\&|SYN-ADT|SYN-HOSP|SYN-EHR|SYN-HOSP|20261130103211||ADT^A01|MSG-ADT-55812|T|2.5.1\nEVN|A01|20261130103211\nPID|1||||SYNTHETIC^PATIENT^A||19800101|F\nPV1|1|I|SYN-WARD^101^A' },
    { id: 'IF-EVT-10017', interface_id: 'INT-HL7-ADT-QA', event_type: 'HL7_MESSAGE', protocol: 'HL7_V2', message_type: 'ADT^A08', direction: 'INBOUND', ack: 'AA', result: 'SUCCESS', correlation_id: 'CORR-8989', occurred_at: ago(86) },
    { id: 'IF-EVT-10016', interface_id: 'INT-HL7-ADT-QA', event_type: 'HL7_MESSAGE', protocol: 'HL7_V2', message_type: 'ADT^A01', direction: 'INBOUND', ack: 'AE', result: 'VALIDATION_FAILED', error_code: 'PID-3 missing', correlation_id: 'CORR-8988', occurred_at: ago(87) },
    { id: 'IF-EVT-10015', interface_id: 'INT-HL7-ORU-QA', event_type: 'HL7_MESSAGE', protocol: 'HL7_V2', message_type: 'ORU^R01', direction: 'INBOUND', ack: 'AA', result: 'SUCCESS', correlation_id: 'CORR-8987', occurred_at: ago(88) },
    { id: 'IF-EVT-10014', interface_id: 'INT-HL7-ADT-QA', event_type: 'HL7_MESSAGE', protocol: 'HL7_V2', message_type: 'ADT^A03', direction: 'OUTBOUND', ack: 'AA', result: 'SUCCESS', correlation_id: 'CORR-8986', occurred_at: ago(90) },
  ];

  alerts: AlertRecord[] = [];
  notifications: EmailNotification[] = [];
  attempts: EmailAttempt[] = [];
  audit: AuditLog[] = [];
  usedIdempotencyKeys = new Set<string>();

  scenarios: Scenario[] = [
    { id: 'IF-001', module_code: 'INTERFACE', name: 'HL7 ADT missing patient identifier', severity: 'HIGH', default_target: 'INT-HL7-ADT-QA', default_count: 20, expected: 'HL7 validation failure alert' },
    { id: 'IF-002', module_code: 'INTERFACE', name: 'HL7 NACK spike', severity: 'HIGH', default_target: 'INT-HL7-ADT-QA', default_count: 20, expected: 'NACK count over threshold' },
    { id: 'IF-003', module_code: 'INTERFACE', name: 'FHIR Patient repeated HTTP 500', severity: 'CRITICAL', default_target: 'INT-FHIR-PATIENT-QA', default_count: 40, expected: '5xx rate crosses threshold' },
    { id: 'IF-004', module_code: 'INTERFACE', name: 'FHIR OperationOutcome error', severity: 'WARNING', default_target: 'INT-FHIR-OBS-QA', default_count: 10, expected: 'Validation failure event' },
    { id: 'IF-005', module_code: 'INTERFACE', name: 'API p95 over 3 s for 5 min', severity: 'WARNING', default_target: 'INT-SCHED-API', default_count: 300, expected: 'Latency rule' },
    { id: 'IF-006', module_code: 'INTERFACE', name: 'Queue backlog over 10 min', severity: 'HIGH', default_target: 'INT-HL7-ORU-QA', default_count: 150, expected: 'Backlog rule' },
    { id: 'IF-007', module_code: 'INTERFACE', name: 'Downstream connection timeout', severity: 'CRITICAL', default_target: 'INT-LAB-RESULTS-API', default_count: 30, expected: 'Repeated dependency timeout' },
    { id: 'IF-008', module_code: 'INTERFACE', name: 'Normal healthy traffic', severity: 'INFO', default_target: 'All interfaces', default_count: 500, expected: 'No incident' },
    { id: 'PA-001', module_code: 'PRIOR_AUTH', name: 'MRI lumbar: no conservative treatment evidence', severity: 'HIGH', default_target: 'Northwind Health / PLAN-GOLD-01', default_count: 1, expected: 'Required evidence absent' },
    { id: 'PA-002', module_code: 'PRIOR_AUTH', name: 'SLA within 4 hours', severity: 'WARNING', default_target: 'Contoso Care / PLAN-SILVER-02', default_count: 1, expected: 'SLA risk rule' },
    { id: 'PA-003', module_code: 'PRIOR_AUTH', name: 'SLA breached', severity: 'HIGH', default_target: 'Contoso Care / PLAN-SILVER-02', default_count: 1, expected: 'SLA breach rule' },
    { id: 'PA-004', module_code: 'PRIOR_AUTH', name: 'No matching payer policy', severity: 'HIGH', default_target: 'Fabrikam Mutual / PLAN-BASIC-03', default_count: 1, expected: 'Policy lookup returns no match' },
    { id: 'PA-005', module_code: 'PRIOR_AUTH', name: 'Newer policy version exists', severity: 'WARNING', default_target: 'Contoso Care / PLAN-SILVER-02', default_count: 1, expected: 'Policy freshness rule' },
    { id: 'PA-007', module_code: 'PRIOR_AUTH', name: 'All checklist evidence present', severity: 'INFO', default_target: 'Northwind Health / PLAN-GOLD-01', default_count: 1, expected: 'READY_FOR_STAFF_REVIEW' },
  ];

  policies: PaPolicy[] = [
    { id: 'POL-NW-MRI-LSPINE', payer: 'Northwind Health', plan_scope: ['PLAN-GOLD-01'], procedure_code: '72148', version: 3, effective_from: '2026-01-01', source_label: 'demonstration policy', source_reference: 'synthetic-data/policies/nw-mri-lspine-v3.json', verification_status: 'VERIFIED', synthetic: true,
      criteria: [
        { id: 'C1', text: 'Relevant symptoms or diagnosis documented', required_evidence: ['clinical_note', 'diagnosis'] },
        { id: 'C2', text: 'Prior conservative treatment history documented', required_evidence: ['treatment_history'] },
        { id: 'C3', text: 'No lumbar MRI in the prior 12 months', required_evidence: ['imaging_history'] },
      ] },
    { id: 'POL-NW-MRI-KNEE', payer: 'Northwind Health', plan_scope: ['PLAN-GOLD-01'], procedure_code: '73721', version: 2, effective_from: '2026-03-01', source_label: 'demonstration policy', source_reference: 'synthetic-data/policies/nw-mri-knee-v2.json', verification_status: 'VERIFIED', synthetic: true,
      criteria: [
        { id: 'C1', text: 'Knee symptoms documented', required_evidence: ['clinical_note', 'diagnosis'] },
        { id: 'C2', text: 'Conservative treatment for at least 6 weeks', required_evidence: ['treatment_history'] },
        { id: 'C3', text: 'X-ray completed first', required_evidence: ['imaging_report'] },
      ] },
    { id: 'POL-CC-MRI-BRAIN', payer: 'Contoso Care', plan_scope: ['PLAN-SILVER-02'], procedure_code: '70551', version: 1, effective_from: '2025-06-01', effective_to: '2026-10-31', source_label: 'demonstration policy', source_reference: 'synthetic-data/policies/cc-mri-brain-v1.json', verification_status: 'STALE', synthetic: true,
      criteria: [
        { id: 'C1', text: 'Neurological symptoms documented', required_evidence: ['clinical_note'] },
        { id: 'C2', text: 'Specialist referral present', required_evidence: ['referral'] },
      ] },
    { id: 'POL-CC-MRI-BRAIN', payer: 'Contoso Care', plan_scope: ['PLAN-SILVER-02'], procedure_code: '70551', version: 2, effective_from: '2026-11-01', source_label: 'demonstration policy', source_reference: 'synthetic-data/policies/cc-mri-brain-v2.json', verification_status: 'VERIFIED', synthetic: true,
      criteria: [
        { id: 'C1', text: 'Neurological symptoms documented', required_evidence: ['clinical_note'] },
        { id: 'C2', text: 'Specialist referral present', required_evidence: ['referral'] },
        { id: 'C3', text: 'No brain MRI in the prior 6 months', required_evidence: ['imaging_history'] },
      ] },
    { id: 'POL-CC-MRI-LSPINE', payer: 'Contoso Care', plan_scope: ['PLAN-SILVER-02'], procedure_code: '72148', version: 1, effective_from: '2026-02-01', source_label: 'demonstration policy', source_reference: 'synthetic-data/policies/cc-mri-lspine-v1.json', verification_status: 'VERIFIED', synthetic: true,
      criteria: [
        { id: 'C1', text: 'Relevant symptoms documented', required_evidence: ['clinical_note'] },
        { id: 'C2', text: 'Conservative treatment documented', required_evidence: ['treatment_history'] },
      ] },
  ];

  paRequests: PaRequest[] = [];
  evidence: Record<string, ClinicalEvidence[]> = {};
  criteria: Record<string, CriterionResult[]> = {};
  history: Record<string, WorkflowHistory[]> = {};
  paAi: Record<string, AiAnalysis> = {};
  packets: Record<string, DraftPacket[]> = {};

  settings: NotificationSettings = {
    provider: 'SendGrid',
    from_email: 'alerts@example.invalid',
    recipient_groups: [
      { id: 'g1', name: 'Interface support DL', module_code: 'INTERFACE', address: 'interface-support@example.invalid', subscriptions: { CRITICAL: true, HIGH: true, WARNING: true, INFO: false } },
      { id: 'g2', name: 'Interface escalation', module_code: 'INTERFACE', address: 'if-escalation@example.invalid', subscriptions: { CRITICAL: true, HIGH: false, WARNING: false, INFO: false } },
      { id: 'g3', name: 'PA operations lead', module_code: 'PRIOR_AUTH', address: 'pa-operations@example.invalid', subscriptions: { CRITICAL: true, HIGH: true, WARNING: false, INFO: false } },
      { id: 'g4', name: 'Assigned PA coordinator', module_code: 'PRIOR_AUTH', address: '(alert owner)', subscriptions: { CRITICAL: true, HIGH: true, WARNING: true, INFO: false } },
    ],
    escalation_minutes: { CRITICAL: 15, HIGH: 30 },
    warning_mode: 'DIGEST',
    send_resolution_email: true,
    guardrails: { max_auto_retries: 3, backoff_minutes: [1, 5, 15], max_manual_resends: 5, cooldown_seconds: 300 },
  };

  telemetry: TelemetrySummary = {
    window: 'Last 24 hours', requests: 48210, failed_requests: 612, failure_pct: 1.27, avg_ms: 184, p95_ms: 920,
    exceptions: 41, top_exceptions: [{ type: 'httpx.ReadTimeout', count: 22 }, { type: 'sqlalchemy.exc.OperationalError', count: 9 }, { type: 'ValidationError', count: 10 }],
    dependencies: [
      { name: 'PostgreSQL', calls: 96400, failed: 9, p95_ms: 38 },
      { name: 'Azure AI Foundry', calls: 214, failed: 6, p95_ms: 4100 },
      { name: 'SendGrid API', calls: 61, failed: 4, p95_ms: 640 },
      { name: 'Lab Results API (synthetic)', calls: 420, failed: 160, p95_ms: 30000 },
    ],
    custom_events: [
      { name: 'InterfaceCheckCompleted', count: 9120 }, { name: 'HL7ProcessingFailed', count: 31 }, { name: 'FhirApiCheckFailed', count: 47 },
      { name: 'PriorAuthorizationAnalysisCompleted', count: 58 }, { name: 'PolicyLookupFailed', count: 4 }, { name: 'EmailSendAttempted', count: 61 },
      { name: 'SyntheticScenarioExecuted', count: 12 },
    ],
    foundry: { calls: 214, failure_pct: 2.8, p95_ms: 4100 },
    sendgrid: { calls: 61, failed: 4, webhook_lag_s: 7 },
    portal_url: '',
  };

  constructor() {
    this.seedAlerts();
    this.seedPa();
    this.seedAudit();
  }

  // ---------- helpers ----------
  nextAlertId() { return `ALT-${++this.seq.alert}`; }
  nextAttemptId() { return `ATT-${++this.seq.attempt}`; }
  nextAuditId() { return `AUD-${++this.seq.audit}`; }
  nextNotifId() { return `NTF-${++this.seq.notif}`; }

  addNotification(alert: Alert, recipients: string[], group: string, attempts: Partial<EmailAttempt>[], extra: Partial<EmailNotification> = {}) {
    const id = this.nextNotifId();
    const n: EmailNotification = {
      notification_id: id, alert_id: alert.id, provider: 'SendGrid', recipient_group: group, recipients,
      subject: `[QA][${alert.severity}][${alert.module_code}] ${alert.id} – ${alert.title}`, template_id: 'd-alert-v1',
      status: 'QUEUED', attempt_count: 0, max_retries: 3, manual_resend_count: 0, created_at: alert.first_seen_at, ...extra,
    };
    this.notifications.push(n);
    attempts.forEach((a, i) => {
      const att: EmailAttempt = {
        id: this.nextAttemptId(), notification_id: id, alert_id: alert.id, attempt_number: i + 1, trigger_type: 'INITIAL',
        recipients, provider: 'SendGrid', status: 'QUEUED', queued_at: alert.first_seen_at, ...a,
      };
      this.attempts.push(att);
      n.attempt_count = i + 1;
      n.status = att.status === 'FAILED' && att.is_transient && i + 1 < n.max_retries ? 'RETRYING' : att.status;
      if (att.provider_message_id) n.provider_message_id = att.provider_message_id;
      if (att.accepted_at) n.accepted_at = att.accepted_at;
      if (att.delivered_at) n.delivered_at = att.delivered_at;
      if (att.error_message) n.last_error = att.error_message;
      if (att.trigger_type === 'MANUAL_RESEND') { n.manual_resend_count++; n.last_resend_at = att.queued_at; }
    });
    alert.email = this.summary(n);
    return n;
  }

  summary(n: EmailNotification) {
    const { notification_id, provider, status, attempt_count, max_retries, manual_resend_count, last_resend_at, last_error } = n;
    return { notification_id, provider, status, attempt_count, max_retries, manual_resend_count, last_resend_at, last_error };
  }

  refreshSummary(alertId: string) {
    const rec = this.alerts.find(a => a.alert.id === alertId);
    const n = this.notifications.filter(x => x.alert_id === alertId).at(0);
    if (rec && n) rec.alert.email = this.summary(n);
  }

  log(entry: Omit<AuditLog, 'id' | 'created_at'> & { created_at?: string }) {
    this.audit.unshift({ id: this.nextAuditId(), created_at: entry.created_at ?? new Date().toISOString(), ...entry });
  }

  // ---------- seed ----------
  private seedAlerts() {
    const mk = (a: Partial<Alert> & Pick<Alert, 'id' | 'module_code' | 'source_entity_id' | 'severity' | 'title' | 'status' | 'rule_code'>, minutes: number): Alert => ({
      code: a.id, source_entity_type: a.module_code === 'INTERFACE' ? 'INTERFACE' : 'PA_REQUEST', description: a.title, correlation_id: `CORR-${9000 + Number(a.id.slice(4)) % 1000}`,
      first_seen_at: ago(minutes), last_seen_at: ago(Math.max(1, minutes - 6)), email: null, ...a,
    });
    const R = (rule_code: string, name: string, threshold: string, observed: string): RuleSummary => ({ rule_code, name, threshold, observed });

    const a1001 = mk({ id: 'ALT-1001', module_code: 'INTERFACE', source_entity_id: 'INT-FHIR-PATIENT-QA', severity: 'CRITICAL', title: 'FHIR Patient endpoint 5xx spike', status: 'INVESTIGATING', owner: 'R. Menon', rule_code: 'API_5XX_SPIKE', scenario_id: 'IF-003', correlation_id: 'CORR-9001' }, 45);
    const a1005 = mk({ id: 'ALT-1005', module_code: 'INTERFACE', source_entity_id: 'INT-LAB-RESULTS-API', severity: 'CRITICAL', title: 'Dependency timeout: Lab Results API', status: 'OPEN', rule_code: 'DEPENDENCY_TIMEOUT', scenario_id: 'IF-007' }, 2);
    const a1002 = mk({ id: 'ALT-1002', module_code: 'PRIOR_AUTH', source_entity_id: 'PA-10025', severity: 'HIGH', title: 'Missing conservative treatment evidence', status: 'OPEN', owner: 'S. Iyer', rule_code: 'PA_EVIDENCE_MISSING', scenario_id: 'PA-001' }, 38);
    const a1004 = mk({ id: 'ALT-1004', module_code: 'PRIOR_AUTH', source_entity_id: 'PA-10031', severity: 'HIGH', title: 'SLA breached by 2h 10m', status: 'OPEN', owner: 'S. Iyer', rule_code: 'PA_SLA_BREACHED', scenario_id: 'PA-003' }, 12);
    const a1003 = mk({ id: 'ALT-1003', module_code: 'INTERFACE', source_entity_id: 'INT-HL7-ADT-QA', severity: 'HIGH', title: 'HL7 ADT NACK spike', status: 'ACKNOWLEDGED', owner: 'R. Menon', rule_code: 'HL7_NACK_SPIKE', scenario_id: 'IF-002' }, 80);
    const a1007 = mk({ id: 'ALT-1007', module_code: 'PRIOR_AUTH', source_entity_id: 'PA-10040', severity: 'HIGH', title: 'No matching payer policy', status: 'OPEN', rule_code: 'PA_POLICY_UNKNOWN', scenario_id: 'PA-004' }, 95);
    const a1006 = mk({ id: 'ALT-1006', module_code: 'INTERFACE', source_entity_id: 'INT-SCHED-API', severity: 'WARNING', title: 'API p95 over 3 s for 5 min', status: 'INVESTIGATING', owner: 'R. Menon', rule_code: 'API_LATENCY', scenario_id: 'IF-005' }, 110);
    const a1008 = mk({ id: 'ALT-1008', module_code: 'PRIOR_AUTH', source_entity_id: 'PA-10012', severity: 'WARNING', title: 'SLA at risk: 3h 40m left', status: 'ACKNOWLEDGED', owner: 'S. Iyer', rule_code: 'PA_SLA_AT_RISK', scenario_id: 'PA-002' }, 25);
    const a0997 = mk({ id: 'ALT-0997', module_code: 'INTERFACE', source_entity_id: 'INT-HL7-ORU-QA', severity: 'HIGH', title: 'Queue backlog: 132 pending', status: 'CLOSED', owner: 'R. Menon', rule_code: 'QUEUE_BACKLOG', scenario_id: 'IF-006', resolved_at: ago(24 * 60 + 30) }, 26 * 60);

    const ifRcpt = ['interface-support@example.invalid'];
    const paRcpt = ['pa-operations@example.invalid', 'siyer@example.invalid'];
    const acc = (m: number, msg: string, delivered = true): Partial<EmailAttempt> => ({ status: delivered ? 'DELIVERED' : 'ACCEPTED', api_status_code: 202, provider_message_id: msg, queued_at: ago(m), accepted_at: ago(m - 0.1), delivered_at: delivered ? ago(m - 0.3) : undefined });
    const fail = (m: number, code: string, msg: string, transient: boolean, status = 503, trig: EmailAttempt['trigger_type'] = 'INITIAL'): Partial<EmailAttempt> => ({ status: 'FAILED', api_status_code: status, error_code: code, error_message: msg, is_transient: transient, queued_at: ago(m), trigger_type: trig });

    this.addNotification(a1001, ifRcpt, 'Interface support DL', [fail(45, 'SENDGRID_429', 'SendGrid rate limit (429)', true, 429), { ...acc(44, 'SG-8f2a91c4'), trigger_type: 'AUTO_RETRY' }]);
    this.addNotification(a1005, ifRcpt, 'Interface support DL', [{ status: 'QUEUED', queued_at: ago(1) }]);
    this.addNotification(a1002, paRcpt, 'PA operations lead', [fail(38, 'SENDGRID_503', 'SendGrid service unavailable (503)', true), fail(37, 'SENDGRID_503', 'SendGrid service unavailable (503)', true, 503, 'AUTO_RETRY'), fail(32, 'SENDGRID_503', 'SendGrid service unavailable (503)', true, 503, 'AUTO_RETRY')]);
    this.notifications.at(-1)!.status = 'FAILED'; a1002.email!.status = 'FAILED';
    this.addNotification(a1004, paRcpt, 'PA operations lead', [fail(12, 'SENDGRID_503', 'SendGrid service unavailable (503)', true), fail(11, 'SENDGRID_503', 'SendGrid service unavailable (503)', true, 503, 'AUTO_RETRY')]);
    this.addNotification(a1003, ifRcpt, 'Interface support DL', [acc(80, 'SG-71c0de02')]);
    this.addNotification(a1007, paRcpt, 'PA operations lead', [{ ...acc(95, 'SG-0be44a17', false), status: 'DEFERRED', error_message: 'Recipient server deferred (synthetic)' }]);
    this.addNotification(a1006, ifRcpt, 'Interface support DL (digest)', [acc(100, 'SG-5ad19e70')]);
    this.addNotification(a1008, paRcpt, 'PA operations lead', [acc(25, 'SG-29fe8b11'), { ...acc(2, 'SG-29fe8c40'), trigger_type: 'MANUAL_RESEND', initiated_by: 'S. Iyer', resend_reason: 'Coordinator asked for a copy' }]);
    this.addNotification(a0997, ifRcpt, 'Interface support DL', [acc(26 * 60, 'SG-11aa0001')]);

    const fhirEvents: RelatedEvent[] = [
      { id: 'IF-EVT-10031', occurred_at: ago(42), http_status: 500, response_time_ms: 8500, result: 'ERROR', error_code: 'DOWNSTREAM_TIMEOUT' },
      { id: 'IF-EVT-10029', occurred_at: ago(43), http_status: 500, response_time_ms: 8120, result: 'ERROR', error_code: 'DOWNSTREAM_TIMEOUT' },
      { id: 'IF-EVT-10026', occurred_at: ago(44), http_status: 500, response_time_ms: 7960, result: 'ERROR', error_code: 'DOWNSTREAM_TIMEOUT' },
    ];
    const tl = (a: Alert, extra: AlertEvent[] = []): AlertEvent[] => [
      { id: `${a.id}-E1`, event_type: 'OPEN', detail: `Rule ${a.rule_code} fired`, actor: 'system', occurred_at: a.first_seen_at },
      ...extra,
    ];

    this.alerts = [
      { alert: a1001, rule: R('API_5XX_SPIKE', 'API 5xx spike', '≥ 5 errors in 5 min', '7 errors · 5xx 7.1%'), related_events: fhirEvents, sanitized_payload: this.events[0].sanitized_payload,
        timeline: tl(a1001, [
          { id: 'e2', event_type: 'ACKNOWLEDGED', detail: 'Acknowledged', actor: 'R. Menon', occurred_at: ago(41) },
          { id: 'e3', event_type: 'INVESTIGATING', detail: 'Checking downstream logs', actor: 'R. Menon', occurred_at: ago(39) },
        ]),
        ai_analysis: this.aiForAlert(a1001, 40) },
      { alert: a1005, rule: R('DEPENDENCY_TIMEOUT', 'Dependency timeout', '≥ 5 timeouts in 5 min', '6 timeouts'), related_events: [{ id: 'IF-EVT-10022', occurred_at: ago(31), http_status: 504, response_time_ms: 30000, result: 'TIMEOUT', error_code: 'CONNECTION_TIMEOUT' }], timeline: tl(a1005), ai_analysis: null },
      { alert: a1002, rule: R('PA_EVIDENCE_MISSING', 'Required evidence missing', 'Any required criterion without evidence', 'C2 treatment_history missing'), related_events: [], timeline: tl(a1002), ai_analysis: null },
      { alert: a1004, rule: R('PA_SLA_BREACHED', 'PA SLA breached', 'now > sla_due_at', 'Breached by 2h 10m'), related_events: [0, 5, 10].map(m => ({ id: `AEV-sla-${m}`, occurred_at: ago(m), message_type: 'SLA_BREACHED', payload: { request_id: a1004.source_entity_id, status: 'IN_REVIEW', overdue_minutes: 130 - m } } as unknown as RelatedEvent)), timeline: tl(a1004), ai_analysis: null },
      { alert: a1003, rule: R('HL7_NACK_SPIKE', 'HL7 NACK spike', '≥ 3 NACK in 5 min', '4 NACK (AE)'), related_events: [
        { id: 'IF-EVT-10018', occurred_at: ago(85), result: 'VALIDATION_FAILED', error_code: 'PID-3 missing', message_type: 'ADT^A01' },
        { id: 'IF-EVT-10016', occurred_at: ago(87), result: 'VALIDATION_FAILED', error_code: 'PID-3 missing', message_type: 'ADT^A01' }],
        sanitized_payload: this.events.find(e => e.id === 'IF-EVT-10018')!.sanitized_payload,
        timeline: tl(a1003, [{ id: 'e2', event_type: 'ACKNOWLEDGED', detail: 'Acknowledged', actor: 'R. Menon', occurred_at: ago(75) }]), ai_analysis: null },
      { alert: a1007, rule: R('PA_POLICY_UNKNOWN', 'No matching payer policy', 'Policy lookup returns no match', 'Fabrikam Mutual · 74177'), related_events: [], timeline: tl(a1007), ai_analysis: null },
      { alert: a1006, rule: R('API_LATENCY', 'API latency', 'p95 > 3,000 ms for 5 min', 'p95 3,410 ms'), related_events: [{ id: 'IF-EVT-10020', occurred_at: ago(70), http_status: 200, response_time_ms: 3410, result: 'WARNING', error_code: 'SLOW_RESPONSE' }], timeline: tl(a1006, [{ id: 'e2', event_type: 'INVESTIGATING', detail: 'Investigating', actor: 'R. Menon', occurred_at: ago(90) }]), ai_analysis: null },
      { alert: a1008, rule: R('PA_SLA_AT_RISK', 'PA SLA at risk', '< 4 h to sla_due_at', '3h 40m left'), related_events: [], timeline: tl(a1008, [{ id: 'e2', event_type: 'ACKNOWLEDGED', detail: 'Acknowledged', actor: 'S. Iyer', occurred_at: ago(20) }]), ai_analysis: null },
      { alert: a0997, rule: R('QUEUE_BACKLOG', 'Queue backlog', '> 100 pending or oldest > 10 min', '132 pending'), related_events: [], timeline: tl(a0997, [
        { id: 'e2', event_type: 'RESOLVED', detail: 'Backlog drained', actor: 'R. Menon', occurred_at: ago(24 * 60 + 30) },
        { id: 'e3', event_type: 'CLOSED', detail: 'Verified', actor: 'R. Menon', occurred_at: ago(24 * 60) }]), ai_analysis: null },
    ];
  }

  aiForAlert(a: Alert, minutes = 0): AiAnalysis {
    const isIf = a.module_code === 'INTERFACE';
    return {
      id: `AI-${a.id}`, entity_type: 'ALERT', entity_id: a.id, model_deployment: 'gpt-4.1 (Foundry: hcai-qa)', prompt_version: 'alert-v1.3',
      status: 'SUCCESS', latency_ms: 3200, created_at: ago(minutes),
      output: isIf ? {
        summary: `${a.source_entity_id} triggered ${a.rule_code}. The events share the same error pattern and started within one 5-minute window.`,
        observed_facts: ['All correlated errors share one error code', 'Latency rose sharply at the start of the window', 'Other interfaces of the same protocol remain healthy'],
        possible_causes: [{ cause: 'Downstream dependency slow or unavailable', confidence: 'MEDIUM' }, { cause: 'Connection pool exhaustion in the adapter', confidence: 'LOW' }],
        impact: 'Requests to this endpoint fail or time out.',
        recommended_actions: [{ action: `Check dependency health and logs for ${a.correlation_id}`, requires_human_approval: true }, { action: 'Compare connection pool metrics with the previous hour', requires_human_approval: true }],
        unknowns: ['Downstream service logs were not supplied'],
        disclaimer: 'AI-assisted analysis; staff verification required.',
      } : {
        summary: `${a.source_entity_id}: ${a.title}. Deterministic rules already classified this; the explanation below summarises why.`,
        observed_facts: ['Policy and evidence were evaluated by the rule engine', 'At least one criterion lacks supporting evidence or the SLA rule fired'],
        possible_causes: [{ cause: 'Documentation not yet received from the ordering provider', confidence: 'MEDIUM' }],
        impact: 'The request cannot be submitted to the payer until the missing evidence is on file, putting the SLA at risk.',
        recommended_actions: [{ action: 'Request missing documentation from the provider', requires_human_approval: true }],
        unknowns: ['Whether records exist outside the supplied evidence'],
        disclaimer: 'AI-assisted analysis; staff verification required. AI never approves, denies or submits.',
      },
    };
  }

  private seedPa() {
    const r = (p: Partial<PaRequest> & Pick<PaRequest, 'id' | 'synthetic_patient_id' | 'payer' | 'plan_id' | 'procedure_code' | 'procedure_description' | 'status'>, createdMin: number, dueMin: number): PaRequest => ({
      code: p.id, diagnosis_codes: ['M54.50'], created_at: ago(createdMin), sla_due_at: ahead(dueMin), sla_state: 'ON_TRACK', readiness: 'REVIEW_REQUIRED', ...p,
    });
    this.paRequests = [
      r({ id: 'PA-10025', synthetic_patient_id: 'SYN-PAT-2048', payer: 'Northwind Health', plan_id: 'PLAN-GOLD-01', procedure_code: '72148', procedure_description: 'MRI lumbar spine without contrast', status: 'PENDING_DOCUMENTATION', owner: 'S. Iyer' }, 3 * 60, 44 * 60),
      r({ id: 'PA-10031', synthetic_patient_id: 'SYN-PAT-2077', payer: 'Contoso Care', plan_id: 'PLAN-SILVER-02', procedure_code: '70551', procedure_description: 'MRI brain without contrast', status: 'IN_REVIEW', owner: 'S. Iyer', diagnosis_codes: ['G43.909'] }, 74 * 60, -130),
      r({ id: 'PA-10012', synthetic_patient_id: 'SYN-PAT-1990', payer: 'Northwind Health', plan_id: 'PLAN-GOLD-01', procedure_code: '73721', procedure_description: 'MRI knee without contrast', status: 'IN_REVIEW', owner: 'S. Iyer', diagnosis_codes: ['M25.561'] }, 44 * 60, 220),
      r({ id: 'PA-10040', synthetic_patient_id: 'SYN-PAT-2105', payer: 'Fabrikam Mutual', plan_id: 'PLAN-BASIC-03', procedure_code: '74177', procedure_description: 'CT abdomen and pelvis with contrast', status: 'RECEIVED', diagnosis_codes: ['R10.9'] }, 4 * 60, 66 * 60),
      r({ id: 'PA-10027', synthetic_patient_id: 'SYN-PAT-2061', payer: 'Contoso Care', plan_id: 'PLAN-SILVER-02', procedure_code: '72148', procedure_description: 'MRI lumbar spine without contrast', status: 'IN_REVIEW', owner: 'M. Das' }, 22 * 60, 50 * 60),
      r({ id: 'PA-10018', synthetic_patient_id: 'SYN-PAT-2010', payer: 'Northwind Health', plan_id: 'PLAN-GOLD-01', procedure_code: '73721', procedure_description: 'MRI knee without contrast', status: 'IN_REVIEW', owner: 'S. Iyer', diagnosis_codes: ['M25.561'] }, 51 * 60, 28 * 60),
    ];
    const ev = (id: string, type: string, desc: string, days: number | null, status: ClinicalEvidence['availability_status'] = 'AVAILABLE'): ClinicalEvidence =>
      ({ id, evidence_type: type, description: desc, evidence_date: days === null ? undefined : ago(days * 24 * 60).slice(0, 10), source_label: 'EHR extract', availability_status: status });
    this.evidence = {
      'PA-10025': [ev('EV-301', 'clinical_note', 'Clinical note: low back pain 8 weeks', 10), ev('EV-302', 'diagnosis', 'Diagnosis M54.50', 10), ev('EV-303', 'imaging_history', 'No lumbar MRI in prior 12 months', 12)],
      'PA-10031': [ev('EV-311', 'clinical_note', 'Clinical note: recurrent headache', 5), ev('EV-312', 'referral', 'Neurology referral', 4), ev('EV-313', 'imaging_history', 'No brain MRI in 6 months', 4)],
      'PA-10012': [ev('EV-321', 'clinical_note', 'Clinical note: knee pain', 6), ev('EV-322', 'diagnosis', 'Diagnosis M25.561', 6), ev('EV-323', 'imaging_report', 'Knee X-ray report', 5)],
      'PA-10040': [ev('EV-331', 'clinical_note', 'Clinical note: abdominal pain', 1)],
      'PA-10027': [ev('EV-341', 'clinical_note', 'Clinical note: back pain', 3), ev('EV-342', 'treatment_history', 'Physical therapy 6 weeks', 3)],
      'PA-10018': [ev('EV-221', 'clinical_note', 'Clinical note: knee pain', 20), ev('EV-222', 'diagnosis', 'Diagnosis M25.561', 20), ev('EV-224', 'treatment_history', 'Physical therapy 15 Sep – 30 Oct', 30), ev('EV-225', 'imaging_report', 'Knee X-ray report', 18)],
    };
    for (const p of this.paRequests) {
      this.history[p.id] = [{ id: `${p.id}-H1`, to_status: 'RECEIVED', actor: 'system', created_at: p.created_at }];
      if (p.status !== 'RECEIVED') this.history[p.id].push({ id: `${p.id}-H2`, from_status: 'RECEIVED', to_status: p.status, actor: p.owner ?? 'system', created_at: ago(60) });
      this.evaluate(p.id, true);
    }
    this.packets['PA-10018'] = [{
      id: 'PKT-21', request_id: 'PA-10018', packet_version: 1, status: 'DRAFT', created_by: 'S. Iyer', created_at: ago(40),
      content: { summary: 'MRI knee without contrast (73721) for SYN-PAT-2010. All three policy criteria are supported by evidence EV-221, EV-222, EV-224 and EV-225.', outstanding_items: [], disclaimer: 'Prepared with AI assistance from data. Checklist complete does not mean approved. Submission happens outside this application.' },
    }];
  }

  /** Deterministic criteria engine (mock). Missing evidence → UNKNOWN, never assumed NOT_MET. */
  evaluate(requestId: string, silent = false): CriterionResult[] {
    const req = this.paRequests.find(p => p.id === requestId)!;
    const versions = this.policies.filter(p => p.payer === req.payer && p.plan_scope.includes(req.plan_id) && p.procedure_code === req.procedure_code);
    const policy = versions.sort((a, b) => b.version - a.version)[0];
    const now = new Date().toISOString();
    if (!policy) {
      req.policy_id = undefined; req.policy_version = undefined; req.readiness = 'POLICY_UNKNOWN';
      this.criteria[requestId] = [];
    } else {
      req.policy_id = policy.id; req.policy_version = policy.version;
      const ev = this.evidence[requestId] ?? [];
      const results: CriterionResult[] = policy.criteria.map(c => {
        const found = c.required_evidence.map(t => ev.find(e => e.evidence_type === t && e.availability_status === 'AVAILABLE'));
        const missing = c.required_evidence.filter((_, i) => !found[i]);
        return {
          criterion_id: c.id, text: c.text, required_evidence: c.required_evidence, evaluated_at: now,
          outcome: missing.length ? 'UNKNOWN' : 'MET',
          reason: missing.length ? `No ${missing.join(', ')} evidence supplied; not assumed NOT_MET` : 'All required evidence present',
          evidence_ids: found.filter(Boolean).map(e => e!.id),
        };
      });
      this.criteria[requestId] = results;
      const stale = policy.verification_status === 'STALE';
      req.readiness = stale ? 'REVIEW_REQUIRED' : results.every(r => r.outcome === 'MET') ? 'READY_FOR_STAFF_REVIEW' : 'INSUFFICIENT_EVIDENCE';
    }
    const msLeft = new Date(req.sla_due_at).getTime() - Date.now();
    req.sla_state = msLeft < 0 ? 'BREACHED' : msLeft < 4 * 3600_000 ? 'AT_RISK' : 'ON_TRACK';
    if (!silent) this.log({ actor: 'system', actor_role: 'SYSTEM', action: 'PA_CRITERIA_EVALUATED', module_code: 'PRIOR_AUTH', entity_type: 'PA_REQUEST', entity_id: requestId, outcome: 'SUCCESS', outcome_detail: req.readiness, correlation_id: `CORR-${requestId}` });
    return this.criteria[requestId];
  }

  private seedAudit() {
    const e = (min: number, actor: string, role: AuditLog['actor_role'], action: string, alert: string | undefined, entity: string, outcome: AuditLog['outcome'], detail: string, corr: string, module: AuditLog['module_code'] = 'INTERFACE', extra: Partial<AuditLog> = {}) =>
      this.log({ created_at: ago(min), actor, actor_role: role, action, alert_id: alert, entity_type: alert ? 'ALERT' : 'CONFIG', entity_id: entity, outcome, outcome_detail: detail, correlation_id: corr, module_code: module, ...extra });
    e(26 * 60, 'system', 'SYSTEM', 'ALERT_CREATED', 'ALT-0997', 'ALT-0997', 'SUCCESS', 'rule QUEUE_BACKLOG', 'CORR-8997');
    e(24 * 60 + 30, 'R. Menon', 'INTERFACE_SUPPORT', 'ALERT_STATUS_CHANGED', 'ALT-0997', 'ALT-0997', 'SUCCESS', 'RESOLVED', 'CORR-8997');
    e(24 * 60, 'R. Menon', 'INTERFACE_SUPPORT', 'ALERT_STATUS_CHANGED', 'ALT-0997', 'ALT-0997', 'SUCCESS', 'CLOSED', 'CORR-8997');
    e(110, 'system', 'SYSTEM', 'ALERT_CREATED', 'ALT-1006', 'ALT-1006', 'SUCCESS', 'rule API_LATENCY', 'CORR-9006');
    e(95, 'system', 'SYSTEM', 'ALERT_CREATED', 'ALT-1007', 'ALT-1007', 'SUCCESS', 'rule PA_POLICY_UNKNOWN', 'CORR-9007', 'PRIOR_AUTH');
    e(80, 'system', 'SYSTEM', 'ALERT_CREATED', 'ALT-1003', 'ALT-1003', 'SUCCESS', 'rule HL7_NACK_SPIKE', 'CORR-9003');
    e(75, 'R. Menon', 'INTERFACE_SUPPORT', 'ALERT_ACKNOWLEDGED', 'ALT-1003', 'ALT-1003', 'SUCCESS', 'ACKNOWLEDGED', 'CORR-9003');
    e(45, 'system', 'SYSTEM', 'ALERT_CREATED', 'ALT-1001', 'ALT-1001', 'SUCCESS', 'rule API_5XX_SPIKE', 'CORR-9001');
    e(45, 'system', 'SYSTEM', 'ALERT_EMAIL_FAILED', 'ALT-1001', 'ALT-1001', 'FAILED', 'SendGrid 429 (transient)', 'CORR-9001');
    e(44, 'system', 'SYSTEM', 'ALERT_EMAIL_SENT', 'ALT-1001', 'ALT-1001', 'SUCCESS', 'AUTO_RETRY #2 accepted (202)', 'CORR-9001');
    e(41, 'R. Menon', 'INTERFACE_SUPPORT', 'ALERT_ACKNOWLEDGED', 'ALT-1001', 'ALT-1001', 'SUCCESS', 'ACKNOWLEDGED', 'CORR-9001');
    e(40, 'system', 'SYSTEM', 'AI_ANALYSIS_COMPLETED', 'ALT-1001', 'ALT-1001', 'SUCCESS', '3.2 s', 'CORR-9001');
    e(39, 'R. Menon', 'INTERFACE_SUPPORT', 'ALERT_STATUS_CHANGED', 'ALT-1001', 'ALT-1001', 'SUCCESS', 'INVESTIGATING', 'CORR-9001', 'INTERFACE', { before_json: { status: 'ACKNOWLEDGED' }, after_json: { status: 'INVESTIGATING' } });
    e(38, 'system', 'SYSTEM', 'ALERT_CREATED', 'ALT-1002', 'ALT-1002', 'SUCCESS', 'rule PA_EVIDENCE_MISSING', 'CORR-9002', 'PRIOR_AUTH');
    e(32, 'system', 'SYSTEM', 'ALERT_EMAIL_FAILED', 'ALT-1002', 'ALT-1002', 'FAILED', 'SendGrid 503 · retries exhausted (3/3)', 'CORR-9002', 'PRIOR_AUTH');
    e(2, 'S. Iyer', 'PA_COORDINATOR', 'ALERT_EMAIL_RESEND_REQUESTED', 'ALT-1008', 'ALT-1008', 'SUCCESS', 'Accepted (202)', 'CORR-9008', 'PRIOR_AUTH', { reason: 'Coordinator asked for a copy', before_json: { manual_resend_count: 0 }, after_json: { manual_resend_count: 1 } });
  }
}
