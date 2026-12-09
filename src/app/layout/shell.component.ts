import { Component, ElementRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AlertsApi, PaApi } from '../core/api/api.services';
import { ToastService } from '../shared/components/toast';
import { BreadcrumbComponent, BreadcrumbService } from './breadcrumb';
import { LoadingService } from '../core/http/loading';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { environment } from '../../environments/environment';
import { AuthService } from '../core/auth/auth.service';
import { HasRoleDirective, MODULE_ROLES, ROLE_LABELS } from '../core/rbac/rbac';
import { Role } from '../core/models';

interface NavItem { label: string; link: string; roles?: Role[]; icon?: string; desc?: string; }
interface NavGroup { title: string; roles?: Role[]; items: NavItem[]; }

/** Unified shell (§8.1): top navigation bar with correlation search and user/role context. */
@Component({
  selector: 'app-shell',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, FormsModule, HasRoleDirective, BreadcrumbComponent],
  host: { '(document:click)': 'onDocClick($event)', '(document:keydown.escape)': 'open.set(null)' },
  styles: [`
    /* Top navigation layout: header + menu fixed, only <main> scrolls. */
    .app { height: 100vh; display: flex; flex-direction: column; overflow: hidden; }
    .top { flex: none; position: relative; z-index: 20; background: linear-gradient(90deg, #0c1a2c 0%, #10253a 60%, #0d3340 100%); color: #fff; box-shadow: 0 2px 12px rgba(15, 27, 45, .18); }
    .bar1 { display: flex; align-items: center; gap: 22px; padding: 0 28px; height: 60px; }
    .brand { display: flex; align-items: center; gap: 10px; text-decoration: none; color: #fff; flex: none; }
    .brand:hover { text-decoration: none; color: #fff; }
    .logo { width: 34px; height: 34px; border-radius: 10px; background: linear-gradient(135deg, #14b8a6, #0b6e79); display: flex; align-items: center; justify-content: center; box-shadow: 0 0 0 1px rgba(255,255,255,.15) inset; }
    .brand .nm { display: flex; flex-direction: column; line-height: 1.15; } .brand .l1 { font-size: 15px; font-weight: 700; letter-spacing: .01em; color: #fff; } .brand .l2 { font-size: 12px; font-weight: 600; letter-spacing: .04em; color: #5eead4; }
    nav.menu { display: flex; align-items: stretch; gap: 2px; height: 60px; }
    .mi { position: relative; display: flex; align-items: center; }
    .mi > a, .mi > button { display: flex; align-items: center; gap: 6px; height: 38px; padding: 0 14px; border-radius: 9px; border: 0; background: none; color: #c9d6e3;
      font: 600 13.5px Inter, sans-serif; cursor: pointer; text-decoration: none; white-space: nowrap; }
    .mi > a:hover, .mi > button:hover, .mi.open > button { background: rgba(255,255,255,.08); color: #fff; text-decoration: none; }
    .mi.active > a, .mi.active > button { color: #fff; background: rgba(20,184,166,.18); box-shadow: inset 0 -2px 0 #2dd4bf; }
    .chev { transition: transform .15s; } .mi.open .chev { transform: rotate(180deg); }
    .drop { position: absolute; top: 52px; left: 0; min-width: 330px; background: #fff; color: var(--ink); border-radius: 14px; padding: 8px;
      box-shadow: 0 18px 48px rgba(15, 27, 45, .22), 0 0 0 1px rgba(15,27,45,.06); display: grid; gap: 2px; }
    .drop a { display: flex; gap: 12px; align-items: flex-start; padding: 10px 12px; border-radius: 10px; color: var(--ink); text-decoration: none; }
    .drop a:hover { background: #f1f6f9; text-decoration: none; }
    .drop a.active { background: #e6f6f4; }
    .drop .ic { width: 32px; height: 32px; flex: none; border-radius: 8px; background: #eef4f7; color: var(--brand); display: flex; align-items: center; justify-content: center; font-size: 15px; }
    .drop a.active .ic { background: var(--brand); color: #fff; }
    .drop b { display: block; font-size: 13.5px; } .drop span { display: block; font-size: 12px; color: var(--muted); margin-top: 2px; }
    .spacer { flex: 1; }
    .search { position: relative; width: 300px; }
    .search input { background: rgba(255,255,255,.08); border: 1px solid rgba(255,255,255,.14); color: #fff; padding-left: 34px; min-height: 36px; border-radius: 9px; }
    .search input::placeholder { color: #8fa6ba; } .search input:focus { outline: 2px solid #2dd4bf; background: rgba(255,255,255,.12); }
    .search svg { position: absolute; left: 11px; top: 10px; }
    .user { display: flex; align-items: center; gap: 10px; padding-left: 16px; border-left: 1px solid rgba(255,255,255,.12); }
    .avatar { width: 34px; height: 34px; border-radius: 50%; background: linear-gradient(135deg, #5eead4, #38bdf8); color: #0c1a2c; font-weight: 800; font-size: 13px; display: flex; align-items: center; justify-content: center; }
    .user .nm { font-size: 13px; line-height: 1.25; white-space: nowrap; } .user .nm span { color: #8fb3c4; font-size: 11.5px; }
    .signout { background: none; border: 1px solid rgba(255,255,255,.18); color: #c9d6e3; border-radius: 8px; padding: 6px 10px; font: 600 12px Inter, sans-serif; cursor: pointer; white-space: nowrap; }
    .signout:hover { color: #fff; border-color: rgba(255,255,255,.4); }
    .bar2 { background: #fff; border-bottom: 1px solid var(--line); padding: 0 28px; height: 52px; display: flex; align-items: center; justify-content: space-between; gap: 16px; color: var(--ink); }
    main { flex: 1 1 auto; overflow-y: auto; }
    .powered { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; flex: none; text-decoration: none; }
    .powered:hover { text-decoration: none; opacity: .85; }
    .powered span { font-size: 7.5px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: #98a2b3; }
    .powered img { height: 32px; width: auto; display: block; }
    .app-foot { flex: none; display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; padding: 4px 28px; background: #fff; border-top: 1px solid var(--line); font-size: 12px; color: var(--muted); }
    .page { max-width: 1440px; margin: 0 auto; padding: 22px 28px 48px; }
    .progress { position: absolute; left: 0; right: 0; bottom: -3px; height: 3px; overflow: hidden; }
    .progress span { position: absolute; top: 0; height: 3px; width: 35%; background: linear-gradient(90deg, #2dd4bf, #38bdf8); animation: slide 1.1s ease-in-out infinite; }
    @keyframes slide { from { left: -35%; } to { left: 100%; } }
    @media (prefers-reduced-motion: reduce) { .progress span { animation: none; left: 0; width: 100%; opacity: .6; } }
    @media (max-width: 1280px) { .search { width: 200px; } .user .nm { display: none; } }
  `],
  template: `
    <div class="app">
      <div class="top">
        <div class="bar1">
          <a class="brand" routerLink="/dashboard">
            <div class="logo"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h4l3-8 4 16 3-8h4"/></svg></div>
            <div class="nm"><span class="l1">Health Care</span><span class="l2">AI Monitor</span></div>
          </a>
          <nav class="menu" aria-label="Main">
            <div class="mi" [class.active]="crumbsSvc.section() === 'Dashboard'"><a routerLink="/dashboard">Dashboard</a></div>
            @for (g of nav; track g.title) {
              <div class="mi" *appHasRole="g.roles ?? allRoles" [class.open]="open() === g.title" [class.active]="groupActive(g)">
                <button type="button" [attr.aria-expanded]="open() === g.title" (click)="toggle(g.title, $event)">
                  {{ g.title }}
                  <svg class="chev" aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="m6 9 6 6 6-6"/></svg>
                </button>
                @if (open() === g.title) {
                  <div class="drop" role="menu">
                    @for (i of g.items; track i.link) {
                      <a *appHasRole="i.roles ?? allRoles" role="menuitem" [routerLink]="i.link" routerLinkActive="active" (click)="open.set(null)">
                        <div class="ic" aria-hidden="true">{{ i.icon }}</div><div><b>{{ i.label }}</b><span>{{ i.desc }}</span></div>
                      </a>
                    }
                  </div>
                }
              </div>
            }
          </nav>
          <div class="spacer"></div>
          <form class="search" (ngSubmit)="search()">
            <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#8fa6ba" stroke-width="2.4"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
            <input name="q" [(ngModel)]="query" aria-label="Search by alert or PA request ID" placeholder="Search ALT-, PA-…" />
          </form>
          <div class="user">
            <div class="avatar">{{ initials() }}</div>
            <div class="nm"><b>{{ auth.user()?.display_name }}</b><br><span>{{ roleLabel() }}</span></div>
            <button type="button" class="signout" (click)="auth.logout()">Sign out</button>
          </div>
        </div>
        <div class="bar2">
          <app-breadcrumb />
        </div>
        @if (loading.busy()) { <div class="progress" role="progressbar" aria-label="Loading"><span></span></div> }
      </div>
      <main #main>
        <div class="page"><router-outlet (activate)="main.scrollTop = 0" /></div>
      </main>
      <footer class="app-foot">
          <span>© {{ year }} Health Care AI Monitor</span>
          <a class="powered" [href]="brand.url || null" target="_blank" rel="noopener" [attr.aria-label]="'Powered by ' + brand.name">
            <span>Powered by</span><img src="xt-global-logo.png" [alt]="brand.name" height="32" />
          </a>
      </footer>
    </div>`,
})
export class ShellComponent {
  auth = inject(AuthService);
  loading = inject(LoadingService);
  private router = inject(Router);
  constructor() {
    this.auth.refreshProfile();
  }
  query = '';
  readonly allRoles: Role[] = ['ADMIN', 'INTERFACE_SUPPORT', 'PA_COORDINATOR', 'REVIEWER', 'READ_ONLY'];

