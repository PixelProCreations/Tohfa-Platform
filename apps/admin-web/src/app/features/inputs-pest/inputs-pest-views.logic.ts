/**
 * Which Inputs & Pest view the URL asks for, where Back goes, and who may open what. The web keeps the state of the
 * mobile InputsPestManagementFlow (origin/Dev) in the `/inputs-pest` query params, so a reload reopens the same view.
 *
 * The codes are docs/rbac.json's and only hide what the server would refuse (root CLAUDE.md 2.1).
 */
import type { InputsPestStringKey } from './inputs-pest.strings';

export const PERM = {
  /** Gates the whole module, as it gates the mobile menu row. */
  inputsManage: 'inputs.catalog.manage',
  inputsView: 'inputs.catalog.view',
  pestView: 'pest.library.view',
  /** Also needed to READ weather risk notes (BR-310). */
  pestManage: 'pest.library.manage',
  /** The crop master list behind both crop pickers. */
  crops: 'admin.crop_taxonomy.manage',
  override: 'admin.decision.override',
  systemConfig: 'system.config.manage',
} as const;

export type Can = (code: string) => boolean;

/** The mobile sub-screens. */
export const INPUTS_PEST_VIEWS = [
  'home',
  'catalog',
  'add_input',
  'edit_input',
  'input_detail',
  'pest_library',
  'add_pest',
  'edit_pest',
  'application_guides',
  'add_guide',
  'edit_guide',
  'pest_incidents',
  'incident_detail',
  'weather_notes',
  'weather_note_form',
] as const;
export type InputsPestView = (typeof INPUTS_PEST_VIEWS)[number];

export interface InputsPestTarget {
  view: InputsPestView;
  /** The row the view is about; a weather_note_form without one adds a note. */
  id?: string | undefined;
}

/** An unknown or removed view (report_incident, ...) opens the home. */
export function parseInputsPestView(raw: string | null | undefined): InputsPestView {
  return INPUTS_PEST_VIEWS.find((v) => v === raw) ?? 'home';
}

export function inputsPestQueryParams(target: InputsPestTarget): Record<string, string> {
  return {
    ...(target.view === 'home' ? {} : { view: target.view }),
    ...(target.id === undefined || target.id === '' ? {} : { id: target.id }),
  };
}

const PARENT: Readonly<Record<InputsPestView, InputsPestView | null>> = {
  home: null,
  catalog: 'home',
  add_input: 'catalog',
  edit_input: 'catalog',
  input_detail: 'catalog',
  pest_library: 'home',
  add_pest: 'pest_library',
  edit_pest: 'pest_library',
  application_guides: 'home',
  add_guide: 'application_guides',
  edit_guide: 'application_guides',
  pest_incidents: 'home',
  incident_detail: 'pest_incidents',
  weather_notes: 'home',
  weather_note_form: 'weather_notes',
};

/** The view mobile's Back opens; null leaves the module. */
export function parentView(view: InputsPestView): InputsPestView | null {
  return PARENT[view];
}

export interface DeniedText {
  title: InputsPestStringKey;
  body: InputsPestStringKey;
}

const NOT_AVAILABLE: DeniedText = { title: 'ip.web.denied.title', body: 'ip.web.denied.body' };

/** What to say instead of the view, or null when the caller may open it. Nothing is requested for a denied view. */
export function deniedView(view: InputsPestView, can: Can): DeniedText | null {
  if (!can(PERM.inputsManage)) return NOT_AVAILABLE;
  switch (view) {
    case 'catalog':
    case 'input_detail':
    case 'edit_input':
      return can(PERM.inputsView) ? null : { title: 'inputsCatalog.list.noAccess', body: 'inputsCatalog.list.noAccessSub' };
    case 'pest_library':
      return can(PERM.pestView) ? null : { title: 'pestCatalog.list.noAccess.title', body: 'pestCatalog.list.noAccess.body' };
    case 'application_guides':
      return can(PERM.pestView) ? null : { title: 'pestCatalog.guides.noAccess.title', body: 'pestCatalog.guides.noAccess.body' };
    case 'add_pest':
    case 'add_guide':
      return can(PERM.pestManage) ? null : NOT_AVAILABLE;
    case 'edit_pest':
    case 'edit_guide':
      return can(PERM.pestManage) && can(PERM.pestView) ? null : NOT_AVAILABLE;
    case 'weather_notes':
    case 'weather_note_form':
      return can(PERM.pestManage) ? null : { title: 'weatherNotes.noAccess.title', body: 'weatherNotes.noAccess.body' };
    default:
      return null;
  }
}

/** Mobile shows this admin one page with the lifecycle buttons; anyone else gets tabs and a bottom bar. */
export function isElevatedAdmin(can: Can): boolean {
  return can(PERM.override) || can(PERM.systemConfig);
}
