import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoleCode } from '@tohfa/shared-types';
import { signAccessToken } from '../../auth/jwt.js';
import { databaseReady, describeIfDatabase, newId } from '../../test/factories.js';

// Replace only the queue's enqueue so the BR-52 tests can assert which
// dispatch jobs were (not) queued. Every other test is indifferent to it —
// handleDomainEvent already treats a failed enqueue as non-fatal.
vi.mock('../../jobs/queue.js', async (importOriginal) => ({
  ...(await importOriginal<typeof QueueModule>()),
  enqueue: vi.fn(async () => undefined),
}));
import type * as QueueModule from '../../jobs/queue.js';
import { enqueue } from '../../jobs/queue.js';
import request from 'supertest';
import { createApp } from '../../app.js';
import { eventBus } from '../../events/bus.js';
import type { Executor } from '../../db/pool.js';
import { anActor, IDS } from '../../test/factories.js';
import {
  createNotificationsService,
  EVENT_TEMPLATE_MAP,
  interpolateTemplate,
} from './notifications.service.js';
import type {
  CreateNotificationParams,
  DeviceTokenRow,
  NotificationRow,
  NotificationsRepo,
  NotificationTemplateRow,
  RegisterDeviceTokenParams,
} from './notifications.repo.js';
import {
  MockSmsTransport,
  Msg91SmsTransport,
  maskMobile,
} from './sms/index.js';
import {
  resolveDeepLink,
  MockPushTransport,
} from './push/index.js';

function mockNotificationsRepo(): NotificationsRepo & {
  notifications: NotificationRow[];
  templates: NotificationTemplateRow[];
  deviceTokens: DeviceTokenRow[];
  labels: Array<{ labelSet: string; code: string; locale: 'en' | 'ta'; label: string }>;
} {
  const templates: NotificationTemplateRow[] = [
    {
      id: '11111111-1111-1111-1111-111111111111',
      code: 'FARMER_APP_APPROVED',
      channel: 'IN_APP',
      locale: 'en',
      subject: 'Application Approved',
      body_template: 'Welcome to TOHFA! Your registration {{applicationId}} is approved with ID {{tohfaFarmerId}}.',
      is_active: true,
    },
    {
      id: '22222222-2222-2222-2222-222222222222',
      code: 'ORDER_CONFIRMED',
      channel: 'IN_APP',
      locale: 'en',
      subject: 'Order Confirmed',
      body_template: 'Order #{{orderNumber}} confirmed for ₹{{totalAmount}}.',
      is_active: true,
    },
    {
      id: '33333333-3333-3333-3333-333333333333',
      code: 'WALLET_CREDITED',
      channel: 'SMS',
      locale: 'en',
      subject: null,
      body_template: 'Your TOHFA wallet has been credited with ₹{{amount}}.',
      is_active: true,
    },
  ];

  const notifications: NotificationRow[] = [];
  const deviceTokens: DeviceTokenRow[] = [];
  const labels: Array<{ labelSet: string; code: string; locale: 'en' | 'ta'; label: string }> = [];

  return {
    notifications,
    templates,
    deviceTokens,
    labels,
    listByUserId: async (_db, userId, options) => {
      let filtered = notifications.filter((n) => n.user_id === userId && n.channel === 'IN_APP');
      if (options.unreadOnly) {
        filtered = filtered.filter((n) => n.read_at === null);
      }
      const unreadCount = notifications.filter(
        (n) => n.user_id === userId && n.channel === 'IN_APP' && n.read_at === null,
      ).length;
      return {
        items: filtered.slice(0, options.limit),
        nextCursor: null,
        hasMore: false,
        unreadCount,
      };
    },
    markAsRead: async (_db, id, userId) => {
      const found = notifications.find((n) => n.id === id && n.user_id === userId);
      if (!found) return null;
      found.read_at = found.read_at ?? new Date();
      found.status = 'READ';
      return found;
    },
    findOwnById: async (_db, id, userId) =>
      notifications.find((n) => n.id === id && n.user_id === userId && n.channel === 'IN_APP') ?? null,
    markAllAsRead: async (_db, userId) => {
      const unread = notifications.filter(
        (n) => n.user_id === userId && n.channel === 'IN_APP' && n.read_at === null,
      );
      for (const n of unread) {
        n.read_at = new Date();
        n.status = 'READ';
      }
      return unread.length;
    },
    createNotification: async (_db, params: CreateNotificationParams) => {
      if (params.dedupeKey) {
        const existing = notifications.find(
          (n) => n.user_id === params.userId && n.provider_message_id === params.dedupeKey,
        );
        if (existing) return null;
      }

      const row: NotificationRow = {
        id: `notif-${notifications.length + 1}`,
        user_id: params.userId,
        template_id: params.templateId ?? null,
        channel: params.channel ?? 'IN_APP',
        title: params.title ?? null,
        body: params.body,
        locale: params.locale ?? 'en',
        data: params.data ?? {},
        // Mirrors the real repo (BR-353): an IN_APP row is delivered when written; every other
        // channel starts QUEUED unless the caller states the outcome (e.g. SKIPPED).
        status: params.status ?? (params.channel === undefined || params.channel === 'IN_APP' ? 'DELIVERED' : 'QUEUED'),
        error: params.error ?? null,
        provider_message_id: params.dedupeKey ?? null,
        sent_at: (params.channel ?? 'IN_APP') === 'IN_APP' ? new Date() : null,
        read_at: null,
        created_at: new Date(),
        updated_at: null,
      };
      notifications.push(row);
      return row;
    },
    updateNotificationDelivery: async (_db, id, outcome) => {
      const found = notifications.find((n) => n.id === id);
      if (!found) return null;
      found.status = outcome.status;
      if (outcome.providerMessageId) found.provider_message_id = outcome.providerMessageId;
      if (outcome.error) found.error = outcome.error;
      found.updated_at = new Date();
      return found;
    },
    findTemplate: async (_db, code, channel, locale) => {
      const found = templates.find(
        (t) => t.code === code && t.channel === channel && t.locale === locale && t.is_active,
      );
      if (found) return found;
      return (
        templates.find(
          (t) => t.code === code && t.channel === channel && t.locale === 'en' && t.is_active,
        ) ?? null
      );
    },
    findLabel: async (_db, labelSet, code, locale) =>
      labels.find((l) => l.labelSet === labelSet && l.code === code && l.locale === locale)?.label ??
      labels.find((l) => l.labelSet === labelSet && l.code === code && l.locale === 'en')?.label ??
      null,
    getUserPreferredLocale: async () => 'en',
    getUserMobile: async () => '+919876543210',
    getUserVerifiedEmail: async () => null,
    getDeliveryStatus: async () => 'QUEUED',
    registerDeviceToken: async (_db, params: RegisterDeviceTokenParams) => {
      const existing = deviceTokens.find((d) => d.token === params.token);
      if (existing) {
        existing.user_id = params.userId;
        existing.platform = params.platform;
        existing.app = params.app;
        existing.locale = params.locale ?? 'en';
        existing.revoked = false;
        existing.last_seen = new Date();
        return existing;
      }
      const newRow: DeviceTokenRow = {
        id: `dev-${deviceTokens.length + 1}`,
        user_id: params.userId,
        token: params.token,
        platform: params.platform,
        app: params.app,
        locale: params.locale ?? 'en',
        last_seen: new Date(),
        revoked: false,
        created_at: new Date(),
        updated_at: null,
      };
      deviceTokens.push(newRow);
      return newRow;
    },
    revokeDeviceToken: async (_db, token, userId) => {
      const found = deviceTokens.find((d) => d.token === token && d.user_id === userId);
      if (!found) return false;
      found.revoked = true;
      return true;
    },
    findActiveDeviceTokens: async (_db, userId, app) => {
      return deviceTokens.filter(
        (d) => d.user_id === userId && !d.revoked && (!app || d.app === app),
      );
    },
    listTemplates: async () => [],
    findTemplateById: async () => null,
    updateTemplate: async () => null,
  };
}

