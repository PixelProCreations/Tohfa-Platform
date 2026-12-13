/**
 * BR-256: the redesigned Diary activity category card (Farm Data > Diary tab).
 * react-test-renderer in plain Node, against the card component alone.
 *
 * Pins the owner-approved layout: a header with the localized name and the
 * status badge; a muted line with the code and the activity count (singular /
 * plural); sub-activities as chips, retired ones (isActive=false) not drawn at all and not counted; more than four chips
 * fold behind "+N more" / "Show less"; a linked-crop badge only when a
 * sub-activity has crop links, its accessibility label naming the crops; no
 * Description / Created By / Last Updated rows; Edit and Retire only for a
 * user who can manage the taxonomy (there is no View: it duplicated the card); Tamil preference; no hex literals; en / ta
 * parity for the new strings.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', () => ({
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));

import { DiaryCategoryCard } from '../screens/produce/DiaryCategoryCard';
import type { DiaryCategoryWithSubsDto } from '../api/produce';
import { en, setLocale, t } from '../i18n';
import { tokens } from '@tohfa/design-tokens';
import { adminSpacing } from '../theme';

const LAND: DiaryCategoryWithSubsDto = {
  key: 'land_preparation',
  name: 'Land Preparation',
  nameTa: 'நில தயாரிப்பு',
  isActive: true,
  subActivities: [
    { key: 'land_preparation.ploughing', name: 'Ploughing/Tilling', nameTa: 'உழவு', isActive: true, cropIds: [] },
    { key: 'land_preparation.harrowing', name: 'Harrowing', nameTa: null, isActive: true },
    { key: 'land_preparation.bunding', name: 'Bunding/Land leveling', nameTa: null, isActive: false },
  ],
};

function manySubs(n: number): DiaryCategoryWithSubsDto {
  return {
    key: 'many',
    name: 'Many',
    isActive: true,
    subActivities: Array.from({ length: n }, (_, i) => ({ key: `many.s${i + 1}`, name: `Sub ${i + 1}`, isActive: true })),
  };
}

function textOf(node: ReactTestInstance): string[] {
  return node
    .findAll((n) => (n.type as unknown) === 'Text')
    .flatMap((n) => n.children.filter((c): c is string => typeof c === 'string'));
}
function byTestId(root: ReactTestInstance, id: string): ReactTestInstance[] {
  return root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
}
function chipIds(root: ReactTestInstance): string[] {
  return root
    .findAll((n) => typeof n.type === 'string' && typeof n.props.testID === 'string' && n.props.testID.startsWith('diaryActivity.sub.'))
    .map((n) => n.props.testID as string);
}

interface MountOpts {
  locale?: string;
  canManage?: boolean;
  cropNameById?: ReadonlyMap<string, string>;
  onEdit?: () => void;
  onRetire?: () => void;
}
async function mount(category: DiaryCategoryWithSubsDto, opts: MountOpts = {}): Promise<ReactTestInstance> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <DiaryCategoryCard
        category={category}
        locale={opts.locale ?? 'en'}
        cropNameById={opts.cropNameById}
        canManage={opts.canManage ?? true}
        onEdit={opts.onEdit ?? (() => undefined)}
        onRetire={opts.onRetire ?? (() => undefined)}
      />,
    );
  });
  return tree.root;
}

beforeEach(() => setLocale('en'));
afterEach(() => setLocale('en'));

describe('BR-256: diary category card header', () => {
  it('shows the localized name and the Active status badge on the card root', async () => {
    const root = await mount(LAND);
    const card = byTestId(root, 'diaryActivity.card.land_preparation');
    expect(card).toHaveLength(1);
    const text = textOf(card[0]!);
    expect(text).toContain('Land Preparation');
    expect(text).toContain(en['produce.status.active']);
  });

  it('an inactive category shows the Inactive badge', async () => {
    const root = await mount({ ...LAND, isActive: false });
    expect(textOf(byTestId(root, 'diaryActivity.card.land_preparation.header')[0]!)).toContain(en['produce.status.inactive']);
  });

  it('a category with no name falls back to its key', async () => {
    const root = await mount({ key: 'bare' } as DiaryCategoryWithSubsDto);
    expect(textOf(byTestId(root, 'diaryActivity.card.bare.header')[0]!)).toContain('bare');
  });

  it('the muted line shows only the plural ACTIVE activity count, never the category key', async () => {
    const root = await mount(LAND);
    const meta = textOf(byTestId(root, 'diaryActivity.card.land_preparation.meta')[0]!);
    expect(meta.join('')).toBe(t('produce.diary.activitiesCount', { count: 2 }));
    expect(t('produce.diary.activitiesCount', { count: 2 })).toBe('2 activities');
  });

  it('no visible text on the card is the internal key (the key stays in testIDs only)', async () => {
    const root = await mount(LAND);
    const all = textOf(byTestId(root, 'diaryActivity.card.land_preparation')[0]!);
    expect(all.some((x) => x.includes('land_preparation'))).toBe(false);
    expect(all.some((x) => x.includes('·'))).toBe(false);
    setLocale('ta');
    const ta = textOf(byTestId(await mount(LAND, { locale: 'ta' }), 'diaryActivity.card.land_preparation')[0]!);
    expect(ta.some((x) => x.includes('land_preparation'))).toBe(false);
  });

  it('the muted line uses the singular for one activity', async () => {
    const root = await mount({ ...LAND, subActivities: [LAND.subActivities![0]!] });
    const meta = textOf(byTestId(root, 'diaryActivity.card.land_preparation.meta')[0]!);
    expect(meta.join('')).toBe(en['produce.diary.activitiesCountOne']);
    expect(en['produce.diary.activitiesCountOne']).toBe('1 activity');
  });

  it('prefers nameTa in Tamil, for the category and each sub-activity, else the English name', async () => {
    setLocale('ta');
    const root = await mount(LAND, { locale: 'ta' });
    const text = textOf(byTestId(root, 'diaryActivity.card.land_preparation')[0]!);
    expect(text).toContain('நில தயாரிப்பு');
    expect(text).not.toContain('Land Preparation');
    expect(text).toContain('உழவு');
    // The retired activity is gone, in either language.
    expect(text).not.toContain('Bunding/Land leveling');
  });
});

describe('BR-256: diary category card chips', () => {
  it('renders a chip for every ACTIVE sub-activity; a retired one is absent (no chip, no Inactive marker)', async () => {
    const root = await mount(LAND);
    expect(chipIds(root)).toEqual(['diaryActivity.sub.land_preparation.ploughing', 'diaryActivity.sub.land_preparation.harrowing']);
    expect(textOf(byTestId(root, 'diaryActivity.sub.land_preparation.ploughing')[0]!)).toEqual(['Ploughing/Tilling']);
    expect(byTestId(root, 'diaryActivity.sub.land_preparation.bunding')).toHaveLength(0);
    const all = textOf(byTestId(root, 'diaryActivity.card.land_preparation')[0]!);
    expect(all).not.toContain('Bunding/Land leveling');
    // The category is active, so the only Inactive text a card could show is a chip marker: there is none.
    expect(all).not.toContain(en['produce.status.inactive']);
  });

  it('a retired activity is not counted: the count line and the "+N more" fold both ignore it', async () => {
    const retired = { key: 'many.gone', name: 'Gone', isActive: false };
    // 5 active + 2 retired: count line says 5 (not 7), fold hides 1 (not 3).
    const base = manySubs(5);
    const root = await mount({ ...base, subActivities: [...base.subActivities!, retired, { ...retired, key: 'many.gone2' }] });
    expect(textOf(byTestId(root, 'diaryActivity.card.many.meta')[0]!)).toContain(t('produce.diary.activitiesCount', { count: 5 }));
    expect(chipIds(root)).toHaveLength(4);
    expect(textOf(byTestId(root, 'diaryActivity.card.many.more')[0]!)).toEqual([t('produce.diary.moreChips', { count: 1 })]);
    await act(async () => {
      (byTestId(root, 'diaryActivity.card.many.more')[0]!.props.onPress as () => void)();
    });
    expect(chipIds(root)).toHaveLength(5);
    expect(chipIds(root)).not.toContain('diaryActivity.sub.many.gone');
  });

  it('retired activities beyond the fold limit do not create a toggle', async () => {
    const base = manySubs(4);
    const root = await mount({ ...base, subActivities: [...base.subActivities!, { key: 'many.gone', name: 'Gone', isActive: false }] });
    expect(chipIds(root)).toHaveLength(4);
    expect(byTestId(root, 'diaryActivity.card.many.more')).toHaveLength(0);
  });

  it('a category whose activities are all retired shows the empty state, zero count, and no chips; its badge is unchanged', async () => {
    const root = await mount({ ...LAND, subActivities: LAND.subActivities!.map((s) => ({ ...s, isActive: false })) });
    expect(chipIds(root)).toEqual([]);
    const card = textOf(byTestId(root, 'diaryActivity.card.land_preparation')[0]!);
    expect(card).toContain(en['produce.diary.noSubActivities']);
    expect(textOf(byTestId(root, 'diaryActivity.card.land_preparation.meta')[0]!)).toContain(t('produce.diary.activitiesCount', { count: 0 }));
    // The category itself is still Active: only the activities are gone.
    expect(card).toContain(en['produce.status.active']);
  });

  it('an activity whose isActive is missing is treated as retired, matching the Edit form (isActive must be exactly true)', async () => {
    const root = await mount({ key: 'x', name: 'X', isActive: true, subActivities: [{ key: 'x.y', name: 'Y' }] });
    expect(chipIds(root)).toEqual([]);
  });

  it('a sub-activity with no key is skipped and one with no name shows its key', async () => {
    const root = await mount({ key: 'x', name: 'X', subActivities: [{ key: 'x.y', isActive: true }, { name: 'no key', isActive: true }] });
    expect(chipIds(root)).toEqual(['diaryActivity.sub.x.y']);
    expect(textOf(byTestId(root, 'diaryActivity.sub.x.y')[0]!)).toContain('x.y');
  });

  it('a category with no sub-activities says so and draws no chips', async () => {
    const root = await mount({ ...LAND, subActivities: [] });
    expect(chipIds(root)).toEqual([]);
    expect(textOf(byTestId(root, 'diaryActivity.card.land_preparation')[0]!)).toContain(en['produce.diary.noSubActivities']);
    expect(textOf(byTestId(root, 'diaryActivity.card.land_preparation.meta')[0]!)).toContain(
      t('produce.diary.activitiesCount', { count: 0 }),
    );
  });

  it('four chips or fewer show all and no toggle', async () => {
    const root = await mount(manySubs(4));
    expect(chipIds(root)).toHaveLength(4);
    expect(byTestId(root, 'diaryActivity.card.many.more')).toHaveLength(0);
  });

  it('more than four chips fold behind "+N more", which expands, then "Show less" collapses', async () => {
    const root = await mount(manySubs(7));
    expect(chipIds(root)).toEqual(['diaryActivity.sub.many.s1', 'diaryActivity.sub.many.s2', 'diaryActivity.sub.many.s3', 'diaryActivity.sub.many.s4']);
    const toggle = () => byTestId(root, 'diaryActivity.card.many.more')[0]!;
    expect(textOf(toggle())).toEqual([t('produce.diary.moreChips', { count: 3 })]);
    expect(t('produce.diary.moreChips', { count: 3 })).toBe('+3 more');

    await act(async () => {
      (toggle().props.onPress as () => void)();
    });
    expect(chipIds(root)).toHaveLength(7);
    expect(textOf(toggle())).toEqual([en['produce.diary.showLess']]);

    await act(async () => {
      (toggle().props.onPress as () => void)();
    });
    expect(chipIds(root)).toHaveLength(4);
    expect(textOf(toggle())).toEqual([t('produce.diary.moreChips', { count: 3 })]);
  });

  it('a chip shows a linked-crop badge only when cropIds is non-empty, labelled with the crop names', async () => {
    const category: DiaryCategoryWithSubsDto = {
      key: 'pest',
      name: 'Pest',
      isActive: true,
      subActivities: [
        { key: 'pest.spray', name: 'Spray', isActive: true, cropIds: ['c-1', 'c-2'] },
        { key: 'pest.trap', name: 'Trap', isActive: true, cropIds: [] },
        { key: 'pest.scout', name: 'Scout', isActive: true },
      ],
    };
    const names = new Map([
      ['c-1', 'Tomato'],
      ['c-2', 'Carrot'],
    ]);
    const root = await mount(category, { cropNameById: names });
    expect(byTestId(root, 'diaryActivity.sub.pest.spray.crops')).toHaveLength(1);
    expect(textOf(byTestId(root, 'diaryActivity.sub.pest.spray.crops')[0]!)).toEqual([t('produce.diary.cropsLinked', { count: 2 })]);
    const label = byTestId(root, 'diaryActivity.sub.pest.spray')[0]!.props.accessibilityLabel as string;
    expect(label).toContain('Spray');
    expect(label).toContain('Tomato');
    expect(label).toContain('Carrot');
    // No links means every crop: no badge.
    expect(byTestId(root, 'diaryActivity.sub.pest.trap.crops')).toHaveLength(0);
    expect(byTestId(root, 'diaryActivity.sub.pest.scout.crops')).toHaveLength(0);
  });

  it('without crop names the badge label falls back to the count', async () => {
    const root = await mount({
      key: 'pest',
      name: 'Pest',
      isActive: true,
      subActivities: [{ key: 'pest.spray', name: 'Spray', isActive: true, cropIds: ['c-1'] }],
    });
    expect(textOf(byTestId(root, 'diaryActivity.sub.pest.spray.crops')[0]!)).toEqual([en['produce.diary.cropsLinkedOne']]);
    const label = byTestId(root, 'diaryActivity.sub.pest.spray')[0]!.props.accessibilityLabel as string;
    expect(label).toContain('Spray');
    expect(label).toContain(en['produce.diary.cropsLinkedOne']);
    expect(label).not.toContain('c-1');
  });
});

describe('BR-256: diary category card hides empty rows', () => {
  it('has no Description, Created By, Last Updated or key-value labels', async () => {
    const root = await mount(LAND);
    const text = textOf(byTestId(root, 'diaryActivity.card.land_preparation')[0]!);
    for (const key of [
      'produce.diary.description',
      'produce.field.createdBy',
      'produce.field.lastUpdated',
      'produce.diary.subCount',
      'produce.field.status',
    ] as const) {
      expect(text, key).not.toContain(en[key]);
    }
    expect(text).not.toContain('—');
  });
});

describe('BR-45: the status button is Retire while active and Activate once retired', () => {
  it('an ACTIVE category shows Retire (and no Activate); the press calls the status handler', async () => {
    const onRetire = vi.fn();
    const root = await mount(LAND, { onRetire });
    expect(byTestId(root, 'diaryActivity.activate.land_preparation')).toHaveLength(0);
    const retire = byTestId(root, 'diaryActivity.retire.land_preparation');
    expect(retire).toHaveLength(1);
    await act(async () => {
      (retire[0]!.props.onPress as () => void)();
    });
    expect(onRetire).toHaveBeenCalledTimes(1);
  });

  it('an INACTIVE category shows Activate instead of Retire, Edit stays, and the press calls the status handler', async () => {
    const onRetire = vi.fn();
    const root = await mount({ ...LAND, isActive: false }, { onRetire });
    expect(byTestId(root, 'diaryActivity.retire.land_preparation')).toHaveLength(0);
    expect(textOf(root)).not.toContain(en['produce.action.retire']);
    const activate = byTestId(root, 'diaryActivity.activate.land_preparation');
    expect(activate).toHaveLength(1);
    expect(textOf(activate[0]!)).toEqual([en['produce.action.activate']]);
    expect(activate[0]!.props.accessibilityRole).toBe('button');
    expect(byTestId(root, 'diaryActivity.edit.land_preparation')).toHaveLength(1);
    await act(async () => {
      (activate[0]!.props.onPress as () => void)();
    });
    expect(onRetire).toHaveBeenCalledTimes(1);
  });

  it('without the manage permission neither Retire nor Activate is shown, active or not', async () => {
    for (const isActive of [true, false]) {
      const root = await mount({ ...LAND, isActive }, { canManage: false });
      expect(byTestId(root, 'diaryActivity.retire.land_preparation')).toHaveLength(0);
      expect(byTestId(root, 'diaryActivity.activate.land_preparation')).toHaveLength(0);
    }
  });

  it('the Activate and status strings exist in English and Tamil with the same placeholders', async () => {
    const ta = (await import('../i18n/ta.json')).default as Record<string, string>;
    const enAll = en as unknown as Record<string, string>;
    for (const key of [
      'produce.action.activate',
      'produce.diary.activateTitle',
      'produce.diary.activateBody',
      'produce.diary.retiredDoneTitle',
      'produce.diary.retiredDoneBody',
      'produce.diary.activatedDoneTitle',
      'produce.diary.activatedDoneBody',
      'produce.diaryForm.reAddHint',
    ]) {
      expect(enAll[key], key).toBeTruthy();
      expect(ta[key], key).toBeTruthy();
      const params = (v: string) => (v.match(/\{\{\w+\}\}/g) ?? []).sort();
      expect(params(ta[key]!), key).toEqual(params(enAll[key]!));
    }
  });
});

describe('BR-256: diary category card actions', () => {
  it('Edit is shown for a manager, labelled Edit, and calls onEdit', async () => {
    const onEdit = vi.fn();
    const root = await mount(LAND, { canManage: true, onEdit });
    const edit = byTestId(root, 'diaryActivity.edit.land_preparation');
    expect(edit).toHaveLength(1);
    expect(textOf(edit[0]!)).toEqual([en['produce.action.edit']]);
    expect(edit[0]!.props.accessibilityRole).toBe('button');
    await act(async () => {
      (edit[0]!.props.onPress as () => void)();
    });
    expect(onEdit).toHaveBeenCalledTimes(1);
  });

  it('Edit is hidden for a user who cannot manage the taxonomy', async () => {
    const root = await mount(LAND, { canManage: false });
    expect(byTestId(root, 'diaryActivity.edit.land_preparation')).toHaveLength(0);
    expect(textOf(root)).not.toContain(en['produce.action.edit']);
  });

  it('there is no View button any more, for a manager or not', async () => {
    for (const canManage of [true, false]) {
      const root = await mount(LAND, { canManage });
      expect(byTestId(root, 'diaryActivity.view.land_preparation')).toHaveLength(0);
      expect(textOf(root)).not.toContain(en['produce.action.view']);
    }
  });

  it('Retire is hidden for a user who cannot manage the taxonomy', async () => {
    const root = await mount(LAND, { canManage: false });
    expect(byTestId(root, 'diaryActivity.retire.land_preparation')).toHaveLength(0);
    expect(textOf(root)).not.toContain(en['produce.action.retire']);
  });

  it('Retire is shown for a manager and calls onRetire', async () => {
    const onRetire = vi.fn();
    const root = await mount(LAND, { canManage: true, onRetire });
    const retire = byTestId(root, 'diaryActivity.retire.land_preparation');
    expect(retire).toHaveLength(1);
    expect(textOf(retire[0]!)).toEqual([en['produce.action.retire']]);
    await act(async () => {
      (retire[0]!.props.onPress as () => void)();
    });
    expect(onRetire).toHaveBeenCalledTimes(1);
  });
});

/**
 * Owner feedback: the card read as "very small". These are floors, not exact pins: a later tweak may go bigger,
 * never back to the 10-12.5px admin row styles.
 */
