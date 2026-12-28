-- =============================================================================
-- 0237_catalog_options.sql
-- BR-274: admin-managed master lists that fill the farmer app's dropdowns, the way crop_master
-- fills the crop picker. Owner decision 2026-12-10. ONE shared table for every list:
--
--   LIVESTOCK_SPECIES  animal species; `code` is what livestock_animals.species stores
--   LIVESTOCK_BREED    breeds, each under exactly one LIVESTOCK_SPECIES (parent_id)
--   PLANT_TYPE         trees / perennial plants (tree_plantings.species_name)
--   TOOL               farm_assets.name where category = 'TOOL'
--   EQUIPMENT          farm_assets.name where category = 'EQUIPMENT'
--   MACHINERY          farm_assets.name where category = 'MACHINERY'
--   FUEL_TYPE          farm_assets.fuel_type
--
-- NO foreign key from any farmer record to this table. Breed, plant, asset name and fuel type
-- stay free text on the farmer's record (the app fills them from the list or lets the farmer
-- type "Other"), so retiring or renaming an option can never change or orphan a farmer record.
-- Species is the one exception the app cannot type freely: the API accepts only the code of an
-- ACTIVE species (service check, livestock.service.ts), and a record keeps its stored code even
-- after that species is retired. Rows are never hard-deleted (no DELETE endpoint; is_active).
--
-- livestock_animals.species: its 0024 CHECK (the fixed five-value list) is dropped here,
-- otherwise an admin-added species could never be stored. The API is the guard now (BR-274).
--
-- Invariants enforced HERE rather than only in the service, so a script or a later endpoint
-- cannot break them:
--   * kind is one of the seven above                                   (CHECK)
--   * a breed has a parent, nothing else has one                       (CHECK)
--   * a breed's parent is a LIVESTOCK_SPECIES row                      (trigger: a CHECK cannot read another row)
--   * a species has an UPPER_SNAKE code, nothing else has one          (CHECK)
--   * a code is unique                                                 (unique index)
--   * kind, parent_id and code never change once set                   (trigger)
--   * a name is unique within (kind, parent) ignoring case             (unique index)
--
-- The seed uses ON CONFLICT DO NOTHING: re-running it never duplicates a row and never undoes
-- an admin's rename, re-order or retirement of a seeded option.
-- =============================================================================

-- +migrate Up
CREATE TABLE IF NOT EXISTS catalog_options (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    kind        text NOT NULL,
    parent_id   uuid NULL REFERENCES catalog_options (id) ON DELETE RESTRICT,
    code        text NULL,
    name        text NOT NULL,
    name_ta     text NULL,
    sort_order  integer NOT NULL DEFAULT 0,
    is_active   boolean NOT NULL DEFAULT true,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NULL,
    created_by  uuid NULL REFERENCES users (id) ON DELETE SET NULL,
    CONSTRAINT catalog_options_kind_chk CHECK (
        kind IN ('LIVESTOCK_SPECIES', 'LIVESTOCK_BREED', 'PLANT_TYPE', 'TOOL', 'EQUIPMENT', 'MACHINERY', 'FUEL_TYPE')
    ),
    CONSTRAINT catalog_options_parent_only_for_breed_chk CHECK ((kind = 'LIVESTOCK_BREED') = (parent_id IS NOT NULL)),
    CONSTRAINT catalog_options_code_only_for_species_chk CHECK ((kind = 'LIVESTOCK_SPECIES') = (code IS NOT NULL)),
    CONSTRAINT catalog_options_code_format_chk CHECK (code IS NULL OR code ~ '^[A-Z][A-Z0-9_]{0,39}$'),
    CONSTRAINT catalog_options_name_chk CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 120),
    CONSTRAINT catalog_options_name_ta_chk CHECK (
        name_ta IS NULL OR (name_ta = btrim(name_ta) AND char_length(name_ta) BETWEEN 1 AND 120)
    ),
    CONSTRAINT catalog_options_sort_order_chk CHECK (sort_order BETWEEN 0 AND 100000)
);

