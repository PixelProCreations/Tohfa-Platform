-- =============================================================================
-- 0280_notification_text_labels_and_cancel.sql
-- Added 2026-12-22, spec-gap addition, not yet owner-reviewed (docs/rules.md BR-163 amendment,
-- BR-351, BR-352, BR-350 rule 4 amendment). Live check docs/test-cases/results/notifications-live-check.md
-- defects D-03, D-04, D-07, D-12 and the hard-coded 4-hour expiry-reminder window.
--
--   1. notification_labels: localised human labels for machine codes that appear in notification
--      text (BR-352). The notifications service turns e.g. goods.receipt.short `reasonCode`
--      TRANSIT_LOSS into `reasonLabel` "lost in transit" in the recipient's locale (en fallback,
--      then the raw code). Data, not code: an admin-editable string never lives in a service.
--   2. ORDER_CANCELLED in-app templates (en, ta). order.cancelled was published but had no
--      template, so handleDomainEvent skipped it (D-12). Who/what cancelled is a code
--      (`cancelledBy`) rendered through label set ORDER_CANCEL_SOURCE; no free text is sent.
--   3. PAYOUT_PAID templates (en, ta): payout.paid is published when a payout actually becomes
--      PAID (mark-paid, settlement poll). PAYOUT_RELEASED is reworded: it is sent at APPROVAL, so it
--      says "approved, being processed", not "released to your bank account" (D-07).
--   4. Tamil for PAYOUT_REJECTED and PAYOUT_INTIMATED (0204 shipped English only).
--   5. Human codes instead of UUIDs and no doubled "GRN" (D-03, D-04): counter-offer texts use
--      {{listingNumber}}, application texts {{applicationCode}}, goods texts drop the literal "GRN"
--      prefix, the shortfall text uses {{reasonLabel}}. Only rows still holding the shipped text
--      are rewritten, so an admin edit made through BR-231 is never overwritten.
--   6. system_config.counter_offer_expiry_reminder_hours = 4 (the value the sweep hard-coded).
--
-- Additive: one new table, new template/config rows, guarded text updates. Idempotent.
-- =============================================================================

-- +migrate Up

