-- =============================================================================
-- 0230_crop_attribute_options.sql
-- BR-266: the admin crop form's option lists (scientific / botanical name, family,
-- classification, variety) come from the server instead of four values hard-coded in the app.
--
-- crop_attribute_options (kind, value)
--     A STARTER list of reference values, seeded HERE (the same approach as 0228's growth
--     patterns), idempotently (ON CONFLICT DO NOTHING). It is not put in db/seed/001_reference.sql
--     as well: one source only, so the two cannot drift. Values are plain names only (no claims):
--     botanical names of the reference crops in db/seed/001_reference.sql plus common ones,
--     plant families, simple crop classes, and widely used cultivar / type names.
--
--     GET /admin/crop-attribute-options returns, per kind, these rows UNION the values already
--     saved on non-deleted crop_master rows (botanical_name, family, classification, variety).
--     A value an admin types with "+ Add" is saved on the crop row itself, so it appears in the
--     list for everyone without any write to this table (there is no write endpoint).
--
--     Uniqueness is per kind, ignoring case (lower(value)); a value is stored trimmed and
--     non-empty, at most 160 characters (the longest crop column it mirrors, botanical_name).
--
-- Number 0230: 0229 is BR-265 (crop supported grades).
-- =============================================================================

-- +migrate Up
CREATE TABLE crop_attribute_options (
    kind        text NOT NULL CHECK (kind IN ('BOTANICAL_NAME', 'FAMILY', 'CLASSIFICATION', 'VARIETY')),
    value       text NOT NULL CHECK (value = btrim(value) AND value <> '' AND char_length(value) <= 160),
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_crop_attribute_options_kind_value
    ON crop_attribute_options (kind, lower(value));

COMMENT ON TABLE crop_attribute_options IS
    'BR-266: starter option values for the admin crop form (merged with values saved on crop_master).';

INSERT INTO crop_attribute_options (kind, value)
VALUES
    -- Botanical (scientific) names: the reference crops, then common ones.
    ('BOTANICAL_NAME', 'Daucus carota'),
    ('BOTANICAL_NAME', 'Solanum tuberosum'),
    ('BOTANICAL_NAME', 'Brassica oleracea var. capitata'),
    ('BOTANICAL_NAME', 'Brassica oleracea var. botrytis'),
    ('BOTANICAL_NAME', 'Brassica oleracea var. italica'),
    ('BOTANICAL_NAME', 'Beta vulgaris'),
    ('BOTANICAL_NAME', 'Raphanus sativus'),
    ('BOTANICAL_NAME', 'Allium sativum'),
    ('BOTANICAL_NAME', 'Allium ampeloprasum'),
    ('BOTANICAL_NAME', 'Apium graveolens'),
    ('BOTANICAL_NAME', 'Lactuca sativa'),
    ('BOTANICAL_NAME', 'Pisum sativum'),
    ('BOTANICAL_NAME', 'Phaseolus vulgaris'),
    ('BOTANICAL_NAME', 'Spinacia oleracea'),
    ('BOTANICAL_NAME', 'Coriandrum sativum'),
    ('BOTANICAL_NAME', 'Mentha spicata'),
    ('BOTANICAL_NAME', 'Persea americana'),
    ('BOTANICAL_NAME', 'Prunus domestica'),
    ('BOTANICAL_NAME', 'Prunus persica'),
    ('BOTANICAL_NAME', 'Pyrus communis'),
    ('BOTANICAL_NAME', 'Passiflora edulis'),
    ('BOTANICAL_NAME', 'Fragaria x ananassa'),
    ('BOTANICAL_NAME', 'Citrus sinensis'),
    ('BOTANICAL_NAME', 'Musa acuminata'),
    ('BOTANICAL_NAME', 'Piper nigrum'),
    ('BOTANICAL_NAME', 'Elettaria cardamomum'),
    ('BOTANICAL_NAME', 'Eleusine coracana'),
    ('BOTANICAL_NAME', 'Camellia sinensis'),
    ('BOTANICAL_NAME', 'Coffea arabica'),
    ('BOTANICAL_NAME', 'Coffea canephora'),
    ('BOTANICAL_NAME', 'Allium cepa'),
    ('BOTANICAL_NAME', 'Solanum lycopersicum'),
    ('BOTANICAL_NAME', 'Solanum melongena'),
    ('BOTANICAL_NAME', 'Capsicum annuum'),
    ('BOTANICAL_NAME', 'Cucumis sativus'),
    ('BOTANICAL_NAME', 'Zingiber officinale'),
    ('BOTANICAL_NAME', 'Curcuma longa'),

    -- Plant families.
    ('FAMILY', 'Apiaceae'),
    ('FAMILY', 'Solanaceae'),
    ('FAMILY', 'Fabaceae'),
    ('FAMILY', 'Brassicaceae'),
    ('FAMILY', 'Cucurbitaceae'),
    ('FAMILY', 'Amaryllidaceae'),
    ('FAMILY', 'Amaranthaceae'),
    ('FAMILY', 'Asteraceae'),
    ('FAMILY', 'Lamiaceae'),
    ('FAMILY', 'Rosaceae'),
    ('FAMILY', 'Rutaceae'),
    ('FAMILY', 'Lauraceae'),
    ('FAMILY', 'Passifloraceae'),
    ('FAMILY', 'Piperaceae'),
    ('FAMILY', 'Zingiberaceae'),
    ('FAMILY', 'Poaceae'),
    ('FAMILY', 'Musaceae'),
    ('FAMILY', 'Theaceae'),
    ('FAMILY', 'Rubiaceae'),

    -- Crop classifications.
    ('CLASSIFICATION', 'Root Crop'),
    ('CLASSIFICATION', 'Tuber'),
    ('CLASSIFICATION', 'Bulb'),
    ('CLASSIFICATION', 'Leafy Vegetable'),
    ('CLASSIFICATION', 'Cole Crop'),
    ('CLASSIFICATION', 'Fruiting Vegetable'),
    ('CLASSIFICATION', 'Gourd'),
    ('CLASSIFICATION', 'Legume'),
    ('CLASSIFICATION', 'Pulse'),
    ('CLASSIFICATION', 'Herb'),
    ('CLASSIFICATION', 'Fruit'),
    ('CLASSIFICATION', 'Berry'),
    ('CLASSIFICATION', 'Citrus'),
    ('CLASSIFICATION', 'Spice'),
    ('CLASSIFICATION', 'Plantation Crop'),
    ('CLASSIFICATION', 'Cereal'),
    ('CLASSIFICATION', 'Millet'),

    -- Varieties: widely used cultivar / type names.
    ('VARIETY', 'Nantes'),
    ('VARIETY', 'Chantenay'),
    ('VARIETY', 'Kufri Jyoti'),
    ('VARIETY', 'Kufri Swarna'),
    ('VARIETY', 'Detroit Dark Red'),
    ('VARIETY', 'Golden Acre'),
    ('VARIETY', 'Pride of India'),
    ('VARIETY', 'Snowball'),
    ('VARIETY', 'Calabrese'),
    ('VARIETY', 'Pusa Chetki'),
    ('VARIETY', 'Arkel'),
    ('VARIETY', 'Iceberg'),
    ('VARIETY', 'Romaine'),
    ('VARIETY', 'Chandler'),
    ('VARIETY', 'Sweet Charlie'),
    ('VARIETY', 'Hass'),
    ('VARIETY', 'Fuerte'),
    ('VARIETY', 'Santa Rosa'),
    ('VARIETY', 'Kieffer'),
    ('VARIETY', 'Grand Naine'),
    ('VARIETY', 'Nendran'),
    ('VARIETY', 'Panniyur-1'),
    ('VARIETY', 'Malabar'),
    ('VARIETY', 'Mysore'),
    ('VARIETY', 'Assam'),
    ('VARIETY', 'S.795')
ON CONFLICT DO NOTHING;

-- +migrate Down
DROP TABLE IF EXISTS crop_attribute_options;
