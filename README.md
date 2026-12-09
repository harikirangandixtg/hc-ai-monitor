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

## API integration (OpenAPI v1.2.0)

Every screen calls the FastAPI endpoints from `Healthcare AI Monitoring POC` v1.2.0. Set `useMockApi: false`
(as in `environment.prod.ts`) and start the backend on `http://localhost:8000`; `proxy.conf.json` forwards `/api`.

| Screen | Endpoints |
|---|---|
| Login / session | `POST /auth/login` → token, then `GET /auth/me`; `GET /auth/users?module=` for owner and actor names |
| Top bar | `GET /health` every 60 s (green / red "API online") |
| Dashboard | `GET /alerts?date_from&date_to` (today, yesterday), `GET /alerts?severity=CRITICAL`, `GET /pa/requests?sla_state=`, `GET /interfaces`, `GET /audit?action=ALERT_EMAIL_RESEND_REQUESTED`, `GET /dashboard/summary?days=7` |
| Alerts & Incidents | `GET /alerts` (module, severity, status, email_status, q, date_from, date_to, sort, order, limit, offset) |
| Alert detail | `GET /alerts/{id}`, `PATCH /alerts/{id}` {status, owner_id, notes}, `POST /alerts/{id}/analyze`, `GET /alerts/{id}/email-attempts`, `POST /alerts/{id}/resend-email` + `Idempotency-Key` |
| Email Notifications (new) | `GET /notifications` (status, module, severity, limit, offset) |
| Notification Settings | `GET /settings/notifications`, `PATCH /settings/notifications` per module + severity rule, `POST /notifications/test` |
| Audit History | `GET /audit` (date_from, date_to, action, actor_id, entity_type, entity_id, outcome, correlation_id, limit, offset). "Alert ID" sends `entity_type=ALERT&entity_id=`. Module and Role are filtered on the returned page (not API parameters). |
| Application Monitoring | `GET /health`, `GET /interfaces/overview`, `GET /notifications` (no telemetry endpoint in v1.2.0) |
| Interface Overview | `GET /interfaces/overview?hours=`, `GET /interfaces`, `GET /interfaces/{id}/metrics?hours=`, `GET /alerts?module=INTERFACE` |
| Interface Registry | `GET /interfaces?protocol&health`, `POST /interfaces`, `PATCH /interfaces/{id}` {enabled} |
| HL7 / FHIR-API monitors | `GET /interface-events` (interface_id, protocol, result, ack, correlation_id, date_from, date_to, limit, offset) |
| Scenario simulators | `GET /simulations/scenarios`, `POST /simulations/interface/{id}` {interface_id, event_count, seed}, `POST /simulations/pa/{id}`, `POST /simulations/email/{id}`, `POST /simulations/reset` (Admin) |
| PA Overview | computed from `GET /pa/requests?limit=200` + `GET /alerts?module=PRIOR_AUTH` |
| PA Work Queue | `GET /pa/requests` (status, readiness, owner_id, payer_id, procedure_code, sla_state, q, limit, offset), `POST /pa/requests` |
| PA Request detail | `GET /pa/requests/{id}`, `PATCH` {owner_id, status, notes, note}, `POST /evidence`, `POST /evaluate`, `POST /analyze`, `GET`/`POST /draft-packet`, `GET /pa/policies/{policy_id}/versions/{version}` |
| Draft Packet Review | `GET /pa/requests/{id}/draft-packet`; review recorded with `PATCH /pa/requests/{id}` (no review endpoint in v1.2.0) |
| Policy Library | `GET /pa/policies?payer_id&procedure_code&q`, `GET /pa/policies/{policy_id}/versions/{version}` |

### Response shapes

The OpenAPI file declares every response as `{}`, so the exact JSON is not published.
`src/app/core/api/normalizers.ts` maps responses into typed models and accepts:
- bodies as a bare array, `{items, total}`, `{results, count}` or the guide envelope `{data, meta, errors}`;
- column names from the database design (`alert_key`, `interface_code`, `request_code`, `policy_code`, `owner_id`,
  `output_json`, `content_json`, `recipients_json`, `metric_name/metric_value`, `review_readiness`, …) plus common alternatives;
- FastAPI errors (`{detail: "..."}`, `{detail: [{loc, msg}]}`, `{detail: {code, message, retry_after_seconds}}`).

If the backend names a field differently, add that name to the matching `pick(...)` call in `normalizers.ts`; no screen changes.

IDs: screens navigate with the API `id` and display the readable code (`alert_key`, `request_code`, `interface_code`).
Typing `ALT-1001` or `PA-10025` in the top search resolves the code through `GET /alerts?q=` / `GET /pa/requests?q=`.

