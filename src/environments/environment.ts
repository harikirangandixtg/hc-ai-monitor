/**
 * Local development against the Azure backend (https://hc-ai-monitoring-dvgqdvdugshwbtaq.eastus-01.azurewebsites.net).
 * `ng serve` proxies /api to Azure (proxy.conf.json), so the browser stays same-origin and needs no CORS.
 * Local FastAPI instead: `npm run start:local` (proxy.local.conf.json → http://localhost:8000).
 * Offline demo with the in-browser mock backend: `npm run start:demo`.
 */
export const environment = {
  production: false,
  apiBaseUrl: '/api/v1',
  useMockApi: false,
  /** Display-only mirrors of backend guardrails (§7.4). The backend remains the source of truth. */
  emailMaxManualResends: 5,
  emailResendCooldownSeconds: 300,
  emailMaxAutoRetries: 3,
  /** GET responses are kept in localStorage (per user) for this long; any data change invalidates them. 0 disables the cache. */
  cacheTtlSeconds: 300,
  /** "Powered by" in the breadcrumb bar. The logo is public/xt-global-logo.png (src set in shell.component.ts); url is optional. */
  poweredBy: { name: 'XT Global', url: 'https://xtglobal.com/' },
  /** Deep link for the Application Monitoring view (§18.7). */
  appInsightsPortalUrl: 'https://portal.azure.com/#view/AppInsightsExtension',
};
