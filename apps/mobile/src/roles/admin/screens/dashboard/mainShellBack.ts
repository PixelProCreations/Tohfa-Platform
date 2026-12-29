/** What Android Back does in the Main Warehouse shell once the open flow has let the press through. */
export interface MainShellPlace {
  activeTab: string;
  /** A page opened over the tabs (whSubView is not 'overview'). */
  subViewOpen: boolean;
  /** A page opened from the More menu. */
  morePageOpen: boolean;
  /** Receiving is on one of its own pages, not its dashboard. */
  receivingSubViewOpen: boolean;
}

export type MainShellBackAction = 'closeSubView' | 'closeMorePage' | 'receivingDashboard' | 'home';

/** null: already on Home, so Android closes the app. */
export function mainShellBack(place: MainShellPlace): MainShellBackAction | null {
  if (place.subViewOpen) return 'closeSubView';
  if (place.activeTab === 'More' && place.morePageOpen) return 'closeMorePage';
  if (place.activeTab === 'Receiving' && place.receivingSubViewOpen) return 'receivingDashboard';
  return place.activeTab === 'Home' ? null : 'home';
}
