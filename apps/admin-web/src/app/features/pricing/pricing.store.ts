/**
 * What the Market & Pricing views share while the module is open: the picker lists and the retail row handed to the
 * breakdown. Provided by PricingComponent, so everything is dropped on leaving the module.
 */
import { Injectable, computed, inject, signal } from '@angular/core';
import { RbacService } from '../../core/rbac.service';
import { offeredCategories } from '../produce/produce-crop-form.logic';
import { Resource } from '../produce/produce.resource';
import type { CatalogCategoryDto, CropMasterListDto } from '../produce/produce.types';
import { cropOptions } from './pricing-forms.logic';
import { PERM } from './pricing-views.logic';
import { PricingService } from './pricing.service';
import type { RetailPriceRowView } from './pricing.types';

@Injectable()
export class PricingStore {
  private readonly api = inject(PricingService);
  private readonly rbac = inject(RbacService);

  readonly can = (code: string): boolean => this.rbac.can(code);

  private readonly catalog = new Resource<{ items: CatalogCategoryDto[] }>();
  private readonly cropMaster = new Resource<CropMasterListDto>();

  readonly categories = computed(() => offeredCategories(this.catalog.data()?.items));
  readonly categoryNames = computed(() => new Map(this.categories().map((c) => [c.id, c.name])));
  readonly crops = computed(() => this.cropMaster.data()?.items ?? []);
  readonly cropsError = this.cropMaster.error;
  readonly cropsLoading = this.cropMaster.loading;
  readonly cropOptions = computed(() => cropOptions(this.crops(), this.categoryNames()));

  /** The retail row the breakdown shows. In memory only, as on mobile: a reload shows "No retail price selected". */
  readonly breakdownRow = signal<RetailPriceRowView | null>(null);

  loadCategories(): void {
    this.catalog.ensure('categories', () => this.api.categories());
  }

  /** The crop master has its own permission; without it the pickers offer the priced crops only. */
  loadCrops(): void {
    if (this.can(PERM.crops)) this.cropMaster.ensure('crops', () => this.api.crops());
  }

  reloadCrops(): void {
    this.cropMaster.reload();
  }
}
