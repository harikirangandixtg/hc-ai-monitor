import { EMPTY, Observable, expand, map, reduce } from 'rxjs';
import { Page } from '../models';

/** PA statuses counted as "Open" on PA Overview and in the Work Queue's "Open" filter. */
export const OPEN_PA_STATUSES = ['RECEIVED', 'IN_REVIEW', 'PENDING_DOCUMENTATION', 'PENDING_PAYER'];

/** The API's maximum page size. */
export const PAGE = 200;

/**
 * Reads every page of a list (200 records per call) so counts cover ALL records, not just the first 200.
 * Stops on a short page, when the API repeats a page (offset ignored), or after 25 pages (5,000 records).
 */
export const allPages = <T>(fetch: (offset: number) => Observable<Page<T>>, key: (x: T) => string = x => (x as { id: string }).id): Observable<Page<T>> =>
  fetch(0).pipe(
    expand((p, i) => p.items.length >= PAGE && i < 24 ? fetch((i + 1) * PAGE) : EMPTY),
    reduce((acc, p) => {
      const seen = new Set(acc.items.map(key));
      return { ...acc, items: [...acc.items, ...p.items.filter(x => !seen.has(key(x)))] };
    }, { items: [], total: 0, limit: 0, offset: 0 } as Page<T>),
    map(p => ({ ...p, total: p.items.length, limit: p.items.length })),
  );
