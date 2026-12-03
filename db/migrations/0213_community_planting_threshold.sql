-- =============================================================================
-- 0213_community_planting_threshold.sql
-- BR-136: community planting k-anonymity threshold.
-- Resolves open contradiction 34: farmers may see k-anonymous aggregate planting
-- data. No individual farmer identity crosses (BR-136d); BR-36 is satisfied.
-- =============================================================================

-- +migrate Up
INSERT INTO system_config (key, value, data_type, description) VALUES
    ('community_planting_min_farmers',
     '5'::jsonb, 'number',
     'BR-136c: the k-anonymity threshold for community planting. A crop with fewer than k distinct farmers is suppressed. Must be an integer >= 2. Owner-approved default 5 (decided 2026-12-02).')
ON CONFLICT (key) DO NOTHING;

-- +migrate Down
DELETE FROM system_config WHERE key = 'community_planting_min_farmers';
