/**
 * Native adapter wrapping `react-native-nitro-sound` and `react-native-blob-util`
 * for farmer diary voice notes (BR-272).
 *
 * This is the ONLY file under `apps/mobile/src` permitted to import those two
 * packages for voice recording/playback so unit tests can mock `../native/voiceRecorder`.
 */
import { PermissionsAndroid, Platform } from 'react-native';
import ReactNativeBlobUtil from 'react-native-blob-util';
import Sound, {
  AudioEncoderAndroidType,
  AudioSourceAndroidType,
  AVEncoderAudioQualityIOSType,
  OutputFormatAndroidType,
  type AudioSet,
} from 'react-native-nitro-sound';

export type MicPermissionResult = 'granted' | 'denied' | 'blocked';

/**
 * Technical recorder parameters (V4): AAC-LC in MPEG-4 (`.m4a`), mono, 44.1 kHz,
 * 64 kbps speech quality. Not business thresholds.
 */
const VOICE_AUDIO_CHANNELS = 1;
const VOICE_SAMPLE_RATE_HZ = 44_100;
const VOICE_BIT_RATE_BPS = 64_000;
const SUBSCRIPTION_INTERVAL_S = 0.2;

const VOICE_RECORDER_AUDIO_SET: AudioSet = {
  AudioChannels: VOICE_AUDIO_CHANNELS,
  AudioSamplingRate: VOICE_SAMPLE_RATE_HZ,
  AudioEncodingBitRate: VOICE_BIT_RATE_BPS,
  AudioSourceAndroid: AudioSourceAndroidType.MIC,
  OutputFormatAndroid: OutputFormatAndroidType.MPEG_4,
  AudioEncoderAndroid: AudioEncoderAndroidType.AAC,
  AVModeIOS: 'spokenAudio',
  AVEncodingOptionIOS: 'aac',
  AVFormatIDKeyIOS: 'aac',
  AVNumberOfChannelsKeyIOS: VOICE_AUDIO_CHANNELS,
  AVSampleRateKeyIOS: VOICE_SAMPLE_RATE_HZ,
  AVEncoderAudioQualityKeyIOS: AVEncoderAudioQualityIOSType.medium,
};

function stripFileScheme(filePath: string): string {
  return filePath.startsWith('file://') ? filePath.slice('file://'.length) : filePath;
}

export function toFileUri(filePath: string): string {
  return filePath.startsWith('file://') ? filePath : `file://${filePath}`;
}

export function isMicBusyError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    msg.includes('busy') ||
    msg.includes('in use') ||
    msg.includes('audio focus') ||
    msg.includes('another app') ||
    msg.includes('conflict') ||
    msg.includes('cannot start') ||
    msg.includes('failed to start')
  );
}

export function newRecordingPath(): string {
  const dir = ReactNativeBlobUtil.fs.dirs.CacheDir;
  const unique = `${Date.now()}-${Math.round(Math.random() * 1e6)}`;
  return `${dir}/diary-voice-${unique}.m4a`;
}

export async function requestMicPermission(): Promise<MicPermissionResult> {
  if (Platform.OS !== 'android') {
    return 'granted';
  }
  const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
  if (result === PermissionsAndroid.RESULTS.GRANTED) {
    return 'granted';
  }
  if (result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) {
    return 'blocked';
  }
  return 'denied';
}

export async function startRecording(
  filePath: string,
  onProgress: (elapsedMs: number) => void,
): Promise<void> {
  Sound.removeRecordBackListener();
  Sound.setSubscriptionDuration(SUBSCRIPTION_INTERVAL_S);
  Sound.addRecordBackListener((meta) => {
    onProgress(Math.max(0, meta.currentPosition ?? 0));
  });
  try {
    await Sound.startRecorder(stripFileScheme(filePath), VOICE_RECORDER_AUDIO_SET);
  } catch (err) {
    Sound.removeRecordBackListener();
    throw err;
  }
}

export async function stopRecording(): Promise<string> {
  try {
    return await Sound.stopRecorder();
  } finally {
    Sound.removeRecordBackListener();
  }
}

export async function startPlayback(
  filePath: string,
  onProgress: (positionMs: number, durationMs: number) => void,
  onEnd: () => void,
): Promise<void> {
  Sound.removePlayBackListener();
  Sound.removePlaybackEndListener();
  Sound.setSubscriptionDuration(SUBSCRIPTION_INTERVAL_S);
  Sound.addPlayBackListener((meta) => {
    onProgress(Math.max(0, meta.currentPosition ?? 0), Math.max(0, meta.duration ?? 0));
  });
  Sound.addPlaybackEndListener(() => {
    Sound.removePlayBackListener();
    Sound.removePlaybackEndListener();
    onEnd();
  });
  await Sound.startPlayer(toFileUri(stripFileScheme(filePath)));
}

export async function pausePlayback(): Promise<void> {
  Sound.removePlayBackListener();
  await Sound.pausePlayer();
}

export async function stopPlayback(): Promise<void> {
  Sound.removePlayBackListener();
  Sound.removePlaybackEndListener();
  try {
    await Sound.stopPlayer();
  } catch {
    // Player may already be stopped/idle; stopping idempotently is safe.
  }
}

export async function deleteFile(filePath: string | null | undefined): Promise<void> {
  if (!filePath) return;
  try {
    await ReactNativeBlobUtil.fs.unlink(stripFileScheme(filePath));
  } catch {
    // Ignore ENOENT when temp file was already cleaned or never flushed.
  }
}

export async function downloadToCache(signedUrl: string): Promise<string> {
  const res = await ReactNativeBlobUtil.config({
    fileCache: true,
    appendExt: 'm4a',
  }).fetch('GET', signedUrl);
  const localPath = res.path();
  if (!localPath) {
    throw new Error('Downloaded voice note path is empty');
  }
  return localPath;
}
