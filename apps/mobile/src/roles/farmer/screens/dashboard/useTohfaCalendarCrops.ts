import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getLocale } from '../../../../i18n/farmer';
import { listAllActiveFarmCrops, listAllHarvestedFarmCrops, listCropMaster } from '../../api/crops';
import { getFarmerCalendar } from '../../api/calendar';
import { deriveCropCategories, keepCategorySelection, type CropCategoryOption } from '../farm/crops/cropCategories';
import { itemsByDay, type DayItems } from './tohfaCalendarGrid';
import {
  buildMonthView,
  mergeOwnPlantings,
  canShiftYearMonth,
  monthBounds,
  platformEventsOf,
  sameYearMonth,
  shiftYearMonth,
  toCalendarCrop,
  todayInKolkata,
  toOwnPlanting,
  yearMonthOfIso,
  type CalendarCrop,
  type MonthView,
  type OwnPlanting,
  type PlatformEventRow,
  type TohfaCalendarReturnState,
  type YearMonth,
} from './tohfaCalendarLogic';

export type CalendarLoadState = 'loading' | 'ready' | 'error';

/** BR-293: the three month lists that open and close (accordions). */
export type MonthListKey = 'own' | 'sow' | 'harvest';
export type MonthListsOpen = Readonly<Record<MonthListKey, boolean>>;

/**
 * BR-293: which month lists start open, and what they return to when the month
 * changes. "Your harvests" open, "Good to sow" and "Harvest season" closed.
 * Pending owner confirmation: change it here only.
 */
export const TOHFA_CALENDAR_DEFAULT_OPEN: MonthListsOpen = { own: true, sow: false, harvest: false };

/**
 * BR-294 item 2: how long lists carried back from the crop detail (the
 * calendar's return state) are reused instead of fetched again. A UI choice,
 * not a business threshold: Back within this window shows what the farmer just
 * saw; after it, Back loads everything as a fresh open does. Pull-to-refresh
 * and Retry always fetch.
 */
export const TOHFA_CALENDAR_REUSE_MS = 2 * 60 * 1000;

/** The farmer's active + harvested plantings, each once (BR-294 item 8). Also used by the crop detail. */
export async function loadOwnPlantings(signal: AbortSignal): Promise<{ items: OwnPlanting[]; complete: boolean }> {
  // The plantings API has no date filter, so harvested history is fetched whole
  // and the D4 lookback is applied on the phone (buildMonthView).
  const [active, harvested] = await Promise.all([listAllActiveFarmCrops(signal), listAllHarvestedFarmCrops(signal)]);
  return {
    items: mergeOwnPlantings(active.items.map(toOwnPlanting), harvested.items.map(toOwnPlanting)),
    complete: active.complete && harvested.complete,
  };
}

export interface TohfaCalendarCrops {
  /** Crop master: the three crop lists depend on it. */
  state: CalendarLoadState;
  crops: CalendarCrop[];
  /** The farmer's own plantings: only "Your harvests" depends on them. */
  plantingsState: CalendarLoadState;
  plantings: OwnPlanting[];
  /** False when a plot's crop list had to be cut short ("Some of your crops could not be loaded"). */
  plantingsComplete: boolean;
  /** BR-291: platform events of the chosen month. */
  eventsState: CalendarLoadState;
  events: PlatformEventRow[];

  /** Today in Asia/Kolkata, YYYY-MM-DD: read when the screen opens and again on pull-to-refresh. */
  today: string;
  todayYm: YearMonth;
  ym: YearMonth;
  canPrev: boolean;
  canNext: boolean;
  isThisMonth: boolean;
  prevMonth: () => void;
  nextMonth: () => void;
  thisMonth: () => void;

  categories: CropCategoryOption[];
  category: string | null;
  setCategory: (key: string | null) => void;

  /** The three lists for the chosen month and category (recomputed, never refetched). */
  view: MonthView;

