/**
 * The GET /roles list Roles and Assign & Access share (mobile useRoleDefinitions /
 * useRoleGrantMutations). Opening Assign Access from Roles reuses the loaded list; a grant write's
 * answer replaces its role at once (withRole) and the list is then refetched, so the screen shows
 * what the server stored, never an optimistic copy of the draft, even when the refetch fails. A
 * failed write refetches too: a 409 ROLE_LOCKED or a 404 means the cached list is out of date.
 */
import { Injectable, inject, signal } from '@angular/core';
import type { Subscription } from 'rxjs';
import type { RoleDefinitionDto, RoleListDto } from './workforce-roles.api';
import { withRole } from './workforce-roles.logic';
import { WorkforceRolesService } from './workforce-roles.service';

@Injectable({ providedIn: 'root' })
export class WorkforceRolesStore {
  private readonly api = inject(WorkforceRolesService);
  private inFlight: Subscription | null = null;

  readonly list = signal<RoleListDto | undefined>(undefined);
  readonly loading = signal(false);
  readonly error = signal<unknown>(null);

  /** Loads once; `force` refetches (retry, after a write). Call only when role.definition.view is held. */
  load(force = false): void {
    if (!force && (this.list() !== undefined || this.inFlight !== null)) return;
    this.inFlight?.unsubscribe();
    this.loading.set(true);
    this.error.set(null);
    this.inFlight = this.api.listRoles().subscribe({
      next: (list) => {
        this.list.set(list);
        this.loading.set(false);
        this.inFlight = null;
      },
      error: (err: unknown) => {
        this.error.set(err);
        this.loading.set(false);
        this.inFlight = null;
      },
    });
  }

  /** A PUT / DELETE answer: swap the role in, then refetch. */
  applySaved(role: RoleDefinitionDto): void {
    this.list.set(withRole(this.list(), role));
    this.load(true);
  }
}
