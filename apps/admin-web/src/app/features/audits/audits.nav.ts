/** Navigation inside `/audits`: the mobile AuditManagementFlow, whose state is in the query params (audits-views.logic.ts). */
import { Injectable, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, type Params } from '@angular/router';
import { filter, map } from 'rxjs';
import { auditQueryParams, parentTarget, parseAuditOrigin, parseAuditView, type AuditTarget, type AuditView } from './audits-views.logic';

function text(params: Params, key: string): string | undefined {
  const value: unknown = params[key];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

@Injectable({ providedIn: 'root' })
export class AuditsNav {
  private readonly router = inject(Router);

  private readonly params = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map(() => this.currentParams()),
    ),
    { initialValue: this.currentParams() },
  );

  readonly target = computed<AuditTarget>(() => {
    const p = this.params();
    return { view: parseAuditView(text(p, 'tab')), id: text(p, 'id'), from: parseAuditOrigin(text(p, 'from')) };
  });

  go(target: AuditTarget): void {
    void this.router.navigate(['/audits'], { queryParams: auditQueryParams(target) });
  }

  /** Another view of the same audit; where the audit was opened from is kept. */
  sibling(view: AuditView, id: string | undefined = this.target().id): void {
    this.go({ view, id, from: this.target().from });
  }

  back(): void {
    const parent = parentTarget(this.target());
    if (parent === null) void this.router.navigate(['/dashboard']);
    else this.go(parent);
  }

  private currentParams(): Params {
    return this.router.parseUrl(this.router.url).queryParams;
  }
}