-- One name per list, ignoring case. A breed list is per species, so "Local" may exist once
-- under Cattle and once under Goat; the all-zero uuid stands in for "no parent".
CREATE UNIQUE INDEX IF NOT EXISTS uq_catalog_options_kind_parent_name
    ON catalog_options (kind, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));

-- A species code is what livestock_animals.species stores: two species can never share one.
CREATE UNIQUE INDEX IF NOT EXISTS uq_catalog_options_code
    ON catalog_options (code) WHERE code IS NOT NULL;

-- The list reads: one kind, active or not, in display order.
CREATE INDEX IF NOT EXISTS ix_catalog_options_kind_active_order
    ON catalog_options (kind, is_active, sort_order, name);

-- Breeds of a species; also serves the ON DELETE RESTRICT check.
CREATE INDEX IF NOT EXISTS ix_catalog_options_parent
    ON catalog_options (parent_id) WHERE parent_id IS NOT NULL;

-- A breed's parent must be a species. Raised as check_violation (23514) like the CHECKs above.
CREATE OR REPLACE FUNCTION catalog_options_check_parent() RETURNS trigger
LANGUAGE plpgsql AS $fn$
BEGIN
    IF NEW.parent_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM catalog_options p WHERE p.id = NEW.parent_id AND p.kind = 'LIVESTOCK_SPECIES'
    ) THEN
        RAISE EXCEPTION 'catalog_options: the parent of a % must be a LIVESTOCK_SPECIES option', NEW.kind
            USING ERRCODE = 'check_violation', CONSTRAINT = 'catalog_options_parent_is_species_chk';
    END IF;
    RETURN NEW;
END
$fn$;

DROP TRIGGER IF EXISTS trg_catalog_options_check_parent ON catalog_options;
CREATE TRIGGER trg_catalog_options_check_parent
    BEFORE INSERT OR UPDATE OF parent_id, kind ON catalog_options
    FOR EACH ROW EXECUTE FUNCTION catalog_options_check_parent();

-- kind, parent and code are identity: changing them would silently move every farmer record
-- that uses the option (a species code is stored on livestock_animals). Rename is display only.
CREATE OR REPLACE FUNCTION catalog_options_guard_identity() RETURNS trigger
LANGUAGE plpgsql AS $fn$
BEGIN
    IF NEW.kind IS DISTINCT FROM OLD.kind
       OR NEW.parent_id IS DISTINCT FROM OLD.parent_id
       OR NEW.code IS DISTINCT FROM OLD.code THEN
        RAISE EXCEPTION 'catalog_options: kind, parent_id and code are immutable (option %)', OLD.id
            USING ERRCODE = 'check_violation', CONSTRAINT = 'catalog_options_identity_immutable_chk';
    END IF;
    RETURN NEW;
END
$fn$;

DROP TRIGGER IF EXISTS trg_catalog_options_guard_identity ON catalog_options;
CREATE TRIGGER trg_catalog_options_guard_identity
    BEFORE UPDATE ON catalog_options
    FOR EACH ROW EXECUTE FUNCTION catalog_options_guard_identity();

COMMENT ON TABLE catalog_options IS
    'BR-274: admin-managed master lists for the farmer app dropdowns (species, breeds, plant types, tools, equipment, machinery, fuel types). Farmer records hold free text (species: the code), never an FK here.';
COMMENT ON COLUMN catalog_options.code IS
    'BR-274: LIVESTOCK_SPECIES only, UPPER_SNAKE, unique, immutable. The value livestock_animals.species stores. Renaming the species changes name only.';
COMMENT ON COLUMN catalog_options.is_active IS
    'BR-274: false = retired. Hidden from the farmer list (a retired species also hides its breeds); kept in the admin list with includeInactive; never touches farmer records.';

-- The fixed five-value CHECK from 0024 would refuse every admin-added species.
ALTER TABLE livestock_animals DROP CONSTRAINT IF EXISTS livestock_animals_species_check;