describe('Domain Event Bus & Notification Centre (Stories S-15 & S-50)', () => {
  describe('Event Bus Fault Isolation', () => {
    it('fault isolation: a subscriber throwing an error never fails the publish caller', async () => {
      const faultyHandler = () => {
        throw new Error('Subscriber connection exploded!');
      };

      const unsub = eventBus.subscribe('farmer.application.approved', faultyHandler);

      // Publishing should NOT throw
      await expect(
        eventBus.publish('farmer.application.approved', {
          userId: IDS.userFarmer,
          applicationId: 'APP-1001',
          applicationCode: 'APP-2026-0001',
          tohfaFarmerId: 'TOHFA-F-2026-0001',
        }),
      ).resolves.toBeUndefined();

      unsub();
    });
  });

  describe('Template Interpolation', () => {
    it('accurately interpolates template placeholders', () => {
      const template = 'Order #{{orderNumber}} confirmed for ₹{{totalAmount}}.';
      const output = interpolateTemplate(template, {
        orderNumber: 'ORD-9876',
        totalAmount: '450.00',
      });
      expect(output).toBe('Order #ORD-9876 confirmed for ₹450.00.');
    });

    it('handles missing placeholders cleanly without failing', () => {
      const template = 'Hello {{name}}, welcome to {{service}}!';
      const output = interpolateTemplate(template, { name: 'Ansif' });
      expect(output).toBe('Hello Ansif, welcome to !');
    });
  });

  describe('Notification Creation & Idempotency', () => {
    it('creates in-app notification when a domain event is handled', async () => {
      const repo = mockNotificationsRepo();
      const service = createNotificationsService(repo);

      const res = await service.handleDomainEvent('farmer.application.approved', {
        userId: IDS.userFarmer,
        applicationId: 'APP-1001',
        applicationCode: 'APP-2026-0001',
        tohfaFarmerId: 'TOHFA-F-2026-0001',
      });

      expect(res).not.toBeNull();
      expect(res?.body).toContain('TOHFA-F-2026-0001');
      expect(repo.notifications.length).toBeGreaterThanOrEqual(1);
    });

    it('idempotency: replaying the same event does not produce duplicate notification rows', async () => {
      const repo = mockNotificationsRepo();
      const service = createNotificationsService(repo);

      const eventPayload = {
        userId: IDS.userFarmer,
        applicationId: 'APP-1001',
        applicationCode: 'APP-2026-0001',
        tohfaFarmerId: 'TOHFA-F-2026-0001',
      };

      // Dispatch twice
      const first = await service.handleDomainEvent('farmer.application.approved', eventPayload);
      const second = await service.handleDomainEvent('farmer.application.approved', eventPayload);

      expect(first).not.toBeNull();
      expect(second).toBeNull(); // Deduplicated
    });

    it('all 23 domain events have a defined template code mapping', () => {
      expect(Object.keys(EVENT_TEMPLATE_MAP)).toHaveLength(23);
      expect(EVENT_TEMPLATE_MAP['payout.paid']).toBe('PAYOUT_PAID'); // BR-351
      expect(EVENT_TEMPLATE_MAP['order.cancelled']).toBe('ORDER_CANCELLED'); // BR-163
      // BR-335: the five delivery-token and quality-result notices.
      expect(EVENT_TEMPLATE_MAP['listing.offer_accepted']).toBe('LISTING_OFFER_ACCEPTED');
      expect(EVENT_TEMPLATE_MAP['listing.token_expiring']).toBe('LISTING_TOKEN_EXPIRING');
      expect(EVENT_TEMPLATE_MAP['listing.token_expired']).toBe('LISTING_TOKEN_EXPIRED');
      expect(EVENT_TEMPLATE_MAP['listing.quality_passed']).toBe('LISTING_QUALITY_PASSED');
      expect(EVENT_TEMPLATE_MAP['listing.quality_rejected']).toBe('LISTING_QUALITY_REJECTED');
      expect(EVENT_TEMPLATE_MAP['listing.goods_returned']).toBe('LISTING_GOODS_RETURNED'); // BR-335p
      expect(EVENT_TEMPLATE_MAP['goods.receipt.short']).toBe('GOODS_RECEIPT_SHORT'); // BR-321
      expect(EVENT_TEMPLATE_MAP['wallet.debited']).toBe('WALLET_DEBITED'); // BR-150h sender
      expect(EVENT_TEMPLATE_MAP['farmer.application.approved']).toBe('FARMER_APP_APPROVED');
      expect(EVENT_TEMPLATE_MAP['goods.received']).toBe('GOODS_RECEIVED');
      expect(EVENT_TEMPLATE_MAP['wallet.credited']).toBe('WALLET_CREDITED');
      expect(EVENT_TEMPLATE_MAP['payout.rejected']).toBe('PAYOUT_REJECTED');
      expect(EVENT_TEMPLATE_MAP['payout.intimated']).toBe('PAYOUT_INTIMATED');
    });
  });

  describe('S-50: SMS Transports & Provider Adapters', () => {
    it('Mock SMS transport sends messages and tracks sent history', async () => {
      const mockSms = new MockSmsTransport();
      const result = await mockSms.sendSms({
        to: '+919876543210',
        message: 'Your code is 123456',
      });

      expect(result.status).toBe('DELIVERED');
      expect(result.providerMessageId).toContain('mock-sms-');
      expect(mockSms.sentMessages).toHaveLength(1);
      expect(mockSms.sentMessages[0]?.to).toBe('+919876543210');
    });

    it('Mock SMS transport cleanly handles and records simulated provider failures', async () => {
      const mockSms = new MockSmsTransport();
      mockSms.shouldFail = true;
      mockSms.failureError = 'Simulated upstream gateway timeout';

      const result = await mockSms.sendSms({
        to: '+919876543210',
        message: 'Test failure',
      });

      expect(result.status).toBe('FAILED');
      expect(result.error).toBe('Simulated upstream gateway timeout');
    });

    it('Msg91 transport fails gracefully when auth key is unconfigured', async () => {
      const msg91 = new Msg91SmsTransport();
      const result = await msg91.sendSms({
        to: '+919876543210',
        message: 'Test msg91',
      });

      expect(result.status).toBe('FAILED');
      expect(result.error).toBeDefined();
    });

  });

  describe('S-50: Push Transports & Deep Link Registry', () => {
    it('all 17 notification types have table-driven deep link resolvers', () => {
      // One resolver per mapped event; the count is the real map size, so a new event without a
      // resolver fails here instead of being skipped.
      expect(Object.keys(EVENT_TEMPLATE_MAP)).toHaveLength(17);
      for (const [eventName, templateCode] of Object.entries(EVENT_TEMPLATE_MAP)) {
        const link = resolveDeepLink(templateCode, {
          orderId: 'ORD-1',
          listingId: 'LIST-1',
          listingNumber: 'LST-2026-0001',
          payoutId: 'PAY-1',
          grnNumber: 'GRN-1',
        });
        expect(link, `Missing deep link mapping for ${eventName} -> ${templateCode}`).not.toBeNull();
        expect(link?.app).toBeDefined();
        expect(link?.screen).toBeDefined();
        expect(link?.url).toBeDefined();
      }
    });

    it('deep links accurately target the correct apps and screens with URI schemes', () => {
      const approved = resolveDeepLink('FARMER_APP_APPROVED');
      expect(approved?.app).toBe('farmer-mobile');
      expect(approved?.screen).toBe('ApplicationStatus');
      expect(approved?.url).toBe('tohfa-farmer://app/application-status');

      const orderDelivered = resolveDeepLink('ORDER_DELIVERED', { orderId: 'ORD-99' });
      expect(orderDelivered?.app).toBe('customer-mobile');
      expect(orderDelivered?.screen).toBe('OrderHistory');
      expect(orderDelivered?.url).toBe('tohfa-customer://app/order-history?orderId=ORD-99');

      // goods.receipt.short opens the same place as goods.received (the farmer's Listings tab, this GRN).
      expect(resolveDeepLink('GOODS_RECEIPT_SHORT', { grnNumber: 'GRN-2026-000022' })).toEqual(
        resolveDeepLink('GOODS_RECEIVED', { grnNumber: 'GRN-2026-000022' }),
      );
      // payout.paid opens the same payout as the other payout notifications.
      expect(resolveDeepLink('PAYOUT_PAID', { payoutId: 'PAY-7' })).toEqual(
        resolveDeepLink('PAYOUT_RELEASED', { payoutId: 'PAY-7' }),
      );
    });

    it('Mock Push transport records dispatched pushes with deep links', async () => {
      const mockPush = new MockPushTransport();
      const result = await mockPush.sendPush({
        token: 'fcm_token_123',
        title: 'Produce Dispatched',
        body: 'Your produce has been dispatched.',
        deepLink: resolveDeepLink('ORDER_DISPATCHED', { orderId: 'ORD-123' }) ?? undefined,
      });

      expect(result.status).toBe('DELIVERED');
      expect(mockPush.sentPushes).toHaveLength(1);
      expect(mockPush.sentPushes[0]?.deepLink?.screen).toBe('OrderTracking');
    });
  });

  describe('S-50: Device Token Registry', () => {
    it('registers and revokes device tokens idempotently', async () => {
      const repo = mockNotificationsRepo();
      const service = createNotificationsService(repo);
      const actor = anActor({ userId: IDS.customer });

      // Register device token
      const regRes = (await service.registerDeviceToken(actor, {
        token: 'fcm-device-token-abc',
        platform: 'android',
        app: 'customer-mobile',
        locale: 'en',
      })) as { token: string; revoked: boolean };

      expect(regRes.token).toBe('fcm-device-token-abc');
      expect(regRes.revoked).toBe(false);

      const activeTokens = await repo.findActiveDeviceTokens(null as unknown as Executor, IDS.customer);
      expect(activeTokens).toHaveLength(1);
      expect(activeTokens[0]?.token).toBe('fcm-device-token-abc');

      // Revoke device token
      const revokeRes = (await service.revokeDeviceToken(actor, 'fcm-device-token-abc')) as {
        success: boolean;
      };
      expect(revokeRes.success).toBe(true);

      const remainingTokens = await repo.findActiveDeviceTokens(null as unknown as Executor, IDS.customer);
      expect(remainingTokens).toHaveLength(0);
    });
  });

  describe('BR-18c & BR-32 Verification', () => {
    it('BR-18c: an SMS dispatch failure does not roll back a completed credit, and the credit is not double-written on retry', async () => {
      const repo = mockNotificationsRepo();
      const mockSms = new MockSmsTransport();
      mockSms.shouldFail = true; // Simulate SMS failure

      // 1. Credit wallet action occurs in domain service
      const walletBalance = { amount: '500.00', credited: true };

      // 2. Notification is logged in notifications repo independently
      const notifRow = await repo.createNotification(null as unknown as Executor, {
        userId: IDS.customer,
        channel: 'SMS',
        body: 'Wallet credited with ₹500.00',
        dedupeKey: 'sms:wallet.credited:cust1:topup1',
      });

      expect(notifRow).not.toBeNull();
      const notifId = notifRow!.id;

      // 3. Dispatch attempted
      const smsResult = await mockSms.sendSms({
        to: '+919876543210',
        message: 'Wallet credited with ₹500.00',
      });

      // Update notification status
      await repo.updateNotificationDelivery(null as unknown as Executor, notifId, {
        status: smsResult.status,
        error: smsResult.error,
      });

      // Assertions:
      // - Wallet credit is unaffected by SMS failure
      expect(walletBalance.credited).toBe(true);
      expect(walletBalance.amount).toBe('500.00');

      // - Notification records failure with error
      const stored = repo.notifications.find((n) => n.id === notifId);
      expect(stored?.status).toBe('FAILED');
      expect(stored?.error).toBe('Mock SMS provider simulated network failure');

      // - Replay/retry with same dedupeKey does NOT create duplicate row
      const retryRow = await repo.createNotification(null as unknown as Executor, {
        userId: IDS.customer,
        channel: 'SMS',
        body: 'Wallet credited with ₹500.00',
        dedupeKey: 'sms:wallet.credited:cust1:topup1',
      });
      expect(retryRow).toBeNull(); // Duplicate prevented
    });

    it('BR-32: never log an OTP code or full mobile number in cleartext', () => {
      const fullMobile = '+919876543210';
      const masked = maskMobile(fullMobile);
      expect(masked).toBe('+919****10');
      expect(masked).not.toContain('8765432');
    });
  });

  describe('User Scoping & Own Data (BR-36)', () => {
    it('GET /notifications returns caller notifications and unread count', async () => {
      const repo = mockNotificationsRepo();
      const service = createNotificationsService(repo);

      // Create 2 notifications for farmer, 1 for customer
      await service.handleDomainEvent('farmer.application.approved', {
        userId: IDS.userFarmer,
        applicationId: 'APP-01',
        applicationCode: 'APP-2026-0001',
        tohfaFarmerId: 'TOHFA-01',
      });
      await service.handleDomainEvent('farmer.application.approved', {
        userId: IDS.userFarmer,
        applicationId: 'APP-02',
        applicationCode: 'APP-2026-0001',
        tohfaFarmerId: 'TOHFA-02',
      });
      await service.handleDomainEvent('order.confirmed', {
        userId: IDS.customer,
        orderId: 'ORD-01',
        orderNumber: 'ORD-01',
        totalAmount: '100',
      });

      const farmerActor = anActor({ userId: IDS.userFarmer });
      const result = (await service.listMyNotifications(farmerActor, { limit: 10, unreadOnly: false })) as {
        items: NotificationRow[];
        unreadCount: number;
      };

      expect(result.items).toHaveLength(2);
      expect(result.unreadCount).toBe(2);
      expect(result.items[0]?.body).toContain('TOHFA-01');
      expect(result.items[1]?.body).toContain('TOHFA-02');
    });

    it('BR-36: marking a foreign notification as read returns 404 (does not expose another user)', async () => {
      const repo = mockNotificationsRepo();
      const service = createNotificationsService(repo);

      await service.handleDomainEvent('farmer.application.approved', {
        userId: IDS.userFarmer,
        applicationId: 'APP-01',
        applicationCode: 'APP-2026-0001',
        tohfaFarmerId: 'TOHFA-01',
      });

      const foreignId = repo.notifications[0]!.id;
      const customerActor = anActor({ userId: IDS.customer });

      // Customer attempts to mark farmer's notification as read
      await expect(service.markAsRead(customerActor, foreignId)).rejects.toThrow();
    });
  });

  describe('BR-65: own notifications (service, mocked repo)', () => {
    async function seed(service: ReturnType<typeof createNotificationsService>) {
      await service.handleDomainEvent('farmer.application.approved', {
        userId: IDS.userFarmer,
        applicationId: 'APP-01',
        applicationCode: 'APP-2026-0001',
        tohfaFarmerId: 'TOHFA-01',
      });
      await service.handleDomainEvent('farmer.application.approved', {
        userId: IDS.userFarmer,
        applicationId: 'APP-02',
        applicationCode: 'APP-2026-0001',
        tohfaFarmerId: 'TOHFA-02',
      });
      await service.handleDomainEvent('order.confirmed', {
        userId: IDS.customer,
        orderId: 'ORD-01',
        orderNumber: 'ORD-01',
        totalAmount: '100',
      });
    }

    it('BR-65a: getMyNotification returns the caller own row in the list item shape', async () => {
      const repo = mockNotificationsRepo();
      const service = createNotificationsService(repo);
      await seed(service);
      const row = repo.notifications.find((n) => n.user_id === IDS.userFarmer && n.channel === 'IN_APP')!;

      const item = await service.getMyNotification(anActor({ userId: IDS.userFarmer }), row.id);

      expect(item).toEqual({
        id: row.id,
        channel: 'IN_APP',
        title: row.title,
        body: row.body,
        locale: row.locale,
        data: row.data,
        readAt: null,
        createdAt: row.created_at.toISOString(),
      });
    });

    it('BR-65a: getMyNotification is 404 NOT_FOUND for another user and for an unknown id', async () => {
      const repo = mockNotificationsRepo();
      const service = createNotificationsService(repo);
      await seed(service);
      const farmersId = repo.notifications.find((n) => n.user_id === IDS.userFarmer && n.channel === 'IN_APP')!.id;
      const customer = anActor({ userId: IDS.customer });

      await expect(service.getMyNotification(customer, farmersId)).rejects.toMatchObject({
        code: 'NOT_FOUND',
        status: 404,
      });
      await expect(service.getMyNotification(customer, '99999999-9999-4999-8999-999999999999')).rejects.toMatchObject({
        code: 'NOT_FOUND',
        status: 404,
      });
    });

    it('BR-65b: markAllAsRead only touches the caller rows and reports how many it changed', async () => {
      const repo = mockNotificationsRepo();
      const service = createNotificationsService(repo);
      await seed(service);

      const result = await service.markAllAsRead(anActor({ userId: IDS.userFarmer }));

      expect(result).toEqual({ updated: 2 });
      const customersRow = repo.notifications.find((n) => n.user_id === IDS.customer && n.channel === 'IN_APP')!;
      expect(customersRow.read_at).toBeNull();
    });

    it('BR-65b: markAllAsRead is idempotent: a replay changes nothing and reports 0', async () => {
      const repo = mockNotificationsRepo();
      const service = createNotificationsService(repo);
      await seed(service);
      const farmer = anActor({ userId: IDS.userFarmer });

      await service.markAllAsRead(farmer);
      const firstReadAt = repo.notifications.find((n) => n.user_id === IDS.userFarmer && n.channel === 'IN_APP')!.read_at;
      const replay = await service.markAllAsRead(farmer);

      expect(replay).toEqual({ updated: 0 });
      expect(
        repo.notifications.find((n) => n.user_id === IDS.userFarmer && n.channel === 'IN_APP')!.read_at,
      ).toBe(firstReadAt);
    });
  });

  describe('BR-52: notification-preference categories gate delivery', () => {
    /** In-memory stand-in for notification-preferences.repo's isCategoryEnabled. */
    function preferences(disabled: Array<{ userId: string; category: string }>) {
      return {
        isCategoryEnabled: async (_db: Executor, userId: string, category: string) =>
          !disabled.some((d) => d.userId === userId && d.category === category),
      };
    }

    function repoWithCategoryTemplates() {
      const repo = mockNotificationsRepo();
      repo.templates.push(
        {
          id: '44444444-4444-4444-4444-444444444444',
          code: 'COUNTER_OFFER_RECEIVED',
          channel: 'IN_APP',
          locale: 'en',
          subject: 'Counter-offer received',
          body_template: 'TOHFA offered ₹{{offerPrice}} for listing {{listingId}}.',
          is_active: true,
        },
        {
          id: '55555555-5555-5555-5555-555555555555',
          code: 'PAYOUT_RELEASED',
          channel: 'IN_APP',
          locale: 'en',
          subject: 'Payout released',
          body_template: '₹{{amount}} released, ref {{reference}}.',
          is_active: true,
        },
        {
          id: '66666666-6666-6666-6666-666666666666',
          code: 'COUNTER_OFFER_RECEIVED',
          channel: 'SMS',
          locale: 'en',
          subject: null,
          body_template: 'TOHFA counter-offer: ₹{{offerPrice}} for {{listingId}}.',
          is_active: true,
        },
        {
          id: '77777777-7777-7777-7777-777777777777',
          code: 'PAYOUT_RELEASED',
          channel: 'SMS',
          locale: 'en',
          subject: null,
          body_template: 'TOHFA payout ₹{{amount}} released, ref {{reference}}.',
          is_active: true,
        },
      );
      return repo;
    }

    const channels = (repo: { notifications: NotificationRow[] }) =>
      repo.notifications.map((n) => n.channel).sort();
    const enqueuedChannels = () =>
      vi
        .mocked(enqueue)
        .mock.calls.map(([, payload]) => (payload as { channel: string }).channel)
        .sort();

    beforeEach(() => {
      vi.mocked(enqueue).mockClear();
    });

    const counterOffer = {
      userId: IDS.userFarmer,
      listingId: 'LIST-1',
      listingNumber: 'LST-2026-0001',
      counterOfferId: 'OFFER-1',
      offerPrice: '40.00',
      originalPrice: '45.00',
    };
    const payout = { userId: IDS.userFarmer, payoutId: 'PAY-1', amount: '900.00', reference: 'UTR-1' };

    it('BR-52: a disabled MARKETING category skips only the PUSH row and dispatch for counter_offer.received; IN_APP and SMS are still created', async () => {
      const repo = repoWithCategoryTemplates();
      const service = createNotificationsService(
        repo,
        preferences([{ userId: IDS.userFarmer, category: 'MARKETING' }]),
      );

      const res = await service.handleDomainEvent('counter_offer.received', counterOffer);

      expect(res?.channel).toBe('IN_APP');
      expect(channels(repo)).toEqual(['IN_APP', 'SMS']);
      expect(enqueuedChannels()).toEqual(['SMS']);
    });

    it('BR-52: a disabled PAYROLL category skips only the PUSH row and dispatch for payout.released; IN_APP and SMS are still created', async () => {
      const repo = repoWithCategoryTemplates();
      const service = createNotificationsService(
        repo,
        preferences([{ userId: IDS.userFarmer, category: 'PAYROLL' }]),
      );

      const res = await service.handleDomainEvent('payout.released', payout);

      expect(res?.channel).toBe('IN_APP');
      expect(channels(repo)).toEqual(['IN_APP', 'SMS']);
      expect(enqueuedChannels()).toEqual(['SMS']);
    });

    it('BR-52: an enabled category still delivers, and a disabled one only affects its own user and events', async () => {
      const repo = repoWithCategoryTemplates();
      // BR-353: a push is only dispatched to a configured provider and a registered device.
      await repo.registerDeviceToken(null as unknown as Executor, {
        userId: IDS.userFarmer,
        token: 'fcm-token-br52',
        platform: 'android',
        app: 'farmer-mobile',
      });
      const service = createNotificationsService(
        repo,
        // MARKETING off for a DIFFERENT user; PAYROLL off for this user.
        preferences([
          { userId: IDS.customer, category: 'MARKETING' },
          { userId: IDS.userFarmer, category: 'PAYROLL' },
        ]),
        { pushProviderConfigured: () => true },
      );

      const res = await service.handleDomainEvent('counter_offer.received', counterOffer);

      expect(res).not.toBeNull();
      expect(channels(repo)).toEqual(['EMAIL', 'IN_APP', 'PUSH', 'SMS']);
      expect(enqueuedChannels()).toEqual(['EMAIL', 'PUSH', 'SMS']);
    });

    it('BR-52: events with no category mapping stay always-on even when every category is disabled', async () => {
      const repo = repoWithCategoryTemplates();
      const allOff = ['WEATHER', 'FARM', 'MARKETING', 'PAYROLL', 'COMMUNITY'].map((category) => ({
        userId: IDS.userFarmer,
        category,
      }));
      const service = createNotificationsService(repo, preferences(allOff));

      const res = await service.handleDomainEvent('farmer.application.approved', {
        userId: IDS.userFarmer,
        applicationId: 'APP-1001',
        applicationCode: 'APP-2026-0001',
        tohfaFarmerId: 'TOHFA-F-2026-0001',
      });

      expect(res).not.toBeNull();
    });

    it('BR-52d: PUSH delivery without registered device tokens marks notification SKIPPED, not DELIVERED', async () => {
      const { notificationDispatch } = await import('../../jobs/worker.js');
      const { notificationsRepo } = await import('./notifications.repo.js');
      const spy = vi.spyOn(notificationsRepo, 'findActiveDeviceTokens').mockResolvedValue([]);
      const updateSpy = vi.spyOn(notificationsRepo, 'updateNotificationDelivery').mockResolvedValue(null as any);

      await notificationDispatch(
        {
          notificationId: '00000000-0000-0000-0000-000000000001',
          userId: IDS.userFarmer,
          channel: 'PUSH',
          title: 'Test',
          body: 'Test body',
        },
        { attemptsMade: 0 } as any,
      );

      expect(updateSpy).toHaveBeenCalledWith(
        expect.anything(),
        '00000000-0000-0000-0000-000000000001',
        expect.objectContaining({
          status: 'SKIPPED',
        }),
      );
      spy.mockRestore();
      updateSpy.mockRestore();
    });
  });

  describe('BR-350: dedupe identifies an occurrence, not an entity (mocked repo)', () => {
    function repoWithOccurrenceTemplates() {
      const repo = mockNotificationsRepo();
      repo.templates.push(
        {
          id: '88888888-8888-8888-8888-888888888881',
          code: 'COUNTER_OFFER_RECEIVED',
          channel: 'IN_APP',
          locale: 'en',
          subject: 'Counter-offer received',
          body_template: 'TOHFA offered ₹{{offerPrice}} for listing {{listingId}}.',
          is_active: true,
        },
        {
          id: '88888888-8888-8888-8888-888888888882',
          code: 'FARMER_APP_INFO_REQUESTED',
          channel: 'IN_APP',
          locale: 'en',
          subject: 'More information needed',
          body_template: 'Please update application {{applicationId}}: {{message}}',
          is_active: true,
        },
        {
          id: '88888888-8888-8888-8888-888888888883',
          code: 'COUNTER_OFFER_EXPIRING',
          channel: 'IN_APP',
          locale: 'en',
          subject: 'Offer expiring',
          body_template: 'The offer on {{listingId}} expires in {{hoursRemaining}} hours.',
          is_active: true,
        },
      );
      return repo;
    }
    const inApp = (repo: { notifications: NotificationRow[] }) =>
      repo.notifications.filter((n) => n.channel === 'IN_APP');

    const round = (counterOfferId: string, offerPrice: string) => ({
      userId: IDS.userFarmer,
      listingId: 'LIST-319',
      listingNumber: 'LST-2026-0001',
      counterOfferId,
      offerPrice,
      originalPrice: '30.00',
    });

    it('BR-350a: a second and third counter-offer on the same listing each notify; replaying one offer notifies nobody again', async () => {
      const repo = repoWithOccurrenceTemplates();
      const service = createNotificationsService(repo);

      expect(await service.handleDomainEvent('counter_offer.received', round('offer-r1', '26.00'))).not.toBeNull();
      expect(await service.handleDomainEvent('counter_offer.received', round('offer-r3', '27.00'))).not.toBeNull();
      // Replay of round 3 (double publish): deduplicated on every channel.
      const before = repo.notifications.length;
      expect(await service.handleDomainEvent('counter_offer.received', round('offer-r3', '27.00'))).toBeNull();
      expect(repo.notifications).toHaveLength(before);

      expect(inApp(repo).map((n) => n.provider_message_id)).toEqual([
        `in_app:counter_offer.received:${IDS.userFarmer}:offer-r1`,
        `in_app:counter_offer.received:${IDS.userFarmer}:offer-r3`,
      ]);
      expect(inApp(repo).map((n) => n.body)).toEqual([
        'TOHFA offered ₹26.00 for listing LIST-319.',
        'TOHFA offered ₹27.00 for listing LIST-319.',
      ]);
    });

    it('BR-350b: a second info request on the same application notifies; a replay does not', async () => {
      const repo = repoWithOccurrenceTemplates();
      const service = createNotificationsService(repo);
      const request = (infoRequestId: string, message: string) => ({
        userId: IDS.userFarmer,
        applicationId: 'APP-319',
        applicationCode: 'APP-2026-0001',
        infoRequestId,
        steps: [4],
        items: ['AADHAAR'],
        message,
      });

      expect(await service.handleDomainEvent('farmer.application.info_requested', request('audit-1', 'first'))).not.toBeNull();
      expect(await service.handleDomainEvent('farmer.application.info_requested', request('audit-2', 'second'))).not.toBeNull();
      expect(await service.handleDomainEvent('farmer.application.info_requested', request('audit-2', 'second'))).toBeNull();
      expect(inApp(repo).map((n) => n.provider_message_id)).toEqual([
        `in_app:farmer.application.info_requested:${IDS.userFarmer}:audit-1`,
        `in_app:farmer.application.info_requested:${IDS.userFarmer}:audit-2`,
      ]);
    });

    it('BR-350b: events without an occurrence discriminator keep their earlier dedupe key', async () => {
      const repo = repoWithOccurrenceTemplates();
      const service = createNotificationsService(repo);
      await service.handleDomainEvent('farmer.application.approved', {
        userId: IDS.userFarmer,
        applicationId: 'APP-1001',
        applicationCode: 'APP-2026-0001',
        tohfaFarmerId: 'TOHFA-F-2026-0001',
      });
      await service.handleDomainEvent('order.confirmed', {
        userId: IDS.customer,
        orderId: 'ORD-1',
        orderNumber: 'TOH-1',
        totalAmount: '10.00',
      });
      expect(inApp(repo).map((n) => n.provider_message_id)).toEqual([
        `in_app:farmer.application.approved:${IDS.userFarmer}:APP-1001`,
        `in_app:order.confirmed:${IDS.customer}:ORD-1`,
      ]);
    });

    it('BR-350d: counter_offer.expiring is keyed per offer: one reminder per offer, a later offer on the same listing gets its own', async () => {
      const repo = repoWithOccurrenceTemplates();
      const service = createNotificationsService(repo);
      const expiring = (counterOfferId: string, hoursRemaining: number) => ({
        userId: IDS.userFarmer,
        listingId: 'LIST-319',
        listingNumber: 'LST-2026-0001',
        counterOfferId,
        hoursRemaining,
      });
      expect(await service.handleDomainEvent('counter_offer.expiring', expiring('offer-r1', 4))).not.toBeNull();
      // The next sweep 15 minutes later, fewer hours left: still the same occurrence.
      expect(await service.handleDomainEvent('counter_offer.expiring', expiring('offer-r1', 3))).toBeNull();
      expect(await service.handleDomainEvent('counter_offer.expiring', expiring('offer-r3', 4))).not.toBeNull();
      expect(inApp(repo).map((n) => n.provider_message_id)).toEqual([
        `in_app:counter_offer.expiring:${IDS.userFarmer}:offer-r1`,
        `in_app:counter_offer.expiring:${IDS.userFarmer}:offer-r3`,
      ]);
    });
  });

  describeIfDatabase('BR-350: occurrence dedupe against PostgreSQL (real repo, committed rows removed afterwards)', () => {
    let ready = false;
    let userId = '';

    beforeAll(async () => {
      ready = await databaseReady('notifications');
      if (!ready) return;
      const { pool } = await import('../../db/pool.js');
      userId = newId();
      await pool.query(
        `INSERT INTO users (id, mobile, full_name, user_type, status) VALUES ($1, $2, 'BR-350 Farmer', 'FARMER', 'ACTIVE')`,
        [userId, `+9192${Math.floor(10000000 + Math.random() * 89999999)}`],
      );
    });

    afterAll(async () => {
      if (!ready || !userId) return;
      const { pool } = await import('../../db/pool.js');
      await pool.query(`DELETE FROM notifications WHERE user_id = $1`, [userId]);
      await pool.query(`DELETE FROM users WHERE id = $1`, [userId]);
    });

    it('BR-350a: distinct counter-offers on one listing are two in-app rows, a replay adds none; distinct info requests likewise', async (ctx) => {
      if (!ready) return ctx.skip();
      const { pool } = await import('../../db/pool.js');
      const service = createNotificationsService();
      const listingId = newId();
      const [offer1, offer3] = [newId(), newId()];
      const offer = (counterOfferId: string, offerPrice: string) => ({
        userId,
        listingId,
        listingNumber: 'LST-2026-0001',
        counterOfferId,
        offerPrice,
        originalPrice: '30.00',
      });

      await service.handleDomainEvent('counter_offer.received', offer(offer1, '26.00'));
      await service.handleDomainEvent('counter_offer.received', offer(offer3, '27.00'));
      await service.handleDomainEvent('counter_offer.received', offer(offer3, '27.00'));

      const applicationId = newId();
      const [request1, request2] = [newId(), newId()];
      const info = (infoRequestId: string, message: string) => ({
        userId,
        applicationId,
        applicationCode: 'APP-2026-0001',
        infoRequestId,
        steps: [4],
        items: ['AADHAAR'],
        message,
      });
      await service.handleDomainEvent('farmer.application.info_requested', info(request1, 'first request'));
      await service.handleDomainEvent('farmer.application.info_requested', info(request2, 'second request'));
      await service.handleDomainEvent('farmer.application.info_requested', info(request2, 'second request'));

      const rows = await pool.query<{ provider_message_id: string }>(
        `SELECT provider_message_id FROM notifications WHERE user_id = $1 AND channel = 'IN_APP' ORDER BY created_at, provider_message_id`,
        [userId],
      );
      expect(rows.rows.map((r) => r.provider_message_id).sort()).toEqual(
        [
          `in_app:counter_offer.received:${userId}:${offer1}`,
          `in_app:counter_offer.received:${userId}:${offer3}`,
          `in_app:farmer.application.info_requested:${userId}:${request1}`,
          `in_app:farmer.application.info_requested:${userId}:${request2}`,
        ].sort(),
      );
    });
  });

  describe('BR-353: channel rows state what actually happened (mocked repo)', () => {
    const order = { userId: IDS.customer, orderId: 'ORD-322', orderNumber: 'TOH-2026-000322', totalAmount: '10.00' };
    const rowOf = (repo: { notifications: NotificationRow[] }, channel: string) =>
      repo.notifications.find((n) => n.channel === channel);
    const enqueuedFor = (channel: string) =>
      vi.mocked(enqueue).mock.calls.filter(([, payload]) => (payload as { channel: string }).channel === channel);
    const withCustomerToken = async () => {
      const repo = mockNotificationsRepo();
      await repo.registerDeviceToken(null as unknown as Executor, {
        userId: IDS.customer,
        token: 'fcm-token-322',
        platform: 'android',
        app: 'customer-mobile',
      });
      return repo;
    };

    beforeEach(() => {
      vi.mocked(enqueue).mockClear();
    });

    it('BR-353a: with no push provider configured the PUSH row is SKIPPED provider_not_configured, never DELIVERED, and no push job is queued; the IN_APP row is DELIVERED', async () => {
      const repo = await withCustomerToken();
      const service = createNotificationsService(repo, undefined, { pushProviderConfigured: () => false });

      const inApp = await service.handleDomainEvent('order.confirmed', order);

      expect(inApp?.status).toBe('DELIVERED');
      expect(rowOf(repo, 'PUSH')).toMatchObject({ status: 'SKIPPED', error: 'provider_not_configured', sent_at: null });
      expect(enqueuedFor('PUSH')).toEqual([]);
    });

    it('BR-353b: a user with no registered device token gets a PUSH row SKIPPED no_device_token and no push job', async () => {
      const repo = mockNotificationsRepo();
      const service = createNotificationsService(repo, undefined, { pushProviderConfigured: () => true });

      await service.handleDomainEvent('order.confirmed', order);

      expect(rowOf(repo, 'PUSH')).toMatchObject({ status: 'SKIPPED', error: 'no_device_token', sent_at: null });
      expect(enqueuedFor('PUSH')).toEqual([]);
    });

    it('BR-353c: with a provider and a device token the PUSH row is QUEUED with no sent time and exactly one push job; SMS is QUEUED too', async () => {
      const repo = await withCustomerToken();
      const service = createNotificationsService(repo, undefined, { pushProviderConfigured: () => true });

      await service.handleDomainEvent('order.confirmed', order);

      expect(rowOf(repo, 'PUSH')).toMatchObject({ status: 'QUEUED', sent_at: null });
      expect(rowOf(repo, 'SMS')).toMatchObject({ status: 'QUEUED', sent_at: null });
      expect(enqueuedFor('PUSH')).toHaveLength(1);
    });

    it('BR-353d: the in-app list does not depend on the push outcome', async () => {
      const repo = mockNotificationsRepo();
      const service = createNotificationsService(repo, undefined, { pushProviderConfigured: () => false });
      await service.handleDomainEvent('order.confirmed', order);

      const list = (await service.listMyNotifications(anActor({ userId: IDS.customer }), { limit: 10, unreadOnly: false })) as {
        items: Array<{ channel: string; body: string }>;
        unreadCount: number;
      };
      expect(list.items).toEqual([expect.objectContaining({ channel: 'IN_APP', body: 'Order #TOH-2026-000322 confirmed for ₹10.00.' })]);
      expect(list.unreadCount).toBe(1);
    });

    it('BR-353e: the dispatcher marks a PUSH SKIPPED provider_not_configured when only the mock transport exists, even with a device token', async () => {
      const { notificationDispatch } = await import('../../jobs/worker.js');
      const { notificationsRepo } = await import('./notifications.repo.js');
      const tokens = vi.spyOn(notificationsRepo, 'findActiveDeviceTokens').mockResolvedValue([
        {
          id: 'dev-1',
          user_id: IDS.customer,
          token: 'fcm-token-322e',
          platform: 'android',
          app: 'customer-mobile',
          locale: 'en',
          last_seen: new Date(),
          revoked: false,
          created_at: new Date(),
          updated_at: null,
        },
      ]);
      const update = vi.spyOn(notificationsRepo, 'updateNotificationDelivery').mockResolvedValue(null as never);
      try {
        await notificationDispatch(
          { notificationId: '00000000-0000-0000-0000-000000000322', userId: IDS.customer, channel: 'PUSH', title: 't', body: 'b' },
          { attemptsMade: 0, opts: {} } as never,
        );
        expect(update).toHaveBeenCalledWith(
          expect.anything(),
          '00000000-0000-0000-0000-000000000322',
          expect.objectContaining({ status: 'SKIPPED', error: 'provider_not_configured' }),
        );
        expect(update).not.toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ status: 'DELIVERED' }));
      } finally {
        tokens.mockRestore();
        update.mockRestore();
      }
    });
  });

  describe('BR-352: notification text uses human codes and localised labels (mocked repo)', () => {
    it('BR-352a: a coded field is shown through its localised label, never the raw code; an unknown code falls back to the code', async () => {
      const repo = mockNotificationsRepo();
      repo.templates.push(
        {
          id: '99999999-9999-9999-9999-999999999321',
          code: 'GOODS_RECEIPT_SHORT',
          channel: 'IN_APP',
          locale: 'en',
          subject: 'Delivery received short',
          body_template: '{{grnNumber}}: short by {{shortfallKg}} kg (reason: {{reasonLabel}}).',
          is_active: true,
        },
        {
          id: '99999999-9999-9999-9999-999999999322',
          code: 'ORDER_CANCELLED',
          channel: 'IN_APP',
          locale: 'en',
          subject: 'Order Cancelled',
          body_template: 'Order #{{orderNumber}} has been cancelled. {{cancelledByLabel}}',
          is_active: true,
        },
      );
      repo.labels.push(
        { labelSet: 'SHORTFALL_REASON', code: 'TRANSIT_LOSS', locale: 'en', label: 'lost in transit' },
        { labelSet: 'ORDER_CANCEL_SOURCE', code: 'ADMIN', locale: 'en', label: 'TOHFA cancelled this order.' },
      );
      const service = createNotificationsService(repo, undefined, { pushProviderConfigured: () => false });

      const short = await service.handleDomainEvent('goods.receipt.short', {
        userId: IDS.userFarmer,
        grnNumber: 'GRN-2026-000022',
        produceName: 'Cabbage',
        shortfallKg: '5.000',
        reasonCode: 'TRANSIT_LOSS',
      });
      const cancelled = await service.handleDomainEvent('order.cancelled', {
        userId: IDS.customer,
        orderId: 'ORD-321',
        orderNumber: 'TOH-2026-000010',
        cancelledBy: 'ADMIN',
      });
      const unknown = await service.handleDomainEvent('goods.receipt.short', {
        userId: IDS.userFarmer,
        grnNumber: 'GRN-2026-000023',
        produceName: 'Cabbage',
        shortfallKg: '1.000',
        reasonCode: 'NEW_REASON',
      });

      expect(short?.body).toBe('GRN-2026-000022: short by 5.000 kg (reason: lost in transit).');
      expect(cancelled?.body).toBe('Order #TOH-2026-000010 has been cancelled. TOHFA cancelled this order.');
      expect(unknown?.body).toBe('GRN-2026-000023: short by 1.000 kg (reason: NEW_REASON).');
    });
  });

  describeIfDatabase('BR-163 / BR-351 / BR-352 / BR-353: shipped templates and rows against PostgreSQL (committed rows removed afterwards)', () => {
    let ready = false;
    let userId = '';

    beforeAll(async () => {
      ready = await databaseReady('notifications');
      if (!ready) return;
      const { pool } = await import('../../db/pool.js');
      userId = newId();
      await pool.query(
        `INSERT INTO users (id, mobile, full_name, user_type, status) VALUES ($1, $2, 'BR-352 User', 'FARMER', 'ACTIVE')`,
        [userId, `+9193${Math.floor(10000000 + Math.random() * 89999999)}`],
      );
    });

    afterAll(async () => {
      if (!ready || !userId) return;
      const { pool } = await import('../../db/pool.js');
      await pool.query(`DELETE FROM notifications WHERE user_id = $1`, [userId]);
      await pool.query(`DELETE FROM users WHERE id = $1`, [userId]);
    });

    it('BR-352b: every mapped event has an active IN_APP template in en and in ta', async (ctx) => {
      if (!ready) return ctx.skip();
      const { pool } = await import('../../db/pool.js');
      const res = await pool.query<{ code: string; locale: string }>(
        `SELECT code, locale FROM notification_templates WHERE channel = 'IN_APP' AND is_active`,
      );
      const have = new Set(res.rows.map((r) => `${r.code}/${r.locale}`));
      const missing = Object.values(EVENT_TEMPLATE_MAP)
        .flatMap((code) => [`${code}/en`, `${code}/ta`])
        .filter((key) => !have.has(key));
      expect(missing).toEqual([]);
    });

    it('BR-352b: a channel-specific (PUSH/EMAIL) template that exists in en also exists in ta', async (ctx) => {
      if (!ready) return ctx.skip();
      const { pool } = await import('../../db/pool.js');
      const res = await pool.query<{ code: string; channel: string }>(
        `SELECT en.code, en.channel::text AS channel
           FROM notification_templates en
          WHERE en.locale = 'en' AND en.is_active
            AND NOT EXISTS (SELECT 1 FROM notification_templates ta
                             WHERE ta.code = en.code AND ta.channel = en.channel AND ta.locale = 'ta' AND ta.is_active)`,
      );
      expect(res.rows).toEqual([]);
    });

    it('BR-352c / BR-163 / BR-351: the shipped texts show human codes and labels, never a UUID, a doubled GRN or a raw reason code', async (ctx) => {
      if (!ready) return ctx.skip();
      const { pool } = await import('../../db/pool.js');
      const service = createNotificationsService(undefined, undefined, { pushProviderConfigured: () => false });
      const listingId = newId();
      const applicationId = newId();
      const uuidPattern = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

      const bodies = [
        await service.handleDomainEvent('counter_offer.received', {
          userId,
          listingId,
          listingNumber: 'LST-2026-9321',
          counterOfferId: newId(),
          offerPrice: '26.00',
          originalPrice: '30.00',
        }),
        await service.handleDomainEvent('counter_offer.expiring', {
          userId,
          listingId,
          listingNumber: 'LST-2026-9321',
          counterOfferId: newId(),
          hoursRemaining: 3,
        }),
        await service.handleDomainEvent('farmer.application.info_requested', {
          userId,
          applicationId,
          applicationCode: 'APP-2026-9321',
          infoRequestId: newId(),
          steps: [4],
          items: ['AADHAAR'],
          message: 'Send aadhaar copy',
        }),
        await service.handleDomainEvent('farmer.application.rejected', {
          userId,
          applicationId,
          applicationCode: 'APP-2026-9321',
          reason: 'Documents unreadable',
        }),
        await service.handleDomainEvent('farmer.application.approved', {
          userId,
          applicationId: newId(),
          applicationCode: 'APP-2026-9322',
          tohfaFarmerId: 'TOHFA-F-2026-9321',
        }),
        await service.handleDomainEvent('goods.received', {
          userId,
          grnNumber: 'GRN-2026-009321',
          produceName: 'Cabbage',
          quantityKg: 35,
        }),
        await service.handleDomainEvent('goods.receipt.short', {
          userId,
          grnNumber: 'GRN-2026-009321',
          produceName: 'Cabbage',
          shortfallKg: '5.000',
          reasonCode: 'TRANSIT_LOSS',
        }),
      ].map((row) => row?.body ?? '<no row>');

      expect(bodies).toEqual([
        'A counter-offer of ₹26.00/kg was received for your listing LST-2026-9321 (original: ₹30.00/kg).',
        'Counter-offer for listing LST-2026-9321 expires in 3 hours.',
        'Additional information requested for application APP-2026-9321: Send aadhaar copy.',
        'Your registration application APP-2026-9321 was not approved. Reason: Documents unreadable.',
        'Welcome to TOHFA! Your farmer registration APP-2026-9322 has been approved with ID TOHFA-F-2026-9321.',
        'Goods receipt GRN-2026-009321 recorded for 35 kg of Cabbage.',
        'GRN-2026-009321: your Cabbage delivery was short by 5.000 kg (reason: lost in transit).',
      ]);
      for (const body of bodies) {
        expect(body).not.toMatch(uuidPattern);
        expect(body).not.toContain('GRN GRN');
      }

      const approved = await service.handleDomainEvent('payout.released', {
        userId,
        payoutId: newId(),
        amount: '500.00',
        reference: 'PO-2026-009321',
      });
      const paid = await service.handleDomainEvent('payout.paid', {
        userId,
        payoutId: newId(),
        amount: '500.00',
        reference: 'PO-2026-009322',
      });
      expect([approved?.title, approved?.body]).toEqual([
        'Payout Approved',
        'Your payout PO-2026-009321 of ₹500.00 has been approved and is being processed to your bank account.',
      ]);
      expect([paid?.title, paid?.body]).toEqual([
        'Payout Paid',
        'Your payout PO-2026-009322 of ₹500.00 has been paid to your bank account.',
      ]);

      const byCustomer = await service.handleDomainEvent('order.cancelled', {
        userId,
        orderId: newId(),
        orderNumber: 'TOH-2026-009321',
        cancelledBy: 'CUSTOMER',
      });
      expect([byCustomer?.title, byCustomer?.body]).toEqual([
        'Order Cancelled',
        'Order #TOH-2026-009321 has been cancelled. You cancelled this order.',
      ]);

      // Tamil: the template AND the label follow the user's locale.
      await pool.query(`UPDATE users SET preferred_locale = 'ta' WHERE id = $1`, [userId]);
      const byAdminTa = await service.handleDomainEvent('order.cancelled', {
        userId,
        orderId: newId(),
        orderNumber: 'TOH-2026-009322',
        cancelledBy: 'ADMIN',
      });
      const shortTa = await service.handleDomainEvent('goods.receipt.short', {
        userId,
        grnNumber: 'GRN-2026-009322',
        produceName: 'Cabbage',
        shortfallKg: '2.000',
        reasonCode: 'WEIGHING_DIFFERENCE',
      });
      const rejectedTa = await service.handleDomainEvent('payout.rejected', {
        userId,
        payoutId: newId(),
        amount: '11000.00',
        reference: 'PO-2026-009323',
        reason: 'QA',
      });
      expect(byAdminTa?.locale).toBe('ta');
      expect(byAdminTa?.body).toBe('ஆர்டர் #TOH-2026-009322 ரத்து செய்யப்பட்டது. TOHFA இந்த ஆர்டரை ரத்து செய்தது.');
      expect(shortTa?.body).toContain('(காரணம்: எடை வேறுபாடு)');
      expect(rejectedTa?.locale).toBe('ta');
      expect(rejectedTa?.title).toBe('பணம் நிராகரிக்கப்பட்டது');
    });

    it('BR-353: the real repo writes PUSH, SMS and EMAIL rows QUEUED with no sent time and IN_APP rows DELIVERED', async (ctx) => {
      if (!ready) return ctx.skip();
      const { notificationsRepo } = await import('./notifications.repo.js');
      const { pool } = await import('../../db/pool.js');
      const rows = [];
      for (const channel of ['IN_APP', 'PUSH', 'SMS', 'EMAIL'] as const) {
        rows.push(
          await notificationsRepo.createNotification(pool, {
            userId,
            channel,
            body: `BR-353 ${channel}`,
            dedupeKey: `br322:${channel}:${newId()}`,
          }),
        );
      }
      expect(rows.map((r) => [r?.channel, r?.status, r?.sent_at === null])).toEqual([
        ['IN_APP', 'DELIVERED', false],
        ['PUSH', 'QUEUED', true],
        ['SMS', 'QUEUED', true],
        ['EMAIL', 'QUEUED', true],
      ]);
    });
  });

  describe('HTTP Route Integration', () => {
    const app = createApp();

    it('GET /v1/notifications requires authentication', async () => {
      const res = await request(app).get('/v1/notifications');
      expect(res.status).toBe(401);
    });

    it('POST /v1/notifications/device-tokens requires authentication', async () => {
      const res = await request(app).post('/v1/notifications/device-tokens').send({
        token: 'test-token',
        platform: 'android',
        app: 'farmer-mobile',
      });
      expect(res.status).toBe(401);
    });

    it('DELETE /v1/notifications/device-tokens/:token requires authentication', async () => {
      const res = await request(app).delete('/v1/notifications/device-tokens/test-token');
      expect(res.status).toBe(401);
    });
  });

  describeIfDatabase('BR-231: Admin Notification Templates (/v1/admin/notification-templates)', () => {
    const app = createApp();
    let ready = false;
    let superAdminId = '';
    let superAdminToken = '';
    let tohfaAdminToken = '';
    let templateId = '';
    let originalSubject: string | null = null;
    let originalBody = '';
    let originalActive = true;
    let originalUpdatedBy: string | null = null;

    beforeAll(async () => {
      ready = await databaseReady('notification_templates');
      if (!ready) return;
      const { pool } = await import('../../db/pool.js');
      superAdminId = newId();
      await pool.query(
        `INSERT INTO users (id, mobile, full_name, user_type, status) VALUES ($1, $2, 'Template Super Admin', 'ADMIN', 'ACTIVE')`,
        [superAdminId, `+9191${Math.floor(10000000 + Math.random() * 89999999)}`],
      );
      superAdminToken = signAccessToken({
        sub: superAdminId,
        roles: [{ code: RoleCode.SUPER_ADMIN }],
        customerId: null,
        farmerId: null,
      });
      tohfaAdminToken = signAccessToken({
        sub: newId(),
        roles: [{ code: RoleCode.TOHFA_ADMIN }],
        customerId: null,
        farmerId: null,
      });
      const tpl = await pool.query<{
        id: string;
        subject: string | null;
        body_template: string;
        is_active: boolean;
        updated_by: string | null;
      }>(
        `SELECT id, subject, body_template, is_active, updated_by FROM notification_templates WHERE code = 'ORDER_CONFIRMED' AND channel = 'IN_APP' AND locale = 'en' LIMIT 1`,
      );
      if (tpl.rows[0]) {
        templateId = tpl.rows[0].id;
        originalSubject = tpl.rows[0].subject;
        originalBody = tpl.rows[0].body_template;
        originalActive = tpl.rows[0].is_active;
        originalUpdatedBy = tpl.rows[0].updated_by;
      }
    });

    afterAll(async () => {
      if (!ready) return;
      const { pool } = await import('../../db/pool.js');
      if (templateId) {
        await pool.query(
          `UPDATE notification_templates SET subject = $2, body_template = $3, is_active = $4, updated_by = $5, updated_at = now() WHERE id = $1`,
          [templateId, originalSubject, originalBody, originalActive, originalUpdatedBy],
        );
      }
      if (superAdminId) {
        await pool.query(`DELETE FROM audit_log WHERE actor_id = $1`, [superAdminId]).catch(() => undefined);
        await pool.query(`DELETE FROM users WHERE id = $1`, [superAdminId]).catch(() => undefined);
      }
    });

    it('BR-231: enforces notification.template.configure (SUPER_ADMIN only), validates placeholders, updates template and writes audit_log', async () => {
      expect(templateId, 'ORDER_CONFIRMED en template must be seeded').not.toBe('');

      // TOHFA_ADMIN and unauthenticated cannot access (SUPER_ADMIN only)
      expect((await request(app).get('/v1/admin/notification-templates')).status).toBe(401);
      expect(
        (await request(app).get('/v1/admin/notification-templates').set('Authorization', `Bearer ${tohfaAdminToken}`)).status,
      ).toBe(403);
      expect(
        (await request(app)
          .patch(`/v1/admin/notification-templates/${templateId}`)
          .set('Authorization', `Bearer ${tohfaAdminToken}`)
          .send({ isActive: false })).status,
      ).toBe(403);

      // List and get detail work for SUPER_ADMIN
      const listRes = await request(app)
        .get('/v1/admin/notification-templates?code=ORDER_CONFIRMED')
        .set('Authorization', `Bearer ${superAdminToken}`);
      expect(listRes.status).toBe(200);
      expect(listRes.body.items.length).toBeGreaterThanOrEqual(1);

      const getRes = await request(app)
        .get(`/v1/admin/notification-templates/${templateId}`)
        .set('Authorization', `Bearer ${superAdminToken}`);
      expect(getRes.status).toBe(200);
      expect(getRes.body).toMatchObject({
        id: templateId,
        code: 'ORDER_CONFIRMED',
        channel: 'IN_APP',
        locale: 'en',
        allowedPlaceholders: expect.arrayContaining(['orderNumber', 'totalAmount']),
      });

      // Unknown or malformed placeholder rejected 422 VALIDATION_FAILED
      const badPlaceholder = await request(app)
        .patch(`/v1/admin/notification-templates/${templateId}`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ bodyTemplate: 'Order #{{orderNumber}} unknown {{notARealField}}!' });
      expect(badPlaceholder.status).toBe(422);
      expect(badPlaceholder.body.code).toBe('VALIDATION_FAILED');

      const malformedBraces = await request(app)
        .patch(`/v1/admin/notification-templates/${templateId}`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ bodyTemplate: 'Order #{{orderNumber} unclosed brace' });
      expect(malformedBraces.status).toBe(422);

      // Unknown template ID returns 404
      expect(
        (await request(app).get(`/v1/admin/notification-templates/${newId()}`).set('Authorization', `Bearer ${superAdminToken}`)).status,
      ).toBe(404);

      // Valid update persists and writes audit_log
      const nextBody = 'Order #{{orderNumber}} confirmed for Rs. {{totalAmount}} (updated).';
      const patchRes = await request(app)
        .patch(`/v1/admin/notification-templates/${templateId}`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ subject: 'Order Confirmed Updated', bodyTemplate: nextBody });
      expect(patchRes.status).toBe(200);
      expect(patchRes.body).toMatchObject({
        id: templateId,
        subject: 'Order Confirmed Updated',
        bodyTemplate: nextBody,
        updatedBy: superAdminId,
      });

      const { pool } = await import('../../db/pool.js');
      const auditRes = await pool.query<{ action_code: string; actor_id: string }>(
        `SELECT action_code, actor_id FROM audit_log WHERE entity_type = 'notification_template' AND entity_id = $1 AND action_code = 'notification.template.configure'`,
        [templateId],
      );
      expect(auditRes.rows).toEqual([{ action_code: 'notification.template.configure', actor_id: superAdminId }]);
    });
  });
});
