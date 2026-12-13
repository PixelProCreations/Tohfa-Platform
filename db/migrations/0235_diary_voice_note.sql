-- =============================================================================
-- 0235_diary_voice_note.sql
-- BR-272: Private farmer-recorded diary voice notes (AAC/MP4 audio).
-- =============================================================================

-- +migrate Up
ALTER TABLE diary_entries
  ADD COLUMN voice_note_upload_id uuid REFERENCES uploads (id);

CREATE UNIQUE INDEX idx_diary_entries_voice_note_upload_id
  ON diary_entries (voice_note_upload_id)
  WHERE voice_note_upload_id IS NOT NULL;

ALTER TABLE diary_entries
  ADD CONSTRAINT diary_entries_voice_note_upload_fields_chk
  CHECK (
    voice_note_upload_id IS NULL
    OR (voice_note_key IS NOT NULL AND voice_note_duration_s IS NOT NULL)
  );

COMMENT ON COLUMN diary_entries.voice_note_upload_id IS
  'BR-272: FK to uploads(id) for the entry''s private AAC/M4A voice note. When set, voice_note_key and voice_note_duration_s are server-derived from that upload, never client-supplied.';

-- DO NOTHING on conflict so an admin-tuned duration is never overwritten by re-running migrations.
INSERT INTO system_config (key, value, data_type, description) VALUES
  (
    'diary.voice_note_max_seconds',
    '60'::jsonb,
    'number',
    'BR-272: maximum duration in seconds for a farmer diary voice note (admin-editable range 5..180 seconds, default 60). Read by farmDiaryRepo.getVoiceNoteMaxSeconds (fallback 60 when missing or invalid), exposed to the farmer app via GET /v1/config/farmer as diaryVoiceNoteMaxSeconds, and enforced at both upload sign time (size cap = maxSeconds * 32768 bytes) and attach time.'
  )
ON CONFLICT (key) DO NOTHING;

-- +migrate Down
DELETE FROM system_config WHERE key = 'diary.voice_note_max_seconds';
ALTER TABLE diary_entries DROP CONSTRAINT IF EXISTS diary_entries_voice_note_upload_fields_chk;
DROP INDEX IF EXISTS idx_diary_entries_voice_note_upload_id;
ALTER TABLE diary_entries DROP COLUMN IF EXISTS voice_note_upload_id;
