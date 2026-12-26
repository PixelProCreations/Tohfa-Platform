-- =============================================================================
-- 0273_listing_goods_returned_template.sql
-- BR-335.13 (owner decision 2026-12-23): when the farmer refuses the price offered after the quality
-- check, the warehouse admin may return the goods. The in-app notice for it (en, ta). It carries
-- the reason CODE, as LISTING_QUALITY_REJECTED does, never the admin's note.
--
-- No table changes: the return reuses goods_receipts.status REJECTED, produce_listings.status
-- REJECTED and produce_listings.rejection_reason_code.
-- =============================================================================

-- +migrate Up

INSERT INTO notification_templates (code, channel, locale, subject, body_template, is_active) VALUES
    ('LISTING_GOODS_RETURNED', 'IN_APP', 'en', 'Produce returned to you',
     'No price was agreed for your {{produceName}}, so it is returned to you (reason: {{reasonCode}}). Open the listing for details.', true),
    ('LISTING_GOODS_RETURNED', 'IN_APP', 'ta', 'விளைபொருள் உங்களிடம் திருப்பித் தரப்படுகிறது',
     'உங்கள் {{produceName}} க்கு விலை உடன்பாடு ஏற்படாததால் அது உங்களிடம் திருப்பித் தரப்படுகிறது (காரணம்: {{reasonCode}}). விவரங்களுக்கு பட்டியலைத் திறக்கவும்.', true)
ON CONFLICT (code, channel, locale) DO NOTHING;

-- +migrate Down

-- A template already referenced by a sent notification is kept (FK); only an unused one goes.
DELETE FROM notification_templates t
 WHERE t.code = 'LISTING_GOODS_RETURNED'
   AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.template_id = t.id);
