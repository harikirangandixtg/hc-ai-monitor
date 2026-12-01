# HC AI Monitor — Unified Angular frontend

Angular 19 single-page app for both POCs in the *Healthcare Interface and Prior Authorization AI Monitoring Consolidated Guide v1.3*:
Interface Monitoring (HL7 / FHIR / API) and AI-Powered Prior Authorization Monitoring.

## Run

```bash
npm install
npm start            # dev server on http://localhost:4200, uses the in-memory mock API
npm run start:demo   # production-optimised build, still on the mock API
npm run build        # production build; calls the real FastAPI at /api/v1
```

Demo sign-in (mock only, password `demo`): `admin`, `rmenon` (Interface Support), `siyer` (PA Coordinator), `reviewer`, `viewer` (Read Only).
The login page has one-click buttons for each.

`proxy.conf.json` forwards `/api` to `http://localhost:8000` (FastAPI) when `useMockApi` is `false`.

## Configuration (`src/environments`)

| Key | Purpose |
|---|---|
| `apiBaseUrl` | `/api/v1` |
| `useMockApi` | `true` = answer API calls from `core/mock` (no backend). `false` in `environment.prod.ts`. |
| `emailMaxManualResends`, `emailResendCooldownSeconds`, `emailMaxAutoRetries` | Display mirrors of backend guardrails. The backend stays the source of truth. |
| `appInsightsPortalUrl` | Deep link on the Application Monitoring screen. |

No secrets live in the frontend. SendGrid keys, Foundry keys and DB credentials stay in Key Vault on the backend (§19.6).

## Structure (matches guide §11)

```
src/app/
  core/
    models/          typed domain models (DB design §10, Appendix A statuses, SendGrid statuses §19.4)
    auth/            AuthService (bearer token, session)
    rbac/            authGuard, roleGuard, *appHasRole, canOperateModule, resendState (guardrails)
    interceptors/    auth, X-Correlation-ID, error → toast
    api/             one service per API group (§9.1–9.4, §19.7)
    mock/            in-memory mock backend + synthetic dataset
    utils/           Idempotency-Key, correlation IDs
  shared/components/ badges, page header, local-time pipe, toast, AI analysis panel,
                     Resend button + ResendEmailConfirmDialogComponent + Email history panel, scenario simulator
  layout/            unified shell (nav rail, correlation search, user/role)
  features/
    auth/ dashboard/ alerts/ audit/ settings/ app-monitoring/
    interface-monitoring/   lazy-loaded: overview, registry, HL7 monitor, FHIR/API monitor, incident detail, simulator
    prior-authorization/    lazy-loaded: overview, work queue, request detail (policy, evidence checklist, AI),
                            policy library/detail, draft packet review, simulator
```

## End-to-end flow covered

1. **Login** → role-aware navigation (Interface Support doesn't see PA, Admin-only Settings, etc.).
2. **Dashboard** → today vs yesterday: new alerts, critical incidents, PA SLA, interface health, SendGrid delivery.
3. **Scenario Simulator** → run IF-00x / PA-00x → events → rule → alert (OPEN) → AI analysis (async) → email (SendGrid 202, then webhook DELIVERED).
4. **Alerts & Incidents** → module chips, severity / status / email filters, role-gated **Resend Email** with live cooldown.
5. **Alert detail** → rule, correlated events, sanitized payload, AI analysis (run/re-run), lifecycle actions
   (acknowledge, investigate, assign, note, resolve, close, reopen), Email delivery history and resend dialog.
6. **PA request** → policy, evidence checklist (MET / UNKNOWN), attach evidence, re-evaluate, AI analysis,
   status/owner updates, linked alerts → **Draft packet** (DRAFT – STAFF REVIEW REQUIRED) → reviewed / returned.
7. **Audit History** → date range, module, action, actor, role, Alert ID, correlation ID, outcome; before/after JSON; CSV export.
8. **Application Monitoring** → Application Insights summary + link to Azure (§18.7).

## Resend guardrails (§7.4, §8.3, §9.2)

UI disables the button and the API rejects the call when:
- role is not allowed for the module → **403** (Admin: all; Interface Support: INTERFACE; PA Coordinator: PRIOR_AUTH)
- alert is CLOSED, a send is QUEUED/SENDING/RETRYING, or the Idempotency-Key was already used → **409**
- 300 s cooldown active (`retry_after_seconds`) or 5 manual resends used → **429**

The dialog creates one `Idempotency-Key` per confirmation, so double-clicks cannot send twice.
SendGrid `202` is shown as **ACCEPTED**, not delivered; **DELIVERED / BOUNCED / DEFERRED** come from the webhook (§19.2).

## Assumptions to confirm with the backend team

| Item | What the code assumes |
|---|---|
| Login | `POST /api/v1/auth/login` → `{ access_token, user, expires_at }`. Identity provider still TBD (Entra ID / Keycloak / local JWT); only `AuthService.login()` changes. |
| Resend route | Guide lists both `POST /alerts/{id}/resend-email` (§9.2) and `POST /notifications/{id}/resend` (§19.7). Code uses the notification route; change `NotificationsApi.RESEND_URL` if needed. |
| Missing endpoints | `GET /simulations/scenarios`, `GET /pa/overview`, `GET/PUT /settings/notifications`, `GET /telemetry/summary`, `POST /pa/requests/{id}/draft-packet/{version}/review`. |
| Alert list filter | `status=NOT_CLOSED` returns every non-closed alert. |
| Alert PATCH body | `{ action: ACKNOWLEDGE | ASSIGN | INVESTIGATE | RESOLVE | CLOSE | REOPEN | ADD_NOTE, owner?, note? }` |
| Missing evidence | Shown as **UNKNOWN** with readiness INSUFFICIENT_EVIDENCE, never assumed NOT_MET. |
| UI decisions from team review | No environment / SYNTHETIC header badges, menu label "Dashboard", no "IST" on times, no header block on Alert / PA detail. |

The mock database lives in memory: a full page reload resets it.
