/**
 * BUG-06: the application status screen showed fixed sub-labels ("Submitted — Just now" for an
 * application submitted five days earlier, "In progress · 1-2 days" for a step that had not
 * started) and rendered its title, ID label, review estimate, "What's next?" note and footer
 * button as hard-coded English (root CLAUDE.md §2.7).
 *
 * Now every timeline date comes from the server's `submittedAt` / `steps[].reachedAt`, the review
 * estimate comes from `expectedDecisionBy`, and every string comes from the i18n catalogue.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestRendererJSON } from 'react-test-renderer';
import type * as AuthApi from '../api/auth';
import { createAsyncStorageMock } from '../../../tests/mocks/asyncStorageMock';

vi.mock('@react-native-async-storage/async-storage', () => createAsyncStorageMock());
vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  ScrollView: 'ScrollView',
  StyleSheet: { create: <T,>(s: T): T => s },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('@tohfa/mobile-ui', () => ({
  ErrorState: 'ErrorState',
  Icon: 'Icon',
  SafeAreaView: 'SafeAreaView',
  Skeleton: 'Skeleton',
}));

const apiMocks = vi.hoisted(() => ({ fetchApplicationStatus: vi.fn() }));
vi.mock('../api/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof AuthApi>()),
  fetchApplicationStatus: apiMocks.fetchApplicationStatus,
}));

import { setLocale, t } from '../../../i18n/farmer';
import { formatSafeDate } from '../polyfills';
import { ApplicationStatusScreen } from '../screens/auth/ApplicationStatusScreen';

const APP_ID = '9a4d5f80-1111-4444-8888-444444444444';
const SUBMITTED_AT = '2026-12-16T05:00:00Z';
const DOCS_AT = '2026-12-17T09:00:00Z';
const DECISION_BY = '2026-12-21T05:00:00Z';

function texts(node: ReactTestRendererJSON | ReactTestRendererJSON[] | string | null): string[] {
  if (node === null) return [];
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(texts);
  return (node.children ?? []).flatMap(texts);
}

async function render(): Promise<string> {
  apiMocks.fetchApplicationStatus.mockResolvedValueOnce({
    applicationId: APP_ID,
    status: 'DOCS_REVIEW',
    submittedAt: SUBMITTED_AT,
    expectedDecisionBy: DECISION_BY,
    infoRequest: null,
    steps: [{ status: 'DOCS_REVIEW', reachedAt: DOCS_AT, note: null }],
  });
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<ApplicationStatusScreen applicationId={APP_ID} onNavigate={vi.fn()} />);
  });
  return texts(tree.toJSON()).join('\n');
}

beforeEach(() => {
  vi.clearAllMocks();
  setLocale('en');
});
afterEach(() => setLocale('en'));

describe('BUG-06: application status labels come from real data and the i18n catalogue', () => {
  it('timeline dates come from submittedAt / reachedAt, never "Just now" or a fixed duration', async () => {
    const text = await render();
    expect(text).not.toContain('Just now');
    expect(text).not.toContain('1-2 days');
    expect(text).not.toContain('2-3 days');
    expect(text).toContain(t('farmer.applicationStatus.step.done', { date: formatSafeDate(SUBMITTED_AT, 'en-IN') }));
    expect(text).toContain(t('farmer.applicationStatus.step.inProgressSince', { date: formatSafeDate(DOCS_AT, 'en-IN') }));
    expect(text).toContain(t('farmer.applicationStatus.step.pending'));
    expect(text).toContain(t('farmer.applicationStatus.expectedDecision', { date: formatSafeDate(DECISION_BY, 'en-IN') }));
    expect(text).not.toContain('3 to 5 working days');
  });

  it('every fixed label is a catalogue string (Tamil renders no English copy)', async () => {
    setLocale('ta');
    const text = await render();
    for (const english of ['APPLICATION ID', "What's next?", 'Back to Home', 'Expected review', 'Submitted', 'Documents Under Review', 'Farm Verification Visit', 'Approved', 'Pending']) {
      expect(text).not.toContain(english);
    }
    expect(text).toContain(t('farmer.applicationStatus.idLabel'));
    expect(text).toContain(t('farmer.applicationStatus.backToHome'));
    expect(text).toContain(t('farmer.applicationStatus.submitted.title'));
  });
});
