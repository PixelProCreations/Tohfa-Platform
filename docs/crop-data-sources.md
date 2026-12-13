# Crop data sources and review status

Provenance for the crop-detail seed (`apps/api/src/seed/crop-details/cropDetails.data.ts`, run with
`pnpm --filter @tohfa/api seed:crop-details`). The research was done on 2026-12-09 from public sources
(TNAU Agritech, HRS Ooty, the Nilgiris horticulture department, the Coffee Board, NHB, Wikipedia, FAO).

## NEEDS REVIEW (read this first)

- **Every Tamil name (`name_ta`) needs a native speaker's review.** None was checked by one.
- **Every stage-day split needs review.** No source gives per-stage durations; only each crop's total
  (`duration_days`) is anchored to a source. The splits are estimates that sum to the total.
- **Each crop's low-confidence fields** are listed under the crop below.
- **Perennials** (tea, coffee, cardamom, pepper, avocado, orange, pear, plum, peach, passion fruit):
  `duration_days` and the stages describe ONE cycle of an ESTABLISHED crop (e.g. flowering to harvest;
  for tea, pruning/flush to plucking), so "Planting" / "Young growth" carry nominal 1-day or flush-period
  values. Planting-to-first-harvest ("gestation") is NOT stored anywhere (there is no column); the values
  are listed here only. If milestones should cover a NEW planting, the stage days must be re-based on them.
- **Banana** uses the `short_fruiting_cereal` pattern (one planting-to-harvest cycle per plant) and
  **tea** uses `cut_greens` (repeated plucking; its stage names fit only loosely: "Sowing" = pruning day,
  "Germination" = bud break).
- **Season is not written** by the seed. The research's season judgement is listed per crop; it disagrees
  with the stored `season_months` for **pear, potato and passion fruit** (owner decision, not changed).
- **Zones and soils** were mapped from elevation ranges and soil descriptions; no source names the four
  TOHFA zones or classifies Nilgiris soils by these labels.
- **Variety**: where the research text carried a parenthetical (e.g. "S.795 (Selection 795)"), the stored
  value drops it; the full research text is listed below.

## Botanical names

Applied (owner-approved, the seed overwrites them):

| Crop | Was | Now | Why |
|---|---|---|---|
| spinach | Spinacia oleracea | Beta vulgaris var. bengalensis | TNAU lists the Nilgiris/Ooty-released 'spinach' as Palak Ooty 1, Beta vulgaris var. bengalensis; HRS Ooty also released New Zealand spinach (Tetragonia). No source found that true S. oleracea is grown commercially there. Source: https://agritech.tnau.ac.in/horticulture/horti_vegetables_minor%20vegetables.html |
| orange | Citrus sinensis | Citrus reticulata | Nilgiris horticulture department describes the local crop as 'Mandarin orange'; NHB lists the Nilgiris as a mandarin belt; Fruitnet reports mandarin introduced for Nilgiris citrus revival. TNAU sweet orange (C. sinensis) page does not mention the Nilgiris. Gudalur-specific species not verified, so confirm with the owner before changing. Source: https://nilgiris.nic.in/departments/department-of-horticulture-and-plantation-crops/ ; https://www.nhb.gov.in/model-project-reports/Horticulture Crops\orange\orange1.htm |
| plum | Prunus domestica | Prunus salicina | TNAU plum page covers only Prunus salicina (Japanese plum) with varieties Rubio, Gaviota, Shiro, Satsuma; no source found for P. domestica cultivation in the Nilgiris. Wikipedia confirms P. domestica (European, hexaploid) and P. salicina (Japanese, diploid) are distinct species. Source: https://agritech.tnau.ac.in/horticulture/horti_fruits_plum.html |

Not applied (suggestions only, the stored name is unchanged):

