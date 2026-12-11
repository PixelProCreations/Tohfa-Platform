/**
 * Staff screen header: the sliders filter icon (and the full-page filter it
 * opened) was removed. The status chips and search bar are the filters.
 * Checked by source (render tests cannot run in this Node-only vitest setup).
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

const source = fs.readFileSync(
  path.resolve(__dirname, '../screens/warehouse/staff-attendance/StaffScreen.tsx'),
  'utf8',
);

describe('StaffScreen header', () => {
  it('has no filter sliders icon or filter-screen state', () => {
    expect(source).not.toContain('FilterSlidersIcon');
    expect(source).not.toContain('setShowFilterScreen');
    // The type-only StaffStatusFilter import from that module is still legitimate.
    expect(source).not.toMatch(/<StaffFiltersScreen|import \{[^}]*\bStaffFiltersScreen\b/);
    expect(source).not.toContain('HeaderIconButton');
    expect(source).not.toContain('staff.list.filterA11y');
  });

  it('keeps the status chips and search bar', () => {
    expect(source).toContain('ChipGroup');
    expect(source).toContain('SearchBar');
  });
});
