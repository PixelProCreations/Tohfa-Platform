# Crop images (seed assets)

The 28 pictures in this folder become the reference crops' crop-type images (BR-263,
`crop_master.image_key`) when the crop-image seed runs:

```bash
SEED_CROP_IMAGES=true DATABASE_URL=postgres://.../<db> pnpm --filter @tohfa/api seed:crop-images
```

The seed (`apps/api/src/seed/crop-images/`) stores each file byte-for-byte in the API's blob
storage under `crop_image/<uuid>.png`, records an `uploads` row for it and sets the crop's
`image_key`, only for a crop that has no image yet. Re-running it changes nothing.

## Source

Customer-app product pictures supplied by the owner on 2026-12-10 (a `products` zip of PNG
cutouts with transparent backgrounds, about 170 to 315 px wide). Only the 28 files listed below
were taken from it; each file is named by the `crop_master.slug` it is for.

The zip's `index.ts` file names were found to be **wrong / shifted** for many files (for example
`veg_carrot.png` is a cabbage, `veg_beetroot.png` is carrots, `fruit_banana.png` is a mango), so
every picture was chosen by **what it shows**, not by its file name. The owner approved the
matching.

## Confidence

- **High** (the picture shows the crop itself): avocado, banana, beans, beetroot, pepper (black
  peppercorns), broccoli, cabbage, cardamom, carrot, cauliflower, millet (ragi grains), garlic,
  orange, passion-fruit, peach, pear, peas, plum, potato, radish, strawberry.
- **Medium** (a bowl of cut/loose leaves or a close-up, not the whole plant or bunch): coffee
  (two roasted beans with a leaf, a small 169 x 155 px badge), celery (chopped), coriander,
  lettuce, mint, spinach.
- **Low**: tea. The set has no picture of tea leaves or a tea bush; this is a packaged kraft pouch
  labelled "Nilgiri Green Tea". Check it is acceptable to show.
- **None**: leek and rajma. No suitable picture exists in the set; these two crops stay without
  an image.

## Replacing an image

An admin can replace any of these images (or add one for leek and rajma) through the Add/Edit
Crop form. The seed never overwrites an image a crop already has, so an admin's upload survives
a re-run.
