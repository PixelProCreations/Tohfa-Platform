-- =============================================================================
-- 0283_drop_stray_touch_triggers.sql
-- 0282 attached the daily_tips trigger with the generic app_attach_updated_at_triggers(), which
-- also attached one to every other table with an updated_at column. That brought back the trigger
-- 0066 dropped on purpose (support_messages is append-only, BR-97) and made 0066's Down fail.
-- This drops the triggers 0282 added to tables that are not its own, so those tables are as the
-- migrations before it left them. daily_tips and notification_labels (0280) keep theirs.
-- 0282 itself is not edited: it has already run on development databases.
-- =============================================================================

-- +migrate Up
DROP TRIGGER IF EXISTS trg_approved_inputs_touch_updated_at ON approved_inputs;
DROP TRIGGER IF EXISTS trg_communities_touch_updated_at ON communities;
DROP TRIGGER IF EXISTS trg_delivery_partners_touch_updated_at ON delivery_partners;
DROP TRIGGER IF EXISTS trg_home_banners_touch_updated_at ON home_banners;
DROP TRIGGER IF EXISTS trg_home_sections_touch_updated_at ON home_sections;
DROP TRIGGER IF EXISTS trg_learning_group_posts_touch_updated_at ON learning_group_posts;
DROP TRIGGER IF EXISTS trg_listing_acceptances_touch_updated_at ON listing_acceptances;
DROP TRIGGER IF EXISTS trg_livestock_breeding_records_touch_updated_at ON livestock_breeding_records;
DROP TRIGGER IF EXISTS trg_livestock_feed_logs_touch_updated_at ON livestock_feed_logs;
DROP TRIGGER IF EXISTS trg_livestock_feed_plans_touch_updated_at ON livestock_feed_plans;
DROP TRIGGER IF EXISTS trg_livestock_health_records_touch_updated_at ON livestock_health_records;
DROP TRIGGER IF EXISTS trg_livestock_housing_records_touch_updated_at ON livestock_housing_records;
DROP TRIGGER IF EXISTS trg_livestock_hygiene_logs_touch_updated_at ON livestock_hygiene_logs;
DROP TRIGGER IF EXISTS trg_market_days_touch_updated_at ON market_days;
DROP TRIGGER IF EXISTS trg_market_open_close_schedules_touch_updated_at ON market_open_close_schedules;
DROP TRIGGER IF EXISTS trg_payment_methods_touch_updated_at ON payment_methods;
DROP TRIGGER IF EXISTS trg_promotion_requests_touch_updated_at ON promotion_requests;
DROP TRIGGER IF EXISTS trg_qa_answers_touch_updated_at ON qa_answers;
DROP TRIGGER IF EXISTS trg_qa_questions_touch_updated_at ON qa_questions;
DROP TRIGGER IF EXISTS trg_rbac_override_version_touch_updated_at ON rbac_override_version;
DROP TRIGGER IF EXISTS trg_support_messages_touch_updated_at ON support_messages;
DROP TRIGGER IF EXISTS trg_warehouse_documents_touch_updated_at ON warehouse_documents;
DROP TRIGGER IF EXISTS trg_warehouse_issues_touch_updated_at ON warehouse_issues;
DROP TRIGGER IF EXISTS trg_warehouse_staff_bank_accounts_touch_updated_at ON warehouse_staff_bank_accounts;
DROP TRIGGER IF EXISTS trg_warehouse_staff_emergency_contacts_touch_updated_at ON warehouse_staff_emergency_contacts;

-- +migrate Down
-- Nothing to restore: the dropped triggers were never meant to exist.
SELECT 1;
