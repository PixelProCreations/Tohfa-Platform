/**
 * Source guard against React Native APIs that log a deprecation warning in the
 * dev console on RN 0.88 (New Architecture only).
 *
 * - `SafeAreaView` from 'react-native' is deprecated; screens use the
 *   `SafeAreaView` from '@tohfa/mobile-ui' (packages/mobile-ui/src/SafeAreaView.tsx),
 *   which keeps the old per-platform insets.
 * - `UIManager.setLayoutAnimationEnabledExperimental` is a no-op that warns on
 *   every call under the New Architecture; `LayoutAnimation.configureNext`
 *   works without it.
 * - `ImageBackground` from 'react-native' is deprecated; a View with an
 *   absolute-fill Image renders the same thing.
 *
 * Test files and test helpers are skipped: their react-native mocks may still
 * name these exports, and that never reaches the app.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

const SRC = path.resolve(__dirname, '..');

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'tests' || entry.name === '__tests__' || entry.name === 'node_modules') continue;
      out.push(...sourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

const FILES = sourceFiles(SRC).map((file) => ({
  name: path.relative(SRC, file),
  source: fs.readFileSync(file, 'utf8'),
}));

function importsFromReactNative(source: string, name: string): boolean {
  const pattern = /import\s*\{([^}]*)\}\s*from\s*['"]react-native['"]/g;
  for (const match of source.matchAll(pattern)) {
    if (new RegExp(`\\b${name}\\b`).test(match[1] ?? '')) return true;
  }
  return false;
}

describe('owner 2026-12-14: no deprecated React Native API in app source', () => {
  it('owner 2026-12-14: the scan covers the app source', () => {
    expect(FILES.length).toBeGreaterThan(100);
  });

  it('owner 2026-12-14: no source file imports SafeAreaView from react-native', () => {
    const offenders = FILES.filter((f) => importsFromReactNative(f.source, 'SafeAreaView')).map((f) => f.name);
    expect(offenders).toEqual([]);
  });

  it('owner 2026-12-14: no source file calls setLayoutAnimationEnabledExperimental', () => {
    const offenders = FILES.filter((f) => /setLayoutAnimationEnabledExperimental\s*\(/.test(f.source)).map(
      (f) => f.name,
    );
    expect(offenders).toEqual([]);
  });

  it('owner 2026-12-14: no source file imports ImageBackground from react-native', () => {
    const offenders = FILES.filter((f) => importsFromReactNative(f.source, 'ImageBackground')).map((f) => f.name);
    expect(offenders).toEqual([]);
  });
});