  /**
   * BR-292: the month grid's items per day: all of the farmer's own harvests of
   * the month (whatever the category chip) and the month's TOHFA events.
   */
  days: ReadonlyMap<string, DayItems>;
  /** BR-292: the tapped day (YYYY-MM-DD), or null for the whole month's lists. */
  selectedDay: string | null;
  /** Tapping the selected day again clears it. */
  selectDay: (iso: string) => void;
  clearDay: () => void;

  /** BR-293: which month lists are open. Kept across category chips and a tapped day; reset by a month change. */
  openLists: MonthListsOpen;
  toggleList: (key: MonthListKey) => void;

  retry: () => void;
  retryPlantings: () => void;
  retryEvents: () => void;
  refreshing: boolean;
  refresh: () => void;
  /** BR-294 item 1: the screen's place and loaded lists, written into its history entry when a crop opens. */
  returnState: () => TohfaCalendarReturnState;
}

/**
 * BR-290 (brief 19, M2): loads what the crop calendar needs, in the same
 * abortable useEffect + reload-key shape as useCommunityPlanting:
 *  - the crop master, and the farmer's active + harvested plantings, on mount
 *    and on refresh, in parallel. A plantings failure leaves the crop lists up.
 *  - the chosen month's platform events (BR-291), refetched per month.
 * Changing the month or category only recomputes buildMonthView.
 *
 * `enabled: false` loads nothing (the screen then does not show the section).
 *
 * BR-294 items 1-2: `restore` is the return state the screen wrote into its
 * history entry before opening a crop (App.tsx renders one screen at a time,
 * so the calendar is unmounted while the detail is open). It puts back the
 * month, chip, open lists and tapped day, and while it is younger than
 * TOHFA_CALENDAR_REUSE_MS its loaded lists are used instead of being fetched
 * again. Route params rather than a cache: they are dropped with the history
 * on sign-out and when the farmer leaves the calendar another way.
 */
