/**
 * Customer Support Detail: one support ticket and its thread
 * (GET /admin/customers/{id}/support-tickets/{ticketId}).
 *
 * Shows the ticket fields, its description and every message the server
 * returns, oldest first. For an `own` actor the server has already removed
 * internal notes that name a farmer and replaced farmer-identifying text with
 * `[redacted]` (BR-97); a redacted message and an internal note are marked as
 * such. Pull to refresh re-reads the thread.
 *
 * Reply (BR-328, BR-97): a plain composer below the thread, drawn only when
 * canReplyToTicket(can, detail.canReply) holds (BOTH customer.support_history.view
 * and support.ticket.respond, BR-97d, and the ticket is not CLOSED, BR-97i) and
 * the host passes `onSendReply` (useSupportReply, POST .../replies). The server
 * re-checks both gates and refuses a reply naming a farmer (422, BR-97c); that
 * error is shown under the box. The design has no composer yet: this one uses
 * the shared card, input and button styles and awaits a design pass.
 *
 * Assignment (BR-329): every reader sees an "Assigned to" row. The Assign /
 * Reassign / Unassign control is drawn only when canAssignTicket(can,
 * detail.status) holds (support.ticket.manage_any: SUPER_ADMIN and TOHFA_ADMIN,
 * and the ticket is not CLOSED) and the host passes `onAssign`. The picker
 * lists the eligible admins the host loaded; a server refusal (409 closed, 422
 * assignee not eligible) is shown under the control.
 *
 * Shown with a dash, because the API has no such field: the order reference,
 * "Resolved By" and the design's four-step activity timeline (every step
 * pending, no dates); the real thread follows it.
 */
import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';

import type { AssignableAdmin, SupportReplyBody } from '../../../api/customers';
import { adminErrorKey } from '../../../api/errors';
import { t } from '../../../i18n';
import { adminColors, adminRadius, adminSpacing } from '../../../theme';
import { ADMIN_NO_VALUE } from '../../../utils/noValue';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../shared/AsyncStates';
import { queryViewState } from '../shared/queryViewState';
import { cardStyles, CustomersScreen, InfoGrid, SectionHeading, Timeline, type TimelineStep } from './CustomersParts';
import { supportReplyBody } from './mappers';
import { canAssignTicket } from './supportAssign';
import { canReplyToTicket } from './supportInbox';
import type { CustomerRef, CustomersLiveStateProps, SupportTicketDetailView, SupportTicketRow, WarehouseScreenBaseProps } from './types';

/**
 * The design's four activity steps. The API carries no per-step event or date
 * (the thread below is the real record), so every step is pending and its date
 * is a dash.
 */
const ACTIVITY_STEPS: readonly TimelineStep[] = ['Customer message', 'Admin response', 'Support action', 'Resolution'].map((title) => ({
  title: `${title} · ${ADMIN_NO_VALUE}`,
  completed: false,
}));

export interface CustomerSupportDetailScreenProps extends WarehouseScreenBaseProps, CustomersLiveStateProps {
  customer?: CustomerRef | undefined;
  /** The list row that was opened: the header while the thread loads. */
  ticket?: SupportTicketRow | undefined;
  /** The ticket and its thread, once loaded. */
  detail?: SupportTicketDetailView | undefined;
  /** The route carried no customer or ticket uuid: nothing can be looked up. */
  notFound?: boolean | undefined;
  /** Send a reply; `onDone` runs once it is stored. Undefined: no composer. */
  onSendReply?: ((body: SupportReplyBody, onDone: () => void) => void) | undefined;
  replyPending?: boolean | undefined;
  /** The last reply failure (409 CLOSED, 422 naming a farmer, ...). */
  replyError?: unknown;
  /** BR-329: assign to a user id, or un-assign with null. Undefined: no control. */
  onAssign?: ((assignedToUserId: string | null, onDone: () => void) => void) | undefined;
  assignPending?: boolean | undefined;
  /** The last assignment failure (409 CLOSED, 422 assignee not eligible, ...). */
  assignError?: unknown;
  /** The admins the picker offers; undefined while loading. */
  assignableAdmins?: readonly AssignableAdmin[] | undefined;
  assignableLoading?: boolean | undefined;
  assignableError?: unknown;
}

