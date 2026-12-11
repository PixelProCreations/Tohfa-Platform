/**
 * The Staff dashboard's "Absent" tile treats ABSENT and LEAVE as one bucket
 * (display only; the statuses themselves stay separate in data and history).
 * Pure: plain Node, no React.
 */
import { describe, expect, it } from 'vitest';

import { absentTotal } from '../screens/warehouse/staff-attendance/staffAbsentTotal';

describe('absentTotal', () => {
  it('adds absent and leave (2 + 3 => 5)', () => {
    expect(absentTotal({ absent: 2, leave: 3 })).toBe(5);
  });

  it('is 0 when both are 0', () => {
    expect(absentTotal({ absent: 0, leave: 0 })).toBe(0);
  });

  it('is undefined when either input is unknown, so the tile shows its dash', () => {
    expect(absentTotal({ absent: undefined, leave: 3 })).toBeUndefined();
    expect(absentTotal({ absent: 2, leave: undefined })).toBeUndefined();
    expect(absentTotal(undefined)).toBeUndefined();
  });
});
