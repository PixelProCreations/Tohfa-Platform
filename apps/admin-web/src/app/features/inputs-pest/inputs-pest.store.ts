/**
 * What the Inputs & Pest forms share: the lists behind their pickers. Each is asked for only with its own code, so a
 * picker the caller may not fill is never requested. Provided by InputsPestComponent, so all of it is dropped on
 * leaving the module; opening a form fetches again, because a list screen may have changed what a picker offers.
 */
import { Injectable, inject } from '@angular/core';
import { RbacService } from '../../core/rbac.service';
import { Resource } from '../produce/produce.resource';
import { PEST_LIST_LIMIT, guideListQuery, pestListQuery } from './inputs-pest-library.logic';
import { PERM } from './inputs-pest-views.logic';
import { InputsPestService } from './inputs-pest.service';
import type { ApprovedInputDto, CropOption, CursorPage, PestLibraryItem, TreatmentGuideView } from './inputs-pest.types';

@Injectable()
export class InputsPestStore {
  private readonly api = inject(InputsPestService);
  private readonly rbac = inject(RbacService);

  readonly can = (code: string): boolean => this.rbac.can(code);

  readonly approvedInputs = new Resource<CursorPage<ApprovedInputDto>>();
  readonly activePests = new Resource<CursorPage<PestLibraryItem>>();
  readonly activeGuides = new Resource<CursorPage<TreatmentGuideView>>();
  readonly crops = new Resource<{ items: CropOption[] }>();

  loadApprovedInputs(): void {
    if (this.can(PERM.inputsView)) this.approvedInputs.load('approved', () => this.api.inputs({ status: 'APPROVED', limit: PEST_LIST_LIMIT }));
  }

  loadActivePests(): void {
    if (this.can(PERM.pestView)) this.activePests.load('active', () => this.api.pests(pestListQuery(false)));
  }

  loadActiveGuides(): void {
    if (this.can(PERM.pestView)) this.activeGuides.load('active', () => this.api.guides(guideListQuery(false)));
  }

  loadCrops(): void {
    if (this.can(PERM.crops)) this.crops.load('crops', () => this.api.crops());
  }
}