/** BR-329: the Assign / Reassign / Unassign control with an inline admin picker. */
function AssignControl({
  current,
  onAssign,
  pending,
  error,
  admins,
  adminsLoading,
  adminsError,
}: {
  current: { id: string; name: string } | null;
  onAssign: (assignedToUserId: string | null, onDone: () => void) => void;
  pending: boolean;
  error: unknown;
  admins: readonly AssignableAdmin[] | undefined;
  adminsLoading: boolean;
  adminsError: unknown;
}) {
  const [picking, setPicking] = useState(false);
  const [saved, setSaved] = useState(false);
  const failed = error !== null && error !== undefined;
  const choose = (assignedToUserId: string | null) => {
    setSaved(false);
    onAssign(assignedToUserId, () => {
      setPicking(false);
      setSaved(true);
    });
  };
  return (
    <View style={cardStyles.card}>
      <View style={styles.assignActions}>
        <TouchableOpacity
          style={[styles.replyButton, styles.assignButton, pending && styles.replyButtonDisabled]}
          disabled={pending}
          onPress={() => setPicking((open) => !open)}
          accessibilityRole="button"
          accessibilityState={{ disabled: pending, expanded: picking }}
        >
          <Text style={styles.replyButtonText}>
            {t(picking ? 'customers.supportAssign.cancel' : current === null ? 'customers.supportAssign.assign' : 'customers.supportAssign.reassign')}
          </Text>
        </TouchableOpacity>
        {current !== null ? (
          <TouchableOpacity
            style={[styles.secondaryButton, styles.assignButton, pending && styles.replyButtonDisabled]}
            disabled={pending}
            onPress={() => choose(null)}
            accessibilityRole="button"
            accessibilityState={{ disabled: pending }}
          >
            <Text style={styles.secondaryButtonText}>{t('customers.supportAssign.unassign')}</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {picking ? (
        <View style={styles.picker}>
          <Text style={cardStyles.title}>{t('customers.supportAssign.pickTitle')}</Text>
          {adminsLoading ? (
            <Text style={cardStyles.meta}>{t('customers.supportAssign.loadingAdmins')}</Text>
          ) : adminsError !== null && adminsError !== undefined ? (
            <Text style={styles.replyError}>
              {t('customers.supportAssign.adminsFailed')} · {t(adminErrorKey(adminsError))}
            </Text>
          ) : admins === undefined || admins.length === 0 ? (
            <Text style={cardStyles.meta}>{t('customers.supportAssign.noAdmins')}</Text>
          ) : (
            admins.map((admin) => {
              const isCurrent = admin.id === current?.id;
              return (
                <TouchableOpacity
                  key={admin.id}
                  style={styles.pickerRow}
                  disabled={pending || isCurrent}
                  onPress={() => choose(admin.id)}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: pending || isCurrent, selected: isCurrent }}
                >
                  <Text style={cardStyles.body}>{admin.name}</Text>
                  {isCurrent ? <Text style={cardStyles.meta}>{t('customers.supportAssign.current')}</Text> : null}
                </TouchableOpacity>
              );
            })
          )}
        </View>
      ) : null}

      {pending ? <Text style={cardStyles.meta}>{t('customers.supportAssign.saving')}</Text> : null}
      {saved && !failed && !pending ? <Text style={cardStyles.meta}>{t('customers.supportAssign.saved')}</Text> : null}
      {failed && !pending ? (
        <Text style={styles.replyError}>
          {t('customers.supportAssign.failed')} · {t(adminErrorKey(error))}
        </Text>
      ) : null}
    </View>
  );
}