const MIN_TITLE_SIZE = 18;
const MIN_READ_SIZE = 14;
const MIN_BUTTON_HEIGHT = 44;
const MIN_MARKER_SIZE = 12;

function styleOf(node: ReactTestInstance): Record<string, unknown> {
  const raw = node.props.style as unknown;
  const list = Array.isArray(raw) ? raw : [raw];
  return Object.assign({}, ...list.filter((s): s is Record<string, unknown> => typeof s === 'object' && s !== null));
}
function textNode(root: ReactTestInstance, text: string): ReactTestInstance {
  const hit = root.findAll((n) => (n.type as unknown) === 'Text' && n.children.includes(text));
  expect(hit, `Text "${text}"`).toHaveLength(1);
  return hit[0]!;
}

describe('BR-256: diary category card text is large enough to read', () => {
  it('title, muted line, chips and footer buttons meet the minimum sizes, and the buttons are touch-sized', async () => {
    const root = await mount(LAND);
    expect(styleOf(textNode(root, 'Land Preparation'))['fontSize'] as number).toBeGreaterThanOrEqual(MIN_TITLE_SIZE);
    const meta = byTestId(root, 'diaryActivity.card.land_preparation.meta')[0]!;
    expect(styleOf(meta)['fontSize'] as number).toBeGreaterThanOrEqual(MIN_READ_SIZE);
    expect(styleOf(textNode(root, 'Ploughing/Tilling'))['fontSize'] as number).toBeGreaterThanOrEqual(MIN_READ_SIZE);
    for (const id of ['diaryActivity.retire.land_preparation', 'diaryActivity.edit.land_preparation']) {
      const button = byTestId(root, id)[0]!;
      expect(styleOf(button)['minHeight'] as number, id).toBeGreaterThanOrEqual(MIN_BUTTON_HEIGHT);
      const label = button.findAll((n) => (n.type as unknown) === 'Text')[0]!;
      expect(styleOf(label)['fontSize'] as number, id).toBeGreaterThanOrEqual(MIN_READ_SIZE);
    }
  });

  it('the crop badge is no smaller than the small platform text size', async () => {
    const root = await mount({
      ...LAND,
      subActivities: [{ key: 'land_preparation.bunding', name: 'Bunding', isActive: true, cropIds: ['c1'] }],
    });
    const badge = byTestId(root, 'diaryActivity.sub.land_preparation.bunding.crops')[0]!;
    expect(styleOf(badge.findAll((n) => (n.type as unknown) === 'Text')[0]!)['fontSize'] as number).toBeGreaterThanOrEqual(
      tokens.typeStyle.small.size,
    );
  });
});

