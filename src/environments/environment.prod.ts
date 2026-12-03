export const environment = {
  production: true,
  apiBaseUrl: '/api/v1',
  useMockApi: false,
  emailMaxManualResends: 5,
  emailResendCooldownSeconds: 300,
  emailMaxAutoRetries: 3,
  /** GET responses are kept in localStorage (per user) for this long; any data change invalidates them. 0 disables the cache. */
  cacheTtlSeconds: 300,
  /** "Powered by" in the breadcrumb bar. Replace public/brand/company-logo.svg with your logo (SVG or PNG). url is optional. */
  poweredBy: { name: 'Your Company', logo: 'brand/company-logo.svg', url: '' },
  appInsightsPortalUrl: 'https://portal.azure.com/#view/AppInsightsExtension',
};
