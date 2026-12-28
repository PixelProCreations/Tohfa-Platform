/** Announcements (mobile AnnouncementsScreen, BR-213): the cards, and the form's checks and request body. */
import { NO_VALUE, istDay } from '../audits/audits-dates.logic';
import type { AdminAnnouncementDto, CreateAnnouncementBody } from '../community/community.types';
import { rt } from './reports.strings';

/** docs/openapi.yaml AdminAnnouncementCreate. */
export const TITLE_MAX = 200;
export const MESSAGE_MAX = 5000;

export interface AnnouncementForm {
  scope: 'system' | 'warehouse';
  warehouseId: string;
  title: string;
  message: string;
}

export type AnnouncementProblem = 'incomplete' | 'warehouse' | 'tooLong';

export function announcementProblem(form: AnnouncementForm): AnnouncementProblem | null {
  const title = form.title.trim();
  const message = form.message.trim();
  if (title === '' || message === '') return 'incomplete';
  if (form.scope === 'warehouse' && form.warehouseId === '') return 'warehouse';
  if (title.length > TITLE_MAX || message.length > MESSAGE_MAX) return 'tooLong';
  return null;
}

/** The API refuses a warehouse on a system-wide announcement. */
export function announcementBody(form: AnnouncementForm): CreateAnnouncementBody {
  const text = { title: form.title.trim(), body: form.message.trim() };
  return form.scope === 'system' ? { target: 'SYSTEM_WIDE', ...text } : { target: 'WAREHOUSE', warehouseId: form.warehouseId, ...text };
}

export interface AnnouncementCard {
  id: string;
  system: boolean;
  tag: string;
  title: string;
  text: string;
  footer: string;
}

type StoredAnnouncement = Pick<AdminAnnouncementDto, 'id' | 'warehouseId' | 'title' | 'body' | 'createdAt'> & { target: string };

function audienceOf({ target, warehouseId }: StoredAnnouncement, warehouseName: (id: string) => string): { tag: string; reach: string } {
  switch (target) {
    case 'SYSTEM_WIDE':
      return { tag: rt('reports.web.announcements.systemWide'), reach: rt('reports.web.announcements.reachSystem') };
    case 'WAREHOUSE':
      return {
        tag: rt('reports.web.announcements.warehouseTag', { name: warehouseId === null ? NO_VALUE : warehouseName(warehouseId) }),
        reach: rt('reports.web.announcements.reachWarehouse'),
      };
    case 'ZONE':
      return { tag: rt('reports.web.announcements.zone'), reach: rt('reports.web.announcements.reachZone') };
    default:
      return { tag: rt('reports.web.announcements.role'), reach: rt('reports.web.announcements.reachRole') };
  }
}

/** The API names the sender by id only, so the sender is a dash. */
export function toAnnouncementCard(dto: StoredAnnouncement, warehouseName: (id: string) => string): AnnouncementCard {
  const { tag, reach } = audienceOf(dto, warehouseName);
  return {
    id: dto.id,
    system: dto.target === 'SYSTEM_WIDE',
    tag,
    title: dto.title,
    text: dto.body,
    footer: rt('reports.web.announcements.footer', { sender: NO_VALUE, date: istDay(dto.createdAt) || NO_VALUE, reach }),
  };
}