-- ---------------------------------------------------------------------------
-- Seed. Species codes are exactly the five values the 0024 CHECK and the old API enum allowed,
-- so every existing livestock_animals row keeps a valid, active species.
-- ---------------------------------------------------------------------------
INSERT INTO catalog_options (kind, code, name, name_ta, sort_order) VALUES
    ('LIVESTOCK_SPECIES', 'CATTLE',  'Cattle',  'மாடு',          10),
    ('LIVESTOCK_SPECIES', 'BUFFALO', 'Buffalo', 'எருமை',         20),
    ('LIVESTOCK_SPECIES', 'GOAT',    'Goat',    'வெள்ளாடு',      30),
    ('LIVESTOCK_SPECIES', 'SHEEP',   'Sheep',   'செம்மறி ஆடு',   40),
    ('LIVESTOCK_SPECIES', 'POULTRY', 'Poultry', 'கோழி',          50)
ON CONFLICT DO NOTHING;

INSERT INTO catalog_options (kind, parent_id, name, name_ta, sort_order)
SELECT 'LIVESTOCK_BREED', s.id, b.name, b.name_ta, b.sort_order
FROM (VALUES
    ('CATTLE',  'Jersey',                 'ஜெர்சி',                10),
    ('CATTLE',  'Holstein Friesian',      'ஹோல்ஸ்டீன் ஃப்ரீசியன்',  20),
    ('CATTLE',  'Gir',                    'கிர்',                  30),
    ('CATTLE',  'Sahiwal',                'சாஹிவால்',              40),
    ('CATTLE',  'Kangayam',               'காங்கேயம்',             50),
    ('CATTLE',  'Umblachery',             'உம்பளச்சேரி',           60),
    ('CATTLE',  'Bargur',                 'பர்கூர்',               70),
    ('CATTLE',  'Pulikulam',              'புலிக்குளம்',           80),
    ('CATTLE',  'Hallikar',               'ஹள்ளிகர்',              90),
    ('CATTLE',  'Red Sindhi',             'சிவப்பு சிந்தி',        100),
    ('CATTLE',  'Tharparkar',             'தார்பார்க்கர்',         110),
    ('BUFFALO', 'Murrah',                 'முர்ரா',                10),
    ('BUFFALO', 'Surti',                  'சுர்தி',                20),
    ('BUFFALO', 'Jaffarabadi',            'ஜாஃபராபாடி',            30),
    ('BUFFALO', 'Mehsana',                'மெஹ்சானா',              40),
    ('BUFFALO', 'Nili-Ravi',              'நிலி-ராவி',             50),
    ('BUFFALO', 'Toda',                   'தோடா',                  60),
    ('GOAT',    'Tellicherry',            'தலைச்சேரி',             10),
    ('GOAT',    'Boer',                   'போயர்',                 20),
    ('GOAT',    'Jamunapari',             'ஜமுனாபாரி',             30),
    ('GOAT',    'Sirohi',                 'சிரோஹி',                40),
    ('GOAT',    'Barbari',                'பார்பரி',               50),
    ('GOAT',    'Osmanabadi',             'உஸ்மானாபாடி',           60),
    ('GOAT',    'Kodi Aadu',              'கொடி ஆடு',              70),
    ('GOAT',    'Kanni Aadu',             'கன்னி ஆடு',             80),
    ('SHEEP',   'Mecheri',                'மேச்சேரி',              10),
    ('SHEEP',   'Nilgiri',                'நீலகிரி',               20),
    ('SHEEP',   'Vembur',                 'வேம்பூர்',              30),
    ('SHEEP',   'Madras Red',             'மெட்ராஸ் சிவப்பு',      40),
    ('SHEEP',   'Ramnad White',           'ராமநாதபுரம் வெள்ளை',    50),
    ('SHEEP',   'Coimbatore',             'கோயம்புத்தூர்',         60),
    ('POULTRY', 'Country (Nattu Kozhi)',  'நாட்டுக் கோழி',         10),
    ('POULTRY', 'Kadaknath',              'கடக்நாத்',              20),
    ('POULTRY', 'Aseel',                  'அசீல்',                 30),
    ('POULTRY', 'Giriraja',               'கிரிராஜா',              40),
    ('POULTRY', 'Vanaraja',               'வனராஜா',                50),
    ('POULTRY', 'Rhode Island Red',       'ரோட் ஐலண்ட் ரெட்',      60),
    ('POULTRY', 'Leghorn',                'லெகார்ன்',              70)
) AS b (species_code, name, name_ta, sort_order)
JOIN catalog_options s ON s.kind = 'LIVESTOCK_SPECIES' AND s.code = b.species_code
ON CONFLICT DO NOTHING;

