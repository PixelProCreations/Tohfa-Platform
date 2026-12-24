import type { DeepLinkMapping } from './deepLinks.js';

export interface SendPushParams {
  token: string;
  title: string;
  body: string;
  deepLink?: DeepLinkMapping | undefined;
  data?: Record<string, unknown> | undefined;
}

export interface PushSendResult {
  providerMessageId: string;
  status: 'SENT' | 'DELIVERED' | 'FAILED';
  error?: string | undefined;
  unregistered?: boolean | undefined;
}

/** BR-322: why a PUSH row was not sent; stored in notifications.error. */
export const PUSH_SKIP_REASON = {
  providerNotConfigured: 'provider_not_configured',
  noDeviceToken: 'no_device_token',
} as const;

export interface PushTransport {
  readonly provider: 'mock' | 'fcm';
  sendPush(params: SendPushParams): Promise<PushSendResult>;
}
