/**
 * Vitest mocks for the native libraries added for the customer integration:
 * react-native-razorpay, @react-native-firebase/{app,messaging},
 * react-native-image-picker and @react-native-community/geolocation.
 *
 * None of them can run in plain Node (they are TurboModules), so
 * ../setup.ts installs these globally. Defaults model the most common real
 * state of a dev build: Firebase NOT configured (no google-services.json /
 * GoogleService-Info.plist yet -> `getApps()` is empty). A test that needs
 * other behaviour overrides the individual `vi.fn`s, or re-mocks the module
 * in its own file (a per-file `vi.mock` wins over the global one).
 */
import { vi } from 'vitest';

export function createRazorpayMock() {
  const RazorpayCheckout = {
    open: vi.fn(async (_options: Record<string, unknown>) => ({ razorpay_payment_id: 'pay_mock' })),
    onExternalWalletSelection: vi.fn(),
  };
  return { default: RazorpayCheckout, __esModule: true };
}

export function createFirebaseAppMock() {
  return {
    getApps: vi.fn(() => [] as unknown[]),
    getApp: vi.fn(() => {
      throw new Error("No Firebase App '[DEFAULT]' has been created (mock)");
    }),
  };
}

export function createFirebaseMessagingMock() {
  const AuthorizationStatus = { NOT_DETERMINED: -1, DENIED: 0, AUTHORIZED: 1, PROVISIONAL: 2, EPHEMERAL: 3 };
  return {
    AuthorizationStatus,
    getMessaging: vi.fn(() => ({})),
    getToken: vi.fn(async () => 'fcm-mock-token'),
    deleteToken: vi.fn(async () => undefined),
    requestPermission: vi.fn(async () => AuthorizationStatus.AUTHORIZED),
    hasPermission: vi.fn(async () => AuthorizationStatus.AUTHORIZED),
    onTokenRefresh: vi.fn(() => () => undefined),
    onMessage: vi.fn(() => () => undefined),
    onNotificationOpenedApp: vi.fn(() => () => undefined),
    getInitialNotification: vi.fn(async () => null),
    setBackgroundMessageHandler: vi.fn(),
    registerDeviceForRemoteMessages: vi.fn(async () => undefined),
  };
}

export function createImagePickerMock() {
  return {
    launchCamera: vi.fn(async () => ({ didCancel: true })),
    launchImageLibrary: vi.fn(async () => ({ didCancel: true })),
  };
}

/**
 * @react-native-documents/picker: a TurboModule whose JS imports react-native's
 * Flow source, so it cannot even be imported in plain Node. Default: the user
 * cancels. Screens that only import a module using it (e.g. the admin crop image
 * upload) now load; tests that pick re-mock it in their own file.
 */
export function createDocumentPickerMock() {
  const errorCodes = { OPERATION_CANCELED: 'OPERATION_CANCELED', IN_PROGRESS: 'ASYNC_OP_IN_PROGRESS', UNABLE_TO_OPEN_FILE_TYPE: 'UNABLE_TO_OPEN_FILE_TYPE' };
  return {
    errorCodes,
    types: { allFiles: '*/*', images: 'image/*', pdf: 'application/pdf' },
    isErrorWithCode: vi.fn((err: unknown) => typeof err === 'object' && err !== null && 'code' in err),
    pick: vi.fn(async () => {
      throw Object.assign(new Error('user canceled the document picker'), { code: errorCodes.OPERATION_CANCELED });
    }),
    keepLocalCopy: vi.fn(async () => [] as unknown[]),
  };
}

export function createGeolocationMock() {
  const Geolocation = {
    getCurrentPosition: vi.fn(),
    watchPosition: vi.fn(() => 0),
    clearWatch: vi.fn(),
    stopObserving: vi.fn(),
    requestAuthorization: vi.fn(),
    setRNConfiguration: vi.fn(),
  };
  return { default: Geolocation, ...Geolocation, __esModule: true };
}

export function createNitroSoundMock() {
  const Sound = {
    startRecorder: vi.fn(async () => 'file:///tmp/mock.m4a'),
    stopRecorder: vi.fn(async () => 'file:///tmp/mock.m4a'),
    pauseRecorder: vi.fn(async () => ''),
    resumeRecorder: vi.fn(async () => ''),
    startPlayer: vi.fn(async () => ''),
    stopPlayer: vi.fn(async () => ''),
    pausePlayer: vi.fn(async () => ''),
    resumePlayer: vi.fn(async () => ''),
    seekToPlayer: vi.fn(async () => ''),
    setVolume: vi.fn(async () => ''),
    setPlaybackSpeed: vi.fn(async () => ''),
    setSubscriptionDuration: vi.fn(),
    addRecordBackListener: vi.fn(),
    removeRecordBackListener: vi.fn(),
    addPlayBackListener: vi.fn(),
    removePlayBackListener: vi.fn(),
    addPlaybackEndListener: vi.fn(),
    removePlaybackEndListener: vi.fn(),
  };
  return {
    default: Sound,
    Sound,
    AudioSourceAndroidType: { MIC: 1 },
    OutputFormatAndroidType: { MPEG_4: 2 },
    AudioEncoderAndroidType: { AAC: 3 },
    AVEncoderAudioQualityIOSType: { medium: 64 },
    __esModule: true,
  };
}

export function createBlobUtilMock() {
  const BlobUtil = {
    fs: {
      dirs: { CacheDir: '/tmp', DocumentDir: '/tmp' },
      unlink: vi.fn(async () => undefined),
      exists: vi.fn(async () => false),
    },
    config: vi.fn(() => ({
      fetch: vi.fn(async () => ({ path: () => '/tmp/mock-download.m4a' })),
    })),
  };
  return { default: BlobUtil, ...BlobUtil, __esModule: true };
}