| Crop | Stored | Suggested | Why |
|---|---|---|---|
| carrot | Daucus carota | Daucus carota subsp. sativus | The cultivated carrot is the subspecies sativus; plain 'Daucus carota' also covers the wild carrot (Queen Anne's lace). Minor imprecision, not an error. Source: https://en.wikipedia.org/wiki/Carrot |
| beetroot | Beta vulgaris | Beta vulgaris subsp. vulgaris (Conditiva Group) | Beta vulgaris also covers sugar beet, chard and wild sea beet; beetroot/garden beet is the Conditiva Group of subsp. vulgaris. Minor imprecision. Source: https://en.wikipedia.org/wiki/Beta_vulgaris |
| leek | Allium ampeloprasum | Allium ampeloprasum (Porrum Group) [also written A. ampeloprasum var. porrum] | Species-level name alone also covers wild leek, elephant garlic and kurrat; the leek is the Porrum (Leek) Group. Minor imprecision. Source: https://en.wikipedia.org/wiki/Leek |
| strawberry | Fragaria x ananassa | Fragaria × ananassa (multiplication sign, optionally with authority Duchesne) | Typographic only: the hybrid sign is the cross symbol; species is correct. Source: https://en.wikipedia.org/wiki/Strawberry |
| passion-fruit | Passiflora edulis | Passiflora edulis (keep); optionally Passiflora edulis f. edulis (purple) or f. flavicarpa (yellow) once the grown type is decided | Species correct; Nilgiris has both purple and yellow lines so the DB value is imprecise only at forma level. Source: https://en.wikipedia.org/wiki/Passiflora_edulis |
| banana | Musa acuminata | Musa x paradisiaca (or 'Musa (AAB group)') | Hill/Nendran/Poovan bananas are generally acuminata x balbisiana hybrids rather than pure M. acuminata; Wikipedia gives M. x paradisiaca for the hybrid and M. acuminata for AAA types such as Cavendish. I did not verify the genome group of Virupakshi/Sirumalai from an opened source, so this is a medium-confidence suggestion. Source: https://en.wikipedia.org/wiki/Banana ; https://agritech.tnau.ac.in/horticulture/horti_fruits_banana.html |
| coffee | Coffea arabica | Coffea arabica (keep) - but add a separate robusta crop (Coffea canephora) if Gudalur growers supply robusta | Coffee Board says the Nilgiris grows both Arabica and Robusta; TNAU gives Arabica 1000-1500 m and Robusta 500-1000 m, and Gudalur sits ~900-1100 m. Which species Gudalur farmers mostly grow is not verified. Source: https://coffeeboard.gov.in/coffee-regions-india.html |

## Per crop

### Carrot (`carrot`)

- Overall confidence: high
- Tamil name: கேரட் (**needs review**)
- Variety (research text): Ooty 1
- Season (research judgement, not stored): All Seasons
- Duration: 110 days
- Growth pattern `root_bulb`, stage days (**needs review**): Sowing 3 > Germination 10 > Leaf growth 30 > Root/bulb filling 45 > Maturity 12 > Harvest 10
- Low-confidence fields (**needs review**): stageDays; storageTemp
- Research notes: TNAU carrot page: 'Ooty-1, Early Nantes and New Korda are suitable for cultivation in hilly areas'; 'can be grown throughout the year at an elevation above 1500 metres with assured irrigation' (1000-1500 m: July-Feb); yield '25-30 t/ha in 100-120 days'; deep loose loamy soil, pH 6.0-7.0; Nilgiris listed as a growing district. Gudalur (about 900-1100 m) is below the 1500 m year-round band, so excluded. Nilgiris horticulture page lists carrot in Udhagai, Coonoor and Kotagiri blocks. Stage split and storage temperature are estimates (storage not from an opened source).
- Sources:
  - https://agritech.tnau.ac.in/horticulture/horti_vegetables_carrot.html
  - https://nilgiris.nic.in/departments/department-of-horticulture-and-plantation-crops/
  - https://en.wikipedia.org/wiki/Carrot

### Potato (`potato`)

- Overall confidence: medium
- Tamil name: உருளைக்கிழங்கு (**needs review**)
- Variety (research text): Kufri Jyoti
- Season (research judgement, not stored): All Seasons (stored season_months {1,2,6,7,8,12} disagree; not changed)
- Duration: 110 days
- Growth pattern `tuber`, stage days (**needs review**): Planting 2 > Sprouting 12 > Vine growth 18 > Tuber start 10 > Tuber bulking 38 > Maturity 20 > Harvest 10
- Low-confidence fields (**needs review**): expectedHarvestDays; stageDays; storageTemp; variety (Kufri Jyoti is on the TNAU commonly-cultivated list but TNAU does not say it is specific to the Nilgiris)
- Research notes: TNAU potato page lists Kufri Jyoti, Muthu, Swarna, Thangam, Malar, Soga and Giriraj as commonly cultivated and gives hill seasons: summer Mar-Apr, autumn Aug-Sep, irrigated Jan-Feb; soil friable, porous, well drained, pH 4.8-5.4. The TNAU page gives NO days-to-harvest. 110 days is an estimate based on a web-search snippet (not opened as a page) that put Kufri Jyoti and Giriraj in the 'medium' maturity class, 110-120 days in the southern hills; treat as unverified. Nilgiris horticulture department says vegetables grow in three seasons (Irrigated, Main, Autumn) and lists potato in Udhagai, Coonoor and Kotagiri blocks, so season = All Seasons and Gudalur is excluded. DB season_months {1,2,6,7,8,12} do not match TNAU planting windows (Jan-Feb, Mar-Apr/May, Aug-Sep) exactly; DB looks like harvest-month-ish and was not changed here. Pattern 'tuber' is the obvious fit. Stage split is an estimate. [Reviewer check: potatopro's Kufri Jyoti page gives 'Maturity: Medium' and 'Adaptability: Hills, plains and plateau' but no day count; TNAU potato page gives no harvest days. 110 days remains an unverified estimate.]
- Sources:
  - https://agritech.tnau.ac.in/horticulture/horti_vegetables_potato.html
  - https://nilgiris.nic.in/departments/department-of-horticulture-and-plantation-crops/
  - https://en.wikipedia.org/wiki/Potato
  - https://www.potatopro.com/node/117295

### Cabbage (`cabbage`)

- Overall confidence: medium
- Tamil name: முட்டைகோஸ் (**needs review**)
- Variety (research text): Quisto
- Season (research judgement, not stored): All Seasons
- Duration: 150 days
- Growth pattern `leaf_head`, stage days (**needs review**): Nursery sowing 35 > Transplant 5 > Establishment 15 > Leaf growth 45 > Head/curd forming 40 > Harvest 10
- Low-confidence fields (**needs review**): stageDays; storageTemp; expectedHarvestDays
- Research notes: TNAU cabbage page: hill variety Quisto (plains: Golden Acre, Maha Rani); hill planting Jan-Feb, Jul-Aug and Sep-Oct; sandy loam to clay, pH 5.5-6.5; '70-80 t/ha in 150 days' in the hills; transplant 40-45 day seedlings (page also says 30-40, inconsistent); Nilgiris listed as a growing district. Nilgiris horticulture page lists cabbage in Udhagai, Coonoor and Kotagiri blocks and a state horticulture farm at Nanjanad. 150 days is TNAU's hill figure and is assumed to be from sowing; actual local crops are often shorter. Black Clay excluded despite TNAU 'to clay' because Nilgiris highland soils are loams. Stage split is an estimate.
- Sources:
  - https://agritech.tnau.ac.in/horticulture/horti_vegetables_cabbage.html
  - https://nilgiris.nic.in/departments/department-of-horticulture-and-plantation-crops/
  - https://en.wikipedia.org/wiki/Cabbage

### Cauliflower (`cauliflower`)

- Overall confidence: medium
- Tamil name: காலிஃபிளவர் (**needs review**)
- Variety (research text): Ooty 1
- Season (research judgement, not stored): All Seasons
- Duration: 120 days
- Growth pattern `leaf_head`, stage days (**needs review**): Nursery sowing 30 > Transplant 5 > Establishment 10 > Leaf growth 35 > Head/curd forming 30 > Harvest 10
- Low-confidence fields (**needs review**): stageDays; storageTemp; season
- Research notes: TNAU HRS Ooty release page: Cauliflower Ooty 1 (1998), selection from open-pollinated progenies of local types, 120 days, 46.4 t/ha, seed production feasible in the Nilgiri hills. TNAU cauliflower page lists Ooty 1 under hill varieties; soil deep loam, pH 5.5-6.6; cool moist climate; hill yield 20-30 t/ha; page gives no hill sowing window (plains Sep-Feb). Nilgiris horticulture page lists cauliflower in Udhagai, Coonoor and Kotagiri blocks. Season All Seasons is a judgement from the three-season Nilgiris system, not a stated sowing calendar. Stage split is an estimate; 120 days assumed to be from sowing.
- Sources:
  - https://tnau.ac.in/site/hrs-ooty/?p=379
  - https://agritech.tnau.ac.in/horticulture/horti_vegetables_cauliflower.html
  - https://nilgiris.nic.in/departments/department-of-horticulture-and-plantation-crops/
  - https://en.wikipedia.org/wiki/Cauliflower

### Beetroot (`beetroot`)

- Overall confidence: medium
- Tamil name: பீட்ரூட் (**needs review**)
- Variety (research text): Ooty 1
- Season (research judgement, not stored): All Seasons
- Duration: 120 days
- Growth pattern `root_bulb`, stage days (**needs review**): Sowing 3 > Germination 10 > Leaf growth 30 > Root/bulb filling 50 > Maturity 17 > Harvest 10
- Low-confidence fields (**needs review**): stageDays; storageTemp; season
- Research notes: TNAU beetroot page: popular varieties Ooty 1, Crimson Globe, Detroit Dark Red, Red Ball; planted July-August; 'yields about 20-25 t/ha in 120 days'; all friable soils, pH 6.0-7.0. 120 days is the TNAU figure (Ooty 1 specific duration not opened). Season set to All Seasons because the Nilgiris vegetable season system has Irrigated/Main/Autumn windows and the freshplaza 2026 report lists beetroot among current Nilgiris crops, but TNAU itself only states July-August planting (Kharif-like) - low confidence on season. Zones: Nilgiris-wide highland crop; Gudalur excluded as an assumption.
- Sources:
  - https://agritech.tnau.ac.in/horticulture/horti_vegetables_beetroot.html
  - https://www.freshplaza.com/asia/article/9868003/india-s-nilgiris-vegetable-acreage-falls-40-in-2026/
  - https://en.wikipedia.org/wiki/Beta_vulgaris

### Radish (`radish`)

- Overall confidence: medium
- Tamil name: முள்ளங்கி (**needs review**)
- Variety (research text): White Icicle
- Season (research judgement, not stored): All Seasons
- Duration: 45 days
- Growth pattern `root_bulb`, stage days (**needs review**): Sowing 2 > Germination 5 > Leaf growth 12 > Root/bulb filling 18 > Maturity 4 > Harvest 4
- Low-confidence fields (**needs review**): stageDays; storageTemp; season
- Research notes: TNAU radish page: hill varieties White Icicle, Scarlet Globe, Rapid Red White Tipped; sow June-July in the hills; sandy loam with high organic matter, pH 5.5-6.8; '20-30 t/ha in 45-60 days'; Nilgiris listed as a growing district. Season All Seasons is a judgement (short-duration crop, cool Nilgiris climate allows repeated sowings; TNAU only states Jun-Jul for hills). Radish is not on the Nilgiris horticulture department page text but is listed as grown in the freshplaza 2026 article (not opened as supporting season data). Stage split is an estimate.
- Sources:
  - https://agritech.tnau.ac.in/horticulture/horti_vegetables_radish.html
  - https://www.freshplaza.com/asia/article/9868003/india-s-nilgiris-vegetable-acreage-falls-40-in-2026/
  - https://en.wikipedia.org/wiki/Radish

### Garlic (`garlic`)

- Overall confidence: high
- Tamil name: பூண்டு (**needs review**)
- Variety (research text): Ooty 1
- Season (research judgement, not stored): All Seasons
- Duration: 120 days
- Growth pattern `root_bulb`, stage days (**needs review**): Sowing 4 > Germination 10 > Leaf growth 35 > Root/bulb filling 50 > Maturity 11 > Harvest 10
- Low-confidence fields (**needs review**): stageDays; storageTemp
- Research notes: TNAU garlic page: Ooty 1 released 1991 (germplasm selection), 120-130 days, 17 t/ha, dull white bulbs 30-40 g; Ooty 2 released 2019; hill seasons June-July and October-November; grows at 1,200-2,000 m; pH 6-7. TNAU HRS Ooty release page: Garlic Ooty 1 (1991) 120-130 days, Garlic Ooty 2 clonal selection from the Nilgiris, 115-125 days. Two sowing windows (Jun-Jul = Kharif-like, Oct-Nov = Rabi-like) so All Seasons. Nilgiris horticulture page lists garlic in Udhagai, Coonoor and Kotagiri blocks. Expected harvest set to 120 (lower end of the 120-130 range). Stage split and storage temperature are estimates.
- Sources:
  - https://agritech.tnau.ac.in/horticulture/horti_vegetables_garlic.html
  - https://tnau.ac.in/site/hrs-ooty/?p=379
  - https://nilgiris.nic.in/departments/department-of-horticulture-and-plantation-crops/
  - https://en.wikipedia.org/wiki/Garlic

### Leek (`leek`)

- Overall confidence: low
- Tamil name: லீக் (**needs review**)
- Variety (research text): King Richard
- Season (research judgement, not stored): Rabi
- Duration: 120 days
- Growth pattern `root_bulb`, stage days (**needs review**): Sowing 4 > Germination 10 > Leaf growth 40 > Root/bulb filling 45 > Maturity 11 > Harvest 10
- Low-confidence fields (**needs review**): variety; season; suitableZones; suitableSoils; expectedHarvestDays; stageDays; storageTemp; classification
- Research notes: No TNAU, ICAR or Nilgiris-specific leek cultivation page could be opened (TNAU leek page 404). Verified only: Wikipedia names 'King Richard' as a leek cultivar, says leek is usually sown densely in seedbeds and transplanted at about 12 weeks, and is cold-tolerant; FAO Ecocrop says it can be harvested after 120-150 days and needs moist soil; freshplaza (2026) lists leek among crops grown in the Nilgiris. 'King Richard' is NOT verified as a cultivar actually grown in the Nilgiris - replace if a local variety is known. Season 'Rabi' is a judgement (cool-season; south-hill sowing Sep-Feb appeared only in an unopened search snippet). Leek has no true bulb; classification 'Bulb' chosen as the closest Allium option (alternative: Leafy Vegetable). growthPattern root_bulb chosen because leek has no nursery/transplant pattern that also fits; its 'Root/bulb filling' stage stands for shaft thickening. Soils, zones and stage split are assumptions.
- Sources:
  - https://en.wikipedia.org/wiki/Leek
  - https://ecocrop.apps.fao.org/ecocrop/srv/en/cropView?id=363
  - https://www.freshplaza.com/asia/article/9868003/india-s-nilgiris-vegetable-acreage-falls-40-in-2026/

### Celery (`celery`)

- Overall confidence: medium
- Tamil name: செலரி (**needs review**)
- Variety (research text): Ooty 1
- Season (research judgement, not stored): All Seasons
- Duration: 115 days
- Growth pattern `leaf_head`, stage days (**needs review**): Nursery sowing 70 > Transplant 2 > Establishment 8 > Leaf growth 25 > Head/curd forming 5 > Harvest 5
- Low-confidence fields (**needs review**): stageDays; expectedHarvestDays; suitableZones; suitableSoils; storageTemp (0 C per FAO for celery; 0-2 C chosen as a range)
- Research notes: TNAU Agritech and HRS Ooty (Ooty 1, released 2006, selection from germplasm) state 'harvest in 115 days' and 30.5 t/ha, with seedlings ready after 75 days in the nursery. It is not stated whether 115 days counts from sowing or from transplanting; the TNAU minor-vegetables table gives total crop duration 4-5 months (Standard Bearer, Wright Grove Giant, Pascal), so field-to-harvest may be longer. 115 is used as written; if it is counted from transplanting the true sowing-to-harvest figure is ~190 days. TNAU lists three seasons (Feb-Apr, Apr-Jun, Aug-Oct) and says it can be grown through the year in the Nilgiris, hence All Seasons. Zones assumed to be the three cool highland zones (TNAU text only says 'mountainous areas' and Nilgiris district; it also says 'height of 900 m'). Soil: TNAU says fertile well-drained, rich laterite-type soil, pH 6-6.5. growthPattern leaf_head chosen because celery is nursery-sown then transplanted; 'Head/curd forming' is mapped to stalk bunching. stageDays split is an estimate (only 75-day nursery and 115-day harvest are sourced). Zone/soil mapping to the DB lists is the agent's judgement.
- Sources:
  - https://agritech.tnau.ac.in/horticulture/horti_vegetables_celery.html
  - https://tnau.ac.in/site/hrs-ooty/?p=379
  - https://agritech.tnau.ac.in/ta/horticulture/horti_vegetables_celery_ta.html
  - https://agritech.tnau.ac.in/horticulture/horti_vegetables_minor%20vegetables.html
  - https://www.fao.org/4/x5403e/x5403e09.htm

### Lettuce (`lettuce`)

- Overall confidence: low
- Tamil name: லெட்டூஸ் (**needs review**)
- Variety (research text): Great Lakes
- Season (research judgement, not stored): All Seasons
- Duration: 80 days
- Growth pattern `leaf_head`, stage days (**needs review**): Nursery sowing 25 > Transplant 3 > Establishment 7 > Leaf growth 30 > Head/curd forming 10 > Harvest 5
- Low-confidence fields (**needs review**): variety; expectedHarvestDays; stageDays; storageTemp; suitableSoils
- Research notes: TNAU minor-vegetables page: lettuce head and leaf cos types, spacing 30 x 15 cm, 'crop duration 2 months', yield 10-15 t/ha, no season stated. A lettuce guide (Slideshare) says Iceberg and Great Lakes are the popular head types in India, nursery 21-28 days (4-5 weeks), cool season 10-20 C mean temperature, pH about 6.0, and that the Nilgiri hills are an emerging iceberg production hub; Wikipedia gives 65-130 days planting to harvest. 'Great Lakes' is verified as a common Indian head lettuce but NOT as the specific cultivar used in the Nilgiris. 80 days = about 25 days nursery + about 55-60 days TNAU crop duration (assumption). Season All Seasons: TNAU snippet says harvest continues throughout the year (not fully opened); Nilgiris mild year-round climate. Soils and stage split are assumptions.
- Sources:
  - https://agritech.tnau.ac.in/horticulture/horti_vegetables_minor%20vegetables.html
  - https://www.slideshare.net/AmarSawant10/lettuce-cultivation-guide
  - https://en.wikipedia.org/wiki/Lettuce

### Broccoli (`broccoli`)

- Overall confidence: low
- Tamil name: ப்ரோக்கோலி (**needs review**)
- Variety (research text): Pusa KTS-1
- Season (research judgement, not stored): All Seasons
- Duration: 100 days
- Growth pattern `leaf_head`, stage days (**needs review**): Nursery sowing 25 > Transplant 5 > Establishment 10 > Leaf growth 30 > Head/curd forming 20 > Harvest 10
- Low-confidence fields (**needs review**): variety; season; expectedHarvestDays; stageDays; suitableSoils
- Research notes: No TNAU/ICAR broccoli page could be opened (TNAU broccoli page 404). A broccoli production slide deck (Slideshare) lists Pusa KTS-1 and Palam Samridhi as Indian varieties, says the crop is mostly grown in hilly regions including the Nilgiri hills, 3-4 week seedlings for transplanting, soil sandy to sandy loam pH 6-6.8, storage about 0 C at 80-85% RH, and gives no Nilgiris sowing window. Wikipedia: 12-20 C optimum, growth season 14-15 weeks (about 100 days). Pusa KTS-1 is a North Indian release and is NOT verified as the cultivar grown in the Nilgiris (growers there mostly use private-sector hybrids per general reports; no source opened). Season All Seasons is a judgement from the year-round mild climate. 100 days and the stage split are estimates built on 14-15 weeks.
- Sources:
  - https://www.slideshare.net/slideshow/production-technology-of-broccoli/55751799
  - https://en.wikipedia.org/wiki/Broccoli
  - https://www.dtnext.in/tamilnadu/2018/04/21/chinese-veggies-a-cash-crop-for-nilgiris

### Peas (`peas`)

- Overall confidence: medium
- Tamil name: பட்டாணி (**needs review**)
- Variety (research text): Ooty 1
- Season (research judgement, not stored): Rabi
- Duration: 75 days
- Growth pattern `pods`, stage days (**needs review**): Sowing 2 > Germination 8 > Plant growth 22 > Flowering 15 > Pod setting 15 > Picking 7 > Final harvest 6
- Low-confidence fields (**needs review**): season; suitableZones; stageDays; Nilgiris sowing windows
- Research notes: TNAU Agritech peas: harvest 75 days after sowing; variety list Ooty 1, Bonneville, Arkel, Azad; well-drained loam pH 6-7.5; 12-15 C best for flowering and pod set; sowing Feb-Mar and Oct-Nov (stated for the plains, no hill window given). HRS Ooty: Peas Ooty 1, 2000, pure line PS-33-1, 90 days, 11.1 t/ha rainfed / 12.9 irrigated. Season Rabi chosen from the cool-season requirement and the Oct-Nov window; the DB season_months (Nov-Mar) agree; a Nilgiris-specific Mar-Apr sowing could also exist (not verified). Storage: FAO green peas 0 C. stageDays estimate; the 75-day figure is first picking, crop duration 90 d.
- Sources:
  - https://agritech.tnau.ac.in/horticulture/horti_vegetables_peas.html
  - https://tnau.ac.in/site/hrs-ooty/?p=379
  - https://ta.wikipedia.org/wiki/பட்டாணி
  - https://www.fao.org/4/x5403e/x5403e09.htm

### Beans (`beans`)

- Overall confidence: medium
- Tamil name: பீன்ஸ் (**needs review**)
- Variety (research text): Ooty 1
- Season (research judgement, not stored): All Seasons
- Duration: 70 days
- Growth pattern `pods`, stage days (**needs review**): Sowing 2 > Germination 8 > Plant growth 20 > Flowering 13 > Pod setting 15 > Picking 7 > Final harvest 5
- Low-confidence fields (**needs review**): stageDays; suitableZones; expectedHarvestDays (range 60-75 d; 70 is midpoint)
- Research notes: TNAU Agritech French beans: hills sowing February-March (bush) and Feb-Mar plus July-Aug (pole); well-drained loam pH 5.5-6.0; pole types ready for harvest in 60-75 days, bush in 50 days; Ooty 1 listed under pole types (page is inconsistent, also in a bush list). HRS Ooty: French bean Ooty 1, 1999, pure line from PV-26, 80 days, 33.68 t/ha, stringless. A 2022 EJPB paper (seen in search results, not opened) is reported to call it pole type. Two sowing windows so All Seasons. Zones assumed (cool highlands; TNAU says hill zones, no zone names). Storage: FAO snap/green beans 4-7 C. stageDays is an estimate; picking continues past the first-harvest day to about 90-110 d.
- Sources:
  - https://agritech.tnau.ac.in/horticulture/horti_vegetables_french%20beans.html
  - https://tnau.ac.in/site/hrs-ooty/?p=379
  - https://en.wikipedia.org/wiki/Phaseolus_vulgaris
  - https://www.fao.org/4/x5403e/x5403e09.htm

### Spinach (`spinach`)

- Overall confidence: medium
- Tamil name: பாலக் கீரை (**needs review**)
- Variety (research text): Palak Ooty 1
- Season (research judgement, not stored): All Seasons
- Duration: 45 days
- Growth pattern `cut_greens`, stage days (**needs review**): Sowing 1 > Germination 6 > Leaf growth 30 > First cut 4 > Repeat cuts 4
- Low-confidence fields (**needs review**): suitableZones; suitableSoils; stageDays; storageTemp (FAO lists 0 C for spinach); botanical species of the market product
- Research notes: TNAU HRS Ooty released 'Palak Ooty 1' (1995, selection from germplasm): first picking 45 days after sowing, then every 15 days; page also lists year-round growing and frost tolerance. TNAU Agritech minor-vegetables table lists Palak as Beta vulgaris var. bengalensis, variety Ooty 1, first harvest of leaves one month after sowing, total duration 3 months. The Nilgiris-released 'spinach' cultivar is therefore palak (Beta vulgaris), NOT Spinacia oleracea; HRS Ooty also released New Zealand spinach (Tetragonia, 135 d). I found no source confirming true Spinacia oleracea is commercially grown in the Nilgiris. Season All Seasons because year-round growing is stated. Soil: no soil is stated on the TNAU palak/spinach pages; well-drained loam is an assumption. stageDays is an estimate.
- Sources:
  - https://tnau.ac.in/site/hrs-ooty/?p=379
  - https://agritech.tnau.ac.in/horticulture/horti_vegetables_minor%20vegetables.html
  - https://en.wikipedia.org/wiki/Spinach
  - https://en.wikipedia.org/wiki/Beta_vulgaris

### Coriander (`coriander`)

- Overall confidence: low
- Tamil name: கொத்தமல்லி (**needs review**)
- Variety (research text): CO 3
- Season (research judgement, not stored): All Seasons
- Duration: 35 days
- Growth pattern `cut_greens`, stage days (**needs review**): Sowing 1 > Germination 7 > Leaf growth 22 > First cut 3 > Repeat cuts 2
- Low-confidence fields (**needs review**): variety; suitableZones; suitableSoils; season; stageDays; storageTemp; Nilgiris-specific sowing windows
- Research notes: TNAU Agritech spice-crops page: sowing seasons June-July and October-November; for leaf, pull plants at 30-40 days; cool, frost-free climate with 20-25 C optimum; well-drained silt or loamy soil; grain varieties mature in 90-110 days. CO 3 (90-day, wilt/grain-mould tolerant) is a TNAU variety named on that page but it is a grain-type, not a Nilgiris-specific leaf cultivar; I found no verified Nilgiris-released coriander cultivar. The page gives two sowing windows so All Seasons is used; cool-zone suitability is inferred from the 20-25 C optimum and not from a Nilgiris source. Storage: FAO table does not list coriander; 0-2 C is the leafy-herb assumption. Cut_greens used although leaf coriander is typically cut once; stageDays estimated.
- Sources:
  - https://agritech.tnau.ac.in/horticulture/horti_spice%20crops_corinader.html
  - https://ta.wikipedia.org/wiki/கொத்துமல்லி
  - https://www.fao.org/4/x5403e/x5403e09.htm

### Mint (`mint`)

- Overall confidence: low
- Tamil name: புதினா (**needs review**)
- Variety (research text): MSS-1
- Season (research judgement, not stored): Kharif
- Duration: 150 days
- Growth pattern `cut_greens`, stage days (**needs review**): Sowing 5 > Germination 20 > Leaf growth 115 > First cut 5 > Repeat cuts 5
- Low-confidence fields (**needs review**): variety; suitableZones; suitableSoils; season; expectedHarvestDays; stageDays; storageTemp
- Research notes: TNAU Agritech aromatic-crops page (Mentha sp. generally, mainly oil mints): planting June-July with rooted cuttings, well-drained loam rich in organic matter pH 6.5-7.0, first cutting about 5 months after planting, subsequent cuttings every 3 months; lists spearmint MSS-1, MSS-5, Punjab Spearmint-1. These are oil-yield cultivars from northern India, not Nilgiris cultivars; I found no Nilgiris-specific mint data. 150 days is TNAU's figure for the commercial oil crop; garden/culinary mint is cut much sooner, so the real farm figure may be lower (~60-90 d). Season Kharif follows the June-July planting. Zones are an assumption (cool highlands). Storage 0-2 C assumed (FAO table has no mint entry). Wikipedia confirms Mentha spicata L. is a perennial in Lamiaceae. stageDays estimated.
- Sources:
  - https://agritech.tnau.ac.in/horticulture/horti_aromatic%20crops_mint.html
  - https://en.wikipedia.org/wiki/Spearmint
  - https://ta.wikipedia.org/wiki/புதினா

### Avocado (`avocado`)

- Overall confidence: low
- Tamil name: வெண்ணெய்ப் பழம் (**needs review**)
- Variety (research text): TKD.1 (TNAU selection)
- Season (research judgement, not stored): Kharif
- Duration: 210 days
- Gestation, planting to first commercial harvest (not stored): 1460 days
- Growth pattern `perennial_tree`, stage days (**needs review**): Planting 1 > Young growth 30 > Flowering 30 > Fruit/berry setting 30 > Ripening 100 > Harvest 19
- Low-confidence fields (**needs review**): season; suitableZones; suitableSoils; expectedHarvestDays; stageDays; variety (not verified as grown in Nilgiris); storageTemp (verified only as cooler holding 3.3-5.6 C); nameTa
- Research notes: Verified: TKD.1 (also PA 2) is a TNAU selection from a germplasm pool recommended for lower Palnis, Shevaroys and other Tamil Nadu hills, rainfed or irrigated, dark green round medium fruit, matures earlier in the season. Nilgiris horticulture page: planting material of avocado is supplied under a state scheme; no varieties or months given. Wikipedia: 4-6 years planting to first fruit (used 4 years); flowering-to-harvest not stated; storage in coolers 3.3-5.6 C. I could NOT find an authoritative Nilgiris avocado harvest calendar (search results suggest varying months by variety and region, and one Chennai market report mentions Oct-Dec), so season, expectedHarvestDays (210 = about 7 months, assumed) and the DB months {8-11} are unverified. Zones are plausible mid elevations only. Tamil name: Wikipedia Tamil link is ஆனைக்கொய்யா; வெண்ணெய்ப் பழம் is a common descriptive name but I did not verify market usage. Caution: TNAU's 'Butter Pear Ooty 1' is a PEAR (Pyrus), not avocado, despite the name.
- Sources:
  - https://en.wikipedia.org/wiki/Avocado
  - https://agritech.tnau.ac.in/horticulture/horti_TNAU_varieties_fc_avacado.html
  - https://nilgiris.nic.in/departments/department-of-horticulture-and-plantation-crops/

### Plum (`plum`)

- Overall confidence: low
- Tamil name: பிளம்ஸ் (**needs review**)
- Variety (research text): Gaviota
- Season (research judgement, not stored): Zaid
- Duration: 120 days
- Gestation, planting to first commercial harvest (not stored): 1095 days
- Growth pattern `perennial_tree`, stage days (**needs review**): Planting 1 > Young growth 20 > Flowering 14 > Fruit/berry setting 25 > Ripening 50 > Harvest 10
- Low-confidence fields (**needs review**): variety (Nilgiris use not verified); season; expectedHarvestDays; gestationDays; stageDays; storageTemp; nameTa
- Research notes: TNAU plum page covers only Prunus salicina (not P. domestica): varieties Rubio (early), Hale/Gaviota/Abundance (mid-season, listed with June-July), Shiro/Kelsey/Satsuma (late); red lateritic soil pH 5.8-6.2; above 1200 m; one-year budded plants planted June-Nov. The page does not state harvest months, flowering, or time to bearing, so Jun-Jul as harvest is only suggestive. Madras Agricultural Journal abstract (Studies in Plum Production on the Nilgiris): plum is the leading fruit crop on the Nilgiris, about 150 acres, highest-yielding deciduous fruit, perishable, acidity disliked by South Indian consumers; full text with varieties/species not read. indiaagronet lists Japanese plum cultivars Rubio, Alu Bokhara, Gaviota, Shiro, Combination, Hale. Because I found no Nilgiris-specific cultivar record, the variety is the TNAU-listed Gaviota. DB months {4,5,6} vs TNAU hints June-Aug: unresolved; Kerala (Kanthalloor) harvest early May-June came only from an unopened search snippet. gestationDays=1095 (3 years) and expectedHarvestDays=120 are assumptions. Tamil: Wikipedia link title is கொத்துப்பேரி; பிளம்ஸ் is the transliterated market name, not verified.
- Sources:
  - https://agritech.tnau.ac.in/horticulture/horti_fruits_plum.html
  - https://masujournal.org/view_archive_journal.php?id=6257
  - https://indiaagronet.com/horticulture/CONTENTS/Temperate%20Fruits.htm
  - https://en.wikipedia.org/wiki/Plum

### Peach (`peach`)

- Overall confidence: low
- Tamil name: பீச் (**needs review**)
- Variety (research text): Flordasun (listed by TNAU as Floridasun)
- Season (research judgement, not stored): Zaid
- Duration: 120 days
- Gestation, planting to first commercial harvest (not stored): 1095 days
- Growth pattern `perennial_tree`, stage days (**needs review**): Planting 1 > Young growth 20 > Flowering 14 > Fruit/berry setting 25 > Ripening 50 > Harvest 10
- Low-confidence fields (**needs review**): variety (Nilgiris use not verified); season; expectedHarvestDays; stageDays; nameTa
- Research notes: TNAU peach page: species Prunus persica, red lateritic soil pH 5.8-6.2, elevations up to 2000 m, one-year budded plants, listed varieties Killikrankie and Floridasun (April-May group), Shaw Pasand (June-July), Red Shanghai (July-August); the page does not state whether those months are planting or harvest dates and gives no time to bearing. Wikipedia: typical cultivars bear in the third year (gestationDays=1095), most cultivars need 600-1000 chilling hours, low-chill under 100, storage at 0 C high humidity. Nilgiris horticulture page lists peach among temperate crops at higher elevation. Flowering-to-harvest of 120 days is an assumption (a 3-5 month figure appeared only in an unopened search snippet). DB months {4,5,6} match the early/mid group if those months are harvest dates. Tamil: Wikipedia link title குழிப்பேரி; பீச் is the transliterated market name, not verified.
- Sources:
  - https://agritech.tnau.ac.in/horticulture/horti_fruits_peach.html
  - https://en.wikipedia.org/wiki/Peach
  - https://nilgiris.nic.in/departments/department-of-horticulture-and-plantation-crops/

### Pear (`pear`)

- Overall confidence: medium
- Tamil name: பேரிக்காய் (**needs review**)
- Variety (research text): Butter Pear Ooty 1
- Season (research judgement, not stored): Zaid (stored season_months {6,7,8} disagree; not changed)
- Duration: 120 days
- Gestation, planting to first commercial harvest (not stored): 1460 days
- Growth pattern `perennial_tree`, stage days (**needs review**): Planting 1 > Young growth 20 > Flowering 14 > Fruit/berry setting 25 > Ripening 50 > Harvest 10
- Low-confidence fields (**needs review**): expectedHarvestDays; gestationDays; stageDays; storageTemp; season vs DB months
- Research notes: Verified from the TNAU 2014 variety-release document (text extracted from its PDF; the Tamil section is in a legacy font but the English block is readable) and the HRS Ooty variety page: Butter Pear Ooty 1 (released 2013) is a clonal selection grafted on common pear, suited to Udhagamandalam, Coonoor and Kotagiri taluks above 1800 m, harvest in April-May, yield 97 kg/tree/year, planting June-Nov, moderately resistant to aphids and fire blight. TNAU pear page: species Pyrus communis; Kieffer, William, Jargonelle also listed for Tamil Nadu; early varieties harvested May-June and late ones July-Oct; red laterite soil pH 5.8-6.2; elevations above 1200 m. So the species is European P. communis per TNAU; I found no source showing Nilgiris sand pear (P. pyrifolia) or Kieffer-type hybrids, but Kieffer is listed for Tamil Nadu. DB months {6,7,8} do not match this cultivar (Apr-May); TNAU generic range is May-Oct. Season set to Zaid for the chosen cultivar. indiaagronet: pyramid-trained pear on quince flowers in the 4th year, used for gestationDays=1460 (estimate). Flowering-to-harvest (120 d) and storage temperature are not sourced; Wikipedia only says ripe pears keep 2-3 days refrigerated.
- Sources:
  - https://agritech.tnau.ac.in/horticulture/horti_fruits_pear.html
  - https://tnau.ac.in/site/hrs-ooty/?p=379
  - https://agritech.tnau.ac.in/crop_improvement/pdf/2014/Variety%20release%202014.pdf
  - https://en.wikipedia.org/wiki/Pear
  - https://indiaagronet.com/horticulture/CONTENTS/Temperate%20Fruits.htm

### Passion Fruit (`passion-fruit`)

- Overall confidence: medium
- Tamil name: பேஷன் ஃப்ரூட் (**needs review**)
- Variety (research text): Ooty Purple
- Season (research judgement, not stored): All Seasons (stored season_months {6,7,8,9,10} disagree; not changed)
- Duration: 75 days
- Gestation, planting to first commercial harvest (not stored): 300 days
- Growth pattern `perennial_tree`, stage days (**needs review**): Planting 1 > Young growth 1 > Flowering 7 > Fruit/berry setting 14 > Ripening 50 > Harvest 2
- Low-confidence fields (**needs review**): variety; expectedHarvestDays; stageDays; suitableZones; season; gestationDays (9-12 months range)
- Research notes: expectedHarvestDays = flowering-to-harvest of an established vine: sources give 60-70 d (fruit set to harvest, Krishisandesh), 60-90 d with 70-75 peak (SlideShare), 80-90 d (Agrifarming); 75 used. stageDays sum to 75 for that cycle; the Planting and Young growth stages are 1 day each only because they have already happened (they sit in gestationDays); Flowering 7, Fruit setting 14, Ripening 50, Harvest 2 are estimates. gestationDays 300 = planting to first fruit about 10 months (Agrifarming 'start fruiting after 10 months'; Krishisandesh first fruit from 9th month for cuttings, 10-12 months for seedlings, full bearing 15-18 months); range 270-360. Type: TNAU lists purple (P. edulis), yellow (P. edulis var. flavicarpa) and the IIHR Chettalli 'Kaveri' purple x yellow hybrid as the commercial types in India; purple is productive at higher elevations (to ~2000 m, temperature below 15 C restricts growth) and yellow at lower elevations. TNAU says it is cultivated in some parts of the Nilgiris; Krishisandesh names local 'Ooty Purple' and 'Ooty Yellow' lines; a Deccan Chronicle article describes a yellow-skinned fruit in the Nilgiris, so BOTH types occur and I could not establish which dominates. Purple chosen for the cool highlands; Gudalur (~900-1,100 m) could suit yellow/Kaveri. Ooty Zone (2,200-2,400 m) excluded because it is above the ~2,000 m limit (inference). Sources give harvest Aug-Dec and Mar-May (TNAU PDF: prune after April and December harvests) and Jun-Aug / Nov-Jan (SlideShare), while DB season_months are 6-10: partial mismatch. Planting is advised May-June after monsoon. Storage: FAO 7-10 C.
- Sources:
  - https://agritech.tnau.ac.in/banking/pdf/Passion%20Fruit.pdf
  - https://www.agrifarming.in/passion-fruit-farming
  - https://www.krishisandesh.com/passion-fruit-plantation-guide/
  - https://www.slideshare.net/slideshow/passion-fruit-247824882/247824882
  - https://en.wikipedia.org/wiki/Passiflora_edulis
  - https://www.deccanchronicle.com/nation/crime/260519/nilgiris-clime-highly-conducive-for-passion-fruit.html
  - https://www.fao.org/4/x5403e/x5403e09.htm

### Strawberry (`strawberry`)

- Overall confidence: low
- Tamil name: ஸ்ட்ராபெர்ரி (**needs review**)
- Variety (research text): Camarosa
- Season (research judgement, not stored): Rabi
- Duration: 90 days
- Growth pattern `short_fruiting_cereal`, stage days (**needs review**): Planting 2 > Establishment 38 > Flowering 10 > Fruit setting 10 > Ripening 28 > Harvest 2
- Low-confidence fields (**needs review**): expectedHarvestDays; stageDays; suitableZones; suitableSoils; season; Nilgiris field planting window
- Research notes: Only Nilgiris-specific data found: HRS Ooty greenhouse trial (2018-2020) of nine cultivars (Camarosa, Winter Dawn, Nabila, Akihime, Flavia, Rania, Flaminia, Capri, Sweet Charlie), runners planted December 2018, 25x25 cm; highest yield Flavia; Better India reports an Ooty organic farm (polyhouse, from 3,000 saplings; ~90 days to prepare plants + 20 days to harvest). The trial paper gives no days-to-first-harvest. First-harvest 90 days is inferred: a Bihar planting-date study (ICAR IJAS 2017) gives 41-50 d to flower initiation and 57-64 d to fruit set; berries ripen about 28-30 d after bloom (general extension figure, search snippet only). Pattern short_fruiting_cereal chosen as the closest 6-stage fit (runner planting, establishment, flowering, fruit setting, ripening, harvest). Camarosa chosen as a cultivar verified in the HRS Ooty trial, not as a recommended one. Soil and zone are assumptions; no TNAU strawberry crop page was found (404). Storage: FAO strawberry 0 C. DB season_months Nov-Mar fit a winter-fruiting greenhouse crop. Tamil Wikipedia sidebar title is செம்புற்று; ஸ்ட்ராபெர்ரி (transliteration) is the market usage.
- Sources:
  - https://sdiopr.s3.ap-south-1.amazonaws.com/2024/Jan/01%20Jan%2023/2023_IJECC_111370/Revised-ms_IJECC_111370_v1.pdf
  - https://epubs.icar.org.in/index.php/IJAgS/article/download/76497/31940/193981
  - https://thebetterindia.com/145088/news-nilgiri-organic-strawberries-babu-rajshekar-ooty-organic-farming-mukurthi
  - https://www.fao.org/4/x5403e/x5403e09.htm
  - https://en.wikipedia.org/wiki/Strawberry

### Orange (`orange`)

- Overall confidence: low
- Tamil name: ஆரஞ்சு (**needs review**)
- Variety (research text): Coorg Mandarin (Coorg Santra)
- Season (research judgement, not stored): Rabi
- Duration: 225 days
- Gestation, planting to first commercial harvest (not stored): 1460 days
- Growth pattern `perennial_tree`, stage days (**needs review**): Planting 1 > Young growth 30 > Flowering 30 > Fruit/berry setting 34 > Ripening 110 > Harvest 20
- Low-confidence fields (**needs review**): variety; suitableZones; suitableSoils; storageTemp; stageDays; botanical identity for Gudalur (sweet orange not ruled out)
- Research notes: Nilgiris horticulture department page says 'Mandarin orange' is grown at mid elevation; NHB mandarin project report lists the Nilgiris as a South Indian mandarin belt (with Coorg) and names Coorg Santra among varieties; Fruitnet reports a new mandarin on rough lemon rootstock introduced at Udhagamandalam/Kookalthorai, bearing in the 4th year. TNAU's separate sweet orange (Citrus sinensis) page names only Sathukudi, bears from year 5, and never mentions the Nilgiris or Gudalur. So the DB Citrus sinensis looks wrong for the Nilgiris highlands, but whether Gudalur growers have sweet orange is NOT verified; Coffee Board only says orange is a Nilgiris coffee intercrop (species unspecified). NHB: bearing from 4th year, substantial from 6th; mrig bahar flowers Jul-Aug and matures Feb-Mar (about 7-8 months, my inference, so 225 days); fits DB {11,12,1,2} loosely. Variety Coorg Santra is from the NHB list, not verified as planted in Nilgiris; if sweet orange is intended use Sathukudi (TNAU). Tamil: ஆரஞ்சு is the common market name; Wikipedia's sweet-orange Tamil title is தோடம்பழம். Storage temperature is generic; Wikipedia gives none. [Reviewer edit: Ooty Zone removed. The Nilgiris horticulture department page says mandarin orange is grown at MID elevation; the Ooty plateau (~2200 m+) is the high-elevation temperate belt. Coonoor/Kotagiri are kept only for their lower slopes; confirm with the owner.]
- Sources:
  - https://nilgiris.nic.in/departments/department-of-horticulture-and-plantation-crops/
  - https://www.nhb.gov.in/model-project-reports/Horticulture Crops\orange\orange1.htm
  - https://fruitnet.com/asiafruit/tamil-nadu-receives-citrus-revival/158838.article
  - https://agritech.tnau.ac.in/horticulture/horti_fruits_sweetorange.html
  - https://en.wikipedia.org/wiki/Orange_(fruit)

### Banana (`banana`)

- Overall confidence: medium
- Tamil name: வாழைப்பழம் (**needs review**)
- Variety (research text): Virupakshi (hill banana)
- Season (research judgement, not stored): All Seasons
- Duration: 410 days
- Gestation, planting to first commercial harvest (not stored): 410 days (same as the cycle: each plant fruits once)
- Growth pattern `short_fruiting_cereal`, stage days (**needs review**): Planting 1 > Establishment 279 > Flowering 15 > Fruit setting 35 > Ripening 70 > Harvest 10
- Low-confidence fields (**needs review**): variety (Nilgiris/Gudalur use not verified); suitableSoils; stageDays; season
- Research notes: TNAU banana page: Virupakshi, Sirumalai and Namarai are popular hill varieties; Nendran dual purpose; Red banana also grown in hills; bunches ready 12-15 months after planting and mature 100-150 days after flowering; well-drained loam, avoid alkaline/saline soils. The page does not mention the Nilgiris; the Nilgiris horticulture page only says banana is notified under crop insurance in Gudalur block (no varieties). Pattern short_fruiting_cereal chosen over perennial_tree because banana completes a single planting-to-harvest cycle per plant (Planting, Establishment=vegetative growth, Flowering=shooting, Fruit setting, Ripening=bunch fill, Harvest); the 410-day figure is the midpoint of 12-15 months and the stage split is an estimate (flower-to-harvest set to 130 days within TNAU's 100-150). gestationDays equals expectedHarvestDays because the plant crop is the cycle. Storage 13 C is Wikipedia's figure for 3-4 week transport/storage. Season All Seasons because planting and harvest are staggered year-round (DB: all months). Elevation suits only Gudalur (900-1100 m) in practice.
- Sources:
  - https://agritech.tnau.ac.in/horticulture/horti_fruits_banana.html
  - https://en.wikipedia.org/wiki/Banana
  - https://nilgiris.nic.in/departments/department-of-horticulture-and-plantation-crops/

### Black Pepper (`pepper`)

- Overall confidence: medium
- Tamil name: மிளகு (**needs review**)
- Variety (research text): Karimunda
- Season (research judgement, not stored): Rabi
- Duration: 210 days
- Gestation, planting to first commercial harvest (not stored): 1095 days
- Growth pattern `perennial_tree`, stage days (**needs review**): Planting 1 > Young growth 20 > Flowering 30 > Fruit/berry setting 50 > Ripening 90 > Harvest 19
- Low-confidence fields (**needs review**): variety (Nilgiris use not verified); stageDays; storageTemp; gestationDays (range 3-5 years); suitableSoils (partly)
- Research notes: TNAU: Karimunda is the most popular Kerala cultivar and the choice for higher elevations and shadier areas (Panniyur 1 for lower, less shady sites); altitude up to ~1500 m, rainfall 150-250 cm, humus-rich soil; vines flower May-June and take 6-8 months to ripen; harvest Nov-Feb in plains and Jan-Mar in hills; starts yielding in 3rd-4th year (Wikipedia: 4th-5th year). Nilgiris horticulture page lists pepper among tropical crops at lower elevation and the Coffee Board lists pepper as a Nilgiris coffee intercrop, so only Gudalur is suggested. expectedHarvestDays=210 (7 months, midpoint of 6-8); gestationDays=1095 (3 years, low end of 3-5). Season Rabi (harvest Nov-Mar); DB {11,12,1,2} fits plains timing, hill harvest may run to March. Stage split is an estimate. Storage: TNAU gives drying but no storage condition; ambient value is generic.
- Sources:
  - https://agritech.tnau.ac.in/horticulture/horti_spice%20crops_pepper.html
  - https://en.wikipedia.org/wiki/Black_pepper
  - https://nilgiris.nic.in/departments/department-of-horticulture-and-plantation-crops/

### Cardamom (`cardamom`)

- Overall confidence: medium
- Tamil name: ஏலக்காய் (**needs review**)
- Variety (research text): Njallani (Green Gold)
- Season (research judgement, not stored): Kharif
- Duration: 180 days
- Gestation, planting to first commercial harvest (not stored): 730 days
- Growth pattern `perennial_tree`, stage days (**needs review**): Planting 1 > Young growth 20 > Flowering 40 > Fruit/berry setting 45 > Ripening 60 > Harvest 14
- Low-confidence fields (**needs review**): variety (Nilgiris-specific use not verified); expectedHarvestDays; stageDays; gestationDays; storageTemp; suitableZones; suitableSoils (partly)
- Research notes: TNAU: elevation 600-1500 m, acidic forest loam pH 5.0-6.5, shaded, planting June-Dec, bears from ~2 years after planting, peak harvest Oct-Nov, picking every 15-25 days; Njallani listed among Malabar types. Wikipedia: flowering Apr-May, crop gathered Oct-Nov (can run to Dec), so flowering-to-harvest is roughly 5-8 months; expectedHarvestDays=180 is my estimate from those dates, not a stated figure. gestationDays=730 follows TNAU 'start bearing two years after planting' (nursery seedlings are older when planted; economic yield usually from year 3). Season set to Kharif because harvest is post-monsoon Aug/Oct-Dec; DB months {8-11} are consistent with the Oct-Nov peak. Zone: only Gudalur (900-1100 m) fits TNAU 600-1500 m; the Coffee Board Nilgiris page does not list cardamom and the Nilgiris horticulture page does not mention it, so Nilgiris cultivation itself is weakly evidenced. Pattern perennial_tree for an established crop: 'Young growth' = new tiller/panicle emergence, 'Flowering' = panicle flowering, stage split is an estimate. Storage: TNAU says dried capsules are kept in black polythene bags in wooden chambers; no temperature given, so the ambient value is generic.
- Sources:
  - https://agritech.tnau.ac.in/horticulture/horti_spice%20crops_cardamom.html
  - https://en.wikipedia.org/wiki/Cardamom

### Finger Millet (`millet`)

- Overall confidence: low
- Tamil name: கேழ்வரகு (**needs review**)
- Variety (research text): CO 13
- Season (research judgement, not stored): Kharif
- Duration: 105 days
- Growth pattern `short_fruiting_cereal`, stage days (**needs review**): Planting 3 > Establishment 37 > Flowering 25 > Fruit setting 15 > Ripening 20 > Harvest 5
- Low-confidence fields (**needs review**): variety; suitableZones; suitableSoils; season; stageDays; storageTemp
- Research notes: TNAU Agritech ragi page: rainfed Adipattam (June-July) and Puratasipattam (Sep-Oct); CO 13 duration 95-100 d, CO 9 100-105 d, Paiyur 1 115-120 d; 50% flowering 55-72 d after sowing. IMPORTANT: every TNAU variety/season row is 'All districts except Kanyakumari & Nilgiris', i.e. TNAU does not recommend these cultivars for the Nilgiris, so CO 13 is a Tamil Nadu cultivar, not a verified Nilgiris one. People's Archive of Rural India reports Nilgiris ragi area fell from 1,369 ha (1948-49) to 86 ha (1998-99) and that Irula/Soliga farmers near Mudumalai (low elevation, Bokkapuram/Melbhoothanatham, sown June 2023) still grow it; so only Gudalur Zone (lower, warmer) is listed. Wikipedia says 500-2,400 m range, but I have no Nilgiris highland-zone source. Kharif from the June-July rainfed sowing and Sep-Nov harvest in DB. Soils: TNAU ragi page mentions red soils; not Nilgiris-specific. stageDays estimated. Tamil: TNAU Tamil page and Tamil Wikipedia use கேழ்வரகு with ராகி as alternate.
- Sources:
  - https://agritech.tnau.ac.in/agriculture/CropProduction/Millets/millets_ragi.html
  - https://agritech.tnau.ac.in/ta/Agriculture/millets_ragi_ta.html
  - https://ruralindiaonline.org/article/how-will-ragi-grow-in-this-heat
  - https://en.wikipedia.org/wiki/Finger_millet
  - https://ta.wikipedia.org/wiki/கேழ்வரகு

### Rajma (`rajma`)

- Overall confidence: low
- Tamil name: ராஜ்மா (**needs review**)
- Variety (research text): Chintapalli Local
- Season (research judgement, not stored): Kharif
- Duration: 100 days
- Growth pattern `pods`, stage days (**needs review**): Sowing 2 > Germination 8 > Plant growth 35 > Flowering 15 > Pod setting 25 > Picking 10 > Final harvest 5
- Low-confidence fields (**needs review**): variety; season; suitableZones; suitableSoils; expectedHarvestDays; stageDays; storageTemp; whether dry rajma is commercially grown in the Nilgiris
- Research notes: I could not verify from any opened source that dry rajma is grown commercially in the Nilgiris, and found no Nilgiris/TNAU dry-rajma cultivar. Sources actually read: agrifarming (kidney beans ready ~90-100 days after planting; warm 21-26 C day / 15-21 C night; loamy soil pH 6-7), APSeeds AP (Chintapalli Local rajma, 70-75 days, tribal hill zone of Visakhapatnam - a different climate; used as the only named hill-region rajma cultivar), TNAU French-bean page (hill sowings Feb-Mar and Jul-Aug for the same species). Kharif chosen from the DB harvest months (Sep-Nov) and the Jul-Aug hill sowing window; dry-seed maturity in cool highlands is likely longer than 100 d. Storage 10-15 C dry is a general assumption, no source opened. Several PDF sources (NIFTEM, GBPUAT, eAgri lecture) could not be read.
- Sources:
  - https://www.agrifarming.in/?p=1693
  - https://apseeds.ap.gov.in/Website/Rajma.aspx
  - https://agritech.tnau.ac.in/horticulture/horti_vegetables_french%20beans.html
  - https://en.wikipedia.org/wiki/Phaseolus_vulgaris

### Tea (`tea`)

- Overall confidence: medium
- Tamil name: தேயிலை (**needs review**)
- Variety (research text): UPASI-9 (Athrey)
- Season (research judgement, not stored): All Seasons
- Duration: 60 days
- Gestation, planting to first commercial harvest (not stored): 1095 days
- Growth pattern `cut_greens`, stage days (**needs review**): Sowing 1 > Germination 14 > Leaf growth 30 > First cut 10 > Repeat cuts 5
- Low-confidence fields (**needs review**): expectedHarvestDays; stageDays; storageTemp; variety (Nilgiris origin not verified from an opened page)
- Research notes: Pattern cut_greens chosen because tea is harvested as repeated leaf plucking, not from flowering or fruit. Mapping: Sowing=pruning day, Germination=bud break, Leaf growth=shoot extension, First cut=first pluck, Repeat cuts=subsequent rounds (TNAU: weekly Mar-May and every 10-14 days otherwise in South India; 7-10 days in rush, 10-15 days in lean periods). TNAU does NOT state days from pruning to first plucking; expectedHarvestDays=60 is an estimate for a light prune/skiff, a deep prune takes much longer, so treat as low confidence. TNAU: plucking starts when bush is 3 years old, hence gestationDays=1095. TNAU: tea performs best 1000-2500 m, pH 4.5-5.5, well drained loam with high organic matter; Wikipedia: Nilgiri plantations 1000-2500 m, so all four zones are suitable. Pruning cycle TNAU formula (elevation ft/1000)+1 years, pruning Apr-May or Aug-Sep. Soils: kvk_nilgiris_climate lists red loam and lateritic soil (lateritic the major type) for the district. UPASI page: UPASI-9 (Athrey) is a high-yield, fairly drought-tolerant clone plantable in any South India planting region; origin at Brooklands Estate Nilgiris appeared only in a search snippet I did not open. DB months 'all months' is consistent with year-round plucking.
- Sources:
  - https://agritech.tnau.ac.in/horticulture/horti_plantation%20crops_tea.html
  - https://www.upasitearesearch.org/tea-clones/
  - https://en.wikipedia.org/wiki/Tea_plant
  - https://agritech.tnau.ac.in/kvk/kvk_nilgiris_climate.html

### Coffee (`coffee`)

- Overall confidence: medium
- Tamil name: காபி (**needs review**)
- Variety (research text): S.795 (Selection 795)
- Season (research judgement, not stored): Rabi
- Duration: 210 days
- Gestation, planting to first commercial harvest (not stored): 1460 days
- Growth pattern `perennial_tree`, stage days (**needs review**): Planting 1 > Young growth 20 > Flowering 14 > Fruit/berry setting 50 > Ripening 100 > Harvest 25
- Low-confidence fields (**needs review**): gestationDays; stageDays; storageTemp; suitableZones (Kotagiri/Coonoor foothills not verified); suitableSoils (partly)
- Research notes: Coffee Board: Nilgiris grows Arabica and Robusta at 900-1400 m MSL, intercrops pepper/orange/banana; TNAU: Arabica 1000-1500 m, Robusta 500-1000 m, soil pH 4.5-6.5, S.795 (Kent x S.288) resistant to leaf rust races 1 and 2, harvest Nov-Feb with December main picking. Wikipedia (Coffee production in India): Arabica takes about 7 months bloom to maturity, Robusta about 9, so expectedHarvestDays=210; S.795 is probably the most commonly planted Indian Arabica. Which species Gudalur growers mostly plant (Arabica or Robusta) is NOT verified from an authoritative source; at 900-1100 m Gudalur Robusta is plausible, so the DB botanical_name Coffea arabica may not cover all Gudalur coffee. gestationDays=1460 (4 years): Wikipedia says flowers 3-4 years after planting, TNAU classes 'bearing' from year 5; estimate. Zone: only Gudalur clearly fits 900-1400 m; Coonoor/Kotagiri are mostly higher than 1400 m. Season Rabi (Nov-Feb harvest, matches DB {11,12,1,2}). Stage split is an estimate. Storage is a generic ambient value; no source gives a temperature.
- Sources:
  - https://agritech.tnau.ac.in/horticulture/horti_plantation%20crops_coffee.html
  - https://coffeeboard.gov.in/coffee-regions-india.html
  - https://en.wikipedia.org/wiki/Coffee_production_in_India
  - https://en.wikipedia.org/wiki/Coffea_arabica

## Research assumptions

- Reviewer (orchestrating agent) checks: all 84 cited URLs returned HTTP 200 on a direct request on 2026-12-09, except the NHB orange report whose URL contains backslashes (it was opened by the research agent via WebFetch). HRS Ooty variety list, TNAU carrot/beetroot/potato/mint pages and the Nilgiris horticulture department page were re-read by the reviewer and match the data.
- Convention for perennials (cardamom, tea, coffee, pepper, avocado, pear, plum, peach, orange, passion-fruit): expectedHarvestDays = the harvest cycle of an ESTABLISHED crop (e.g. flowering to harvest; for tea, pruning/flush to first plucking); gestationDays (extra field) = planting to first commercial harvest. stageDays sum to expectedHarvestDays, so the 'Planting' and 'Young growth' stages carry nominal 1-day or flush-period values. If the owner wants milestones to cover a NEW planting, the stage days must be re-based on gestationDays.
- Banana uses short_fruiting_cereal (single planting-to-harvest cycle per plant); gestationDays = expectedHarvestDays for banana.
- Tea uses cut_greens (repeated plucking); its stage names do not fit literally (Sowing = pruning day, Germination = bud break).
- expectedHarvestDays for annuals = days to FIRST harvest/picking; picking crops (beans, peas, spinach, coriander, mint) continue after that.
- Season values (Kharif/Rabi/Zaid/All Seasons) are judgement calls from sowing/harvest windows; most Nilgiris vegetables are 'All Seasons' because the district grows vegetables in three seasons (irrigated, main, autumn). DB season_months were NOT changed and in places disagree with sources (potato, pear, passion fruit).
- Zones and soils are mapped by the research agents from elevation ranges and TNAU soil descriptions; no source names the four TOHFA zones.
- stageDays splits are estimates for every crop; only totals are anchored to sources.
- Gudalur Zone excluded for all 10 crops: these are cool-highland crops; TNAU carrot page puts year-round cultivation above 1500 m and only July-Feb at 1000-1500 m, and the Nilgiris horticulture page lists potato/carrot/cabbage/garlic/cauliflower under Udhagai, Coonoor and Kotagiri blocks only.
- Soils assigned from the soil descriptions on TNAU pages (friable/loamy/sandy loam, well drained) mapped to the allowed soil list; Black Clay, Laterite excluded for all of these crops. No source classifies Nilgiris soils by these exact names.
- season mapping: Nilgiris vegetable growing has three seasons (Irrigated Jan-Feb, Main/summer Apr-Aug, Autumn Aug-Dec) per the Nilgiris horticulture department, and vegetables can be grown in all three, so most crops are All Seasons; leek set to Rabi as a low-confidence judgement.
- stageDays are estimated splits that sum exactly to expectedHarvestDays for every crop; no source gives per-stage durations. Every value is >= 1.
- expectedHarvestDays for leafy-head crops (cabbage 150, cauliflower 120, broccoli 100, lettuce 80) are assumed to count from nursery sowing, because the source pages do not say whether they count from sowing or transplanting.
- storageTemp values are typical cold-chain figures; only broccoli (about 0 C) was found on an opened source. All others are low-confidence.
- Tamil names: Wikipedia language links gave உருளைக் கிழங்கு (potato), பீட்ரூட் (beetroot), முள்ளங்கி (radish), வெள்ளைப்பூண்டு (garlic), பச்சை பூக்கோசு (broccoli), இலைக்கோசு (lettuce), இலீக்சு (leek), மஞ்சள் முள்ளங்கி (carrot), பூக்கோசு (cauliflower). The market names used here (கேரட், பூண்டு, லீக், முட்டைகோஸ், காலிஃபிளவர், ப்ரோக்கோலி, லெட்டூஸ்) are common loanword/market spellings NOT verified from a source; all need native-speaker review.
- Leek classification 'Bulb' and growthPattern root_bulb are the closest fits from the fixed lists, not exact botanical matches.
- DB season_months for several crops (e.g. potato {1,2,6,7,8,12}, broccoli {1,2,11,12}) were not cross-checked against sources beyond the TNAU planting windows quoted in notes; no change recommended without owner review.
- Sources that failed or were unreadable (not cited): TNAU broccoli/lettuce/leek crop pages (404), NHB PDFs, core.ac.uk potato paper (403), Nilgiris DAP report PDF and other PDFs returned as binary.
- Web pages were read through WebFetch (a summarising fetcher); PDFs that the fetcher could not read were converted locally with macOS PDFKit and read as text. Several candidate sources (NIFTEM rajma, GBPUAT rajma policy brief, eAgri lecture) were image-only and unreadable, so nothing from them is used.
- Search-result summaries that were not confirmed by an opened page were not used as evidence (e.g. TNAU variety-release 'Ooty 1 beans pole type' EJPB paper).
- expectedHarvestDays is days to FIRST harvest/picking; stageDays include the harvest stages so the sum matches it; real crops continue harvest beyond that day.
- Zone and soil mapping to the DB lists is judgement: no source ties any crop to named Nilgiris zones (Ooty/Coonoor/Kotagiri/Gudalur). Soils are mapped from TNAU's general soil descriptions (well-drained loam etc.).
- storageTemp: FAO x5403e table values used where listed (celery 0, spinach 0, snap beans 4-7, green peas 0, strawberry 0, passion fruit 7-10 C); coriander, mint, rajma, ragi are NOT in that table and values are assumptions.
- Tamil names are from TNAU Tamil pages (celery, ragi) and Tamil Wikipedia (coriander, mint, peas, ragi) or transliteration/market usage (spinach, beans, rajma, strawberry, passion fruit); all flagged for native review. English Wikipedia's Tamil sidebar gives பசளி for spinach, கொடித்தோடை for passion fruit, செம்புற்று for strawberry and சாதாரண அவரை for common bean.
- Variety choices for coriander (CO 3), mint (MSS-1), rajma (Chintapalli Local), millet (CO 13) and strawberry (Camarosa) are verified to exist in the cited sources but are NOT Nilgiris-released cultivars; treat as placeholders.
- Season key: Kharif/Rabi/All Seasons assigned from the sowing windows in the sources; DB season_months are harvest months and may legitimately differ.
- Pear: DB Pyrus communis is consistent with TNAU (pear page and Butter Pear Ooty 1 release); no source found for Nilgiris sand pear (Pyrus pyrifolia) or Kieffer-type hybrids, although Kieffer is listed by TNAU for Tamil Nadu.
- Coffee: DB Coffea arabica fits Nilgiris Arabica, but the Coffee Board says the Nilgiris grows both Arabica and Robusta (C. canephora) and Gudalur at 900-1100 m may be mostly Robusta; not verified.
- Pear DB season_months {6,7,8} conflict with the Nilgiris cultivar Butter Pear Ooty 1 (harvest April-May per TNAU release); TNAU generic range is May-Oct. Owner should decide.
- Avocado harvest months {8,9,10,11}, plum {4,5,6} and peach {4,5,6} could not be verified against a Nilgiris source.
- All Tamil names are plain market/transliterated names without native review (tamilNeedsNativeReview true); Wikipedia Tamil titles differ for avocado (ஆனைக்கொய்யா), pear (பேரி), plum (கொத்துப்பேரி), peach (குழிப்பேரி), sweet orange (தோடம்பழம்).
- stageDays for all perennials are estimates scaled to expectedHarvestDays; only the harvest-cycle totals for cardamom, pepper, coffee, banana and orange are anchored to sourced month ranges.
- storageTemp for dried tea/coffee/pepper/cardamom is a generic ambient value; no opened source gave it. Pear, plum, orange temperatures are generic assumptions; avocado, peach, banana values come from Wikipedia.
- Variety picks for avocado, plum, peach, orange, banana, cardamom, pepper are verified as existing named cultivars (TNAU/NHB/Wikipedia) but not verified as grown in the Nilgiris specifically; only Butter Pear Ooty 1 is explicitly released for the Nilgiris.
- A search result linking 'Dai Dai/Maru/Tenanshi' to Coonoor pears was wrong; indiaagronet shows these are persimmon cultivars, so they were not used.
- Zone suitability uses Gudalur 934-1124 m (Wikipedia Gudalur division), district 900-2636 m (TNAU/Nilgiris pages) and crop elevation ranges from TNAU/Coffee Board; Ooty/Coonoor/Kotagiri elevations (~1800-2400 m) are the brief's figures, not independently sourced.
- Botanical name for beans checked and correct: Correct. French/green beans and rajma (kidney bean) are both Phaseolus vulgaris; the two slugs differ by use (fresh pods vs dry seed), not species. Optionally note cultivar group.
- Botanical name for rajma checked and correct: Correct; same species as beans. Kidney beans are P. vulgaris cultivars.
