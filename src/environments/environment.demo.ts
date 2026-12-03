/** Demo deployment: production build served by the in-memory mock API (no backend needed). */
export const environment = {
  production: true,
  apiBaseUrl: '/api/v1',
  useMockApi: true,
  /** Display-only mirrors of backend guardrails (§7.4). The backend remains the source of truth. */
  emailMaxManualResends: 5,
  emailResendCooldownSeconds: 300,
  emailMaxAutoRetries: 3,
  /** GET responses are kept in localStorage (per user) for this long; any data change invalidates them. 0 disables the cache. */
  cacheTtlSeconds: 300,
  /** "Powered by" in the breadcrumb bar. Replace public/brand/company-logo.svg with your logo (SVG or PNG). url is optional. */
  poweredBy: { name: 'Your Company', logo: 'brand/company-logo.svg', url: '' },
  /** Deep link for the Application Monitoring view (§18.7). */
  appInsightsPortalUrl: 'https://portal.azure.com/#view/AppInsightsExtension',
};
