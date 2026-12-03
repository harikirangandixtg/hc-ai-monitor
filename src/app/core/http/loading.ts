import { HttpContextToken, HttpInterceptorFn } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { NavigationCancel, NavigationEnd, NavigationError, NavigationStart, Router } from '@angular/router';
import { finalize } from 'rxjs';

/** Background requests (polling, health) that should not show the progress bar. */
export const SILENT = new HttpContextToken<boolean>(() => false);

/** Counts in-flight API calls and lazy route loads for the top progress bar. */
@Injectable({ providedIn: 'root' })
export class LoadingService {
  private requests = signal(0);
  private navigating = signal(false);
  readonly busy = computed(() => this.requests() > 0 || this.navigating());

  constructor() {
    inject(Router).events.subscribe(e => {
      if (e instanceof NavigationStart) this.navigating.set(true);
      if (e instanceof NavigationEnd || e instanceof NavigationCancel || e instanceof NavigationError) this.navigating.set(false);
    });
  }
  start() { this.requests.update(n => n + 1); }
  stop() { this.requests.update(n => Math.max(0, n - 1)); }
}

export const loadingInterceptor: HttpInterceptorFn = (req, next) => {
  if (req.context.get(SILENT)) return next(req);
  const loading = inject(LoadingService);
  loading.start();
  return next(req).pipe(finalize(() => loading.stop()));
};
