/** Production build: calls the Azure backend directly. The backend must allow this app's origin in CORS. */
export const environment = {
  production: true,
  apiBaseUrl: 'https://hc-ai-monitoring-dvgqdvdugshwbtaq.eastus-01.azurewebsites.net/api/v1',
  useMockApi: false,
  emailMaxManualResends: 5,
  emailResendCooldownSeconds: 300,
  emailMaxAutoRetries: 3,
  /** GET responses are kept in localStorage (per user) for this long; any data change invalidates them. 0 disables the cache. */
  cacheTtlSeconds: 300,
  /** "Powered by" in the breadcrumb bar. The logo is public/xt-global-logo.png (src set in shell.component.ts); url is optional. */
  poweredBy: { name: 'XT Global', url: 'https://xtglobal.com/' },
  appInsightsPortalUrl: 'https://portal.azure.com/#view/AppInsightsExtension',
};
