import { ApplicationConfig, inject, provideAppInitializer, provideZoneChangeDetection } from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { routes } from './app.routes';
import { authInterceptor, correlationInterceptor, errorInterceptor } from './core/interceptors/interceptors';
import { mockBackendInterceptor } from './core/mock/mock-backend.interceptor';
import { ApiCacheService, cacheInterceptor } from './core/http/cache';
import { loadingInterceptor } from './core/http/loading';
import { environment } from '../environments/environment';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes, withComponentInputBinding()),
    // Order matters: headers → local cache (hits return immediately) → progress bar → error toasts → mock API (if enabled).
    provideHttpClient(withInterceptors([authInterceptor, correlationInterceptor, cacheInterceptor, loadingInterceptor, errorInterceptor, mockBackendInterceptor])),
    // The in-memory mock starts from its seed on every page load, so cached responses from a previous load would not match it.
    provideAppInitializer(() => { if (environment.useMockApi) inject(ApiCacheService).clear(); }),
  ],
};
