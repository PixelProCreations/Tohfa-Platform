/**
 * Profile's Farm & FMB preview card shows a full-screen icon button in the corner
 * of the map preview that opens a full-screen interactive (pan/zoom) FarmBoundaryMap
 * modal without navigating away or triggering edit mode.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
  Modal: 'Modal',
  Platform: { OS: 'android', select: (obj: Record<string, unknown>) => obj['android'] ?? obj['default'] },
  SafeAreaView: 'SafeAreaView',
  StyleSheet: {
    create: (s: Record<string, unknown>) => s,
    absoluteFill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
    hairlineWidth: 1,
  },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));

vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Path: 'Path',
}));

vi.mock('@tohfa/mobile-ui', () => ({
  FarmBoundaryMap: 'FarmBoundaryMap',
  Icon: 'Icon',
  ModalSafeArea: 'ModalSafeArea',
  ScreenStatusBar: 'ScreenStatusBar',
  Skeleton: 'Skeleton',
}));

import { FarmFmbCard } from '../screens/profile/profileSections/FarmFmbCard';
import { t } from '../../../i18n/farmer';

const mapHandleMock = {
  zoomIn: vi.fn(),
  zoomOut: vi.fn(),
  locateMe: vi.fn(),
  flyTo: vi.fn(),
  startDrawing: vi.fn(),
  startEditing: vi.fn(),
  finish: vi.fn(),
};

function byTestId(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance[] {
  return tree.root.findAll((n) => n.props?.testID === id);
}

async function mountCard(onEdit = vi.fn()): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <FarmFmbCard
        farmsLoading={false}
        farmDetails={{
          acres: '2.5',
          zones: '2',
          farms: '1',
          fmbPts: '3',
          waterSource: 'Well',
          tags: [],
        }}
        mapPreview={{
          farm: {
            id: 'farm-1',
            name: 'Home plot',
            boundaryVersion: 1,
            updatedAt: null,
          } as never,
          polygon: [
            [76.7, 11.4],
            [76.701, 11.4],
            [76.7005, 11.401],
            [76.7, 11.4],
          ],
          center: [76.7005, 11.4003],
          hasLocation: true,
          fmbPointCount: 3,
        }}
        previewFarm={{ id: 'farm-1', name: 'Home plot', boundaryVersion: 1, updatedAt: null } as never}
        hasBoundary={true}
        showPreviewMap={true}
        gpsStatusLabel="11.4003° N, 76.7005° E"
        onMapLoadError={vi.fn()}
        onEdit={onEdit}
        expanded={true}
        onToggleExpand={vi.fn()}
      />,
      {
        createNodeMock: (el) => {
          if (el.type === 'FarmBoundaryMap') return mapHandleMock;
          return null;
        },
      },
    );
  });
  return tree;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('FarmFmbCard full-screen icon & modal viewer', () => {
  it('opens a full-screen interactive map viewer modal when pressing the full-screen icon and closes cleanly', async () => {
    const onEdit = vi.fn();
    const tree = await mountCard(onEdit);

    const openBtn = byTestId(tree, 'profile-fmb-fullscreen-btn');
    expect(openBtn).toHaveLength(1);
    expect(openBtn[0]!.props.accessibilityLabel).toBe(t('farmer.map.fullscreenEnterA11y'));
    expect(byTestId(tree, 'profile-fmb-fullscreen-modal')).toHaveLength(0);

    act(() => {
      openBtn[0]!.props.onPress();
    });

    expect(onEdit).not.toHaveBeenCalled();
    expect(byTestId(tree, 'profile-fmb-fullscreen-modal')).toHaveLength(1);
    const fullMaps = byTestId(tree, 'profile-fmb-fullscreen-map');
    expect(fullMaps).toHaveLength(1);
    expect(fullMaps[0]!.props.readOnly).toBe(true);
    expect(fullMaps[0]!.props.gesturesEnabled).toBe(true);

    // Zoom & Locate controls operate on the fullscreen map instance
    act(() => {
      byTestId(tree, 'profile-fmb-fullscreen-zoom-in')[0]!.props.onPress();
      byTestId(tree, 'profile-fmb-fullscreen-zoom-out')[0]!.props.onPress();
      byTestId(tree, 'profile-fmb-fullscreen-locate')[0]!.props.onPress();
    });
    expect(mapHandleMock.zoomIn).toHaveBeenCalledTimes(1);
    expect(mapHandleMock.zoomOut).toHaveBeenCalledTimes(1);
    expect(mapHandleMock.locateMe).toHaveBeenCalledTimes(1);

    const closeBtn = byTestId(tree, 'profile-fmb-fullscreen-close');
    expect(closeBtn).toHaveLength(1);
    expect(closeBtn[0]!.props.accessibilityLabel).toBe(t('farmer.map.fullscreenExitA11y'));

    act(() => {
      closeBtn[0]!.props.onPress();
    });
    expect(byTestId(tree, 'profile-fmb-fullscreen-modal')).toHaveLength(0);
  });
});