### Mock mode

`npm start` uses `core/mock/mock-backend.interceptor.ts`, which implements the same paths, parameters, bodies,
validation (422), RBAC (403), conflicts (409) and cooldown / cap (429), and returns database-style rows with opaque ids,
so the normalizers are exercised exactly as against the real API. A full page reload resets the mock data.

Demo users (password `demo`): `admin`, `rmenon` (Interface Support), `siyer` and `mdas` (PA Coordinators), `reviewer`, `viewer`.

## Notes for the backend team

| Topic | Note |
|---|---|
| Response schemas | Adding `response_model`s to the FastAPI routes would publish shapes in OpenAPI and let the normalizers be removed. |
| Resend route | v1.2.0 uses `POST /alerts/{id}/resend-email` (the guide also mentioned `/notifications/{id}/resend`). The client follows v1.2.0. |
| Draft packet review | No endpoint; the UI records the review on the request via `PATCH` notes / status. |
| Telemetry | No endpoint; Application Monitoring links to Application Insights. |
| PA overview | No endpoint; computed client-side from `GET /pa/requests?limit=200`. |
| Audit module / role | Not API filters; applied to the current page only. |

## Layout, loading and caching

- **Top navigation** – one dark header bar holds the brand, the menu (Dashboard plus Operations / Interface Monitoring / Prior Authorization dropdowns), search, API status and the user. Dropdowns list each screen with an icon and short description, filtered by role, and close on selection, outside click or Esc. The header and breadcrumb stay fixed; only the content area (`<main>`) scrolls, and it returns to the top on navigation. Content is centered up to 1440px wide.
- **Breadcrumb** – shown under the header on every screen. Each route sets its own trail in `data.crumbs` (`app.routes.ts`, `interface.routes.ts`, `pa.routes.ts`). Detail screens add the record code with `BreadcrumbService.setDetail()`, for example `Home › Operations › Alerts & Incidents › ALT-1002`.
- **Progress bar and loader** – a thin bar at the bottom edge of the header shows while any API call or route load is running (`core/http/loading.ts`). Page placeholders show a spinner. Background polls (`/health`, the email-attempt polling) pass the `SILENT` flag so they don't flash the bar.
- **Local cache** (`core/http/cache.ts`):
  - **What's cached:** GET responses are stored in memory and in `localStorage` (`hcai.cache.*`), keyed per user, for `cacheTtlSeconds` (default 300; set it to 0 to switch caching off).
  - **Revisiting a screen:** it is served from the cache, so no API call is made.
  - **Refresh button:** it passes `fresh=true` and calls the API.
  - **Any change (POST/PATCH):** clears the cached lists and details, so the next screen load calls the API again. Settings writes clear only the settings and audit entries. Reference data stays cached: users, policies, scenarios.
  - **Login and logout:** both clear the cache. In mock mode the cache is also cleared on app start.
  - **Never cached:** `/health` and `/auth/me` always go to the server.

## Backend v1.4 additions

| Endpoint | Used by |
|---|---|
| `GET /monitoring/summary?minutes=&module=` | Application Monitoring (`/app-monitoring`): source (Application Insights / local buffer), requests, failure %, latency, AI Foundry, email provider, dependencies, exception categories, custom-event trends, workers. Always fetched fresh (not cached). Module filter follows the role (Admin: All; others: their module). |
| `GET /notifications/{id}/attempts` | Email Notifications → History |
| `POST /notifications/{id}/resend` | Email Notifications → Resend (reason + Idempotency-Key; API guardrails shown inline) |
| AI prompt v3 `output.telemetry_evidence` | AI analysis panel → "Telemetry evidence" |

The monitoring response has no schema in the OpenAPI file, so `toMonitoringSummary()` matches field names tolerantly; send a real response to lock the mapping.

## Backend URL (Azure)

| How you run it | API it calls |
|---|---|
| `npm start` (`ng serve`) | Azure backend through the dev proxy (`proxy.conf.json` → `https://hc-ai-monitoring-dvgqdvdugshwbtaq.eastus-01.azurewebsites.net`). Same-origin in the browser, so no CORS needed. |
| `npm run start:local` | Local FastAPI on `http://localhost:8000` (`proxy.local.conf.json`) |
| `npm run start:demo` | In-browser mock backend (no server) |
| `ng build` (production) | `https://hc-ai-monitoring-dvgqdvdugshwbtaq.eastus-01.azurewebsites.net/api/v1` directly. The backend must allow the site's origin in CORS. |

Swagger: https://hc-ai-monitoring-dvgqdvdugshwbtaq.eastus-01.azurewebsites.net/docs