export function useTohfaCalendarCrops(enabled: boolean, restore?: TohfaCalendarReturnState): TohfaCalendarCrops {
  // Read once at mount: what Back brought, if it is still fresh.
  const [reuse] = useState(() =>
    restore !== undefined && Date.now() - restore.loadedAt < TOHFA_CALENDAR_REUSE_MS ? restore : undefined,
  );
  const [today, setToday] = useState(() => todayInKolkata());
  const todayYm = useMemo(() => yearMonthOfIso(today), [today]);
  const [ym, setYm] = useState<YearMonth>(restore?.ym ?? todayYm);
  const [category, setCategoryState] = useState<string | null>(restore?.category ?? null);
  const [selectedDay, setSelectedDay] = useState<string | null>(restore?.selectedDay ?? null);
  const [openLists, setOpenLists] = useState<MonthListsOpen>(restore?.openLists ?? TOHFA_CALENDAR_DEFAULT_OPEN);

  const [state, setState] = useState<CalendarLoadState>(reuse?.crops ? 'ready' : 'loading');
  const [crops, setCrops] = useState<CalendarCrop[]>(reuse?.crops ?? []);
  const [reloadKey, setReloadKey] = useState(0);

  const [plantingsState, setPlantingsState] = useState<CalendarLoadState>(reuse?.plantings ? 'ready' : 'loading');
  const [plantings, setPlantings] = useState<OwnPlanting[]>(reuse?.plantings?.items ?? []);
  const [plantingsComplete, setPlantingsComplete] = useState(reuse?.plantings?.complete ?? true);
  const [plantingsReloadKey, setPlantingsReloadKey] = useState(0);

  // BR-294 item 3: the events remember the month they belong to, and are shown only for that month.
  const [eventsLoad, setEventsLoad] = useState<{ ym: YearMonth; state: CalendarLoadState; items: PlatformEventRow[] } | null>(
    reuse?.events ? { ym: reuse.events.ym, state: 'ready', items: reuse.events.items } : null,
  );
  const [eventsReloadKey, setEventsReloadKey] = useState(0);
  const eventsForMonth = eventsLoad !== null && sameYearMonth(eventsLoad.ym, ym) ? eventsLoad : null;
  const eventsState: CalendarLoadState = eventsForMonth?.state ?? 'loading';
  const events = useMemo(() => eventsForMonth?.items ?? [], [eventsForMonth]);

  // A list reused on mount is not fetched by that first run of its effect.
  const skipFirstLoad = useRef({ crops: reuse?.crops != null, plantings: reuse?.plantings != null, events: reuse?.events != null });

  // Pull-to-refresh keeps the current lists on screen. It ends when each of its
  // three loads has settled once (BR-294 item 4): a key, not a counter, so a
  // month change during the refresh cannot settle "events" twice and stop the
  // spinner while the crop master or plantings are still loading.
  const [refreshing, setRefreshing] = useState(false);
  const refreshingRef = useRef(false);
  const pendingRefresh = useRef(new Set<'crops' | 'plantings' | 'events'>());
  const settleRefresh = useCallback((key: 'crops' | 'plantings' | 'events') => {
    if (!pendingRefresh.current.delete(key)) return;
    if (pendingRefresh.current.size === 0) {
      refreshingRef.current = false;
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;
    if (skipFirstLoad.current.crops) {
      skipFirstLoad.current.crops = false;
      return undefined;
    }
    const controller = new AbortController();
    if (!refreshingRef.current) setState('loading');
    listCropMaster(controller.signal)
      .then((items) => {
        if (controller.signal.aborted) return;
        setCrops(items.map(toCalendarCrop));
        setState('ready');
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setCrops([]);
        setState('error');
      })
      .finally(() => {
        if (!controller.signal.aborted) settleRefresh('crops');
      });
    return () => controller.abort();
  }, [enabled, reloadKey, settleRefresh]);

  useEffect(() => {
    if (!enabled) return undefined;
    if (skipFirstLoad.current.plantings) {
      skipFirstLoad.current.plantings = false;
      return undefined;
    }
    const controller = new AbortController();
    if (!refreshingRef.current) setPlantingsState('loading');
    loadOwnPlantings(controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setPlantings(result.items);
        setPlantingsComplete(result.complete);
        setPlantingsState('ready');
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setPlantings([]);
        setPlantingsState('error');
      })
      .finally(() => {
        if (!controller.signal.aborted) settleRefresh('plantings');
      });
    return () => controller.abort();
  }, [enabled, plantingsReloadKey, settleRefresh]);

  useEffect(() => {
    if (!enabled) return undefined;
    if (skipFirstLoad.current.events) {
      skipFirstLoad.current.events = false;
      // Reused only when it is the restored month's own events.
      if (reuse?.events && sameYearMonth(reuse.events.ym, ym)) return undefined;
    }
    const controller = new AbortController();
    // A new month (no events of its own yet) shows "loading"; a refresh of the same month keeps its rows.
    if (!refreshingRef.current) setEventsLoad((cur) => (cur !== null && sameYearMonth(cur.ym, ym) ? { ...cur, state: 'loading' } : cur));
    const { from, to } = monthBounds(ym);
    getFarmerCalendar(from, to, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setEventsLoad({ ym, state: 'ready', items: platformEventsOf(res.items) });
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setEventsLoad({ ym, state: 'error', items: [] });
      })
      .finally(() => {
        if (!controller.signal.aborted) settleRefresh('events');
      });
    return () => controller.abort();
  }, [enabled, ym, eventsReloadKey, settleRefresh]);

  const categories = useMemo(() => deriveCropCategories(crops), [crops]);
  // A reload that drops the chosen category falls back to "All".
  const activeCategory = keepCategorySelection(categories, category);

  const view = useMemo(
    () => buildMonthView({ crops, plantings, ym, today, category: activeCategory, locale: getLocale() }),
    [crops, plantings, ym, today, activeCategory],
  );

  // BR-292 item 4: the grid shows every own harvest of the month, so it is built
  // without the category chip (the chips sit below it and filter the lists).
  const days = useMemo(
    () =>
      itemsByDay({
        ym,
        harvests: buildMonthView({ crops, plantings, ym, today, category: null, locale: getLocale() }).yourHarvests,
        events,
      }),
    [crops, plantings, ym, today, events],
  );

  const selectDay = useCallback((iso: string) => setSelectedDay((cur) => (cur === iso ? null : iso)), []);
  const clearDay = useCallback(() => setSelectedDay(null), []);
  const toggleList = useCallback((key: MonthListKey) => setOpenLists((cur) => ({ ...cur, [key]: !cur[key] })), []);

  const canPrev = canShiftYearMonth(ym, -1, todayYm);
  const canNext = canShiftYearMonth(ym, 1, todayYm);

  // Moving the month clears a tapped day (BR-292 item 1): the day belonged to the old month.
  // It also puts the month lists back to their default open state (BR-293).
  const prevMonth = useCallback(() => {
    setSelectedDay(null);
    setOpenLists(TOHFA_CALENDAR_DEFAULT_OPEN);
    setYm((cur) => (canShiftYearMonth(cur, -1, todayYm) ? shiftYearMonth(cur, -1) : cur));
  }, [todayYm]);
  const nextMonth = useCallback(() => {
    setSelectedDay(null);
    setOpenLists(TOHFA_CALENDAR_DEFAULT_OPEN);
    setYm((cur) => (canShiftYearMonth(cur, 1, todayYm) ? shiftYearMonth(cur, 1) : cur));
  }, [todayYm]);
  const thisMonth = useCallback(() => {
    setSelectedDay(null);
    setOpenLists(TOHFA_CALENDAR_DEFAULT_OPEN);
    setYm(todayYm);
  }, [todayYm]);

  const retry = useCallback(() => {
    refreshingRef.current = false;
    setReloadKey((k) => k + 1);
    if (plantingsState === 'error') setPlantingsReloadKey((k) => k + 1);
  }, [plantingsState]);
  const retryPlantings = useCallback(() => {
    refreshingRef.current = false;
    setPlantingsReloadKey((k) => k + 1);
  }, []);
  const retryEvents = useCallback(() => {
    refreshingRef.current = false;
    setEventsReloadKey((k) => k + 1);
  }, []);

  const refresh = useCallback(() => {
    if (!enabled) return;
    // BR-294 item 8: a screen left open past midnight (Asia/Kolkata) picks up the new day here.
    setToday(todayInKolkata());
    refreshingRef.current = true;
    pendingRefresh.current = new Set(['crops', 'plantings', 'events']);
    setRefreshing(true);
    setReloadKey((k) => k + 1);
    setPlantingsReloadKey((k) => k + 1);
    setEventsReloadKey((k) => k + 1);
  }, [enabled]);

  const returnState = useCallback(
    (): TohfaCalendarReturnState => ({
      ym,
      category: activeCategory,
      openLists,
      selectedDay,
      loadedAt: Date.now(),
      crops: state === 'ready' ? crops : null,
      plantings: plantingsState === 'ready' ? { items: plantings, complete: plantingsComplete } : null,
      events: eventsState === 'ready' ? { ym, items: events } : null,
    }),
    [ym, activeCategory, openLists, selectedDay, state, crops, plantingsState, plantings, plantingsComplete, eventsState, events],
  );

  return {
    returnState,
    state,
    crops,
    plantingsState,
    plantings,
    plantingsComplete,
    eventsState,
    events,
    today,
    todayYm,
    ym,
    canPrev,
    canNext,
    isThisMonth: sameYearMonth(ym, todayYm),
    prevMonth,
    nextMonth,
    thisMonth,
    categories,
    category: activeCategory,
    setCategory: setCategoryState,
    view,
    days,
    selectedDay,
    selectDay,
    clearDay,
    openLists,
    toggleList,
    retry,
    retryPlantings,
    retryEvents,
    refreshing,
    refresh,
  };
}
