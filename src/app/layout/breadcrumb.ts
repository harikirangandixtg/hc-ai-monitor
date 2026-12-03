import { Component, Injectable, computed, inject, signal } from '@angular/core';
import { ActivatedRouteSnapshot, NavigationEnd, NavigationStart, Router, RouterLink } from '@angular/router';

export interface Crumb { label: string; link?: string; }

/**
 * Breadcrumb trail.
 * - List / overview screens use their route `data.crumbs` (for example Prior Authorization › PA Overview).
 * - Detail screens (routes with an :id style parameter) follow where the user came from: opening ALT-1042 from
 *   PA Overview gives Home › Prior Authorization › PA Overview › ALT-1042, and the top menu highlights Prior Authorization.
 *   Opened directly (bookmark, refresh, search) they fall back to their own route crumbs.
 * - Browser Back/Forward restores the trail each URL had.
 * Detail screens add their record label with `setDetail()` once the record has loaded.
 */
@Injectable({ providedIn: 'root' })
export class BreadcrumbService {
  private base = signal<Crumb[]>([]);
  private detail = signal<Crumb[]>([]);
  private url = '';
  private trails = new Map<string, Crumb[]>();
  readonly crumbs = computed(() => [{ label: 'Home', link: '/dashboard' }, ...this.base(), ...this.detail()]);
  /** Top-level section of the current trail (Dashboard, Operations, Interface Monitoring, Prior Authorization). */
  readonly section = computed(() => this.base()[0]?.label ?? '');

  constructor() {
    const router = inject(Router);
    let trigger: 'imperative' | 'popstate' | 'hashchange' = 'imperative';
    router.events.subscribe(e => {
      if (e instanceof NavigationStart) { trigger = e.navigationTrigger ?? 'imperative'; return; }
      if (!(e instanceof NavigationEnd)) return;
      const url = e.urlAfterRedirects.split('?')[0];
      let r: ActivatedRouteSnapshot | null = router.routerState.snapshot.root;
      let defaults: Crumb[] = []; let isDetail = false;
      while (r) {
        if (r.data['crumbs']) defaults = r.data['crumbs'] as Crumb[];
        if (r.routeConfig?.path?.includes(':')) isDetail = true;
        r = r.firstChild;
      }
      let next = defaults;
      if (trigger === 'popstate' && this.trails.has(url)) next = this.trails.get(url)!;
      else if (isDetail && this.url && this.url !== url) next = this.fromPrevious(url, defaults);
      this.url = url;
      this.trails.set(url, next);
      this.base.set(next);
      this.detail.set([]);
    });
  }

  /** The page the user just left becomes the parent of the detail screen they opened. */
  private fromPrevious(url: string, defaults: Crumb[]): Crumb[] {
    const prev = [...this.base(), ...this.detail()];
    if (!prev.length) return defaults;
    let trail = prev.map((c, i) => (i === prev.length - 1 ? { label: c.label, link: this.url } : c));
    const loop = trail.findIndex(c => c.link === url);           // going back up the chain
    if (loop >= 0) trail = trail.slice(0, loop);
    if (!trail.length) return defaults;
    return trail.length > 4 ? [trail[0], ...trail.slice(-3)] : trail; // keep it short: section + last 3
  }

  /** Appends record-level crumbs for the current screen (skipping any the trail already shows). */
  setDetail(...crumbs: Crumb[]) {
    const have = new Set(this.base().map(c => c.link ?? c.label));
    const labels = new Set(this.base().map(c => c.label));
    this.detail.set(crumbs.filter(c => !have.has(c.link ?? c.label) && !(c.link && labels.has(c.label))));
  }
}

@Component({
  selector: 'app-breadcrumb',
  standalone: true,
  imports: [RouterLink],
  styles: [`
    nav { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 13px; color: var(--muted); }
    a { color: var(--brand); } .sep { color: #98a2b3; } .current { color: var(--ink); font-weight: 600; }
  `],
  template: `
    <nav aria-label="Breadcrumb">
      @for (c of svc.crumbs(); track $index; let last = $last) {
        @if (c.link && !last) { <a [routerLink]="c.link">{{ c.label }}</a> } @else { <span [class.current]="last" [attr.aria-current]="last ? 'page' : null">{{ c.label }}</span> }
        @if (!last) { <span class="sep" aria-hidden="true">›</span> }
      }
    </nav>`,
})
export class BreadcrumbComponent { svc = inject(BreadcrumbService); }
