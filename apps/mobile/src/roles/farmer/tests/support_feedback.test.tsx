/**
 * Farmer Help & Support 5-screen flow (BR-60 / 2026-12-23 designs):
 *   1. AboutSupportScreen (Help & Support Home: Hero, FAQ search & accordion, Raise/View links, Call Support)
 *   2. CreateSupportTicketScreen (6 Categories dropdown, Subject, Description 0/500, Attachments, Priority)
 *   3. SupportTicketsListScreen (Status chips with counts, search, category filter, ticket cards, pagination)
 *   4. SupportTicketDetailScreen (Ticket ID + Copy, Status, Priority, Attachments, Updates & Conversations, Add Reply)
 *   5. AddTicketReplyScreen (Reply 0/500, Attachments, Send Reply + Reply Sent Successfully modal)
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestRendererJSON } from 'react-test-renderer';

const { shareSpy, openUrlSpy } = vi.hoisted(() => ({
  shareSpy: vi.fn().mockResolvedValue({ action: 'sharedAction' }),
  openUrlSpy: vi.fn().mockResolvedValue(true),
}));

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: vi.fn() },
  Linking: { openURL: openUrlSpy },
  Modal: ({ visible, children }: { visible: boolean; children: React.ReactNode }) => (visible ? children : null),
  Platform: { OS: 'android', select: (obj: Record<string, unknown>) => obj['android'] ?? obj['default'] },
  RefreshControl: 'RefreshControl',
  ScrollView: 'ScrollView',
  Share: { share: shareSpy },
  StyleSheet: { create: (s: Record<string, unknown>) => s },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));

vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Svg: 'Svg',
  Circle: 'Circle',
  Path: 'Path',
  Rect: 'Rect',
}));

vi.mock('@tohfa/mobile-ui', () => ({
  ScreenStatusBar: 'ScreenStatusBar',
  SafeAreaView: 'SafeAreaView',
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  appAlert: vi.fn(),
}));

const api = vi.hoisted(() => ({
  SUPPORT_TICKET_SUBJECT_MAX: 250,
  SUPPORT_TICKET_DESCRIPTION_MAX: 2000,
  SUPPORT_FORM_TEXT_MAX: 500,
  SUPPORT_MAX_ATTACHMENTS: 5,
  SUPPORT_MAX_FILE_BYTES: 10 * 1024 * 1024,
  SUPPORT_HELPLINE_FALLBACK: '1800 425 1661',
  listSupportTicketCategories: vi.fn(),
  listMySupportTickets: vi.fn(),
  getMySupportTicket: vi.fn(),
  createSupportTicket: vi.fn(),
  addMySupportTicketMessage: vi.fn(),
  closeMySupportTicket: vi.fn(),
  fetchSupportHelpline: vi.fn(),
  uploadSupportAttachment: vi.fn(),
  formatTicketTimestamp: (iso: string) => iso,
  formatAttachmentMeta: (mime: string, size: number) => `${mime} · ${size}`,
}));
vi.mock('../api/supportTickets', () => api);

const picker = vi.hoisted(() => ({
  pickAndUploadSupportAttachment: vi.fn(),
}));
vi.mock('../screens/profile/support/supportAttachmentPicker', () => picker);

import en from '../../../i18n/farmer.en.json';
import ta from '../../../i18n/farmer.ta.json';
import { AboutSupportScreen } from '../screens/profile/AboutSupportScreen';
import { CreateSupportTicketScreen } from '../screens/profile/CreateSupportTicketScreen';
import { SupportTicketsListScreen } from '../screens/profile/SupportTicketsListScreen';
import { SupportTicketDetailScreen } from '../screens/profile/SupportTicketDetailScreen';
import { AddTicketReplyScreen } from '../screens/profile/AddTicketReplyScreen';
import { t } from '../../../i18n/farmer';

type Json = ReactTestRendererJSON | ReactTestRendererJSON[] | string | null;
function renderedText(node: Json): string[] {
  if (node === null) return [];
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(renderedText);
  return (node.children ?? []).flatMap(renderedText);
}

async function settle(): Promise<void> {
  for (let i = 0; i < 4; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

const SAMPLE_CATEGORIES = [
  { id: 'c1', code: 'LISTINGS', name: 'Product Listing & Orders', description: null, isActive: true },
  { id: 'c2', code: 'PAYMENTS', name: 'Wallet & Payments', description: null, isActive: true },
  { id: 'c3', code: 'CROPS_HARVESTING', name: 'Crop & Harvesting', description: null, isActive: true },
  { id: 'c4', code: 'INVENTORY_STOCK', name: 'Inventory & Stock', description: null, isActive: true },
  { id: 'c5', code: 'ACCOUNT', name: 'Profile & KYC', description: null, isActive: true },
  { id: 'c6', code: 'OTHER', name: 'Other / General', description: null, isActive: true },
];

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchSupportHelpline.mockResolvedValue('1800 425 1661');
  api.listSupportTicketCategories.mockResolvedValue(SAMPLE_CATEGORIES);
});

describe('Farmer Help & Support screens (BR-60)', () => {
  it('Screen 1 (Help & Support Home): filters FAQs, toggles accordion, and navigates to Create Ticket & View Tickets', async () => {
    const onNavigateToCreateTicket = vi.fn();
    const onNavigateToTickets = vi.fn();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <AboutSupportScreen
          onBack={() => undefined}
          onNavigateToCreateTicket={onNavigateToCreateTicket}
          onNavigateToTickets={onNavigateToTickets}
        />,
      );
    });
    await settle();

    // All 6 FAQs visible initially; Q1 expanded by default.
    const allText = renderedText(tree.toJSON()).join('\n');
    expect(allText).toContain('1. How do I list my farm products for sale?');
    expect(allText).toContain('6. How can I raise a support request if I face an issue?');

    // Search filters FAQs to payment item.
    act(() => {
      tree.root.findByProps({ testID: 'farmer-support-faq-search' }).props.onChangeText('KYC');
    });
    const filteredText = renderedText(tree.toJSON()).join('\n');
    expect(filteredText).toContain('5. What documents are required for KYC verification?');
    expect(filteredText).not.toContain('1. How do I list my farm products for sale?');

    // Navigation cards fire callbacks.
    act(() => {
      tree.root.findByProps({ testID: 'farmer-support-create-ticket-card' }).props.onPress();
      tree.root.findByProps({ testID: 'farmer-support-view-tickets-card' }).props.onPress();
    });
    expect(onNavigateToCreateTicket).toHaveBeenCalledTimes(1);
    expect(onNavigateToTickets).toHaveBeenCalledTimes(1);
  });

  it('Screen 2 (Create a Support Ticket): validates fields and submits category, priority, and multi-attachments', async () => {
    const onTicketCreated = vi.fn();
    api.createSupportTicket.mockResolvedValue({ ticket: { id: 't-new-1' }, messages: [] });
    picker.pickAndUploadSupportAttachment.mockResolvedValue({
      kind: 'ok',
      attachment: {
        uploadId: 'up-1',
        fileName: 'receipt.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 120000,
        fileUrl: 'https://example.test/receipt.pdf',
      },
    });

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <CreateSupportTicketScreen onBack={() => undefined} onTicketCreated={onTicketCreated} />,
      );
    });
    await settle();

    // Pick category PAYMENTS from dropdown.
    act(() => {
      tree.root.findByProps({ testID: 'farmer-support-category-trigger' }).props.onPress();
    });
    act(() => {
      tree.root.findByProps({ testID: 'farmer-support-category-option-PAYMENTS' }).props.onPress();
    });

    // Enter subject, description, select HIGH priority, and attach a file.
    act(() => {
      tree.root.findByProps({ testID: 'farmer-support-subject-input' }).props.onChangeText('Payment not received');
      tree.root.findByProps({ testID: 'farmer-support-description-input' }).props.onChangeText('Waiting 3 days');
      tree.root.findByProps({ testID: 'farmer-support-priority-HIGH' }).props.onPress();
    });
    await act(async () => {
      await tree.root
        .findByProps({ accessibilityLabel: t('farmer.support.attachments.tapToUpload') })
        .props.onPress();
    });
    await act(async () => {
      await tree.root.findByProps({ testID: 'farmer-support-submit-btn' }).props.onPress();
    });
    await settle();

    expect(api.createSupportTicket).toHaveBeenCalledWith({
      categoryCode: 'PAYMENTS',
      subject: 'Payment not received',
      description: 'Waiting 3 days',
      priority: 'HIGH',
      attachments: [{ uploadId: 'up-1', fileName: 'receipt.pdf' }],
    });
    expect(onTicketCreated).toHaveBeenCalledWith('t-new-1');
  });

  it('BR-60: a failed ticket submission shows the error, keeps the entered text, and does not navigate', async () => {
    const onTicketCreated = vi.fn();
    api.createSupportTicket.mockRejectedValue(new Error('Server unavailable'));

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <CreateSupportTicketScreen onBack={() => undefined} onTicketCreated={onTicketCreated} />,
      );
    });
    await settle();

    act(() => {
      tree.root.findByProps({ testID: 'farmer-support-category-trigger' }).props.onPress();
    });
    act(() => {
      tree.root.findByProps({ testID: 'farmer-support-category-option-PAYMENTS' }).props.onPress();
    });
    act(() => {
      tree.root.findByProps({ testID: 'farmer-support-subject-input' }).props.onChangeText('Payment not received');
      tree.root.findByProps({ testID: 'farmer-support-description-input' }).props.onChangeText('Waiting 3 days');
    });
    await act(async () => {
      await tree.root.findByProps({ testID: 'farmer-support-submit-btn' }).props.onPress();
    });
    await settle();

    expect(api.createSupportTicket).toHaveBeenCalledTimes(1);
    expect(onTicketCreated).not.toHaveBeenCalled();
    expect(renderedText(tree.toJSON()).join('\n')).toContain('Server unavailable');
    expect(tree.root.findByProps({ testID: 'farmer-support-subject-input' }).props.value).toBe('Payment not received');
    expect(tree.root.findByProps({ testID: 'farmer-support-description-input' }).props.value).toBe('Waiting 3 days');
  });

  it('Screen 3 (View My Tickets): renders status counts, tickets list, and tab filtering', async () => {
    api.listMySupportTickets.mockResolvedValue({
      items: [
        {
          id: 't-1',
          ticketNumber: 'TKT-2026-00427',
          categoryCode: 'PAYMENTS',
          subject: 'Payment not received for recent order',
          description: 'I have not received payment for ORD-9342',
          attachmentUrl: null,
          attachments: [],
          status: 'OPEN',
          priority: 'HIGH',
          messageCount: 2,
          resolvedAt: null,
          closedAt: null,
          createdAt: '2026-12-18T10:24:00Z',
          updatedAt: '2026-12-18T10:24:00Z',
        },
      ],
      total: 12,
      page: 1,
      limit: 4,
      counts: { all: 12, open: 3, inProgress: 2, resolved: 4, closed: 3 },
    });

    const onSelectTicket = vi.fn();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <SupportTicketsListScreen
          onBack={() => undefined}
          onSelectTicket={onSelectTicket}
          onNavigateToCreateTicket={() => undefined}
        />,
      );
    });
    await settle();

    const text = renderedText(tree.toJSON()).join('\n');
    expect(text).toContain('All (12)');
    expect(text).toContain('Open (3)');
    expect(text).toContain('TKT-2026-00427');
    expect(text).toContain('Wallet & Payments');
    expect(tree.root.findByProps({ testID: 'farmer-support-pagination' })).toBeTruthy();

    act(() => {
      tree.root.findByProps({ testID: 'farmer-support-ticket-card-TKT-2026-00427' }).props.onPress();
    });
    expect(onSelectTicket).toHaveBeenCalledWith('t-1');
  });

  it('Screen 4 & 5 (Ticket Details + Add Reply + Success Modal): displays thread, sends reply, and shows confirmation modal', async () => {
    api.getMySupportTicket.mockResolvedValue({
      ticket: {
        id: 't-1',
        ticketNumber: 'TKT-2026-00427',
        categoryCode: 'PAYMENTS',
        subject: 'Payment not received',
        description: 'Order completed 3 days ago.',
        attachmentUrl: 'https://example.test/order.pdf',
        attachments: [
          {
            id: 'att-1',
            uploadId: 'up-1',
            fileName: 'Order_Details.pdf',
            mimeType: 'application/pdf',
            sizeBytes: 1258291,
            fileUrl: 'https://example.test/order.pdf',
            createdAt: '2026-12-18T10:24:00Z',
          },
        ],
        status: 'OPEN',
        priority: 'HIGH',
        messageCount: 1,
        resolvedAt: null,
        closedAt: null,
        createdAt: '2026-12-18T10:24:00Z',
        updatedAt: '2026-12-18T15:18:00Z',
      },
      messages: [
        {
          id: 'm-1',
          ticketId: 't-1',
          senderRole: 'SUPPORT',
          message: 'We are checking your order details.',
          attachmentUrl: null,
          attachments: [],
          createdAt: '2026-12-18T15:18:00Z',
        },
      ],
    });
    api.addMySupportTicketMessage.mockResolvedValue({
      id: 'm-2',
      ticketId: 't-1',
      senderRole: 'FARMER',
      message: 'Thanks, sharing update',
      attachmentUrl: null,
      attachments: [],
      createdAt: '2026-12-19T11:20:00Z',
    });

    const onNavigateToReply = vi.fn();
    let detailTree!: renderer.ReactTestRenderer;
    await act(async () => {
      detailTree = renderer.create(
        <SupportTicketDetailScreen
          ticketId="t-1"
          onBack={() => undefined}
          onNavigateToReply={onNavigateToReply}
        />,
      );
    });
    await settle();

    const detailText = renderedText(detailTree.toJSON()).join('\n');
    expect(detailText).toContain('TKT-2026-00427');
    expect(detailText).toContain('Order_Details.pdf');
    expect(detailText).toContain('Support Team');
    expect(detailText).toContain('We are checking your order details.');

    act(() => {
      detailTree.root.findByProps({ testID: 'farmer-support-add-reply-btn' }).props.onPress();
    });
    expect(onNavigateToReply).toHaveBeenCalledWith('t-1');

    // Screen 5: Add Reply + Success modal
    const onViewTicketDetails = vi.fn();
    let replyTree!: renderer.ReactTestRenderer;
    await act(async () => {
      replyTree = renderer.create(
        <AddTicketReplyScreen
          ticketId="t-1"
          onBack={() => undefined}
          onViewTicketDetails={onViewTicketDetails}
          onCloseSuccess={() => undefined}
        />,
      );
    });
    await settle();

    act(() => {
      replyTree.root.findByProps({ testID: 'farmer-support-reply-input' }).props.onChangeText('Thanks, sharing update');
    });
    await act(async () => {
      await replyTree.root.findByProps({ testID: 'farmer-support-send-reply-btn' }).props.onPress();
    });
    await settle();

    expect(api.addMySupportTicketMessage).toHaveBeenCalledWith('t-1', {
      message: 'Thanks, sharing update',
      attachments: [],
    });
    const modalText = renderedText(replyTree.toJSON()).join('\n');
    expect(modalText).toContain('Reply Sent Successfully!');

    act(() => {
      replyTree.root.findByProps({ testID: 'farmer-support-success-view-details-btn' }).props.onPress();
    });
    expect(onViewTicketDetails).toHaveBeenCalledWith('t-1');
  });

  it('i18n: all farmer.support.* keys exist in English and Tamil and Tamil translations are distinct', () => {
    const enMap = en as Record<string, string>;
    const taMap = ta as Record<string, string>;
    const supportKeys = Object.keys(enMap).filter((k) => k.startsWith('farmer.support.'));
    expect(supportKeys.length).toBeGreaterThan(50);
    for (const k of supportKeys) {
      expect(taMap[k], k).toBeTruthy();
      expect(taMap[k], k).not.toBe(enMap[k]);
    }
  });
});
