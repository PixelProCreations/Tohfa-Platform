/**
 * The farmer avatar used to be one bundled stock photo (assets/farmer-kumar.jpg)
 * shown to EVERY farmer on the Profile header, Personal Details hero and the
 * Dashboard greeting. It is replaced by an initials placeholder derived from the
 * signed-in farmer's own name until a real per-farmer photo can be stored
 * (GET/PATCH /farmers/me has no photo field yet -- see farmerAvatar.ts).
 *
 * Plain Node (no React render) because this app's vitest has no RN renderer;
 * the rendering itself is a thin wrapper over these helpers.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { farmerInitials } from '../screens/profile/profileSections/farmerAvatar';

const FARMER_ROOT = path.resolve(__dirname, '..');

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full));
    else if (/\.(ts|tsx)$/.test(entry.name) && full !== __filename) out.push(full);
  }
  return out;
}

describe('farmer profile avatar: initials placeholder', () => {
  it('uses the first letters of the first and last name', () => {
    expect(farmerInitials('Murugan Selvam')).toBe('MS');
    expect(farmerInitials('ravi kumar selvam')).toBe('RS');
  });

  it('uses a single letter for a single-word name', () => {
    expect(farmerInitials('Kumar')).toBe('K');
  });

  it('ignores surrounding and repeated whitespace', () => {
    expect(farmerInitials('   Lakshmi    Devi  ')).toBe('LD');
  });

  it('returns an empty string when there is no usable name, so the UI shows the person icon instead', () => {
    expect(farmerInitials('')).toBe('');
    expect(farmerInitials('   ')).toBe('');
    expect(farmerInitials(null)).toBe('');
    expect(farmerInitials(undefined)).toBe('');
  });

  it('treats the em-dash loading placeholder as no name', () => {
    expect(farmerInitials('—')).toBe('');
  });

  it('keeps non-Latin (Tamil) names working', () => {
    expect(farmerInitials('முருகன் செல்வம்')).toBe('மச');
  });
});

describe('farmer profile avatar: no shared static photo', () => {
  it('no farmer source file references the bundled stock avatar', () => {
    const offenders = sourceFiles(FARMER_ROOT).filter((f) =>
      fs.readFileSync(f, 'utf8').includes('farmer-kumar'),
    );
    expect(offenders.map((f) => path.relative(FARMER_ROOT, f))).toEqual([]);
  });

  it('the stock avatar asset is no longer shipped', () => {
    expect(fs.existsSync(path.join(FARMER_ROOT, 'assets', 'farmer-kumar.jpg'))).toBe(false);
  });
});
