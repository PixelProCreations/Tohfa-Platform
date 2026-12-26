-- =============================================================================
-- 0274_home_delivery_off.sql
-- BR-21 (owner decision 2026-12-26): warehouse pickup only. Home delivery checkouts and quotes are
-- refused with 501 (BR-161). The delivery code and tables stay. To offer it again, set
-- system_config.home_delivery_enabled to true and HOME_DELIVERY_OFFERED in the mobile app
-- (roles/customer/state/checkoutDraft.ts).
-- =============================================================================

-- +migrate Up

UPDATE system_config
   SET value = 'false'::jsonb,
       description = 'BR-21/BR-161: is home delivery offered at checkout? Off since the owner decision of 2026-12-26 (pickup only). false turns DELIVERY checkouts into 501 without a redeploy.'
 WHERE key = 'home_delivery_enabled';

-- +migrate Down

UPDATE system_config
   SET value = 'true'::jsonb,
       description = 'BR-161: home delivery is offered at checkout alongside warehouse pickup (owner decision 2026-11-16). false turns DELIVERY checkouts into 501 without a redeploy.'
 WHERE key = 'home_delivery_enabled';
