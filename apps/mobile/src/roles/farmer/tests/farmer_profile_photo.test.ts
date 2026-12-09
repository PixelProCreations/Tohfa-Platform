/**
 * BR-259: the farmer sets, changes or removes their own profile photo from
 * Personal Details. The orchestration (pick -> sign + upload -> PATCH
 * /farmers/me photoUploadId) is pure and dependency-injected, so it runs here in
 * plain Node; the screens only wire it to buttons. Render tests are not possible
 * in this app's vitest (no RN renderer).
 */
import { describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { FarmerProfile, FarmerProfileUpdate } from '../api/farmer';
import {
  avatarPhotoUri,
  changeProfilePhoto,
  normalizeProfilePhotoType,
  profilePhotoActions,
  profilePhotoErrorKey,
  profilePhotoServerError,
  removeProfilePhoto,
  type ProfilePhotoDeps,
  type ProfilePhotoPick,
} from '../screens/profile/profileSections/profilePhoto';
import { ApiError } from '../../../shell/api/client';
import en from '../../../i18n/farmer.en.json';
import ta from '../../../i18n/farmer.ta.json';

const FARMER_ROOT = path.resolve(__dirname, '..');

const PROFILE: FarmerProfile = {
  id: 'f1',
  tohfaFarmerId: 'TOHFA-F-2026-0001',
  fullName: 'Murugan Selvam',
  mobile: '+919812345678',
  aadhaarLast4: '4321',
  kycStatus: 'VERIFIED',
  subscriptionTier: 'FREE',
  isMarketBlocked: false,
  photoUrl: 'https://blob.test/profile_photo/x.jpg?sig=abc',
};

function deps(overrides: Partial<ProfilePhotoDeps> = {}, pick?: ProfilePhotoPick) {
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0x00]);
  const d = {
    pick: vi.fn(async () =>
      pick ?? { kind: 'picked' as const, photo: { uri: 'file:///cache/p.jpg', type: 'image/jpeg', fileName: 'p.jpg' } },
    ),
    readBytes: vi.fn(async () => bytes),
    uploadPhoto: vi.fn(async () => 'upload-1'),
    updateProfile: vi.fn(async (_body: FarmerProfileUpdate) => PROFILE),
    ...overrides,
  };
  return { d, bytes };
}

describe('BR-259: farmer profile photo menu', () => {
  it('offers camera and gallery, and Remove only when a photo exists', () => {
    expect(profilePhotoActions(false)).toEqual(['camera', 'gallery']);
    expect(profilePhotoActions(true)).toEqual(['camera', 'gallery', 'remove']);
  });
});

describe('BR-259: content types', () => {
  it('accepts JPEG, PNG and WebP (the server allow-list), mapping image/jpg', () => {
    expect(normalizeProfilePhotoType('image/jpeg', 'a.jpg')).toBe('image/jpeg');
    expect(normalizeProfilePhotoType('image/jpg', 'a.jpg')).toBe('image/jpeg');
    expect(normalizeProfilePhotoType('image/png', null)).toBe('image/png');
    expect(normalizeProfilePhotoType('image/webp', null)).toBe('image/webp');
  });

  it('falls back to the file extension when the picker gives no type', () => {
    expect(normalizeProfilePhotoType(null, 'IMG_1.JPEG')).toBe('image/jpeg');
    expect(normalizeProfilePhotoType(undefined, 'x.png')).toBe('image/png');
  });

  it('rejects anything the server would refuse (HEIC, GIF, PDF, unknown)', () => {
    expect(normalizeProfilePhotoType('image/heic', 'x.heic')).toBeNull();
    expect(normalizeProfilePhotoType('image/gif', 'x.gif')).toBeNull();
    expect(normalizeProfilePhotoType('application/pdf', 'x.pdf')).toBeNull();
    expect(normalizeProfilePhotoType(null, null)).toBeNull();
  });
});

