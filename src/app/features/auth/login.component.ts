import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { environment } from '../../../environments/environment';

const REMEMBER_KEY = 'hcai.rememberedUsername';

/**
 * Sign-in screen. Left: what the console does (rules detect → AI explains → staff decide).
 * Right: POST /auth/login form; in demo mode, role tiles fill the form with a demo user.
 * "Remember me" only keeps the username in this browser — the session itself still ends when the tab closes.
 */
@Component({
  selector: 'app-login',
  standalone: true,
  imports: [FormsModule],
  styles: [`
    /* Fits the window: no page scroll. Spacing tightens on shorter screens (see max-height queries). */
    :host { display: block; height: 100vh; height: 100dvh; overflow: hidden; }
    .page { height: 100%; display: grid; grid-template-columns: 1.15fr 1fr; background: #fff; }

    /* ---------- left: brand story ---------- */
    .left { position: relative; overflow: hidden; display: flex; flex-direction: column; padding: 48px 64px; color: #c9d6e3;
      background: radial-gradient(900px 600px at 15% 10%, #134e5e 0%, transparent 60%), radial-gradient(700px 500px at 90% 95%, #0e3a52 0%, transparent 60%),
                  linear-gradient(160deg, #0a1626 0%, #0c1d31 55%, #0b2a36 100%); }
    .grid-bg { position: absolute; inset: 0; pointer-events: none;
      background-image: linear-gradient(rgba(255,255,255,.035) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.035) 1px, transparent 1px);
      background-size: 44px 44px; mask-image: linear-gradient(180deg, #000 0%, transparent 85%); -webkit-mask-image: linear-gradient(180deg, #000 0%, transparent 85%); }
    .brand { position: relative; display: flex; align-items: center; gap: 12px; }
    .mark { width: 44px; height: 44px; border-radius: 12px; background: linear-gradient(135deg, #14b8a6, #0b6e79); display: flex; align-items: center; justify-content: center;
      box-shadow: 0 8px 24px rgba(20,184,166,.35), inset 0 0 0 1px rgba(255,255,255,.18); }
    .brand .nm { display: flex; flex-direction: column; line-height: 1.15; } .brand .l1 { color: #fff; font-size: 18px; font-weight: 700; } .brand .l2 { color: #5eead4; font-size: 13px; font-weight: 600; letter-spacing: .04em; }
    .body { position: relative; margin: auto 0; padding: 40px 0; }
    h1 { color: #fff; font-size: 44px; line-height: 1.12; letter-spacing: -.025em; font-weight: 800; margin: 0 0 16px; max-width: 600px; }
    h1 em { font-style: normal; background: linear-gradient(90deg, #5eead4, #38bdf8); -webkit-background-clip: text; background-clip: text; color: transparent; }
    .lead { font-size: 16.5px; line-height: 1.6; max-width: 520px; color: #a9bccd; margin: 0; }
    .steps { display: flex; flex-direction: column; gap: 14px; margin-top: 44px; max-width: 520px; }
    .step { display: flex; gap: 16px; align-items: flex-start; padding: 16px 18px; border-radius: 14px; background: rgba(255,255,255,.045); border: 1px solid rgba(255,255,255,.08); font-size: 14px; line-height: 1.5; color: #a9bccd; }
    .step b { display: block; color: #fff; font-size: 15.5px; margin-bottom: 2px; }
    .step .n { width: 40px; height: 40px; flex: none; border-radius: 11px; display: flex; align-items: center; justify-content: center; background: rgba(45,212,191,.12); border: 1px solid rgba(45,212,191,.25); }
    .tag { position: relative; font-size: 12.5px; color: #6f8aa0; }

    /* ---------- right: sign in ---------- */
    .right { position: relative; display: flex; flex-direction: column; padding: 48px 96px 32px; background: linear-gradient(180deg, #fff 0%, #f7fafc 100%); }
    form { width: 100%; max-width: 420px; margin: auto 0; }
    .hello { font-size: 13px; font-weight: 700; color: #0b6e79; letter-spacing: .08em; text-transform: uppercase; }
    h2 { font-size: 30px; letter-spacing: -.02em; margin: 8px 0 26px; color: #0f1b2d; }
    .sub { color: #667085; font-size: 14.5px; margin: 0 0 30px; }
    label { display: block; font-size: 13px; font-weight: 600; color: #344054; margin-bottom: 7px; }
    .input { position: relative; margin-bottom: 18px; }
    .input svg.i { position: absolute; left: 14px; top: 50%; transform: translateY(-50%); pointer-events: none; stroke: #98a2b3; transition: stroke .15s; }
    .input:focus-within svg.i { stroke: #14b8a6; }
    .input input { width: 100%; height: 48px; border-radius: 11px; border: 1.5px solid #d0d5dd; padding: 0 46px; font: 500 15px Inter, sans-serif; color: #0f1b2d; background: #fff; outline: none; box-shadow: none; }
    .input input:focus { border-color: #14b8a6; box-shadow: 0 0 0 4px rgba(20,184,166,.15); outline: none; }
    .eye { position: absolute; right: 8px; top: 50%; transform: translateY(-50%); width: 34px; height: 34px; border: 0; background: none; border-radius: 8px; cursor: pointer; display: flex; align-items: center; justify-content: center; }
    .eye:hover { background: #f2f4f7; } .eye:focus-visible { outline: 2px solid #14b8a6; }
    .remember { display: flex; align-items: center; gap: 8px; font-size: 13.5px; color: #475467; margin: 2px 0 24px; cursor: pointer; width: fit-content; }
    .remember input { width: 17px; height: 17px; accent-color: #0b6e79; margin: 0; }
    .error { display: flex; gap: 8px; align-items: center; background: #fef3f2; border: 1px solid #fecdca; color: #b42318; border-radius: 10px; padding: 10px 12px; font-size: 13.5px; margin: -6px 0 18px; }
    .submit { width: 100%; height: 50px; border: 0; border-radius: 12px; font: 700 15.5px Inter, sans-serif; color: #fff; cursor: pointer;
      background: linear-gradient(90deg, #0b6e79, #14b8a6); box-shadow: 0 10px 24px rgba(11,110,121,.3); display: flex; align-items: center; justify-content: center; gap: 10px; transition: transform .1s, box-shadow .15s, opacity .15s; }
    .submit:hover:not(:disabled) { box-shadow: 0 14px 28px rgba(11,110,121,.36); }
    .submit:active:not(:disabled) { transform: translateY(1px); }
    .submit:disabled { opacity: .55; cursor: not-allowed; box-shadow: none; }
    .submit:focus-visible { outline: 3px solid rgba(20,184,166,.45); outline-offset: 2px; }
    .spin { width: 16px; height: 16px; border-radius: 50%; border: 2.5px solid rgba(255,255,255,.4); border-top-color: #fff; animation: spin .8s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }
    .or { display: flex; align-items: center; gap: 12px; color: #98a2b3; font-size: 12px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; margin: 28px 0 14px; }
    .or::before, .or::after { content: ''; flex: 1; height: 1px; background: #e4e7ec; }
    .roles { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
    .role { display: flex; align-items: center; gap: 8px; border: 1px solid #e4e7ec; background: #fff; border-radius: 10px; padding: 9px 10px; font: 600 12.5px Inter, sans-serif; color: #344054; cursor: pointer; text-align: left; transition: border-color .15s, background .15s; }
    .role:hover { border-color: #99d9d0; }
    .role.sel { border-color: #14b8a6; background: #effbf9; }
    .role:focus-visible { outline: 2px solid #14b8a6; outline-offset: 1px; }
    .role .dot { width: 24px; height: 24px; border-radius: 7px; display: flex; align-items: center; justify-content: center; font-size: 10.5px; font-weight: 800; color: #fff; flex: none; }
    .hint { font-size: 12px; color: #98a2b3; margin-top: 10px; }
    .foot { width: 100%; max-width: 420px; display: flex; justify-content: space-between; align-items: flex-end; font-size: 12px; color: #98a2b3; }
    .secure { display: flex; align-items: center; gap: 6px; }
    .pw { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; text-decoration: none; }
    .pw span { font-size: 9px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: #98a2b3; }
    .pw img { height: 30px; width: auto; display: block; }

    @media (max-width: 1180px) { .left { padding: 40px; } .right { padding: 40px 48px 28px; } h1 { font-size: 36px; } }
    @media (max-width: 900px) {
      .page { grid-template-columns: 1fr; }
      .left { padding: 28px 24px; } .body { padding: 24px 0 8px; } .steps, .tag { display: none; } h1 { font-size: 28px; }
      .right { padding: 32px 24px 24px; } form, .foot { max-width: none; } .foot { margin-top: 32px; }
    }
    @media (max-height: 820px) {
      .left { padding-top: 32px; padding-bottom: 28px; } .body { padding: 20px 0; }
      h1 { font-size: 36px; } .lead { font-size: 15px; } .steps { margin-top: 26px; gap: 10px; } .step { padding: 12px 16px; font-size: 13px; } .step .n { width: 34px; height: 34px; }
      .right { padding-top: 28px; padding-bottom: 22px; } h2 { font-size: 26px; } .sub { margin-bottom: 20px; }
      .input { margin-bottom: 14px; } .input input { height: 44px; } .remember { margin-bottom: 18px; } .submit { height: 46px; }
      .or { margin: 20px 0 10px; } .role { padding: 7px 9px; }
    }
    @media (max-height: 700px) {
      h1 { font-size: 30px; margin-bottom: 10px; } .lead { display: none; } .steps { margin-top: 18px; } .step { padding: 10px 14px; } .tag { display: none; }
      .hello, .hint { display: none; } h2 { font-size: 23px; margin-top: 0; } .sub { margin-bottom: 14px; font-size: 13.5px; }
      label { margin-bottom: 5px; } .input input { height: 42px; } .input { margin-bottom: 12px; } .remember { margin-bottom: 14px; }
      .or { margin: 14px 0 8px; } .pw img { height: 24px; }
    }
    @media (max-height: 600px) { .steps { display: none; } }
    @media (max-width: 900px) { :host { height: auto; min-height: 100vh; overflow: visible; } .page { height: auto; min-height: 100vh; } }
    @media (prefers-reduced-motion: reduce) { .spin { animation-duration: 2.4s; } }
  `],
  template: `
    <div class="page">
      <section class="left" aria-label="About Health Care AI Monitor">
        <div class="grid-bg"></div>
        <div class="brand">
          <div class="mark"><svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h4l3-8 4 16 3-8h4"/></svg></div>
          <div class="nm"><span class="l1">Health Care</span><span class="l2">AI Monitor</span></div>
        </div>

        <div class="body">
          <h1>Catch interface failures and PA risks <em>before they reach patients.</em></h1>
          <p class="lead">One console for HL7, FHIR and API interface health and AI-assisted prior authorization monitoring.</p>
          <div class="steps">
            <div class="step">
              <div class="n"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#5eead4" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h4l3-8 4 16 3-8h4"/></svg></div>
              <div><b>Rules detect</b>Deterministic rules spot HL7, FHIR and API failures and PA SLA risk as they happen.</div>
            </div>
            <div class="step">
              <div class="n"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#5eead4" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.8 4.7L18.5 9l-4.7 1.8L12 15.5l-1.8-4.7L5.5 9l4.7-1.3z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg></div>
              <div><b>AI explains</b>Observed facts, likely causes, impact and recommended next steps for every alert.</div>
            </div>
            <div class="step">
              <div class="n"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#5eead4" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/><path d="m15.5 12.5 1.5 1.5 3-3"/></svg></div>
              <div><b>Staff decide</b>People stay in control. No automatic approval, denial or submission.</div>
            </div>
          </div>
        </div>
        <div class="tag">HL7 v2 · FHIR R4 · REST · Prior Authorization</div>
      </section>

      <section class="right">
        <form (ngSubmit)="submit()" novalidate>
          <div class="hello">Welcome back</div>
          <h2>Sign in</h2>

          <label for="u">Username</label>
          <div class="input">
            <svg class="i" aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>
            <input id="u" name="u" [(ngModel)]="username" (ngModelChange)="error.set('')" autocomplete="username" required autofocus />
          </div>

          <label for="p">Password</label>
          <div class="input">
            <svg class="i" aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke-width="2"><rect x="4" y="10" width="16" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>
            <input id="p" name="p" [type]="showPassword() ? 'text' : 'password'" [(ngModel)]="password" (ngModelChange)="error.set('')" autocomplete="current-password" required />
            <button type="button" class="eye" (click)="showPassword.set(!showPassword())" [attr.aria-label]="showPassword() ? 'Hide password' : 'Show password'" [attr.aria-pressed]="showPassword()">
              @if (showPassword()) {
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#667085" stroke-width="2" stroke-linecap="round"><path d="M3 3l18 18"/><path d="M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.8 8.4 2 12 2 12s3.5 7 10 7a9.8 9.8 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>
              } @else {
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#667085" stroke-width="2"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>
              }
            </button>
          </div>

          <label class="remember"><input type="checkbox" name="remember" [(ngModel)]="remember" />Remember my username</label>

          @if (error()) {
            <div class="error" role="alert">
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#b42318" stroke-width="2.2"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/></svg>{{ error() }}
            </div>
          }

          <button class="submit" type="submit" [disabled]="busy() || !username.trim() || !password">
            @if (busy()) { <span class="spin" aria-hidden="true"></span> Signing in… }
            @else { Sign in <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg> }
          </button>

          @if (mock) {
            <div class="or">Demo access</div>
            <div class="roles" role="group" aria-label="Demo users">
              @for (u of demoUsers; track u.username) {
                <button type="button" class="role" [class.sel]="username === u.username" [attr.aria-label]="u.label" [attr.aria-pressed]="username === u.username" (click)="pick(u.username)">
                  <span class="dot" [style.background]="u.color" aria-hidden="true">{{ u.initials }}</span>{{ u.label }}
                </button>
              }
            </div>
            <div class="hint">Demo mode only. Pick a role to fill the form (password: demo).</div>
          }
        </form>

        <div class="foot">
          <span class="secure">
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#98a2b3" stroke-width="2"><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/></svg>No real patient data (PHI)
          </span>
          <a class="pw" [href]="brand.url || null" target="_blank" rel="noopener" [attr.aria-label]="'Powered by ' + brand.name">
            <span>Powered by</span><img src="xt-global-logo.png" [alt]="brand.name" height="30" />
          </a>
        </div>
      </section>
    </div>`,
})
export class LoginComponent {
  private auth = inject(AuthService);
  private router = inject(Router);
  readonly mock = environment.useMockApi;
  readonly brand = environment.poweredBy;
  readonly demoUsers = [
    { username: 'admin', label: 'Admin', initials: 'AD', color: '#0f4c81' },
    { username: 'rmenon', label: 'Interface Support', initials: 'IS', color: '#0b6e79' },
    { username: 'siyer', label: 'PA Coordinator', initials: 'PA', color: '#7c3aed' },
    { username: 'reviewer', label: 'Reviewer', initials: 'RV', color: '#b45309' },
    { username: 'viewer', label: 'Read Only', initials: 'RO', color: '#475467' },
  ];
  username = readRemembered();
  password = '';
  remember = !!this.username;
  showPassword = signal(false);
  busy = signal(false);
  error = signal('');

  constructor() { if (this.auth.isAuthenticated()) this.router.navigate(['/dashboard']); }

  pick(username: string) { this.username = username; this.password = 'demo'; this.error.set(''); }

  submit() {
    const username = this.username.trim();
    if (!username || !this.password || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.auth.login(username, this.password).subscribe({
      next: () => {
        try { if (this.remember) localStorage.setItem(REMEMBER_KEY, username); else localStorage.removeItem(REMEMBER_KEY); } catch { /* storage unavailable */ }
        this.router.navigate(['/dashboard']);
      },
      error: () => { this.error.set('Invalid username or password'); this.busy.set(false); },
    });
  }
}

function readRemembered(): string {
  try { return localStorage.getItem(REMEMBER_KEY) ?? ''; } catch { return ''; }
}
