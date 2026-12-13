/**
 * Super Admin "Listings Queue" entry point, pinned at the source.
 *
 * Owner report 2026-12-11: on the Super Admin Market & Pricing home, the
 * "Listings Queue" quick action opened the Work Queue (task list) instead of
 * the Listing Approval Queue. SuperAdminDashboardScreen passed
 * `onNavigateToListingApproval={() => setActiveSubScreen('work_queue')}` to
 * PricingFlow (carried over from origin/Superadmin-main; the older design
 * origin/mod1213farmadmin opens ListingApprovalQueueScreen, and the label
 * says the same).
 *
 * Pins: the PricingFlow mount's onNavigateToListingApproval sets a
 * sub-screen whose branch renders the live ListingsFlow (screens/listings),
 * and the Work Queue entries still open the Work Queue. Who may see the queue
 * is decided inside ListingsFlow by `listing.queue.view_pending`
 * (docs/rbac.json), covered by ./listings_admin.test.tsx.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

const FILE = path.join(__dirname, '..', 'screens', 'dashboard', 'SuperAdminDashboardScreen.tsx');
const code = fs
  .readFileSync(FILE, 'utf8')
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '')
  .replace(/\s\/\/.*$/gm, '');

/** The JSX returned by `if (activeSubScreen === '<key>') { return ( ... ); }`. */
function branchFor(key: string): string {
  const start = code.indexOf(`if (activeSubScreen === '${key}')`);
  expect(start, `no branch for sub-screen '${key}'`).toBeGreaterThan(-1);
  const next = code.indexOf('if (activeSubScreen ===', start + 1);
  return code.slice(start, next === -1 ? undefined : next);
}

describe('Super Admin Market & Pricing: Listings Queue opens the listing approval queue', () => {
  const pricingMount = (code.match(/<PricingFlow\b[\s\S]*?\/>/) ?? [''])[0];
  const target = (pricingMount.match(/onNavigateToListingApproval=\{\(\) => setActiveSubScreen\('([a-z_]+)'\)\}/) ?? [])[1];

  it('the PricingFlow mount wires onNavigateToListingApproval to a sub-screen', () => {
    expect(pricingMount).not.toBe('');
    expect(target).toBeDefined();
  });

  it('that sub-screen is not the Work Queue', () => {
    expect(target).not.toBe('work_queue');
  });

  it('that sub-screen renders the live ListingsFlow, never the Work Queue', () => {
    const branch = branchFor(String(target));
    expect(branch).toMatch(/<ListingsFlow\b/);
    expect(branch).not.toMatch(/<WorkQueueScreen\b/);
    expect(code).toMatch(/import \{ ListingsFlow \} from '\.\.\/listings\/ListingsFlow';/);
  });

  it('back from the queue returns to Market & Pricing, where it was opened', () => {
    expect(branchFor(String(target))).toMatch(/onBack=\{\(\) => setActiveSubScreen\('pricing_flow'\)\}/);
  });
});

describe('Super Admin Work Queue entries still open the Work Queue', () => {
  it("the 'work_queue' sub-screen renders WorkQueueScreen", () => {
    expect(branchFor('work_queue')).toMatch(/<WorkQueueScreen\b/);
  });

  it('the home Work Queue card opens the work_queue sub-screen', () => {
    const card = code.match(/<TouchableOpacity\b[^>]*?onPress=\{\(\) => setActiveSubScreen\('([a-z_]+)'\)\}[^>]*?testID="superAdminDashboard\.workQueueCard"/);
    expect(card?.[1]).toBe('work_queue');
  });
});