CREATE TABLE IF NOT EXISTS notification_labels (
    label_set  text        NOT NULL,
    code       text        NOT NULL,
    locale     text        NOT NULL CHECK (locale IN ('en', 'ta')),
    label      text        NOT NULL CHECK (length(btrim(label)) > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz,
    CONSTRAINT notification_labels_pkey PRIMARY KEY (label_set, code, locale)
);

COMMENT ON TABLE notification_labels IS
    'BR-352: localised human labels for codes interpolated into notification text (label_set, code, locale). Missing locale falls back to en, then to the raw code.';

INSERT INTO notification_labels (label_set, code, locale, label) VALUES
    -- BR-310 shortfall reasons (goods_receipts_shortfall_reason_chk set).
    ('SHORTFALL_REASON', 'TRANSIT_LOSS',                 'en', 'lost in transit'),
    ('SHORTFALL_REASON', 'TRANSIT_LOSS',                 'ta', 'போக்குவரத்தில் இழப்பு'),
    ('SHORTFALL_REASON', 'WEIGHING_DIFFERENCE',          'en', 'weighing difference'),
    ('SHORTFALL_REASON', 'WEIGHING_DIFFERENCE',          'ta', 'எடை வேறுபாடு'),
    ('SHORTFALL_REASON', 'PARTIAL_HARVEST',              'en', 'partial harvest'),
    ('SHORTFALL_REASON', 'PARTIAL_HARVEST',              'ta', 'பகுதி அறுவடை'),
    ('SHORTFALL_REASON', 'FARMER_NOT_DELIVERED_BALANCE', 'en', 'balance not delivered'),
    ('SHORTFALL_REASON', 'FARMER_NOT_DELIVERED_BALANCE', 'ta', 'மீதி அளவு வழங்கப்படவில்லை'),
    ('SHORTFALL_REASON', 'OTHER',                        'en', 'other'),
    ('SHORTFALL_REASON', 'OTHER',                        'ta', 'மற்றவை'),
    -- BR-163 order.cancelled `cancelledBy`.
    ('ORDER_CANCEL_SOURCE', 'CUSTOMER',          'en', 'You cancelled this order.'),
    ('ORDER_CANCEL_SOURCE', 'CUSTOMER',          'ta', 'இந்த ஆர்டரை நீங்கள் ரத்து செய்தீர்கள்.'),
    ('ORDER_CANCEL_SOURCE', 'ADMIN',             'en', 'TOHFA cancelled this order.'),
    ('ORDER_CANCEL_SOURCE', 'ADMIN',             'ta', 'TOHFA இந்த ஆர்டரை ரத்து செய்தது.'),
    ('ORDER_CANCEL_SOURCE', 'PAYMENT_EXPIRED',   'en', 'The payment was not completed in time.'),
    ('ORDER_CANCEL_SOURCE', 'PAYMENT_EXPIRED',   'ta', 'குறித்த நேரத்தில் பணம் செலுத்தப்படவில்லை.'),
    ('ORDER_CANCEL_SOURCE', 'STOCK_UNAVAILABLE', 'en', 'The items went out of stock after your payment; a refund of your payment is due.'),
    ('ORDER_CANCEL_SOURCE', 'STOCK_UNAVAILABLE', 'ta', 'நீங்கள் பணம் செலுத்திய பின் பொருட்கள் இருப்பில் இல்லை; உங்கள் பணம் திருப்பித் தரப்பட வேண்டும்.')
ON CONFLICT (label_set, code, locale) DO NOTHING;

INSERT INTO notification_templates (code, channel, locale, subject, body_template, is_active) VALUES
    ('ORDER_CANCELLED', 'IN_APP', 'en', 'Order Cancelled',
     'Order #{{orderNumber}} has been cancelled. {{cancelledByLabel}}', true),
    ('ORDER_CANCELLED', 'IN_APP', 'ta', 'ஆர்டர் ரத்து செய்யப்பட்டது',
     'ஆர்டர் #{{orderNumber}} ரத்து செய்யப்பட்டது. {{cancelledByLabel}}', true),

    ('PAYOUT_PAID', 'IN_APP', 'en', 'Payout Paid',
     'Your payout {{reference}} of ₹{{amount}} has been paid to your bank account.', true),
    ('PAYOUT_PAID', 'IN_APP', 'ta', 'பணம் செலுத்தப்பட்டது',
     'உங்கள் பணம் {{reference}} (₹{{amount}}) உங்கள் வங்கிக் கணக்கில் செலுத்தப்பட்டது.', true),

    ('PAYOUT_REJECTED', 'IN_APP', 'ta', 'பணம் நிராகரிக்கப்பட்டது',
     'உங்கள் பணக் கோரிக்கை {{reference}} (₹{{amount}}) நிராகரிக்கப்பட்டது. காரணம்: {{reason}}', true),
    ('PAYOUT_REJECTED', 'PUSH', 'ta', 'பணம் நிராகரிக்கப்பட்டது',
     'பணம் {{reference}} (₹{{amount}}) நிராகரிக்கப்பட்டது: {{reason}}', true),
    ('PAYOUT_INTIMATED', 'IN_APP', 'ta', 'பணம் தொடர்பான தகவல்',
     'உங்கள் பணம் {{reference}} (₹{{amount}}) குறித்து அறிவிக்கப்பட்டது. {{note}}', true),
    ('PAYOUT_INTIMATED', 'PUSH', 'ta', 'பணம் தொடர்பான தகவல்',
     'பணம் {{reference}} (₹{{amount}}) குறித்த அறிவிப்பு அனுப்பப்பட்டது.', true),
    ('PAYOUT_INTIMATED', 'EMAIL', 'ta', 'பணம் தொடர்பான அறிவிப்பு — {{reference}}',
     'அன்புள்ள விவசாயி, உங்கள் பணம் {{reference}} (₹{{amount}}) குறித்த அறிவிப்பு. {{note}}', true)
ON CONFLICT (code, channel, locale) DO NOTHING;

-- Text corrections, only where the row still holds the text shipped by seed 001 / 0256.
UPDATE notification_templates SET updated_at = now(),
       body_template = 'A counter-offer of ₹{{offerPrice}}/kg was received for your listing {{listingNumber}} (original: ₹{{originalPrice}}/kg).'
 WHERE code = 'COUNTER_OFFER_RECEIVED' AND channel = 'IN_APP' AND locale = 'en'
   AND body_template = 'A counter-offer of ₹{{offerPrice}}/kg was received for your listing {{listingId}} (original: ₹{{originalPrice}}/kg).';
UPDATE notification_templates SET updated_at = now(),
       body_template = 'உங்கள் பட்டியல் {{listingNumber}}-க்கு ₹{{offerPrice}}/கிலோ மறு விலை பெறப்பட்டது (அசல் விலை: ₹{{originalPrice}}/கிலோ).'
 WHERE code = 'COUNTER_OFFER_RECEIVED' AND channel = 'IN_APP' AND locale = 'ta'
   AND body_template = 'உங்கள் பட்டியல் {{listingId}}-க்கு ₹{{offerPrice}}/கிலோ மறு விலை பெறப்பட்டது (அசல் விலை: ₹{{originalPrice}}/கிலோ).';

UPDATE notification_templates SET updated_at = now(),
       body_template = 'Counter-offer for listing {{listingNumber}} expires in {{hoursRemaining}} hours.'
 WHERE code = 'COUNTER_OFFER_EXPIRING' AND channel = 'IN_APP' AND locale = 'en'
   AND body_template = 'Counter-offer for listing {{listingId}} expires in {{hoursRemaining}} hours.';
UPDATE notification_templates SET updated_at = now(),
       body_template = 'பட்டியல் {{listingNumber}}-க்கான மறு விலை {{hoursRemaining}} மணி நேரத்தில் காலாவதியாகிறது.'
 WHERE code = 'COUNTER_OFFER_EXPIRING' AND channel = 'IN_APP' AND locale = 'ta'
   AND body_template = 'பட்டியல் {{listingId}}-க்கான மறு விலை {{hoursRemaining}} மணி நேரத்தில் காலாவதியாகிறது.';

UPDATE notification_templates SET updated_at = now(),
       body_template = 'Welcome to TOHFA! Your farmer registration {{applicationCode}} has been approved with ID {{tohfaFarmerId}}.'
 WHERE code = 'FARMER_APP_APPROVED' AND channel = 'IN_APP' AND locale = 'en'
   AND body_template = 'Welcome to TOHFA! Your farmer registration {{applicationId}} has been approved with ID {{tohfaFarmerId}}.';
UPDATE notification_templates SET updated_at = now(),
       body_template = 'தோஹ்பா தளத்திற்கு வரவேற்கிறோம்! உங்கள் பதிவு {{applicationCode}} அடையாள எண் {{tohfaFarmerId}} உடன் ஏற்கப்பட்டது.'
 WHERE code = 'FARMER_APP_APPROVED' AND channel = 'IN_APP' AND locale = 'ta'
   AND body_template = 'தோஹ்பா தளத்திற்கு வரவேற்கிறோம்! உங்கள் பதிவு {{applicationId}} அடையாள எண் {{tohfaFarmerId}} உடன் ஏற்கப்பட்டது.';

UPDATE notification_templates SET updated_at = now(),
       body_template = 'Your registration application {{applicationCode}} was not approved. Reason: {{reason}}.'
 WHERE code = 'FARMER_APP_REJECTED' AND channel = 'IN_APP' AND locale = 'en'
   AND body_template = 'Your registration application {{applicationId}} was not approved. Reason: {{reason}}.';
UPDATE notification_templates SET updated_at = now(),
       body_template = 'உங்கள் பதிவு விண்ணப்பம் {{applicationCode}} நிராகரிக்கப்பட்டது. காரணம்: {{reason}}.'
 WHERE code = 'FARMER_APP_REJECTED' AND channel = 'IN_APP' AND locale = 'ta'
   AND body_template = 'உங்கள் பதிவு விண்ணப்பம் {{applicationId}} நிராகரிக்கப்பட்டது. காரணம்: {{reason}}.';

UPDATE notification_templates SET updated_at = now(),
       body_template = 'Additional information requested for application {{applicationCode}}: {{message}}.'
 WHERE code = 'FARMER_APP_INFO_REQUESTED' AND channel = 'IN_APP' AND locale = 'en'
   AND body_template = 'Additional information requested for application {{applicationId}}: {{message}}.';
UPDATE notification_templates SET updated_at = now(),
       body_template = 'விண்ணப்பம் {{applicationCode}} தொடர்பான கூடுதல் தகவல் தேவை: {{message}}.'
 WHERE code = 'FARMER_APP_INFO_REQUESTED' AND channel = 'IN_APP' AND locale = 'ta'
   AND body_template = 'விண்ணப்பம் {{applicationId}} தொடர்பான கூடுதல் தகவல் தேவை: {{message}}.';

UPDATE notification_templates SET updated_at = now(),
       body_template = 'Goods receipt {{grnNumber}} recorded for {{quantityKg}} kg of {{produceName}}.'
 WHERE code = 'GOODS_RECEIVED' AND channel = 'IN_APP' AND locale = 'en'
   AND body_template = 'GRN {{grnNumber}} generated for {{quantityKg}} kg of {{produceName}}.';
UPDATE notification_templates SET updated_at = now(),
       body_template = '{{produceName}} {{quantityKg}} கிலோவிற்கு பொருள் பெறுதல் ரசீது {{grnNumber}} உருவாக்கப்பட்டது.'
 WHERE code = 'GOODS_RECEIVED' AND channel = 'IN_APP' AND locale = 'ta'
   AND body_template = '{{produceName}} {{quantityKg}} கிலோவிற்கு GRN {{grnNumber}} உருவாக்கப்பட்டது.';

UPDATE notification_templates SET updated_at = now(),
       body_template = '{{grnNumber}}: your {{produceName}} delivery was short by {{shortfallKg}} kg (reason: {{reasonLabel}}).'
 WHERE code = 'GOODS_RECEIPT_SHORT' AND channel = 'IN_APP' AND locale = 'en'
   AND body_template = 'GRN {{grnNumber}}: your {{produceName}} delivery was short by {{shortfallKg}} kg (reason: {{reasonCode}}).';
UPDATE notification_templates SET updated_at = now(),
       body_template = '{{grnNumber}}: உங்கள் {{produceName}} விநியோகம் {{shortfallKg}} கிலோ குறைவாக இருந்தது (காரணம்: {{reasonLabel}}).'
 WHERE code = 'GOODS_RECEIPT_SHORT' AND channel = 'IN_APP' AND locale = 'ta'
   AND body_template = 'GRN {{grnNumber}}: உங்கள் {{produceName}} விநியோகம் {{shortfallKg}} கிலோ குறைவாக இருந்தது (காரணம்: {{reasonCode}}).';

UPDATE notification_templates SET updated_at = now(),
       subject = 'Payout Approved',
       body_template = 'Your payout {{reference}} of ₹{{amount}} has been approved and is being processed to your bank account.'
 WHERE code = 'PAYOUT_RELEASED' AND channel = 'IN_APP' AND locale = 'en'
   AND body_template = 'Payout of ₹{{amount}} released to your bank account (Ref: {{reference}}).';
UPDATE notification_templates SET updated_at = now(),
       subject = 'பணம் அங்கீகரிக்கப்பட்டது',
       body_template = 'உங்கள் பணம் {{reference}} (₹{{amount}}) அங்கீகரிக்கப்பட்டது; உங்கள் வங்கிக் கணக்கிற்கு அனுப்பும் பணி நடைபெறுகிறது.'
 WHERE code = 'PAYOUT_RELEASED' AND channel = 'IN_APP' AND locale = 'ta'
   AND body_template = 'உங்கள் வங்கிக் கணக்கிற்கு ₹{{amount}} பணம் அனுப்பப்பட்டது (குறிப்பு: {{reference}}).';

INSERT INTO system_config (key, value, data_type, description) VALUES
    ('counter_offer_expiry_reminder_hours', '4'::jsonb, 'number',
     'BR-350 rule 4: a PENDING admin counter-offer gets its one counter_offer.expiring reminder once it expires within this many hours. Must be a positive number; an invalid value skips the reminders (the lapse sweep still runs).')
ON CONFLICT (key) DO NOTHING;

-- +migrate Down

DELETE FROM system_config WHERE key = 'counter_offer_expiry_reminder_hours';

UPDATE notification_templates SET updated_at = now(), subject = 'Payout Released',
       body_template = 'Payout of ₹{{amount}} released to your bank account (Ref: {{reference}}).'
 WHERE code = 'PAYOUT_RELEASED' AND channel = 'IN_APP' AND locale = 'en'
   AND body_template = 'Your payout {{reference}} of ₹{{amount}} has been approved and is being processed to your bank account.';
UPDATE notification_templates SET updated_at = now(), subject = 'பணம் விடுவிக்கப்பட்டது',
       body_template = 'உங்கள் வங்கிக் கணக்கிற்கு ₹{{amount}} பணம் அனுப்பப்பட்டது (குறிப்பு: {{reference}}).'
 WHERE code = 'PAYOUT_RELEASED' AND channel = 'IN_APP' AND locale = 'ta'
   AND body_template = 'உங்கள் பணம் {{reference}} (₹{{amount}}) அங்கீகரிக்கப்பட்டது; உங்கள் வங்கிக் கணக்கிற்கு அனுப்பும் பணி நடைபெறுகிறது.';

UPDATE notification_templates SET updated_at = now(),
       body_template = 'GRN {{grnNumber}}: your {{produceName}} delivery was short by {{shortfallKg}} kg (reason: {{reasonCode}}).'
 WHERE code = 'GOODS_RECEIPT_SHORT' AND channel = 'IN_APP' AND locale = 'en'
   AND body_template = '{{grnNumber}}: your {{produceName}} delivery was short by {{shortfallKg}} kg (reason: {{reasonLabel}}).';
UPDATE notification_templates SET updated_at = now(),
       body_template = 'GRN {{grnNumber}}: உங்கள் {{produceName}} விநியோகம் {{shortfallKg}} கிலோ குறைவாக இருந்தது (காரணம்: {{reasonCode}}).'
 WHERE code = 'GOODS_RECEIPT_SHORT' AND channel = 'IN_APP' AND locale = 'ta'
   AND body_template = '{{grnNumber}}: உங்கள் {{produceName}} விநியோகம் {{shortfallKg}} கிலோ குறைவாக இருந்தது (காரணம்: {{reasonLabel}}).';

UPDATE notification_templates SET updated_at = now(),
       body_template = 'GRN {{grnNumber}} generated for {{quantityKg}} kg of {{produceName}}.'
 WHERE code = 'GOODS_RECEIVED' AND channel = 'IN_APP' AND locale = 'en'
   AND body_template = 'Goods receipt {{grnNumber}} recorded for {{quantityKg}} kg of {{produceName}}.';
UPDATE notification_templates SET updated_at = now(),
       body_template = '{{produceName}} {{quantityKg}} கிலோவிற்கு GRN {{grnNumber}} உருவாக்கப்பட்டது.'
 WHERE code = 'GOODS_RECEIVED' AND channel = 'IN_APP' AND locale = 'ta'
   AND body_template = '{{produceName}} {{quantityKg}} கிலோவிற்கு பொருள் பெறுதல் ரசீது {{grnNumber}} உருவாக்கப்பட்டது.';

UPDATE notification_templates SET updated_at = now(),
       body_template = replace(body_template, '{{applicationCode}}', '{{applicationId}}')
 WHERE code IN ('FARMER_APP_APPROVED', 'FARMER_APP_REJECTED', 'FARMER_APP_INFO_REQUESTED')
   AND channel = 'IN_APP';
UPDATE notification_templates SET updated_at = now(),
       body_template = replace(body_template, '{{listingNumber}}', '{{listingId}}')
 WHERE code IN ('COUNTER_OFFER_RECEIVED', 'COUNTER_OFFER_EXPIRING')
   AND channel = 'IN_APP';

-- Templates already referenced by a sent notification are kept (FK); only unused ones go.
DELETE FROM notification_templates t
 WHERE ((t.code IN ('ORDER_CANCELLED', 'PAYOUT_PAID'))
        OR (t.code IN ('PAYOUT_REJECTED', 'PAYOUT_INTIMATED') AND t.locale = 'ta'))
   AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.template_id = t.id);

DROP TABLE IF EXISTS notification_labels;
