/**
 * Notifications strings, keyed as the Super Admin mobile catalogue keys them (origin/Dev
 * apps/mobile/src/roles/admin/i18n/en.json: notifications.*, systemMessages.*, datetime.*).
 * Where mobile draws a literal (the detail's "Notification Detail", "Reference", "Date") the
 * literal is kept under a key in the same namespace. Keys marked "web" have no mobile string:
 * they label the web stand-ins for pull-to-refresh and scroll-to-load. Placeholders are
 * `{{name}}` as on mobile; `nt()` fills them.
 */
export const NOTIFICATIONS_STRINGS = {
  'notifications.title': 'Notifications',
  'notifications.markAllRead': 'Mark all read',
  'notifications.filter.all': 'All',
  'notifications.filter.unread': 'Unread',
  'notifications.filter.orders': 'Orders',
  'notifications.filter.inventory': 'Inventory',
  'notifications.filter.receiving': 'Receiving',
  'notifications.filter.finance': 'Finance',
  'notifications.filter.returns': 'Returns',
  'notifications.filter.quality': 'Quality',
  'notifications.filter.system': 'System',
  'notifications.filter.messages': 'Messages',
  'notifications.filter.farmers': 'Farmers',
  'notifications.filter.disputes': 'Disputes',
  'notifications.filter.audits': 'Audits',
  'notifications.empty.title': 'All caught up',
  'notifications.empty.subtitle': 'New notifications will appear here.',
  'notifications.empty.unread': 'No unread notifications.',
  'notifications.actionFailed.title': 'Notifications could not be updated',
  'notifications.a11y.back': 'Back',
  'notifications.detail.title': 'Notification Detail',
  'notifications.detail.reference': 'Reference',
  'notifications.detail.date': 'Date',
  'notifications.detail.notFound.title': 'Notification not found',
  'notifications.detail.notFound.subtitle': 'It may have been cleared.',
  // web: the stand-ins for pull-to-refresh and onEndReached.
  'notifications.refresh': 'Refresh',
  'notifications.loadMore': 'Load more',
  'notifications.loadingMore': 'Loading…',

  'systemMessages.title': 'System Messages',
  'systemMessages.entry.title': 'System Messages',
  'systemMessages.entry.subtitle': 'Announcements visible to you',
  'systemMessages.empty.title': 'No system messages',
  'systemMessages.empty.subtitle': 'Announcements for you will appear here.',
  'systemMessages.field.date': 'Date',
  'systemMessages.field.time': 'Time',
  'systemMessages.field.status': 'Status',
  'systemMessages.field.type': 'Message Type',
  'systemMessages.field.id': 'Message ID',
  'systemMessages.status.read': 'Read',
  'systemMessages.status.unread': 'Unread',
  'systemMessages.window.range': '{{from}} – {{to}}',
  'systemMessages.window.openEnded': 'From {{from}}',
  'systemMessages.markRead': 'Mark as read',
  'systemMessages.marking': 'Marking…',
  'systemMessages.close': 'Close',

  // The phone's "Assigned Tasks" row under System Messages. No origin/Dev key carries these words
  // (the user's phone build is not on a git ref), so they are kept in the mobile style here.
  'tasks.entry.title': 'Assigned Tasks',
  'tasks.entry.subtitle.one': '{{count}} open task',
  'tasks.entry.subtitle.other': '{{count}} open tasks',

  // origin/Dev en.json dashboardHome.task.* (Task / Action Center, Task Details).
  'dashboardHome.task.title': 'Task / Action Center',
  'dashboardHome.task.searchPlaceholder': 'Order, GRN or return reference...',
  'dashboardHome.task.filter.open': 'Open',
  'dashboardHome.task.filter.done': 'Done',
  'dashboardHome.task.state.open': 'Open',
  'dashboardHome.task.state.done': 'Done',
  'dashboardHome.task.kpi.open': 'OPEN TASKS',
  'dashboardHome.task.kpi.qc': 'QC PENDING',
  'dashboardHome.task.kpi.orders': 'ORDERS TO ACTION',
  'dashboardHome.task.kpi.returns': 'RETURNS PENDING',
  'dashboardHome.task.empty.title': 'No tasks',
  'dashboardHome.task.empty.subtitle': 'No task matches this filter.',
  'dashboardHome.task.due': 'Due {{day}}',
  'dashboardHome.task.dueToday': 'Due today',
  'dashboardHome.task.titleWithRef': '{{type}} · {{ref}}',
  'dashboardHome.task.produceQty': '{{produce}} · {{qty}}',
  'dashboardHome.task.customer': 'Customer: {{customer}}',
  'dashboardHome.task.type.RETURN_INSPECTION': 'Return inspection',
  'dashboardHome.task.type.RETURN_APPROVAL': 'Return approval',
  'dashboardHome.task.type.GOODS_RECEIPT_QC': 'QC pending',
  'dashboardHome.task.type.ORDER_PACK': 'Pack order',
  'dashboardHome.task.type.ORDER_DISPATCH': 'Dispatch order',
  'dashboardHome.task.type.ORDER_PICKUP_OTP': 'Pickup OTP',
  'dashboardHome.task.type.unknown': 'Task',
  'dashboardHome.task.detail.title': 'Task Details',
  'dashboardHome.task.detail.notFound': 'Task not found',
  'dashboardHome.task.detail.notFoundSubtitle': 'This task is not open in your warehouse.',
  'dashboardHome.task.detail.info': 'Task Information',
  'dashboardHome.task.detail.type': 'Type',
  'dashboardHome.task.detail.reference': 'Reference',
  'dashboardHome.task.detail.due': 'Due Date',
  'dashboardHome.task.detail.warehouse': 'Warehouse',
  'dashboardHome.task.detail.created': 'Created On',
  'dashboardHome.task.detail.markDone': 'Mark as done',
  'dashboardHome.task.detail.doneFailed': 'The task could not be updated',
  'dashboardHome.warehouse.unknown': 'Warehouse',
  'dashboardHome.loadMore': 'Load more',
  'dashboardHome.noValue': '—',

  'datetime.month.1': 'Jan',
  'datetime.month.2': 'Feb',
  'datetime.month.3': 'Mar',
  'datetime.month.4': 'Apr',
  'datetime.month.5': 'May',
  'datetime.month.6': 'Jun',
  'datetime.month.7': 'Jul',
  'datetime.month.8': 'Aug',
  'datetime.month.9': 'Sep',
  'datetime.month.10': 'Oct',
  'datetime.month.11': 'Nov',
  'datetime.month.12': 'Dec',
  'datetime.am': 'AM',
  'datetime.pm': 'PM',
  'datetime.day': '{{day}} {{month}} {{year}}',
  'datetime.time': '{{hour}}:{{minute}} {{period}}',
  'datetime.dayAndTime': '{{day}} · {{time}}',
  'datetime.today': 'Today',
  'datetime.yesterday': 'Yesterday',
  'datetime.justNow': 'Just now',
  'datetime.minuteAgo': '1 minute ago',
  'datetime.minutesAgo': '{{count}} minutes ago',
  'datetime.hourAgo': '1 hour ago',
  'datetime.hoursAgo': '{{count}} hours ago',
  'datetime.daysAgo': '{{count}} days ago',

  /** Mobile ADMIN_NO_VALUE. */
  'common.noValue': '—',
} as const;

export type NotificationsStringKey = keyof typeof NOTIFICATIONS_STRINGS;

/** A catalogue string with `{{name}}` placeholders filled. */
export function nt(key: NotificationsStringKey, params: Readonly<Record<string, string | number>> = {}): string {
  return NOTIFICATIONS_STRINGS[key].replace(/\{\{(\w+)\}\}/g, (whole, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : whole,
  );
}
