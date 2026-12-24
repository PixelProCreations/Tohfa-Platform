/**
 * BR-319: the dedupe key of a domain-event notification identifies one OCCURRENCE.
 *
 * Kept in its own dependency-free file so the counter-offer expiry sweep can build the same key in
 * SQL without importing the notifications service (and with it the queue and every transport).
 *
 * Why an occurrence and not the entity: the older key was `<event>:<user>:<entity id>`, so the
 * second and third counter-offer on one listing, or a second info request on one application,
 * collided with the first and were silently dropped. A replay of the SAME occurrence (a retried
 * request that re-publishes, a double publish, a re-run job) must still collide, so the
 * discriminator has to be stable for that occurrence: the new offer's id, the request's audit row id.
 */

/**
 * Payload fields that name one occurrence, checked first. Events without one keep their earlier key
 * (the entity ids below), so the stored keys of every other event are unchanged.
 */
const OCCURRENCE_FIELDS = ['counterOfferId', 'infoRequestId'] as const;

/** The earlier entity-id order, unchanged. */
const ENTITY_FIELDS = [
  'intimationId',
  'applicationId',
  'orderId',
  'listingId',
  'payoutId',
  'grnNumber',
  'reference',
] as const;

export type NotificationChannelPrefix = 'in_app' | 'push' | 'sms' | 'email';

/** `<event>:<userId>:<occurrence>`, without the channel prefix. */
export function eventDedupeKey(eventName: string, userId: string, payload: Record<string, unknown>): string {
  let occurrence: unknown = '';
  for (const field of [...OCCURRENCE_FIELDS, ...ENTITY_FIELDS]) {
    const value = payload[field];
    // `??` semantics of the earlier key: only an absent (undefined/null) field falls through.
    if (value !== undefined && value !== null) {
      occurrence = value;
      break;
    }
  }
  return `${eventName}:${userId}:${String(occurrence)}`;
}

/**
 * The leading part of a channel row's key for one event, i.e. everything before `<userId>:<occurrence>`.
 * SQL appends `<userId>:<occurrence>` to it to look for an already-delivered row.
 */
export function channelDedupePrefix(channel: NotificationChannelPrefix, eventName: string): string {
  return `${channel}:${eventName}:`;
}
