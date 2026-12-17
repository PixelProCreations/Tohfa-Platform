/**
 * BR-313: no invented or default pictures. A product, cart line, order thumbnail or listing crop shows
 * its own admin-uploaded picture, or an empty neutral tile; never a bundled stock photo.
 *
 * Source-reading (plain Node, no React): the screens below must not reach for the bundled stock art
 * (`cropPhotoFor` / `cropImages.ts` / `real_*.jpg`, the customer `ProductImages` / `CategoryImages`
 * name-matching) as a stand-in picture. `cropImages.ts` and the `real_*.jpg` files are being deleted on
 * Dev, so an import of them here would also break the build after the merge.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = path.resolve(__dirname, '..');
const read = (rel: string): string => fs.readFileSync(path.join(SRC, rel), 'utf8');

/** Stock-photo sources a picture may never fall back to. */
const STOCK = [/cropPhotoFor/, /cropImages/, /real_[a-z0-9_]*\.jpg/i, /CategoryImages/];

const LISTING_SCREENS = [
  'roles/farmer/screens/listings/CreateListingScreen.tsx',
  'roles/farmer/screens/listings/CreateListingStep2Screen.tsx',
];

const CUSTOMER_PICTURE_FILES = [
  'roles/customer/components/ProductCard.tsx',
  'roles/customer/screens/HomeScreen.tsx',
  'roles/customer/screens/ProductModals.tsx',
  'roles/customer/screens/ProductGridScreen.tsx',
  'roles/customer/screens/ProductDetailScreen.tsx',
  'roles/customer/screens/CartScreen.tsx',
  'roles/customer/screens/CheckoutScreen.tsx',
  'roles/customer/screens/OrderHistoryScreen.tsx',
  'roles/customer/screens/OrderTrackingScreen.tsx',
];

describe('BR-313: no invented or default pictures', () => {
  for (const file of LISTING_SCREENS) {
    it(`BR-313: ${file} shows the crop's own picture or an empty tile, never a stock photo`, () => {
      const src = read(file);
      for (const re of STOCK) expect(src).not.toMatch(re);
      // The crop's own picture goes through CropThumb with no fallback picture.
      expect(src).toMatch(/import \{ CropThumb \} from '\.\.\/farm\/crops\/CropThumb'/);
      expect(src).toMatch(/<CropThumb[\s\S]*?fallback=\{null\}/);
    });
  }

  for (const file of CUSTOMER_PICTURE_FILES) {
    it(`BR-313: ${file} never substitutes a bundled product picture`, () => {
      const src = read(file);
      // HomeScreen keeps CategoryImages for the pre-existing "Fresh Finds" category circles (outside this
      // rule's scope, reported to the owner); the rails test below pins that the rails do not use them.
      const stock = file.endsWith('HomeScreen.tsx') ? STOCK.filter((re) => re.source !== 'CategoryImages') : STOCK;
      for (const re of stock) expect(src).not.toMatch(re);
      // The one bundled ProductImages use left is HomeScreen's "coming soon" end-of-rail card, which is a
      // fixed illustration, not a stand-in for any product's picture.
      const uses = [...src.matchAll(/ProductImages\.(\w+)/g)].map((m) => m[1]);
      expect(uses.filter((u) => u !== 'cardComingSoon')).toEqual([]);
    });
  }

  it('BR-313: the Home category rails take only the category\'s own uploaded imageUrl', () => {
    const src = read('roles/customer/screens/HomeScreen.tsx');
    const rails = src.slice(src.indexOf('ADMIN-CURATED RAILS'), src.indexOf('ADMIN-CURATED RAILS') + 1500);
    expect(rails).not.toMatch(/resolveCategoryImage/);
    expect(rails).toMatch(/\.imageUrl/);
    // The "Dry Goods" alias onto the dry-fruits art is gone.
    expect(src).not.toMatch(/'Dry Goods'/);
    expect(src).not.toMatch(/id: 'c19'/);
  });

  it('BR-313: the cart bar shows empty tiles, not default fruit pictures, when a line has no picture', () => {
    const src = read('roles/customer/screens/ProductModals.tsx');
    expect(src).not.toMatch(/foryouWatermelon|foryouStrawberries/);
  });

  it('BR-313: an order thumbnail picture may be null and every consumer guards it', () => {
    expect(read('roles/customer/api/orders.ts')).toMatch(/imageUrl: string \| null/);
    // OrderTracking used to hand `firstThumb.imageUrl` to <Image> whenever a thumbnail existed.
    expect(read('roles/customer/screens/OrderTrackingScreen.tsx')).not.toMatch(/firstThumb \? <Image/);
  });
});
