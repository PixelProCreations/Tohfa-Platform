/**
 * Profile -> Soil Test card carries exactly one "Upload soil test" button.
 *
 * The card used to offer only a "History" link, so a farmer with no test on
 * record read "Upload your lab report to see your results here" with nothing
 * on the card to press. The button hands off to the existing
 * UploadNewSoilTest flow (POST /farms/{farmId}/plots/{plotId}/soil-tests,
 * permission farmer.soil.manage_own) -- the card itself uploads nothing.
 */
import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';
import type { SoilTestRecord } from '../api/soil';

vi.mock('react-native', () => ({
  Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
  StyleSheet: { create: (s: Record<string, unknown>) => s },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));

vi.mock('@tohfa/mobile-ui', () => ({
  Icon: 'Icon',
  Skeleton: 'Skeleton',
}));

import { SoilTestCard } from '../screens/profile/profileSections/SoilTestCard';
import { t } from '../../../i18n/farmer';
import en from '../../../i18n/farmer.en.json';
import ta from '../../../i18n/farmer.ta.json';

const UPLOAD_KEY = 'farmer.profile.soil.uploadSoilTest';

function makeTest(): SoilTestRecord {
  return {
    id: 'test-1',
    plotId: 'plot-1',
    testDate: '2026-09-01',
    nextDueDate: '2027-09-01',
    organicCarbonPct: 0.81,
    ph: 6.7,
    ecDsPerM: 0.3,
    tdsPpm: null,
    nitrogenKgPerHa: null,
    phosphorusKgPerHa: null,
    potassiumKgPerHa: null,
    limeStatus: null,
    labReportUploadId: null,
    organicCarbonLabel: 'High',
    phLabel: 'Neutral',
    ecLabel: 'Normal',
    tdsLabel: null,
    nitrogenLabel: null,
    phosphorusLabel: null,
    potassiumLabel: null,
    createdAt: '2026-09-01T00:00:00Z',
    updatedAt: null,
  };
}

function mount(element: React.ReactElement): renderer.ReactTestRenderer {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(element);
  });
  return tree;
}

/** Every pressable whose own label text is the upload-button label. */
function uploadButtons(tree: renderer.ReactTestRenderer): ReactTestInstance[] {
  const label = t(UPLOAD_KEY as Parameters<typeof t>[0]);
  return tree.root
    .findAllByType('TouchableOpacity' as unknown as React.ElementType)
    .filter((node) =>
      node
        .findAllByType('Text' as unknown as React.ElementType)
        .some((textNode) => textNode.props.children === label),
    );
}

describe('Profile Soil Test card upload button', () => {
  it('has the upload-button label in every farmer locale catalogue', () => {
    expect((en as Record<string, string>)[UPLOAD_KEY]).toBeTruthy();
    expect((ta as Record<string, string>)[UPLOAD_KEY]).toBeTruthy();
  });

  it('renders exactly one upload button when the farmer has no soil test yet', () => {
    const tree = mount(
      <SoilTestCard
        soilLoading={false}
        latestSoilTest={null}
        onHistory={() => undefined}
        onUploadSoilTest={() => undefined}
      />,
    );
    expect(uploadButtons(tree)).toHaveLength(1);
  });

  it('still renders exactly one upload button when a soil test is on record', () => {
    const tree = mount(
      <SoilTestCard
        soilLoading={false}
        latestSoilTest={makeTest()}
        onHistory={() => undefined}
        onUploadSoilTest={() => undefined}
      />,
    );
    expect(uploadButtons(tree)).toHaveLength(1);
  });

  it('pressing the button calls onUploadSoilTest once and not onHistory', () => {
    const onUpload = vi.fn();
    const onHistory = vi.fn();
    const tree = mount(
      <SoilTestCard
        soilLoading={false}
        latestSoilTest={null}
        onHistory={onHistory}
        onUploadSoilTest={onUpload}
      />,
    );
    const [button] = uploadButtons(tree);
    act(() => {
      (button!.props.onPress as () => void)();
    });
    expect(onUpload).toHaveBeenCalledTimes(1);
    expect(onHistory).not.toHaveBeenCalled();
  });

  it('disables the button while the farm is still unknown (no farm to upload against)', () => {
    const onUpload = vi.fn();
    const tree = mount(
      <SoilTestCard
        soilLoading={false}
        latestSoilTest={null}
        onHistory={() => undefined}
        onUploadSoilTest={onUpload}
        uploadDisabled
      />,
    );
    const [button] = uploadButtons(tree);
    expect(button!.props.disabled).toBe(true);
  });

  it('hides the button when no upload handler is wired', () => {
    const tree = mount(
      <SoilTestCard soilLoading={false} latestSoilTest={null} onHistory={() => undefined} />,
    );
    expect(uploadButtons(tree)).toHaveLength(0);
  });
});