describe('BR-259: change photo orchestration', () => {
  it('picks, uploads as PROFILE_PHOTO bytes, then PATCHes photoUploadId and returns the server profile', async () => {
    const { d, bytes } = deps();
    const out = await changeProfilePhoto('camera', d);

    expect(d.pick).toHaveBeenCalledWith('camera');
    expect(d.readBytes).toHaveBeenCalledWith('file:///cache/p.jpg');
    expect(d.uploadPhoto).toHaveBeenCalledWith({ bytes, contentType: 'image/jpeg', fileName: 'p.jpg' });
    expect(d.updateProfile).toHaveBeenCalledWith({ photoUploadId: 'upload-1' });
    expect(out).toEqual({ kind: 'updated', profile: PROFILE });
  });

  it('a cancelled pick uploads and saves nothing', async () => {
    const { d } = deps({}, { kind: 'cancelled' });
    expect(await changeProfilePhoto('gallery', d)).toEqual({ kind: 'cancelled' });
    expect(d.uploadPhoto).not.toHaveBeenCalled();
    expect(d.updateProfile).not.toHaveBeenCalled();
  });

  it('a denied camera/gallery permission is reported as such, with nothing uploaded', async () => {
    const { d } = deps({}, { kind: 'permissionDenied' });
    expect(await changeProfilePhoto('camera', d)).toEqual({ kind: 'permissionDenied' });
    expect(d.uploadPhoto).not.toHaveBeenCalled();
  });

  it('an unsupported image type is refused before any upload', async () => {
    const { d } = deps({}, { kind: 'picked', photo: { uri: 'file:///x.heic', type: 'image/heic', fileName: 'x.heic' } });
    expect(await changeProfilePhoto('gallery', d)).toEqual({ kind: 'unsupportedType' });
    expect(d.readBytes).not.toHaveBeenCalled();
    expect(d.uploadPhoto).not.toHaveBeenCalled();
  });

  it('an upload failure never PATCHes the profile', async () => {
    const err = new Error('network');
    const { d } = deps({ uploadPhoto: vi.fn(async () => Promise.reject(err)) });
    expect(await changeProfilePhoto('gallery', d)).toEqual({ kind: 'failed', stage: 'upload', error: err });
    expect(d.updateProfile).not.toHaveBeenCalled();
  });

  it('a rejected PATCH (e.g. 422 / 403) is reported at the save stage', async () => {
    const err = new Error('422');
    const { d } = deps({ updateProfile: vi.fn(async () => Promise.reject(err)) });
    expect(await changeProfilePhoto('camera', d)).toEqual({ kind: 'failed', stage: 'save', error: err });
  });

  it('a picker crash is reported at the pick stage', async () => {
    const err = new Error('native');
    const { d } = deps({}, { kind: 'failed', error: err });
    expect(await changeProfilePhoto('camera', d)).toEqual({ kind: 'failed', stage: 'pick', error: err });
  });
});

describe('BR-259: remove photo', () => {
  it('PATCHes photoUploadId: null', async () => {
    const { d } = deps({ updateProfile: vi.fn(async () => ({ ...PROFILE, photoUrl: null })) });
    const out = await removeProfilePhoto(d);
    expect(d.updateProfile).toHaveBeenCalledWith({ photoUploadId: null });
    expect(out).toEqual({ kind: 'updated', profile: { ...PROFILE, photoUrl: null } });
  });

  it('a failed remove is reported at the save stage', async () => {
    const err = new Error('x');
    const { d } = deps({ updateProfile: vi.fn(async () => Promise.reject(err)) });
    expect(await removeProfilePhoto(d)).toEqual({ kind: 'failed', stage: 'save', error: err });
  });
});

describe('BR-259: avatar source', () => {
  it('shows only an http(s) photoUrl; anything else falls back to initials', () => {
    expect(avatarPhotoUri('https://blob.test/a.jpg?sig=1')).toBe('https://blob.test/a.jpg?sig=1');
    expect(avatarPhotoUri('http://localhost:3000/storage/a.jpg?sig=1')).toBe('http://localhost:3000/storage/a.jpg?sig=1');
    expect(avatarPhotoUri(null)).toBeNull();
    expect(avatarPhotoUri(undefined)).toBeNull();
    expect(avatarPhotoUri('')).toBeNull();
    expect(avatarPhotoUri('profile_photo/a.jpg')).toBeNull();
  });
});

