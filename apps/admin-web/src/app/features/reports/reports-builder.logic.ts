/** The report builder's field list (mobile ReportBuilderScreen and ReportAddFieldScreen). Nothing here is stored or generated. */
import { rt, type ReportsStringKey } from './reports.strings';

export const FIELD_CATEGORIES = ['All', 'Financial', 'Sales', 'Farmer', 'Warehouse'] as const;
export type FieldFilter = (typeof FIELD_CATEGORIES)[number];
type FieldCategory = Exclude<FieldFilter, 'All'>;

export interface ReportField {
  id: string;
  name: string;
  category: string;
  kind: FieldCategory;
  description: string;
}

export const fieldCategoryLabel = (category: FieldFilter): string => rt(`reports.web.field.category.${category}`);

type FieldId = ReportsStringKey extends infer K ? (K extends `reports.web.field.${infer Id}.name` ? Id : never) : never;

function field(id: FieldId, kind: FieldCategory): ReportField {
  return { id, name: rt(`reports.web.field.${id}.name`), category: fieldCategoryLabel(kind), kind, description: rt(`reports.web.field.${id}.description`) };
}

export const REPORT_FIELDS: readonly ReportField[] = [
  field('f1', 'Financial'),
  field('f2', 'Financial'),
  field('f3', 'Financial'),
  field('f4', 'Financial'),
  field('f5', 'Financial'),
  field('s1', 'Sales'),
  field('s2', 'Sales'),
  field('s3', 'Sales'),
  field('s4', 'Sales'),
  field('fm1', 'Farmer'),
  field('fm2', 'Farmer'),
  field('fm3', 'Farmer'),
  field('fm4', 'Farmer'),
  field('wh1', 'Warehouse'),
  field('wh2', 'Warehouse'),
  field('wh3', 'Warehouse'),
  field('wh4', 'Warehouse'),
];

/** What a new report starts with, by name. */
export const DEFAULT_FIELDS: readonly string[] = [rt('reports.web.field.s1.name'), rt('reports.web.field.f2.name')];

export function filterFields(category: FieldFilter, search: string): ReportField[] {
  const needle = search.trim().toLowerCase();
  return REPORT_FIELDS.filter(
    (f) => (category === 'All' || f.kind === category) && [f.name, f.description, f.category].some((text) => text.toLowerCase().includes(needle)),
  );
}
