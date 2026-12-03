import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient, HttpContext, HttpHeaders } from '@angular/common/http';
import { SILENT } from '../http/loading';
import { Router } from '@angular/router';
import { Observable, map, of, switchMap, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AppUser, Role } from '../models';
import { toLogin, toUser, unwrap } from '../api/normalizers';
import { ApiCacheService } from '../http/cache';

const STORAGE_KEY = 'hcai.session';

interface Session { token: string; user: AppUser; expiresAt: string; }

/**
 * Holds the signed-in user and bearer token.
 * The identity provider is still to be decided (Entra ID / Keycloak / local JWT);
 * only `login()` needs to change when it is.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private http = inject(HttpClient);
  private router = inject(Router);
  private cache = inject(ApiCacheService);
  private session = signal<Session | null>(this.restore());

  readonly user = computed(() => this.session()?.user ?? null);
  readonly role = computed<Role | null>(() => this.session()?.user.role ?? null);
  readonly isAuthenticated = computed(() => {
    const s = this.session();
    return !!s && new Date(s.expiresAt).getTime() > Date.now();
  });

  get token(): string | null { return this.session()?.token ?? null; }

  /** POST /auth/login, then GET /auth/me when the login response carries only the token. */
  login(username: string, password: string): Observable<AppUser> {
    return this.http.post(`${environment.apiBaseUrl}/auth/login`, { username, password }).pipe(
      map(toLogin),
      switchMap(r => {
        if (!r.token) throw new Error('Login response did not include an access token');
        const user$ = r.user ? of(r.user) : this.http
          .get(`${environment.apiBaseUrl}/auth/me`, { headers: new HttpHeaders({ Authorization: `Bearer ${r.token}` }) })
          .pipe(map(b => toUser(unwrap(b) as Record<string, unknown>)));
        return user$.pipe(tap(user => this.store({ token: r.token, user, expiresAt: r.expiresAt })));
      }),
    );
  }

  /** Re-validates a restored session with GET /auth/me (role changes on the server are picked up). */
  refreshProfile(): void {
    const s = this.session();
    if (!s) return;
    this.http.get(`${environment.apiBaseUrl}/auth/me`, { context: new HttpContext().set(SILENT, true) }).subscribe({
      next: b => this.store({ ...s, user: toUser(unwrap(b) as Record<string, unknown>) }),
      error: () => { /* 401 is handled by the error interceptor */ },
    });
  }

  logout(): void {
    this.cache.clear();
    sessionStorage.removeItem(STORAGE_KEY);
    this.session.set(null);
    this.router.navigate(['/login']);
  }

  hasAnyRole(roles: Role[]): boolean {
    const r = this.role();
    return !!r && roles.includes(r);
  }

  private store(s: Session): void {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(s));
    this.session.set(s);
  }

  private restore(): Session | null {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      return raw ? (JSON.parse(raw) as Session) : null;
    } catch {
      return null;
    }
  }
}
