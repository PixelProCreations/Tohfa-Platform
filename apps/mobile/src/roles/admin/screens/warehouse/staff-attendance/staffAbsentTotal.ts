/**
 * Staff dashboard "Absent" tile: ABSENT and LEAVE are shown as one bucket.
 * Display only — the attendance statuses stay separate in data, the roll-call
 * sheet and history. Undefined when either count is unknown so the screen
 * shows its dash instead of a misleadingly small number. Pure: no React.
 */
export function absentTotal(
  summary: { absent?: number | undefined; leave?: number | undefined } | undefined,
): number | undefined {
  if (summary?.absent === undefined || summary.leave === undefined) return undefined;
  return summary.absent + summary.leave;
}
