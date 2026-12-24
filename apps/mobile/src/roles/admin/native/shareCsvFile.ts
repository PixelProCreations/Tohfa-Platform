/**
 * Hands a CSV the admin downloaded (e.g. GET /admin/audit-log/export) to the
 * phone: written to the app cache, then offered to another app — Android's
 * "open with" chooser, iOS's share sheet.
 *
 * No new native dependency: react-native-blob-util is already in the binary
 * (the in-app PDF viewer uses it) and ships its own FileProvider whose paths
 * include the cache directory. Like DocumentViewer it is looked up lazily and
 * checked, never assumed: a JS bundle newer than the installed binary falls
 * back to the core Share sheet with the CSV as text, so the export still
 * reaches the admin.
 *
 * `runShareCsv` holds the decisions and takes its native calls as arguments,
 * so tests/audit_log_export.test.ts covers it in plain Node.
 */
import { Platform, Share, TurboModuleRegistry, type TurboModule } from 'react-native';

export interface CsvFileNative {
  /** The cache directory, without a trailing slash. */
  cacheDir: string;
  writeFile: (path: string, data: string) => Promise<unknown>;
  /** Android: ACTION_VIEW chooser for the file. */
  openAndroid: (path: string, mime: string, chooserTitle: string) => Promise<unknown>;
  /** iOS: the share / "open in" sheet for the file. */
  openIos: (path: string) => Promise<unknown>;
}

export interface ShareCsvDeps {
  os: string;
  /** null when this binary has no blob-util native side. */
  native: CsvFileNative | null;
  shareText: (content: { title: string; message: string }) => Promise<unknown>;
}

export const CSV_MIME = 'text/csv';

/** "audit-log.csv" -> "audit-log-<stamp>.csv": a second export never overwrites a file another app still has open. */
export function stampedCsvName(fileName: string, now: Date): string {
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const base = fileName.replace(/\.csv$/i, '');
  return `${base}-${stamp}.csv`;
}

export async function runShareCsv(
  csv: string,
  fileName: string,
  chooserTitle: string,
  deps: ShareCsvDeps,
  now: Date = new Date(),
): Promise<'file' | 'text'> {
  if (deps.native === null) {
    await deps.shareText({ title: fileName, message: csv });
    return 'text';
  }
  const path = `${deps.native.cacheDir}/${stampedCsvName(fileName, now)}`;
  await deps.native.writeFile(path, csv);
  if (deps.os === 'android') await deps.native.openAndroid(path, CSV_MIME, chooserTitle);
  else await deps.native.openIos(path);
  return 'file';
}

interface BlobUtilLike {
  fs: { dirs: { CacheDir: string }; writeFile: (path: string, data: string, encoding: 'utf8') => Promise<unknown> };
  android: { actionViewIntent: (path: string, mime: string, chooserTitle?: string) => Promise<unknown> };
  ios: { presentOptionsMenu: (path: string) => Promise<unknown> };
}

function loadNative(): CsvFileNative | null {
  try {
    if (TurboModuleRegistry.get<TurboModule>('ReactNativeBlobUtil') == null) return null;
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy on purpose, see the docblock
    const BlobUtil = (require('react-native-blob-util') as { default: BlobUtilLike }).default;
    return {
      cacheDir: BlobUtil.fs.dirs.CacheDir,
      writeFile: (path, data) => BlobUtil.fs.writeFile(path, data, 'utf8'),
      openAndroid: (path, mime, title) => BlobUtil.android.actionViewIntent(path, mime, title),
      openIos: (path) => BlobUtil.ios.presentOptionsMenu(path),
    };
  } catch {
    return null;
  }
}

/** Writes `csv` to the cache and offers it to another app; resolves how it was shared. */
export function shareCsvFile(csv: string, fileName: string, chooserTitle: string): Promise<'file' | 'text'> {
  return runShareCsv(csv, fileName, chooserTitle, {
    os: Platform.OS,
    native: loadNative(),
    shareText: (content) => Share.share(content),
  });
}