/** The reply box. Sends the trimmed text only (supportReplyBody); blank or too long cannot be sent. */
function ReplyComposer({
  onSend,
  pending,
  error,
}: {
  onSend: (body: SupportReplyBody, onDone: () => void) => void;
  pending: boolean;
  error: unknown;
}) {
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  const body = supportReplyBody(text);
  const disabled = body === null || pending;
  const failed = error !== null && error !== undefined;
  return (
    <View style={cardStyles.card}>
      <TextInput
        style={styles.replyInput}
        value={text}
        onChangeText={(next) => {
          setText(next);
          setSent(false);
        }}
        placeholder={t('customers.supportInbox.reply.placeholder')}
        placeholderTextColor={adminColors.placeholder}
        multiline
        accessibilityLabel={t('customers.supportInbox.reply.heading')}
      />
      <TouchableOpacity
        style={[styles.replyButton, disabled && styles.replyButtonDisabled]}
        disabled={disabled}
        onPress={() => {
          if (body === null) return;
          onSend(body, () => {
            setText('');
            setSent(true);
          });
        }}
        accessibilityRole="button"
        accessibilityState={{ disabled }}
      >
        <Text style={styles.replyButtonText}>
          {t(pending ? 'customers.supportInbox.reply.sending' : 'customers.supportInbox.reply.send')}
        </Text>
      </TouchableOpacity>
      {sent && !failed ? <Text style={cardStyles.meta}>{t('customers.supportInbox.reply.sent')}</Text> : null}
      {failed && !pending ? (
        <Text style={styles.replyError}>
          {t('customers.supportInbox.reply.failed')} · {t(adminErrorKey(error))}
        </Text>
      ) : null}
    </View>
  );
}

