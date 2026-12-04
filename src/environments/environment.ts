/** Local / demo configuration. useMockApi=true serves /api/v1 from the in-memory mock backend. */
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
  poweredBy: { name: 'XT Global', url: '' },
  /** Deep link for the Application Monitoring view (§18.7). */
  appInsightsPortalUrl: 'https://portal.azure.com/#view/AppInsightsExtension',
};