  readonly nav: NavGroup[] = [
    { title: 'Operations', items: [
      { label: 'Alerts & Incidents', link: '/alerts', icon: '⚠', desc: 'Interface and Prior Auth alerts, lifecycle and email status' },
      { label: 'Email Notifications', link: '/notifications', icon: '✉', desc: 'Every alert email and its delivery state' },
      { label: 'Audit History', link: '/audit', icon: '☰', desc: 'Who did what, when — searchable trail' },
      { label: 'Application Monitoring', link: '/app-monitoring', roles: ['ADMIN', 'INTERFACE_SUPPORT'], icon: '◉', desc: 'Requests, latency, dependencies and AI Foundry telemetry' },
    ] },
    { title: 'Interface Monitoring', roles: MODULE_ROLES.INTERFACE, items: [
      { label: 'Interface Overview', link: '/interfaces/overview', icon: '▦', desc: 'Health, volumes and top failing interfaces' },
      { label: 'Interface Registry', link: '/interfaces/registry', icon: '≡', desc: 'Configured HL7 and API interfaces' },
      { label: 'HL7 Message Monitor', link: '/interfaces/hl7', icon: '⇄', desc: 'HL7 v2 events, ACK/NACK and errors' },
      { label: 'FHIR / API Monitor', link: '/interfaces/fhir-api', icon: '{ }', desc: 'FHIR and REST calls with latency' },
    ] },
    { title: 'Prior Authorization', roles: MODULE_ROLES.PRIOR_AUTH, items: [
      { label: 'PA Overview', link: '/pa/overview', icon: '▦', desc: 'Volumes, readiness and SLA risk' },
      { label: 'PA Work Queue', link: '/pa/queue', icon: '☷', desc: 'Requests to work, filter and create' },
      { label: 'Policy Library', link: '/pa/policies', icon: '§', desc: 'Payer policies and criteria versions' },
    ] },
  ];