INSERT INTO catalog_options (kind, name, name_ta, sort_order) VALUES
    ('PLANT_TYPE', 'Coffee',              'காபி',            10),
    ('PLANT_TYPE', 'Tea',                 'தேயிலை',          20),
    ('PLANT_TYPE', 'Silver Oak',          'சில்வர் ஓக்',      30),
    ('PLANT_TYPE', 'Eucalyptus',          'யூகலிப்டஸ்',       40),
    ('PLANT_TYPE', 'Black Pepper',        'மிளகு',           50),
    ('PLANT_TYPE', 'Cardamom',            'ஏலக்காய்',        60),
    ('PLANT_TYPE', 'Clove',               'கிராம்பு',        70),
    ('PLANT_TYPE', 'Nutmeg',              'ஜாதிக்காய்',      80),
    ('PLANT_TYPE', 'Cinnamon',            'இலவங்கப்பட்டை',   90),
    ('PLANT_TYPE', 'Avocado',             'அவகேடோ',          100),
    ('PLANT_TYPE', 'Pear',                'பேரிக்காய்',      110),
    ('PLANT_TYPE', 'Plum',                'பிளம்ஸ்',         120),
    ('PLANT_TYPE', 'Peach',               'பீச்',            130),
    ('PLANT_TYPE', 'Orange',              'ஆரஞ்சு',          140),
    ('PLANT_TYPE', 'Lemon',               'எலுமிச்சை',       150),
    ('PLANT_TYPE', 'Guava',               'கொய்யா',          160),
    ('PLANT_TYPE', 'Jackfruit',           'பலா',             170),
    ('PLANT_TYPE', 'Mango',               'மா',              180),
    ('PLANT_TYPE', 'Banana',              'வாழை',            190),
    ('PLANT_TYPE', 'Papaya',              'பப்பாளி',         200),
    ('PLANT_TYPE', 'Pomegranate',         'மாதுளை',          210),
    ('PLANT_TYPE', 'Passion Fruit',       'பேஷன் பழம்',      220),
    ('PLANT_TYPE', 'Gooseberry (Amla)',   'நெல்லி',          230),
    ('PLANT_TYPE', 'Jamun',               'நாவல்',           240),
    ('PLANT_TYPE', 'Sapota',              'சப்போட்டா',       250),
    ('PLANT_TYPE', 'Tamarind',            'புளி',            260),
    ('PLANT_TYPE', 'Coconut',             'தென்னை',          270),
    ('PLANT_TYPE', 'Areca Nut',           'பாக்கு',          280),
    ('PLANT_TYPE', 'Moringa (Drumstick)', 'முருங்கை',        290),
    ('PLANT_TYPE', 'Curry Leaf',          'கறிவேப்பிலை',     300),
    ('PLANT_TYPE', 'Bamboo',              'மூங்கில்',        310),
    ('PLANT_TYPE', 'Teak',                'தேக்கு',          320),
    ('PLANT_TYPE', 'Neem',                'வேம்பு',          330),

    ('TOOL', 'Pruning Shears',       'கவாத்து கத்தரி',          10),
    ('TOOL', 'Secateurs',            'செடி கத்தரி',             20),
    ('TOOL', 'Pruning Saw',          'கவாத்து ரம்பம்',          30),
    ('TOOL', 'Sickle',               'அரிவாள்',                40),
    ('TOOL', 'Billhook',             'கொடுவாள்',               50),
    ('TOOL', 'Machete',              'வெட்டுக்கத்தி',          60),
    ('TOOL', 'Axe',                  'கோடாரி',                 70),
    ('TOOL', 'Spade',                'மண்வெட்டி',              80),
    ('TOOL', 'Shovel',               'சவல்',                   90),
    ('TOOL', 'Hoe',                  'கொத்து',                 100),
    ('TOOL', 'Pickaxe',              'குத்துக் கோடாரி',        110),
    ('TOOL', 'Crowbar',              'கடப்பாரை',               120),
    ('TOOL', 'Rake',                 'மண் வாரி',               130),
    ('TOOL', 'Weeding Fork',         'களை எடுக்கும் முள்கரண்டி', 140),
    ('TOOL', 'Hand Weeder',          'களை எடுப்பான்',          150),
    ('TOOL', 'Hand Trowel',          'கைக் கரண்டி',            160),
    ('TOOL', 'Grafting Knife',       'ஒட்டுக் கத்தி',          170),
    ('TOOL', 'Tea Plucking Shears',  'தேயிலை பறிக்கும் கத்தரி', 180),
    ('TOOL', 'Hand Sprayer',         'கைத் தெளிப்பான்',        190),
    ('TOOL', 'Watering Can',         'பூவாளி',                 200),
    ('TOOL', 'Garden Hose',          'தண்ணீர்க் குழாய்',       210),
    ('TOOL', 'Harvest Basket',       'அறுவடைக் கூடை',          220),
    ('TOOL', 'Wheelbarrow',          'தள்ளுவண்டி',             230),
    ('TOOL', 'Ladder',               'ஏணி',                    240),
    ('TOOL', 'Measuring Tape',       'அளவு நாடா',              250),
    ('TOOL', 'Soil Auger',           'மண் துளைப்பான்',         260),

    ('EQUIPMENT', 'Drip Irrigation Kit',  'சொட்டு நீர்ப் பாசனக் கருவி',   10),
    ('EQUIPMENT', 'Sprinkler Set',        'தெளிப்பு நீர்ப் பாசனக் கருவி', 20),
    ('EQUIPMENT', 'Water Pump Set',       'நீர் இறைக்கும் பம்ப்செட்',      30),
    ('EQUIPMENT', 'Water Tank',           'தண்ணீர்த் தொட்டி',             40),
    ('EQUIPMENT', 'Knapsack Sprayer',     'முதுகுத் தெளிப்பான்',           50),
    ('EQUIPMENT', 'Power Sprayer',        'விசைத் தெளிப்பான்',             60),
    ('EQUIPMENT', 'Poly House Frame',     'பசுமைக் குடில் சட்டம்',         70),
    ('EQUIPMENT', 'Shade Net',            'நிழல் வலை',                    80),
    ('EQUIPMENT', 'Mulching Sheet',       'மூடாக்குத் தாள்',               90),
    ('EQUIPMENT', 'Tarpaulin',            'தார்ப்பாய்',                    100),
    ('EQUIPMENT', 'Solar Fence',          'சூரிய மின் வேலி',              110),
    ('EQUIPMENT', 'Grading Table',        'தரம் பிரிக்கும் மேசை',          120),
    ('EQUIPMENT', 'Weighing Scale',       'எடைத் தராசு',                  130),
    ('EQUIPMENT', 'Crates',               'பெட்டிகள்',                    140),
    ('EQUIPMENT', 'Solar Dryer',          'சூரிய உலர்த்தி',               150),
    ('EQUIPMENT', 'Soil Moisture Meter',  'மண் ஈரப்பதமானி',               160),
    ('EQUIPMENT', 'pH Meter',             'pH மானி',                      170),
    ('EQUIPMENT', 'Compost Bin',          'மட்கு உரத் தொட்டி',             180),
    ('EQUIPMENT', 'Vermicompost Bed',     'மண்புழு உரப் படுக்கை',          190),
    ('EQUIPMENT', 'Bee Box',              'தேனீப் பெட்டி',                200),
    ('EQUIPMENT', 'Milking Machine',      'பால் கறக்கும் இயந்திரம்',       210),
    ('EQUIPMENT', 'Chaff Cutter',         'தீவனம் வெட்டும் இயந்திரம்',     220),

    ('MACHINERY', 'Tractor',              'டிராக்டர்',                   10),
    ('MACHINERY', 'Mini Tractor',         'சிறிய டிராக்டர்',             20),
    ('MACHINERY', 'Power Tiller',         'பவர் டில்லர்',                30),
    ('MACHINERY', 'Rotavator',            'ரோட்டவேட்டர்',                40),
    ('MACHINERY', 'Power Weeder',         'விசைக் களையெடுப்பான்',         50),
    ('MACHINERY', 'Brush Cutter',         'புதர் வெட்டும் இயந்திரம்',     60),
    ('MACHINERY', 'Chainsaw',             'செயின் ரம்பம்',               70),
    ('MACHINERY', 'Earth Auger',          'குழி தோண்டும் இயந்திரம்',     80),
    ('MACHINERY', 'Seed Drill',           'விதை விதைப்புக் கருவி',        90),
    ('MACHINERY', 'Tea Plucking Machine', 'தேயிலை பறிக்கும் இயந்திரம்',  100),
    ('MACHINERY', 'Harvester',            'அறுவடை இயந்திரம்',            110),
    ('MACHINERY', 'Thresher',             'கதிரடிக்கும் இயந்திரம்',       120),
    ('MACHINERY', 'Coffee Pulper',        'காபி பல்ப்பர்',               130),
    ('MACHINERY', 'Generator',            'ஜெனரேட்டர்',                  140),
    ('MACHINERY', 'Mini Excavator',       'சிறிய மண் அள்ளும் இயந்திரம்', 150),
    ('MACHINERY', 'Trailer',              'டிரெய்லர்',                   160),
    ('MACHINERY', 'Pickup Truck',         'சரக்கு வாகனம்',               170),

    ('FUEL_TYPE', 'Diesel',               'டீசல்',                      10),
    ('FUEL_TYPE', 'Petrol',               'பெட்ரோல்',                   20),
    ('FUEL_TYPE', 'Electric',             'மின்சாரம்',                  30),
    ('FUEL_TYPE', 'Solar',                'சூரிய சக்தி',                40),
    ('FUEL_TYPE', 'CNG',                  'சிஎன்ஜி',                    50),
    ('FUEL_TYPE', 'Manual (no fuel)',     'கைமுறை (எரிபொருள் இல்லை)',   60)
ON CONFLICT DO NOTHING;

-- Own-table trigger only, as 0101 does: the global app_attach_updated_at_triggers() would also
-- attach the touch trigger to every table that deliberately has none (e.g. the append-only
-- support_messages, whose 0066 Down then fails).
DROP TRIGGER IF EXISTS trg_catalog_options_touch_updated_at ON catalog_options;
CREATE TRIGGER trg_catalog_options_touch_updated_at
    BEFORE UPDATE ON catalog_options
    FOR EACH ROW EXECUTE FUNCTION app_touch_updated_at();

-- +migrate Down
-- Restores 0024's species list as NOT VALID: rows stored with an admin-added species while this
-- migration was live must not make the rollback fail, but new rows are checked again.
ALTER TABLE livestock_animals DROP CONSTRAINT IF EXISTS livestock_animals_species_check;
ALTER TABLE livestock_animals ADD CONSTRAINT livestock_animals_species_check
    CHECK (species IN ('CATTLE', 'BUFFALO', 'GOAT', 'POULTRY', 'SHEEP')) NOT VALID;
DROP TABLE IF EXISTS catalog_options;
DROP FUNCTION IF EXISTS catalog_options_guard_identity();
DROP FUNCTION IF EXISTS catalog_options_check_parent();