describe('BR-259: user-facing messages', () => {
  it('maps each non-success outcome to a translated message key (cancel shows nothing)', () => {
    expect(profilePhotoErrorKey({ kind: 'cancelled' })).toBeNull();
    expect(profilePhotoErrorKey({ kind: 'updated', profile: PROFILE })).toBeNull();
    const keys = [
      profilePhotoErrorKey({ kind: 'permissionDenied' }),
      profilePhotoErrorKey({ kind: 'unsupportedType' }),
      profilePhotoErrorKey({ kind: 'failed', stage: 'pick', error: null }),
      profilePhotoErrorKey({ kind: 'failed', stage: 'upload', error: null }),
      profilePhotoErrorKey({ kind: 'failed', stage: 'save', error: null }),
    ];
    for (const key of keys) {
      expect(key).not.toBeNull();
      expect((en as Record<string, string>)[key!], `en ${key}`).toBeTruthy();
      expect((ta as Record<string, string>)[key!], `ta ${key}`).toBeTruthy();
    }
  });

  it('every farmer.profile.photo.* key exists in both en and ta', () => {
    const enKeys = Object.keys(en).filter((k) => k.startsWith('farmer.profile.photo.'));
    const taKeys = Object.keys(ta).filter((k) => k.startsWith('farmer.profile.photo.'));
    expect(enKeys.length).toBeGreaterThanOrEqual(8);
    expect(taKeys.sort()).toEqual(enKeys.sort());
  });
});

describe('BR-259: which failures show the server message', () => {
  const problem = (status: number) =>
    new ApiError({ type: 'about:blank', title: 'T', status, code: status === 422 ? 'VALIDATION_FAILED' : 'INTERNAL', detail: 'D' } as never);

  it('a 4xx API problem (e.g. 422 not-your-upload, 403) is shown via the problem formatter', () => {
    const e = problem(422);
    expect(profilePhotoServerError({ kind: 'failed', stage: 'save', error: e })).toBe(e);
    expect(profilePhotoServerError({ kind: 'failed', stage: 'upload', error: problem(403) })).not.toBeNull();
  });

  it('a 5xx, a plain Error or a raw body is never shown; the translated stage message is used instead', () => {
    expect(profilePhotoServerError({ kind: 'failed', stage: 'upload', error: problem(500) })).toBeNull();
    expect(
      profilePhotoServerError({ kind: 'failed', stage: 'upload', error: new Error('Upload chunk failed with status 500: {"code":"INTERNAL"}') }),
    ).toBeNull();
    expect(profilePhotoServerError({ kind: 'cancelled' })).toBeNull();
  });
});

describe('BR-259: wiring', () => {
  it('the Personal Details camera badge opens the photo menu (it used to have no onPress)', () => {
    const src = fs.readFileSync(path.join(FARMER_ROOT, 'screens', 'profile', 'PersonalDetailsScreen.tsx'), 'utf8');
    const badge = src.slice(src.indexOf('style={styles.cameraBadge}') - 200, src.indexOf('style={styles.cameraBadge}') + 400);
    expect(badge).toMatch(/onPress=\{/);
  });

  it('Profile header, Personal Details and Dashboard avatars pass the farmer photoUrl', () => {
    for (const rel of [
      ['screens', 'profile', 'PersonalDetailsScreen.tsx'],
      ['screens', 'profile', 'profileSections', 'ProfileHeader.tsx'],
      ['screens', 'dashboard', 'DashboardScreen.tsx'],
    ]) {
      const src = fs.readFileSync(path.join(FARMER_ROOT, ...rel), 'utf8');
      expect(src, rel.join('/')).toMatch(/<FarmerInitialsAvatar[\s\S]{0,300}photoUrl=\{/);
    }
  });

  it('profilePhotoNative downscales gallery photos like the camera path before uploading', () => {
    const src = fs.readFileSync(
      path.join(FARMER_ROOT, 'screens', 'profile', 'profileSections', 'profilePhotoNative.ts'),
      'utf8',
    );
    expect(src).toContain('launchImageLibrary');
    expect(src).toMatch(/pickFromGallery[\s\S]*launchImageLibrary[\s\S]*PHOTO_OPTIONS|maxWidth:\s*1600/);
    expect(src).not.toContain('DocumentPicker.pickSingle');
  });
});
