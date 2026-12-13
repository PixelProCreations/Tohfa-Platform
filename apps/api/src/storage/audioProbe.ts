/**
 * Pure ISO-BMFF / MP4 audio container probe (BR-272).
 *
 * Inspects a binary buffer in-memory (no subprocess, no native deps) to verify
 * that a diary voice note is a valid `.m4a` ISO-BMFF container holding audio
 * only (`ftyp` first, `moov/mvhd` v0/v1 valid timescale + duration > 0, at
 * least one `trak/mdia/hdlr` with handler `soun`, zero `vide` tracks) and reads
 * its authoritative duration. Returns `null` on any malformed or non-audio input.
 */

/**
 * Technical ceiling (256 kbps = 32,768 B/s): 4x an expected 64 kbps AAC mono recording
 * and 2x 128 kbps, so devices that ignore bitrate hints still fit while oversized
 * or non-speech payloads are rejected at both sign and attach time (V5).
 */
export const VOICE_NOTE_MAX_BYTES_PER_SECOND = 32_768;

/** Minimum accepted duration in seconds (V6: recordings shorter than 0.5s are rejected). */
export const VOICE_NOTE_MIN_DURATION_SECONDS = 0.5;

/** Encoder / auto-stop headroom in seconds added above `maxSeconds` on attach (V6). */
export const VOICE_NOTE_DURATION_TOLERANCE_SECONDS = 1;

/** Fallback limit when `diary.voice_note_max_seconds` is absent or invalid (V1). */
export const DEFAULT_VOICE_NOTE_MAX_SECONDS = 60;

export function maxVoiceNoteBytes(maxSeconds: number): number {
  return maxSeconds * VOICE_NOTE_MAX_BYTES_PER_SECOND;
}

interface BoxSlice {
  type: string;
  start: number;
  contentStart: number;
  end: number;
}

function readBox(buffer: Buffer, offset: number, limit: number): BoxSlice | null {
  if (offset < 0 || offset + 8 > limit) return null;
  const size32 = buffer.readUInt32BE(offset);
  const type = buffer.toString('ascii', offset + 4, offset + 8);
  let headerSize = 8;
  let size = size32;

  if (size32 === 1) {
    if (offset + 16 > limit) return null;
    const largeSize = buffer.readBigUInt64BE(offset + 8);
    if (largeSize < 16n || largeSize > BigInt(limit - offset)) return null;
    headerSize = 16;
    size = Number(largeSize);
  } else if (size32 === 0) {
    size = limit - offset;
  } else if (size32 < 8) {
    return null;
  }

  const end = offset + size;
  if (end > limit || end < offset + headerSize) return null;

  return { type, start: offset, contentStart: offset + headerSize, end };
}

function iterBoxes(buffer: Buffer, from: number, to: number): BoxSlice[] | null {
  const boxes: BoxSlice[] = [];
  let pos = from;
  while (pos < to) {
    const b = readBox(buffer, pos, to);
    if (b === null) return null;
    boxes.push(b);
    pos = b.end;
  }
  return pos === to ? boxes : null;
}

function parseMvhdDurationSeconds(buffer: Buffer, mvhd: BoxSlice): number | null {
  const start = mvhd.contentStart;
  const len = mvhd.end - start;
  if (len < 1) return null;
  const version = buffer[start];

  let timescale = 0;
  let duration = 0;
  if (version === 0) {
    if (len < 20) return null;
    timescale = buffer.readUInt32BE(start + 12);
    duration = buffer.readUInt32BE(start + 16);
  } else if (version === 1) {
    if (len < 32) return null;
    timescale = buffer.readUInt32BE(start + 20);
    const bigDur = buffer.readBigUInt64BE(start + 24);
    if (bigDur > BigInt(Number.MAX_SAFE_INTEGER)) return null;
    duration = Number(bigDur);
  } else {
    return null;
  }

  if (!Number.isFinite(timescale) || timescale <= 0 || !Number.isFinite(duration) || duration <= 0) {
    return null;
  }
  return duration / timescale;
}

function readTrackHandler(buffer: Buffer, trak: BoxSlice): string | null {
  const trakChildren = iterBoxes(buffer, trak.contentStart, trak.end);
  if (trakChildren === null) return null;
  const mdia = trakChildren.find((b) => b.type === 'mdia');
  if (mdia === undefined) return null;
  const mdiaChildren = iterBoxes(buffer, mdia.contentStart, mdia.end);
  if (mdiaChildren === null) return null;
  const hdlr = mdiaChildren.find((b) => b.type === 'hdlr');
  if (hdlr === undefined || hdlr.end - hdlr.contentStart < 12) return null;
  return buffer.toString('ascii', hdlr.contentStart + 8, hdlr.contentStart + 12);
}

/**
 * Inspects `buffer` as an ISO-BMFF audio file.
 * Returns `{ durationSeconds }` when valid audio-only M4A/MP4, or `null` otherwise.
 */
export function probeMp4Audio(buffer: Buffer): { durationSeconds: number } | null {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;

  const topBoxes = iterBoxes(buffer, 0, buffer.length);
  if (topBoxes === null || topBoxes.length === 0) return null;

  const first = topBoxes[0]!;
  if (first.type !== 'ftyp' || first.end - first.contentStart < 4) return null;

  const moovBoxes = topBoxes.filter((b) => b.type === 'moov');
  if (moovBoxes.length !== 1) return null;
  const moov = moovBoxes[0]!;

  const moovChildren = iterBoxes(buffer, moov.contentStart, moov.end);
  if (moovChildren === null) return null;

  const mvhd = moovChildren.find((b) => b.type === 'mvhd');
  if (mvhd === undefined) return null;
  const durationSeconds = parseMvhdDurationSeconds(buffer, mvhd);
  if (durationSeconds === null) return null;

  const traks = moovChildren.filter((b) => b.type === 'trak');
  if (traks.length === 0) return null;

  let soundTracks = 0;
  for (const trak of traks) {
    const handler = readTrackHandler(buffer, trak);
    if (handler === null) return null;
    if (handler === 'vide') return null;
    if (handler === 'soun') soundTracks += 1;
  }
  if (soundTracks === 0) return null;

  return { durationSeconds };
}
