import { HttpContextToken, HttpInterceptorFn, HttpRequest, HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { of, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../auth/auth.service';

/** Set to true on a request to skip the cache and refresh it with the server response (Refresh buttons, polling). */
export const FRESH = new HttpContextToken<boolean>(() => false);
/** Set to true to never cache a request (health checks, profile). */
export const NO_CACHE = new HttpContextToken<boolean>(() => false);

const PREFIX = 'hcai.cache.';
/** Reference data that a data change elsewhere doesn't affect. Cleared only by its own writes or sign-out. */
const STABLE = ['/auth/users', '/pa/policies', '/simulations/scenarios', '/settings/notifications'];
const NEVER = ['/health', '/auth/me', '/auth/login'];

interface Entry { at: number; status: number; body: unknown; }

/**
 * Stores successful GET responses in localStorage (per signed-in user, with a TTL), so revisiting a screen
 * shows data immediately without calling the API. Any POST / PATCH / PUT / DELETE invalidates the cached
 * data it could affect, so the next visit fetches fresh data from the API.
 */
@Injectable({ providedIn: 'root' })
export class ApiCacheService {
  private mem = new Map<string, Entry>();
  private readonly ttl = environment.cacheTtlSeconds * 1000;

  get(key: string): Entry | null {
    const e = this.mem.get(key) ?? this.read(key);
    if (!e) return null;
    if (Date.now() - e.at > this.ttl) { this.delete(key); return null; }
    this.mem.set(key, e);
    return e;
  }

  set(key: string, status: number, body: unknown) {
    const e: Entry = { at: Date.now(), status, body };
    this.mem.set(key, e);
    try { localStorage.setItem(PREFIX + key, JSON.stringify(e)); } catch { /* quota or private mode: memory cache still works */ }
  }

  /** Drops cached entries whose API path starts with one of `paths`; with no paths, drops all volatile data. */
  invalidate(paths?: string[]) {
    for (const key of this.keys()) {
      const path = key.split('|')[1] ?? '';
      const hit = paths ? paths.some(p => path.startsWith(p)) : !STABLE.some(s => path.startsWith(s));
      if (hit) this.delete(key);
    }
  }

  clear() { for (const key of this.keys()) this.delete(key); this.mem.clear(); }

  private keys(): string[] {
    const out = new Set(this.mem.keys());
    try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k?.startsWith(PREFIX)) out.add(k.slice(PREFIX.length)); } } catch { /* ignore */ }
    return [...out];
  }
  private read(key: string): Entry | null {
    try { const raw = localStorage.getItem(PREFIX + key); return raw ? (JSON.parse(raw) as Entry) : null; } catch { return null; }
  }
  private delete(key: string) { this.mem.delete(key); try { localStorage.removeItem(PREFIX + key); } catch { /* ignore */ } }
}

const apiPath = (req: HttpRequest<unknown>) => req.url.slice(environment.apiBaseUrl.length).split('?')[0];

/** Which cached data a write can affect. Unlisted writes clear all volatile data. */
function affected(path: string): string[] | undefined {
  if (path.startsWith('/settings/notifications')) return ['/settings/notifications', '/audit'];
  if (path.startsWith('/notifications/test')) return ['/audit'];
  return undefined;
}

export const cacheInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith(environment.apiBaseUrl)) return next(req);
  const cache = inject(ApiCacheService);
  const path = apiPath(req);

  if (req.method !== 'GET') {
    return next(req).pipe(tap(ev => {
      if (!(ev instanceof HttpResponse)) return;
      if (path === '/auth/login' || path.startsWith('/simulations/reset')) cache.clear();
      else cache.invalidate(affected(path));
    }));
  }
  if (!environment.cacheTtlSeconds || req.context.get(NO_CACHE) || NEVER.some(n => path.startsWith(n))) return next(req);

  const key = `${inject(AuthService).user()?.id ?? 'anon'}|${req.urlWithParams.slice(environment.apiBaseUrl.length)}`;
  if (!req.context.get(FRESH)) {
    const hit = cache.get(key);
    if (hit) return of(new HttpResponse({ status: hit.status, body: hit.body, url: req.url }));
  }
  return next(req).pipe(tap(ev => { if (ev instanceof HttpResponse && ev.ok) cache.set(key, ev.status, ev.body); }));
};
