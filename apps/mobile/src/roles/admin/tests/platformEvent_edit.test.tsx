/**
 * BR-58: Create Event screen in EDIT mode (reached from the Platform events
 * card's Edit): prefill, PATCH of only the changed fields, publish state kept.
 * react-test-renderer against mocked produce hooks, in plain Node.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

const alertMock = vi.hoisted(() => vi.fn());
vi.mock('react-native', async () => {
  const R = await import('react');
  return {
    Alert: { alert: alertMock },
    Modal: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) =>
      visible ? R.createElement('Modal', { visible }, children) : null,
    Pressable: 'Pressable',
    SafeAreaView: 'SafeAreaView',
    ScrollView: 'ScrollView',
    StatusBar: 'StatusBar',
    StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s },
    Platform: { OS: 'android', select: (obj: Record<string, unknown>) => obj['android'] ?? obj['default'] },
    Dimensions: { get: () => ({ width: 360, height: 800 }) },
    Text: 'Text',
    TextInput: 'TextInput',
    TouchableOpacity: 'TouchableOpacity',
    View: 'View',
  };
});
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Ellipse: 'Ellipse', Line: 'Line', Path: 'Path', Rect: 'Rect' }));
vi.mock('@tohfa/mobile-ui', () => ({ ScreenStatusBar: 'ScreenStatusBar', SafeAreaView: 'SafeAreaView' }));

const hooks = vi.hoisted(() => ({ useCreatePlatformEvent: vi.fn(), useUpdatePlatformEvent: vi.fn() }));
vi.mock('../api/produceHooks', () => hooks);

import { CreateEventScreen } from '../screens/produce/CreateEventScreen';
import { isoToDdMmYyyy } from '../screens/produce/produceLogic';
import { makeCan } from '../permissions/can';
import { en, setLocale } from '../i18n';
import type { PlatformEventDto } from '../api/produce';

const EVENT: PlatformEventDto = {
  id: 'ev-1',
  title: 'Organic workshop',
  description: 'Bring a notebook',
  eventType: 'WORKSHOP',
  eventDate: '2026-12-20',
  startTime: '10:00',
  endTime: '12:00',
  locationName: 'Ooty',
  targetAudience: 'ALL',
  isPublished: false,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: null,
};

const updateMutate = vi.fn();
const createMutate = vi.fn();
const onBack = vi.fn();
const onSuccess = vi.fn();

function textOf(node: ReactTestInstance): string[] {
  return node
    .findAll((n) => (n.type as unknown) === 'Text')
    .flatMap((n) => n.children.filter((c): c is string => typeof c === 'string'));
}
const allText = (tree: renderer.ReactTestRenderer) => textOf(tree.root).join('\n');
const inputs = (tree: renderer.ReactTestRenderer) => tree.root.findAll((n) => (n.type as unknown) === 'TextInput');
function button(tree: renderer.ReactTestRenderer, label: string): ReactTestInstance {
  const found = tree.root.findAll((n) => (n.type as unknown) === 'TouchableOpacity' && textOf(n).includes(label))[0];
  expect(found, `button "${label}"`).toBeDefined();
  return found!;
}
async function press(node: ReactTestInstance): Promise<void> {
  await act(async () => {
    (node.props.onPress as () => void)();
  });
}
async function type(node: ReactTestInstance, value: string): Promise<void> {
  await act(async () => {
    (node.props.onChangeText as (v: string) => void)(value);
  });
}
async function mount(event: PlatformEventDto | undefined, permissions = ['platform.event.manage']) {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<CreateEventScreen can={makeCan(permissions)} event={event} onBack={onBack} onSuccess={onSuccess} />);
  });
  return tree;
}
/** Tick "I confirm the audience" (the third TouchableOpacity-with-checkbox row). */
async function confirmAudience(tree: renderer.ReactTestRenderer): Promise<void> {
  await press(button(tree, en['produce.createEvent.confirmAudience']));
}

beforeEach(() => {
  vi.clearAllMocks();
  setLocale('en');
  hooks.useUpdatePlatformEvent.mockReturnValue({ mutate: updateMutate, isPending: false });
  hooks.useCreatePlatformEvent.mockReturnValue({ mutate: createMutate, isPending: false });
});

describe('BR-58: edit mode layout and prefill', () => {
  it('shows the edit title and CTA and prefills every field the event has', async () => {
    const tree = await mount(EVENT);
    const text = allText(tree);
    expect(text).toContain(en['produce.createEvent.titleEdit']);
    expect(text).toContain(en['produce.createEvent.saveEdit']);
    expect(text).not.toContain(en['produce.createEvent.publish']);
    const values = inputs(tree).map((i) => i.props.value);
    expect(values).toContain('Organic workshop');
    expect(values).toContain('Bring a notebook');
    expect(values).toContain('Ooty');
    expect(values).toContain('20-12-2026');
    expect(values).toContain('10:00');
    expect(values).toContain('12:00');
  });

  it('without an event it is the unchanged Create screen', async () => {
    const tree = await mount(undefined);
    expect(allText(tree)).toContain(en['produce.createEvent.title']);
    expect(allText(tree)).toContain(en['produce.createEvent.publish']);
    expect(inputs(tree)[0]!.props.value).toBe('');
  });
});