  /** Which dropdown is open (null = none). Closes on navigation, outside click and Escape. */
  open = signal<string | null>(null);
  crumbsSvc = inject(BreadcrumbService);
  readonly brand = environment.poweredBy;
  readonly year = new Date().getFullYear();
  private el = inject(ElementRef);
  private url = signal(this.router.url);
  private _nav = this.router.events.pipe(takeUntilDestroyed()).subscribe(e => { if (e instanceof NavigationEnd) { this.url.set(e.urlAfterRedirects); this.open.set(null); } });
  toggle(t: string, ev: Event) { ev.stopPropagation(); this.open.set(this.open() === t ? null : t); }
  onDocClick(ev: Event) { if (!this.el.nativeElement.querySelector('nav.menu')?.contains(ev.target)) this.open.set(null); }
  isActive(prefix: string) { return this.url().startsWith(prefix); }
  /** Menu highlight follows the breadcrumb section, so a PA alert opened from PA Overview highlights Prior Authorization. */
  groupActive(g: NavGroup) { return this.crumbsSvc.section() === g.title; }


  roleLabel() { const r = this.auth.role(); return r ? ROLE_LABELS[r] : ''; }
  initials() { return (this.auth.user()?.display_name ?? '').split(/\s+/).map(s => s[0]).join('').slice(0, 2).toUpperCase(); }

  private alertsApi = inject(AlertsApi);
  private paApi = inject(PaApi);
  private toast = inject(ToastService);

  /**
   * Global search: resolves a readable alert_key / request_code to the API id with the list endpoint (q=),
   * anything else shows a hint.
   */
  search() {
    const raw = this.query.trim();
    const q = raw.toUpperCase();   // ALT-/PA- codes are upper case; correlation IDs keep their case (e.g. CORR-673e58094c)
    if (!q) return;
    this.query = '';
    if (q.startsWith('ALT-')) {
      this.alertsApi.list({ q, limit: 5 }).subscribe({
        next: p => this.router.navigate(['/alerts', p.items.find(a => a.code.toUpperCase() === q)?.id ?? q]),
        error: () => this.router.navigate(['/alerts', q]),
      });
    } else if (q.startsWith('PA-')) {
      this.paApi.list({ q, limit: 5 }).subscribe({
        next: p => this.router.navigate(['/pa/requests', p.items.find(r => r.code.toUpperCase() === q)?.id ?? q]),
        error: () => this.router.navigate(['/pa/requests', q]),
      });
    } else this.toast.info('Enter an alert ID (ALT-…) or a PA request ID (PA-…).');
  }
}