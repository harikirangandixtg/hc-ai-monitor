import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { ToastService } from '../../shared/components/toast';
import { newCorrelationId } from '../utils/ids';
import { errorMessage } from '../api/normalizers';

/** Adds the bearer token to every API call. */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const token = inject(AuthService).token;
  return next(token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req);
};

/** Adds an X-Correlation-ID so a UI action can be traced to API, incident, AI and email telemetry (§18.8). */
export const correlationInterceptor: HttpInterceptorFn = (req, next) =>
  next(req.headers.has('X-Correlation-ID') ? req : req.clone({ setHeaders: { 'X-Correlation-ID': newCorrelationId() } }));

/** Maps the API error envelope to a toast; 401 signs the user out. Callers still receive the error. */
export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const toast = inject(ToastService);
  const auth = inject(AuthService);
  return next(req).pipe(
    catchError((err: HttpErrorResponse) => {
      if (err.status === 401 && !req.url.endsWith('/auth/login')) auth.logout();
      const msg = err.status === 0 ? 'API not reachable' : errorMessage(err.error, err.statusText || 'Request failed').message;
      if (!req.headers.has('X-Silent-Errors') && !req.url.endsWith('/health') && !(req.method === 'GET' && err.status === 404)) toast.error(`${err.status || ''} ${msg}`.trim());
      return throwError(() => err);
    }),
  );
};