describe('BR-58: edit mode save sends only what changed', () => {
  it('a changed title sends { title } alone: no isPublished, no create call', async () => {
    const tree = await mount(EVENT);
    await type(inputs(tree)[0]!, 'Organic workshop 2');
    await confirmAudience(tree);
    await press(button(tree, en['produce.createEvent.saveEdit']));
    expect(createMutate).not.toHaveBeenCalled();
    expect(updateMutate).toHaveBeenCalledTimes(1);
    expect(updateMutate.mock.calls[0]![0]).toEqual({ id: 'ev-1', body: { title: 'Organic workshop 2' } });
  });

  it('a cleared time or location is sent as null; a changed date as ISO', async () => {
    const tree = await mount(EVENT);
    const byValue = (v: string) => inputs(tree).find((i) => i.props.value === v)!;
    await type(byValue('12:00'), '');
    await type(byValue('Ooty'), '');
    await type(byValue('20-12-2026'), '21-12-2026');
    await confirmAudience(tree);
    await press(button(tree, en['produce.createEvent.saveEdit']));
    expect(updateMutate.mock.calls[0]![0]).toEqual({ id: 'ev-1', body: { endTime: null, locationName: null, eventDate: '2026-12-21' } });
  });

  it('nothing changed: no request, just goes back', async () => {
    const tree = await mount(EVENT);
    await confirmAudience(tree);
    await press(button(tree, en['produce.createEvent.saveEdit']));
    expect(updateMutate).not.toHaveBeenCalled();
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('keeps the existing audience confirmation step, same as create', async () => {
    const tree = await mount(EVENT);
    await type(inputs(tree)[0]!, 'Changed');
    await press(button(tree, en['produce.createEvent.saveEdit']));
    expect(updateMutate).not.toHaveBeenCalled();
    expect(alertMock).toHaveBeenCalledWith(en['produce.event.confirmTitle'], en['produce.event.confirmBody']);
  });

  it('refuses an unparseable time with the existing alert and sends nothing', async () => {
    const tree = await mount(EVENT);
    await type(inputs(tree).find((i) => i.props.value === '10:00')!, '99:99');
    await confirmAudience(tree);
    await press(button(tree, en['produce.createEvent.saveEdit']));
    expect(updateMutate).not.toHaveBeenCalled();
    expect(alertMock).toHaveBeenCalledWith(en['produce.required.title'], en['produce.required.eventTime']);
  });

  it('on success confirms with an alert whose OK returns to the list; on failure shows the error', async () => {
    const tree = await mount(EVENT);
    await type(inputs(tree)[0]!, 'Changed');
    await confirmAudience(tree);
    await press(button(tree, en['produce.createEvent.saveEdit']));
    const opts = updateMutate.mock.calls[0]![1] as { onSuccess: () => void; onError: (e: unknown) => void };
    act(() => opts.onError(new Error('x')));
    expect(alertMock.mock.calls.some((c) => c[0] === en['produce.error.title'])).toBe(true);
    act(() => opts.onSuccess());
    const call = alertMock.mock.calls.find((c) => c[0] === en['produce.event.updatedTitle']);
    expect(call).toBeDefined();
    (call![2] as { onPress: () => void }[])[0]!.onPress();
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('without platform.event.manage Save is refused with the permission alert', async () => {
    const tree = await mount(EVENT, []);
    await press(button(tree, en['produce.createEvent.saveEdit']));
    expect(updateMutate).not.toHaveBeenCalled();
    expect(alertMock).toHaveBeenCalledWith(en['produce.permissionDenied.title'], en['produce.permissionDenied.platformEvents']);
  });
});

describe('BR-58: create mode is unchanged', () => {
  it('Save & Publish still POSTs a published event', async () => {
    const tree = await mount(undefined);
    await type(inputs(tree)[0]!, 'New event');
    await type(inputs(tree).find((i) => i.props.placeholder === en['produce.createEvent.datePlaceholder'])!, '20-12-2026');
    await confirmAudience(tree);
    await press(button(tree, en['produce.createEvent.publish']));
    expect(updateMutate).not.toHaveBeenCalled();
    expect(createMutate.mock.calls[0]![0]).toMatchObject({ title: 'New event', eventDate: '2026-12-20', isPublished: true });
  });
});

describe('BR-58: isoToDdMmYyyy', () => {
  it('turns the server date into the dd-mm-yyyy the form parses back to the same day', () => {
    expect(isoToDdMmYyyy('2026-12-20')).toBe('20-12-2026');
    expect(isoToDdMmYyyy('2026-12-20T00:00:00.000Z')).toBe('20-12-2026');
    expect(isoToDdMmYyyy('garbage')).toBe('');
  });
});
