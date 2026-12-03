/**
 * Categories & Grades, kept pure (tests/pricingRetail_logic.test.ts).
 *
 * Grades are the pricing API's fixed enum (PRICING_GRADES) with i18n labels.
 * Categories, grade descriptions / criteria, status, applicable products and
 * pricing-record counts have no backend (owner decision D6 undecided), so the
 * screen draws an empty state or the placeholder, never the design fixtures.
 *
 * Access, fail closed: rbac.json has no categories/grades view code; the
 * grades are the second key of every fair price ceiling, so the screen uses
 * pricing.fair_price.view (UNKNOWN: owner to confirm).
 */
import { PRICING_GRADES, type PricingGrade } from '../../../api/pricing';
import type { CatalogCategoryDto, CropMasterDto } from '../../../api/produce';
import type { Can } from '../../../permissions/can';
import { FAIR_VIEW, gradeLabel, noValue } from '../retail/retailPricingLogic';

export type CategoriesTab = 'categories' | 'grades';

export interface CategoriesAccess {
  canView: boolean;
}

export function categoriesAccess(can: Can | undefined): CategoriesAccess {
  return { canView: can !== undefined && can(FAIR_VIEW) };
}

export interface GradeCardView {
  grade: PricingGrade;
  /** The enum code, in place of the design's invented "GR-1" prefix. */
  code: PricingGrade;
  label: string;
}

export function gradeCards(search: string): GradeCardView[] {
  const q = search.trim().toLowerCase();
  return PRICING_GRADES.map((grade) => ({ grade, code: grade, label: gradeLabel(grade) })).filter(
    (c) => q === '' || c.label.toLowerCase().includes(q) || c.code.toLowerCase().includes(q),
  );
}

export interface CategoryCardView {
  id: string;
  name: string;
  slug: string;
  activeCropCount: number | null;
  cropPreview: string;
}

const MAX_PREVIEW_CROPS = 4;

/** Maps live GET /catalog/categories rows enriched with active crop_master crops when available. */
export function categoryCards(
  categories: readonly CatalogCategoryDto[] | undefined,
  crops: readonly CropMasterDto[] | undefined,
  search: string,
): CategoryCardView[] {
  if (!categories || categories.length === 0) return [];
  const q = search.trim().toLowerCase();
  const activeCrops = crops?.filter((c) => c.isActive);

  return categories
    .map((cat) => {
      const catCrops = activeCrops ? activeCrops.filter((c) => c.categoryId === cat.id) : undefined;
      const previewNames = catCrops ? catCrops.slice(0, MAX_PREVIEW_CROPS).map((c) => c.name) : [];
      return {
        id: cat.id,
        name: cat.name,
        slug: cat.slug,
        activeCropCount: catCrops ? catCrops.length : null,
        cropPreview: previewNames.length > 0 ? previewNames.join(', ') : noValue(),
        allCropsText: catCrops ? catCrops.map((c) => c.name.toLowerCase()).join(' ') : '',
      };
    })
    .filter(
      (item) =>
        q === '' ||
        item.name.toLowerCase().includes(q) ||
        item.slug.toLowerCase().includes(q) ||
        item.allCropsText.includes(q),
    )
    .map(({ allCropsText: _ignored, ...view }) => view);
}
