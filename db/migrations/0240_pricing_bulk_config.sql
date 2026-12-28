-- +migrate Up
-- BR-281: Seed bulk market pricing configuration keys in system_config (D2, D3, D19).
INSERT INTO system_config (key, value, data_type, description)
VALUES
  (
    'pricing.bulk_rounding_paise',
    '100'::jsonb,
    'number',
    'Rounding unit in paise for percentage bulk fair-price updates (allowed: 1, 50, 100; default 100 = nearest rupee)'
  ),
  (
    'pricing.bulk_max_increase_pct',
    '100'::jsonb,
    'number',
    'Maximum whole-number percentage increase allowed in bulk fair-price update (1..100)'
  ),
  (
    'pricing.bulk_max_decrease_pct',
    '50'::jsonb,
    'number',
    'Maximum whole-number percentage decrease allowed in bulk fair-price update (1..100)'
  )
ON CONFLICT (key) DO NOTHING;

-- +migrate Down
DELETE FROM system_config
WHERE key IN (
  'pricing.bulk_rounding_paise',
  'pricing.bulk_max_increase_pct',
  'pricing.bulk_max_decrease_pct'
);