export function CustomerSupportDetailScreen({
  can,
  onBack,
  customer,
  ticket,
  detail,
  notFound = false,
  isLoading = false,
  error,
  onRetry,
  onRefresh,
  isRefreshing = false,
  onSendReply,
  replyPending = false,
  replyError,
  onAssign,
  assignPending = false,
  assignError,
  assignableAdmins,
  assignableLoading = false,
  assignableError,
}: CustomerSupportDetailScreenProps) {
  const noValue = t('customers.noValue');
  const customerName = customer?.name ?? noValue;

  if (notFound || detail === undefined) {
    const view = notFound ? 'empty' : queryViewState({ isLoading, error, itemCount: 0 });
    return (
      <CustomersScreen title="Support Detail" subtitle={ticket?.ticketNumber ?? customer?.name} onBack={onBack} onRefresh={notFound ? undefined : onRefresh} isRefreshing={isRefreshing}>
        {view === 'loading' ? (
          <AdminLoadingState />
        ) : view === 'error' ? (
          <AdminErrorState error={error} onRetry={onRetry} />
        ) : (
          <AdminEmptyState title={t('customers.empty.notFound')} />
        )}
      </CustomersScreen>
    );
  }

  return (
    <CustomersScreen title="Support Detail" subtitle={customer?.name} onBack={onBack} onRefresh={onRefresh} isRefreshing={isRefreshing}>
      <InfoGrid
        rows={[
          [
            { label: 'Support ID', value: detail.ticketNumber },
            { label: 'Customer', value: customerName },
          ],
          [
            { label: t('customers.support.categoryLabel'), value: detail.categoryLabel },
            { label: 'Subject', value: detail.subject },
          ],
          [
            { label: 'Created', value: detail.createdLabel },
            { label: 'Status', value: detail.statusLabel },
          ],
          // A ticket carries no order: the design's Order field stays, with a dash.
          [
            { label: t('customers.support.priorityLabel'), value: detail.priorityLabel },
            { label: 'Order', value: ADMIN_NO_VALUE },
          ],
          // BR-329: every reader of the ticket sees who it is assigned to.
          [
            {
              label: t('customers.supportAssign.assignedTo'),
              value: detail.assignee?.name ?? t('customers.supportAssign.unassigned'),
            },
          ],
        ]}
      />

      {onAssign !== undefined && canAssignTicket(can, 'open') ? (
        <>
          <SectionHeading>{t('customers.supportAssign.heading')}</SectionHeading>
          {canAssignTicket(can, detail.status) ? (
            <AssignControl
              current={detail.assignee}
              onAssign={onAssign}
              pending={assignPending}
              error={assignError}
              admins={assignableAdmins}
              adminsLoading={assignableLoading}
              adminsError={assignableError}
            />
          ) : (
            <Text style={cardStyles.meta}>{t('customers.supportAssign.closed')}</Text>
          )}
        </>
      ) : null}

      <SectionHeading>Description</SectionHeading>
      <View style={cardStyles.card}>
        <Text style={cardStyles.body}>{detail.description === '' ? noValue : detail.description}</Text>
      </View>

      <SectionHeading>Activity</SectionHeading>
      <Timeline steps={ACTIVITY_STEPS} />
      {detail.messages.length === 0 ? (
        <AdminEmptyState title={t('customers.support.noMessages')} />
      ) : (
        detail.messages.map((message) => (
          <View key={message.id} style={cardStyles.card}>
            <View style={cardStyles.rowBetween}>
              <Text style={cardStyles.title}>{message.senderLabel}</Text>
              <Text style={cardStyles.meta}>{message.atLabel}</Text>
            </View>
            <Text style={[cardStyles.body, styles.message]}>{message.body}</Text>
            {message.isInternal ? <Text style={cardStyles.meta}>{t('customers.support.internalNote')}</Text> : null}
            {message.redacted ? <Text style={cardStyles.meta}>{t('customers.support.redacted')}</Text> : null}
            {message.hasAttachment ? <Text style={cardStyles.meta}>{t('customers.support.attachment')}</Text> : null}
          </View>
        ))
      )}

      {onSendReply !== undefined && canReplyToTicket(can, true) ? (
        <>
          <SectionHeading>{t('customers.supportInbox.reply.heading')}</SectionHeading>
          {canReplyToTicket(can, detail.canReply) ? (
            <ReplyComposer onSend={onSendReply} pending={replyPending} error={replyError} />
          ) : (
            <Text style={cardStyles.meta}>{t('customers.supportInbox.reply.closed')}</Text>
          )}
        </>
      ) : null}

      <SectionHeading>Resolution</SectionHeading>
      <InfoGrid
        rows={[
          [
            { label: 'Status', value: detail.statusLabel },
            { label: 'Resolved Date', value: detail.resolvedLabel ?? noValue },
          ],
          [{ label: 'Resolved By', value: ADMIN_NO_VALUE }],
        ]}
      />
    </CustomersScreen>
  );
}

const styles = StyleSheet.create({
  message: { marginTop: adminSpacing.xs },
  replyInput: {
    minHeight: adminSpacing.xxxl,
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.md,
    padding: adminSpacing.sm,
    color: adminColors.ink,
    textAlignVertical: 'top',
  },
  replyButton: {
    marginTop: adminSpacing.sm,
    backgroundColor: adminColors.brand,
    borderRadius: adminRadius.md,
    paddingVertical: adminSpacing.sm,
    alignItems: 'center',
  },
  replyButtonDisabled: { opacity: 0.5 },
  replyButtonText: { color: adminColors.onBrand, fontWeight: '700' },
  replyError: { marginTop: adminSpacing.xs, color: adminColors.danger.text },
  assignActions: { flexDirection: 'row', gap: adminSpacing.sm },
  assignButton: { flex: 1, marginTop: 0, paddingHorizontal: adminSpacing.sm },
  secondaryButton: {
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.md,
    paddingVertical: adminSpacing.sm,
    alignItems: 'center',
  },
  secondaryButtonText: { color: adminColors.ink, fontWeight: '700' },
  picker: { marginTop: adminSpacing.sm },
  pickerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: adminSpacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: adminColors.border,
  },
});