describe('BR-256: diary category card chip comfort', () => {
  it('chips keep adminSpacing.sm of vertical padding and the crop badge stays at 12 or more', async () => {
    const root = await mount({
      ...LAND,
      subActivities: [{ key: 'land_preparation.bunding', name: 'Bunding', isActive: true, cropIds: ['c1'] }],
    });
    const chip = byTestId(root, 'diaryActivity.sub.land_preparation.bunding')[0]!;
    expect(styleOf(chip)['paddingVertical'] as number).toBeGreaterThanOrEqual(adminSpacing.sm);
    const badge = byTestId(root, 'diaryActivity.sub.land_preparation.bunding.crops')[0]!;
    expect(styleOf(badge.findAll((n) => (n.type as unknown) === 'Text')[0]!)['fontSize'] as number).toBeGreaterThanOrEqual(MIN_MARKER_SIZE);
  });
});

describe('BR-256: diary category card source and strings', () => {
  it('the component source has no hex colour literals', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../screens/produce/DiaryCategoryCard.tsx'), 'utf8');
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });

  it('every new string exists in English and Tamil with the same placeholders', async () => {
    const ta = (await import('../i18n/ta.json')).default as Record<string, string>;
    const enAll = en as unknown as Record<string, string>;
    const keys = [
      'produce.diary.activitiesCount',
      'produce.diary.activitiesCountOne',
      'produce.diary.moreChips',
      'produce.diary.showLess',
      'produce.diary.cropsLinked',
      'produce.diary.cropsLinkedOne',
      'produce.diary.chipCropsA11y',
    ];
    for (const key of keys) {
      expect(enAll[key], key).toBeTruthy();
      expect(ta[key], key).toBeTruthy();
      const params = (s: string) => (s.match(/\{\{\w+\}\}/g) ?? []).sort();
      expect(params(ta[key]!), key).toEqual(params(enAll[key]!));
    }
  });
});
