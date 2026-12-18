import { describe, expect, it } from 'vitest';
import { shouldLogDevHandoverOtp } from './orders.service.js';

describe('BR-20: the handover OTP reaches the console only on a mock-SMS, non-production API', () => {
  it('BR-20: logs for the dev/test mock SMS provider', () => {
    expect(shouldLogDevHandoverOtp({ NODE_ENV: 'development', SMS_PROVIDER: 'mock' })).toBe(true);
    expect(shouldLogDevHandoverOtp({ NODE_ENV: 'test', SMS_PROVIDER: 'mock' })).toBe(true);
  });
  it('BR-20: never logs in production, nor with a real SMS provider', () => {
    expect(shouldLogDevHandoverOtp({ NODE_ENV: 'production', SMS_PROVIDER: 'mock' })).toBe(false);
    expect(shouldLogDevHandoverOtp({ NODE_ENV: 'development', SMS_PROVIDER: 'msg91' })).toBe(false);
    expect(shouldLogDevHandoverOtp({})).toBe(false);
  });
});
