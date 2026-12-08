/**
 * Catalog popups: add-to-cart (grades as "varieties"), cart bar, ratings & reviews.
 * Server-driven (Product / ProductDetail.variants / ProductReviews); money via
 * formatRupees, quantities in kg.
 */
import React, { useState } from 'react';
import {
  ActivityIndicator,
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  Image,
  Platform,
  StatusBar,
  type ImageSourcePropType,
} from 'react-native';
import { EmptyState } from '@tohfa/mobile-ui';
import Svg, { Path } from 'react-native-svg';
import { ProductImages } from '../assets/images/products';
import { t } from '../../../i18n/customer';
import { gradeLabel, useProductDetail, useProductReviews, type Product, type ProductDetail, type SellableGrade } from '../api/catalog';
import { useAddToCart, type Cart } from '../api/cart';
import { mapProblem } from '../api/problem';
import { canStepDown, canStepUp, clampKg, formatKg, formatRupees, multiplyMoney, qtyToGrams, stepKg, sumMoney } from '../utils/money';
import { isPurchasable, isRestockingSoon } from '../utils/productAvailability';
import {
  customerColors,
  customerFonts,
} from '../theme';

export const ModalCloseCrossSvg = ({ size = 14, color = customerColors.neutral.neutral900 }: { size?: number; color?: string }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M18 6L6 18M6 6l12 12"
      stroke={color}
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

export const EditPenSvg = ({ size = 16, color = customerColors.white }: { size?: number; color?: string }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <Path
      d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);


// ─────────────────────────────────────────────────────────────────────────────
// ADD-TO-CART POPUP (Figma 46:37143 / 46:37346 / 46:37549). Server-driven:
// the tapped catalog row plus GET /catalog/products/{id} `variants` (one per
// sellable grade, BR-202). "Pick a variety" lists the grades; quantities are kg.
// ─────────────────────────────────────────────────────────────────────────────
interface ProductDetailsModalProps {
  visible: boolean;
  product: Product | null;
  onClose: () => void;
  /** Open the full product page for one grade (undefined for a BR-250 restocking-soon crop). */
  onOpenProduct?: (productId: string, grade: SellableGrade | undefined) => void;
  /** Called after every selected line was added (the cart cache is already updated). */
  onAdded?: (cart: Cart) => void;
}

interface VariantRow {
  grade: SellableGrade;
  pricePerKg: string;
  compareAtPrice: string | null;
  availableKg: string;
  unavailable: boolean;
}

function variantRows(product: Product, detail: ProductDetail | undefined): VariantRow[] {
  const variants = detail?.variants ?? [];
  if (variants.length === 0) {
    // BR-250: a restocking-soon crop has no grade and no price, so there is nothing to select.
    if (product.grade === null || product.pricePerKg === null) return [];
    return [
      {
        grade: product.grade,
        pricePerKg: product.pricePerKg,
        compareAtPrice: product.compareAtPrice ?? null,
        availableKg: product.availableQty,
        unavailable: !isPurchasable(product),
      },
    ];
  }
  return variants.map((v) => ({
    grade: v.grade,
    pricePerKg: v.pricePerKg,
    compareAtPrice: v.compareAtPrice,
    availableKg: v.availableKg,
    unavailable: v.flags.isComingSoon || v.flags.isUnsalable || (qtyToGrams(v.availableKg) ?? 0) <= 0,
  }));
}

const STEP = { step: '0.5', min: '0.5' };

export function ProductDetailsModal({ visible, product, onClose, onOpenProduct, onAdded }: ProductDetailsModalProps) {
  const detailQuery = useProductDetail(visible && product ? product.id : null);
  const addToCart = useAddToCart();
  const [selected, setSelected] = useState<Partial<Record<SellableGrade, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  React.useEffect(() => {
    if (visible && product) {
      // BR-250: nothing is preselected for a product that cannot be bought (restocking soon).
      setSelected(isPurchasable(product) ? { [product.grade]: clampKg('1.000', { ...STEP, max: product.availableQty }) } : {});
      setError(null);
    }
  }, [visible, product]);

  if (!product) return null;

  const rows = variantRows(product, detailQuery.data);
  const restocking = isRestockingSoon(product);
  const hasVarieties = rows.length > 1;
  const image = product.photos?.[0] ? { uri: product.photos[0] } : null;
  const rating = typeof product.ratingAverage === 'number' ? product.ratingAverage.toFixed(1) : null;
  const pack = product.packSize && product.packUnit ? `${product.packSize} ${product.packUnit.toLowerCase()}` : null;
  const desc = product.tasteNotes ?? product.originRegion ?? '';

  const lines = rows.filter((r) => selected[r.grade] !== undefined);
  const total = sumMoney(lines.map((r) => multiplyMoney(r.pricePerKg, selected[r.grade] ?? '0')));

  const toggle = (row: VariantRow) => {
    if (row.unavailable) return;
    setSelected((prev) => {
      const next = { ...prev };
      if (next[row.grade] !== undefined) delete next[row.grade];
      else next[row.grade] = clampKg('1.000', { ...STEP, max: row.availableKg });
      return next;
    });
  };

  const step = (row: VariantRow, dir: 1 | -1) => {
    setSelected((prev) => {
      const current = prev[row.grade] ?? '0.000';
      const next = { ...prev };
      if (dir === -1 && !canStepDown(current, STEP)) delete next[row.grade];
      else next[row.grade] = stepKg(current, dir, { ...STEP, max: row.availableKg });
      return next;
    });
  };

  const handleAdd = async () => {
    if (lines.length === 0 || busy) return;
    setBusy(true);
    setError(null);
    try {
      let cart: Cart | null = null;
      for (const r of lines) {
        cart = await addToCart.mutateAsync({ productId: product.id, grade: r.grade, qtyKg: selected[r.grade] ?? '0.500' });
      }
      if (cart) onAdded?.(cart);
      onClose();
    } catch (err) {
      const p = mapProblem(err);
      if (!p.silent) setError(p.message);
    } finally {
      setBusy(false);
    }
  };

  const renderStepper = (row: VariantRow) => {
    const qty = selected[row.grade];
    if (qty === undefined) {
      return (
        <TouchableOpacity style={styles.plusButton} activeOpacity={0.8} onPress={() => toggle(row)} disabled={row.unavailable} accessibilityLabel={t('customer.product.modal.addGrade', { grade: gradeLabel(row.grade) })}>
          <Text style={styles.plusText}>+</Text>
        </TouchableOpacity>
      );
    }
    return (
      <View style={styles.stepperContainer}>
        <TouchableOpacity style={styles.stepBtn} onPress={() => step(row, -1)} activeOpacity={0.7} accessibilityLabel={t('customer.cart.screen.decrease')}>
          <Text style={styles.stepBtnText}>−</Text>
        </TouchableOpacity>
        <Text style={styles.stepQty}>{formatKg(qty)}</Text>
        <TouchableOpacity
          style={styles.stepBtn}
          onPress={() => step(row, 1)}
          disabled={!canStepUp(qty, { ...STEP, max: row.availableKg })}
          activeOpacity={0.7}
          accessibilityLabel={t('customer.cart.screen.increase')}
        >
          <Text style={styles.stepBtnText}>+</Text>
        </TouchableOpacity>
      </View>
    );
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.cardContainer}>
          <View style={styles.card}>
            <TouchableOpacity
              style={styles.floatingCloseBtn}
              activeOpacity={0.8}
              onPress={onClose}
              accessibilityLabel={t('customer.common.close')}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <ModalCloseCrossSvg size={14} color={customerColors.neutral.neutral900} />
            </TouchableOpacity>
            <View style={styles.headerRow}>
              <TouchableOpacity style={styles.imageBox} activeOpacity={0.7} onPress={() => onOpenProduct?.(product.id, product.grade ?? undefined)}>
                {image && <Image source={image} style={styles.productImg} resizeMode="contain" />}
              </TouchableOpacity>
              <View style={styles.titleCol}>
                <TouchableOpacity activeOpacity={0.7} onPress={() => onOpenProduct?.(product.id, product.grade ?? undefined)}>
                  <Text style={styles.titleText}>{product.name}</Text>
                </TouchableOpacity>
                {rating !== null && (
                  <View style={styles.ratingRow}>
                    <Text style={styles.star}>★</Text>
                    <Text style={styles.ratingScore}>{rating}</Text>
                    <Text style={styles.ratingCount}>({product.ratingCount ?? 0} reviews)</Text>
                  </View>
                )}
              </View>
              <View style={styles.priceCol}>
                <Text style={styles.priceText}>{formatRupees(hasVarieties ? total : product.pricePerKg)}</Text>
                <Text style={styles.packageText}>{pack ?? t('customer.product.modal.perKg')}</Text>
              </View>
            </View>

            {hasVarieties ? (
              <>
                {!!desc && <Text style={styles.descText}>{desc}</Text>}
                <View style={styles.varietySection}>
                  <View style={styles.varietyHeaderRow}>
                    <Text style={styles.varietyHeaderTitle}>{t('customer.product.modal.pickGrade')}</Text>
                    <Text style={styles.varietyHeaderSub}>{t('customer.product.modal.pricePerKg')}</Text>
                  </View>
                  <ScrollView style={styles.varietyList} showsVerticalScrollIndicator>
                    {rows.map((v) => {
                      const isSelected = selected[v.grade] !== undefined;
                      return (
                        <View key={`${product.id}:${v.grade}`} testID={`variant-${v.grade}`} style={[styles.varietyCard, isSelected && styles.varietyCardSelected]}>
                          <TouchableOpacity
                            activeOpacity={0.7}
                            onPress={() => onOpenProduct?.(product.id, v.grade)}
                            style={{ flexDirection: 'row', alignItems: 'center', flex: 1, paddingVertical: 2 }}
                            accessibilityLabel={t('customer.product.modal.viewDetailsFor', { name: product.name, grade: gradeLabel(v.grade) })}
                          >
                            {image && <Image source={image} style={styles.varietyThumb} resizeMode="contain" />}
                            <View style={styles.varietyInfo}>
                              <Text style={styles.varietyName}>
                                {product.name} · {gradeLabel(v.grade)}
                              </Text>
                              <Text style={styles.varietySubtitle}>{v.unavailable ? t('customer.product.detail.unavailable') : t('customer.product.modal.kgAvailable', { qty: formatKg(v.availableKg) })}</Text>
                            </View>
                            <Text style={styles.varietyPrice}>{formatRupees(v.pricePerKg)}</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            activeOpacity={0.75}
                            onPress={() => toggle(v)}
                            disabled={v.unavailable}
                            style={[styles.checkbox, isSelected && styles.checkboxSelected]}
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            accessibilityLabel={t('customer.product.modal.select', { grade: gradeLabel(v.grade) })}
                          >
                            {isSelected && <Text style={styles.checkmark}>✔</Text>}
                          </TouchableOpacity>
                        </View>
                      );
                    })}
                  </ScrollView>
                  {lines.length > 0 && (
                    <View style={styles.steppersList}>
                      {lines.map((r) => (
                        <View key={r.grade} style={styles.stepperItemRow}>
                          <View style={styles.stepperItemLabel}>
                            <Text style={styles.stepperTitle}>
                              {product.name} · {gradeLabel(r.grade)}
                            </Text>
                            <Text style={styles.stepperSub}>{formatRupees(multiplyMoney(r.pricePerKg, selected[r.grade] ?? '0'))}</Text>
                          </View>
                          {renderStepper(r)}
                        </View>
                      ))}
                    </View>
                  )}
                </View>
              </>
            ) : (
              <View style={styles.descAndStepperRow}>
                <Text style={styles.descTextCompact}>{restocking ? t('customer.product.detail.restockingSoonBody') : desc}</Text>
                <View style={styles.simpleStepperCol}>{rows[0] ? renderStepper(rows[0]) : null}</View>
              </View>
            )}

            {error && (
              <Text style={styles.modalError} accessibilityRole="alert" testID="add-error">
                {error}
              </Text>
            )}

            <View style={styles.divider} />

            {restocking ? (
              // BR-250: no purchase CTA for a restocking-soon crop, only its disabled label.
              <View style={[styles.addCartBtn, { opacity: 0.6 }]} accessibilityState={{ disabled: true }} testID="modal-restocking-soon">
                <Text style={styles.addCartText}>{t('catalog.card.restockingSoon')}</Text>
              </View>
            ) : (
            <TouchableOpacity
              style={[styles.addCartBtn, (lines.length === 0 || busy) && { opacity: 0.6 }]}
              activeOpacity={0.85}
              onPress={() => void handleAdd()}
              disabled={lines.length === 0 || busy}
              testID="modal-add-to-cart"
            >
              <View style={styles.cartBtnContent}>
                <View style={styles.cartIconWrapper}>
                  {busy ? (
                    <ActivityIndicator size="small" color={customerColors.white} />
                  ) : (
                    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
                      <Path d="M3 3h2l2 12h11l2-8H6" stroke={customerColors.white} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                      <Path d="M9 20a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM17 20a1.5 1.5 0 100-3 1.5 1.5 0 000 3z" fill={customerColors.white} />
                    </Svg>
                  )}
                </View>
                <Text style={styles.addCartText}>{t('customer.product.modal.addToCart')}</Text>
              </View>
              <Text style={styles.totalPriceText}>{formatRupees(total)}</Text>
            </TouchableOpacity>
            )}

            <View style={styles.guaranteeRow}>
              <Svg width={14} height={14} viewBox="0 0 24 24" fill="none">
                <Path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" stroke={customerColors.palette.green.slateGreen} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                <Path d="M9 12l2 2 4-4" stroke={customerColors.palette.green.slateGreen} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </Svg>
              <Text style={styles.guaranteeText}>{t('customer.product.modal.guarantee')}</Text>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// CART BAR (Figma 46:38013): server cart count + subtotal.
// ─────────────────────────────────────────────────────────────────────────────
export interface CartToastProps {
  visible: boolean;
  itemCount: number;
  /** Cart subtotal (Money string). */
  totalPrice?: string;
  thumbUri?: string | null;
  thumbnails?: (ImageSourcePropType | string | null | undefined)[];
  hasFab?: boolean;
  onViewCart?: () => void;
}

export function CartToast({ visible, itemCount, totalPrice, thumbUri, thumbnails, hasFab = true, onViewCart }: CartToastProps) {
  if (!visible || itemCount <= 0) return null;

  // Resolve thumbnail sources:
  const thumbs: ImageSourcePropType[] = [];
  if (thumbnails && thumbnails.length > 0) {
    for (const t of thumbnails) {
      if (typeof t === 'string' && t.length > 0) thumbs.push({ uri: t });
      else if (t && typeof t === 'object' && 'uri' in t) thumbs.push(t as ImageSourcePropType);
      else if (typeof t === 'number') thumbs.push(t);
    }
  }
  if (thumbUri && thumbs.length === 0) {
    thumbs.push({ uri: thumbUri });
  }
  // Default fallback images matching Figma spec (Watermelon, Strawberries)
  if (thumbs.length === 0) {
    thumbs.push(ProductImages.foryouWatermelon);
  }
  if (thumbs.length === 1 && itemCount > 1) {
    thumbs.push(ProductImages.foryouStrawberries);
  }

  const firstThumb = thumbs[0];
  const secondThumb = thumbs.length > 1 ? thumbs[1] : null;

  return (
    <View style={[styles.toastContainer, !hasFab && styles.toastContainerFull]} pointerEvents="box-none">
      <TouchableOpacity style={styles.toastCard} activeOpacity={0.9} onPress={onViewCart} testID="cart-bar">
        {/* Overlapping Thumbnails Stack matching Figma spec */}
        <View style={styles.toastThumbsRow}>
          {firstThumb && (
            <View style={[styles.toastThumbCircle, { zIndex: 1 }]}>
              <Image source={firstThumb} style={styles.toastThumbImg} resizeMode="contain" />
            </View>
          )}
          {secondThumb && (
            <View style={[styles.toastThumbCircle, styles.toastThumbOverlap, { zIndex: 2 }]}>
              <Image source={secondThumb} style={styles.toastThumbImg} resizeMode="contain" />
            </View>
          )}
        </View>

        {/* Text column: "2 items in your cart" / "View cart" */}
        <View style={styles.toastTextCol}>
          <Text style={styles.toastTitle} numberOfLines={1}>
            {t(itemCount === 1 ? 'customer.checkout.screen.cartItem' : 'customer.checkout.screen.cartItems', { count: itemCount })}
          </Text>
          <Text style={styles.toastSub} numberOfLines={1}>
            {t('customer.checkout.screen.viewCart')}
          </Text>
        </View>

        {/* Contract & test parity */}
        {totalPrice ? <Text style={styles.toastPriceHidden}>{formatRupees(totalPrice)}</Text> : null}
      </TouchableOpacity>
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// RATINGS & REVIEWS MODAL (Figma 46:36594): GET /catalog/products/{id}/reviews.
// Reviews are anonymised (BR-16): no reviewer name/avatar is returned, every
// review comes from a placed order ("Verified purchase").
// ─────────────────────────────────────────────────────────────────────────────
interface RatingsReviewsModalProps {
  visible: boolean;
  productId: string | null;
  grade?: SellableGrade | undefined;
  onClose: () => void;
  onWriteReview?: () => void;
}

function formatReviewDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
}

export function RatingsReviewsModal({ visible, productId, grade, onClose, onWriteReview }: RatingsReviewsModalProps) {
  const [starFilter, setStarFilter] = useState<number | null>(null);
  const reviews = useProductReviews(visible ? productId : null, grade);
  if (!productId) return null;

  const summary = reviews.data?.pages[0]?.summary;
  const all = reviews.data?.pages.flatMap((p) => p.items) ?? [];
  const items = starFilter === null ? all : all.filter((r) => r.rating === starFilter);
  const count = summary?.ratingCount ?? 0;
  const pct = (star: number) => {
    const n = summary?.distribution[String(star) as '1'] ?? 0;
    return count > 0 ? `${Math.round((n * 100) / count)}%` : '0%';
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.cardContainerReviews}>
          <View style={styles.reviewsCard}>
            <TouchableOpacity
              style={styles.floatingCloseBtn}
              activeOpacity={0.8}
              onPress={onClose}
              accessibilityLabel={t('customer.common.close')}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <ModalCloseCrossSvg size={14} color={customerColors.neutral.neutral900} />
            </TouchableOpacity>
            <Text style={styles.reviewsHeading}>{t('customer.product.detail.ratings')}</Text>

            {reviews.isLoading ? (
              <ActivityIndicator testID="reviews-loading" style={{ marginVertical: 24 }} />
            ) : reviews.isError ? (
              <TouchableOpacity onPress={() => void reviews.refetch()} testID="reviews-retry">
                <Text style={styles.reviewBody}>{t('customer.product.detail.reviewsError')}</Text>
              </TouchableOpacity>
            ) : (
              <>
                <View style={styles.ratingSummaryRow}>
                  <View style={styles.scoreCol}>
                    <View style={styles.bigRatingRow}>
                      <Text style={styles.bigRatingNum}>{summary?.averageRating ?? '–'}</Text>
                      <Text style={styles.bigStar}>★</Text>
                    </View>
                    <Text style={styles.reviewsTotal}>{count > 0 ? t('customer.product.detail.reviewsTotal', { count }) : t('customer.product.detail.noRatings')}</Text>
                  </View>
                  <View style={styles.summaryDivider} />
                  <View style={styles.barsCol}>
                    {[5, 4, 3, 2, 1].map((star) => (
                      <View key={star} style={styles.barRow}>
                        <Text style={styles.barStarNum}>{star}</Text>
                        <Text style={styles.barStarIcon}>★</Text>
                        <View style={styles.barTrack}>
                          <View style={[styles.barFill, { width: pct(star) as `${number}%` }]} />
                        </View>
                        <Text style={styles.barPct}>{pct(star)}</Text>
                      </View>
                    ))}
                  </View>
                </View>

                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterPillsRow}>
                  {[null, 5, 4, 3, 2, 1].map((f) => (
                    <TouchableOpacity
                      key={f ?? 'all'}
                      style={[styles.filterPill, starFilter === f && styles.filterPillActive]}
                      onPress={() => setStarFilter(f)}
                    >
                      <Text style={[styles.filterPillText, starFilter === f && styles.filterPillTextActive]}>
                        {f === null ? t('customer.product.detail.allReviews', { count }) : `${f} ★ (${summary?.distribution[String(f) as '1'] ?? 0})`}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>

                <ScrollView
                  style={styles.reviewsList}
                  showsVerticalScrollIndicator
                  onScrollEndDrag={() => {
                    if (reviews.hasNextPage && !reviews.isFetchingNextPage) void reviews.fetchNextPage();
                  }}
                >
                  {items.length === 0 ? (
                    <EmptyState
                      variant="compact"
                      iconName="star"
                      title={t('customer.product.modal.reviewsEmpty')}
                      testID="reviews-empty"
                    />
                  ) : (
                    items.map((r) => (
                      <View key={r.id} style={styles.reviewItem}>
                        <View style={styles.reviewHeader}>
                          <View style={styles.reviewerMeta}>
                            <View style={styles.verifiedRow}>
                              <Text style={styles.reviewDate}>{formatReviewDate(r.createdAt)} · </Text>
                              <Text style={styles.verifiedBadge}>{t('customer.product.modal.verified')}</Text>
                            </View>
                          </View>
                          <View style={styles.starBadgeSmall}>
                            <Text style={styles.starBadgeText}>{r.rating} ★</Text>
                          </View>
                        </View>
                        {!!r.comment && <Text style={styles.reviewBody}>{r.comment}</Text>}
                      </View>
                    ))
                  )}
                  {reviews.hasNextPage && (
                    <TouchableOpacity onPress={() => void reviews.fetchNextPage()} testID="reviews-more">
                      <Text style={styles.filterPillText}>{reviews.isFetchingNextPage ? t('customer.common.loading') : t('customer.product.modal.showMore')}</Text>
                    </TouchableOpacity>
                  )}
                </ScrollView>
              </>
            )}

            {onWriteReview && (
              <TouchableOpacity
                style={styles.writeReviewBtn}
                activeOpacity={0.85}
                onPress={() => {
                  onClose();
                  onWriteReview();
                }}
              >
                <EditPenSvg size={16} color={customerColors.white} />
                <Text style={styles.writeReviewText}>{t('customer.product.modal.write')}</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}



const styles = StyleSheet.create({
  modalError: {
    marginTop: 8,
    fontSize: 12,
    color: customerColors.palette.red.crimson,
  },
  backdrop: {
    flex: 1,
    backgroundColor: customerColors.overlay.scrim55,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  cardContainer: {
    width: '100%',
    maxWidth: 380,
  },
  cardContainerReviews: {
    width: '100%',
    maxWidth: 380,
    maxHeight: '85%',
  },
  floatingCloseBtn: {
    position: 'absolute',
    top: -14,
    right: -12,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: customerColors.white,
    borderWidth: 1,
    borderColor: customerColors.neutral.neutral300,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 30,
    elevation: 6,
    shadowColor: customerColors.neutral.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
  },
  card: {
    width: '100%',
    backgroundColor: customerColors.white,
    borderRadius: 24,
    padding: 18,
    position: 'relative',
    overflow: 'visible',
    shadowColor: customerColors.neutral.black,
    shadowOpacity: 0.1,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  imageBox: {
    width: 54,
    height: 54,
    borderRadius: 12,
    backgroundColor: customerColors.palette.grey.chalk,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 4,
  },
  productImg: {
    width: '100%',
    height: '100%',
  },
  titleCol: {
    flex: 1,
    marginLeft: 12,
  },
  titleText: {
    fontFamily: customerFonts.editorial,
    fontSize: 18,
    color: customerColors.legacy.charcoal,
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  star: {
    fontSize: 12,
    color: customerColors.palette.amber.gold,
    marginRight: 4,
  },
  ratingScore: {
    fontSize: 12,
    fontWeight: 'bold',
    color: customerColors.palette.grey.graphite,
    marginRight: 4,
  },
  ratingCount: {
    fontSize: 11,
    color: customerColors.palette.grey.ash,
  },
  priceCol: {
    alignItems: 'flex-end',
  },
  priceText: {
    fontSize: 17,
    fontWeight: 'bold',
    color: customerColors.legacy.charcoal,
  },
  packageText: {
    fontSize: 10,
    color: customerColors.palette.grey.mid,
    marginTop: 2,
    textAlign: 'right',
  },
  descText: {
    fontSize: 12,
    color: customerColors.palette.grey.dim,
    lineHeight: 16,
    marginTop: 10,
    marginBottom: 12,
  },
  varietySection: {
    marginTop: 4,
  },
  varietyHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  varietyHeaderTitle: {
    fontFamily: customerFonts.editorial,
    fontSize: 15,
    color: customerColors.legacy.charcoal,
  },
  varietyHeaderSub: {
    fontSize: 11,
    color: customerColors.palette.grey.mid,
  },
  varietyList: {
    maxHeight: 220,
  },
  varietyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: customerColors.palette.grey.cloud,
    backgroundColor: customerColors.white,
    marginBottom: 8,
  },
  varietyCardSelected: {
    borderColor: customerColors.legacy.greenForest,
    backgroundColor: customerColors.palette.green.seafoam,
  },
  varietyThumb: {
    width: 38,
    height: 38,
    marginRight: 10,
  },
  varietyInfo: {
    flex: 1,
  },
  varietyName: {
    fontSize: 13,
    fontWeight: 'bold',
    color: customerColors.legacy.charcoal,
  },
  varietySubtitle: {
    fontSize: 11,
    color: customerColors.palette.grey.mid,
    marginTop: 2,
  },
  varietyPrice: {
    fontSize: 13,
    fontWeight: 'bold',
    color: customerColors.legacy.charcoal,
    marginRight: 10,
  },
  checkbox: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: customerColors.palette.grey.silver,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: customerColors.white,
  },
  checkboxSelected: {
    borderColor: customerColors.legacy.greenForest,
    backgroundColor: customerColors.legacy.greenForest,
  },
  checkmark: {
    color: customerColors.white,
    fontSize: 10,
    fontWeight: 'bold',
  },
  steppersList: {
    marginTop: 6,
    borderTopWidth: 1,
    borderTopColor: customerColors.palette.grey.mist,
    paddingTop: 8,
  },
  stepperItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  stepperItemLabel: {
    flex: 1,
  },
  stepperTitle: {
    fontSize: 12,
    fontWeight: 'bold',
    color: customerColors.legacy.charcoal,
  },
  stepperSub: {
    fontSize: 11,
    color: customerColors.palette.grey.mid,
  },
  descAndStepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
    marginBottom: 12,
  },
  descTextCompact: {
    flex: 1,
    fontSize: 12,
    color: customerColors.muted,
    lineHeight: 17,
    paddingRight: 10,
    fontFamily: customerFonts.regular,
  },
  simpleStepperCol: {
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  simpleStepperRow: {
    alignItems: 'flex-end',
    marginVertical: 6,
  },
  plusButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: customerColors.palette.grey.silver,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: customerColors.white,
  },
  plusText: {
    fontSize: 18,
    color: customerColors.palette.grey.graphite,
    lineHeight: 20,
  },
  stepperContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: customerColors.palette.grey.silver,
    borderRadius: 16,
    paddingHorizontal: 8,
    paddingVertical: 2,
    backgroundColor: customerColors.white,
  },
  stepBtn: {
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  stepBtnText: {
    fontSize: 16,
    color: customerColors.palette.grey.graphite,
  },
  stepQty: {
    fontSize: 13,
    fontWeight: 'bold',
    color: customerColors.legacy.charcoal,
    paddingHorizontal: 8,
  },
  divider: {
    height: 1,
    backgroundColor: customerColors.palette.grey.mist,
    marginVertical: 12,
  },
  addCartBtn: {
    backgroundColor: customerColors.legacy.greenForest,
    borderRadius: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 20,
  },
  cartBtnContent: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  cartIconWrapper: {
    marginRight: 8,
  },
  addCartText: {
    color: customerColors.white,
    fontWeight: 'bold',
    fontSize: 15,
  },
  totalPriceText: {
    color: customerColors.white,
    fontWeight: 'bold',
    fontSize: 15,
  },
  guaranteeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
  },
  guaranteeText: {
    fontSize: 11,
    color: customerColors.palette.grey.dim,
    marginLeft: 6,
  },

  // ── FULL PRODUCT DETAILS MODAL (Screen 3 & 4) ──────────────────────────────
  fullModalContainer: {
    flex: 1,
    backgroundColor: customerColors.white,
  },
  fullTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 28) + 16 : 14,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: customerColors.neutral.neutral100,
  },
  backCircleBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: customerColors.neutral.neutral300,
    justifyContent: 'center',
    alignItems: 'center',
  },
  backArrowText: {
    fontSize: 18,
    color: customerColors.palette.grey.graphite,
  },
  fullBarTitle: {
    fontFamily: customerFonts.editorial,
    fontSize: 18,
    color: customerColors.neutral.neutral950,
  },
  cartCircleBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: customerColors.neutral.neutral300,
    justifyContent: 'center',
    alignItems: 'center',
  },
  fullScroll: {
    flex: 1,
  },
  heroCard: {
    margin: 16,
    borderRadius: 20,
    overflow: 'hidden',
    height: 220,
    backgroundColor: customerColors.neutral.neutral100,
    position: 'relative',
  },
  heroImage: {
    width: '100%',
    height: '100%',
  },
  heroOrganicBadge: {
    position: 'absolute',
    top: 14,
    left: 14,
    backgroundColor: customerColors.legacy.greenTint,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  heroOrganicText: {
    color: customerColors.legacy.greenDeep,
    fontSize: 11,
    fontWeight: 'bold',
  },
  shareBtn: {
    position: 'absolute',
    top: 14,
    right: 14,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: customerColors.white,
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 2,
  },
  thumbRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    gap: 10,
    marginBottom: 16,
  },
  smallThumb: {
    width: 60,
    height: 50,
    borderRadius: 8,
  },
  moreThumb: {
    width: 60,
    height: 50,
    borderRadius: 8,
    backgroundColor: customerColors.neutral.neutral300,
    justifyContent: 'center',
    alignItems: 'center',
  },
  moreThumbText: {
    fontSize: 13,
    fontWeight: 'bold',
    color: customerColors.neutral.neutral700,
  },
  fullContentPadding: {
    paddingHorizontal: 16,
  },
  titleHeartRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  fullProductTitle: {
    fontFamily: customerFonts.editorial,
    fontSize: 22,
    color: customerColors.neutral.neutral950,
  },
  heartCircleSmall: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: customerColors.neutral.neutral300,
    justifyContent: 'center',
    alignItems: 'center',
  },
  farmMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
  },
  farmMetaText: {
    fontSize: 12,
    color: customerColors.neutral.neutral600,
  },
  certifiedBadge: {
    fontSize: 12,
    color: customerColors.legacy.greenForest,
    fontWeight: 'bold',
  },
  starQuestionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
  },
  starYellow: {
    fontSize: 12,
    color: customerColors.legacy.amber,
    fontWeight: 'bold',
  },
  reviewsMuted: {
    fontSize: 12,
    color: customerColors.neutral.neutral600,
  },
  fullPriceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 14,
  },
  fullPriceLarge: {
    fontSize: 22,
    fontWeight: 'bold',
    color: customerColors.neutral.neutral950,
  },
  fullPriceStrikethrough: {
    fontSize: 14,
    color: customerColors.neutral.neutral500,
    textDecorationLine: 'line-through',
    marginLeft: 8,
  },
  discountBadge: {
    backgroundColor: customerColors.legacy.greenTint,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    marginLeft: 8,
  },
  discountText: {
    color: customerColors.legacy.greenDeep,
    fontSize: 11,
    fontWeight: 'bold',
  },
  fullPlusBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: customerColors.neutral.neutral400,
    justifyContent: 'center',
    alignItems: 'center',
  },
  fullPlusText: {
    fontSize: 18,
    color: customerColors.palette.grey.graphite,
  },
  qualityBadgesRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: customerColors.shared.successLight,
    padding: 12,
    borderRadius: 14,
    marginTop: 16,
  },
  qualityBadge: {
    alignItems: 'center',
    flex: 1,
  },
  qualityIcon: {
    fontSize: 18,
  },
  qualityLabel: {
    fontSize: 10,
    color: customerColors.legacy.greenDeeper,
    fontWeight: '500',
    marginTop: 4,
    textAlign: 'center',
  },
  sectionHeading: {
    fontFamily: customerFonts.editorial,
    fontSize: 18,
    color: customerColors.neutral.neutral950,
    marginTop: 20,
    marginBottom: 8,
  },
  aboutParagraph: {
    fontSize: 13,
    color: customerColors.neutral.neutral700,
    lineHeight: 18,
  },
  readMoreText: {
    fontSize: 13,
    color: customerColors.legacy.greenForest,
    fontWeight: 'bold',
    marginTop: 4,
  },
  infoTable: {
    backgroundColor: customerColors.white,
    marginTop: 6,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 8,
  },
  infoKey: {
    fontSize: 13,
    color: customerColors.neutral.neutral600,
  },
  infoVal: {
    fontSize: 13,
    color: customerColors.neutral.neutral950,
    fontWeight: '500',
  },
  detailReviewsSummary: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    marginBottom: 14,
  },
  fullBottomActions: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    padding: 16,
    backgroundColor: customerColors.white,
    borderTopWidth: 1,
    borderTopColor: customerColors.neutral.neutral100,
    gap: 12,
  },
  fullAddToCartBtn: {
    flex: 1,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: customerColors.legacy.greenForest,
    paddingVertical: 14,
    alignItems: 'center',
    backgroundColor: customerColors.white,
  },
  fullAddToCartText: {
    color: customerColors.legacy.greenForest,
    fontWeight: 'bold',
    fontSize: 15,
  },
  fullBuyNowBtn: {
    flex: 1,
    borderRadius: 24,
    paddingVertical: 14,
    alignItems: 'center',
    backgroundColor: customerColors.legacy.greenForest,
  },
  fullBuyNowText: {
    color: customerColors.white,
    fontWeight: 'bold',
    fontSize: 15,
  },

  // ── TOAST STYLES (Screen 5) ───────────────────────────────────────────────
  toastContainer: {
    position: 'absolute',
    bottom: Platform.OS === 'android' ? 24 : 32,
    left: 16,
    right: 88,
    height: 56,
    zIndex: 9998,
  },
  toastContainerFull: {
    right: 16,
  },
  toastCard: {
    width: '100%',
    height: 56,
    backgroundColor: customerColors.palette.grey.gunmetal,
    borderRadius: 28,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    shadowColor: customerColors.neutral.black,
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  toastThumbsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 2,
  },
  toastThumbCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: customerColors.white,
    borderWidth: 2,
    borderColor: customerColors.white,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
    shadowColor: customerColors.neutral.black,
    shadowOpacity: 0.15,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  toastThumbOverlap: {
    marginLeft: -12,
  },
  toastThumbImg: {
    width: 28,
    height: 28,
  },
  toastTextCol: {
    flex: 1,
    marginLeft: 12,
    justifyContent: 'center',
  },
  toastTitle: {
    color: customerColors.white,
    fontSize: 14.5,
    fontWeight: '600',
    fontFamily: customerFonts.regular,
  },
  toastSub: {
    color: customerColors.neutral.neutral400,
    fontSize: 12,
    fontFamily: customerFonts.regular,
    marginTop: 1,
  },
  toastPriceHidden: {
    position: 'absolute',
    width: 0,
    height: 0,
    opacity: 0,
  },

  // Reviews modal
  reviewsCard: {
    width: '100%',
    backgroundColor: customerColors.white,
    borderRadius: 24,
    padding: 20,
    position: 'relative',
    overflow: 'visible',
    elevation: 5,
  },
  reviewsHeading: {
    fontFamily: customerFonts.editorial,
    fontSize: 20,
    color: customerColors.legacy.charcoal,
    marginBottom: 16,
  },
  ratingSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  scoreCol: {
    alignItems: 'center',
    paddingRight: 16,
  },
  bigRatingRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  bigRatingNum: {
    fontSize: 32,
    fontWeight: 'bold',
    color: customerColors.legacy.charcoal,
  },
  bigStar: {
    fontSize: 22,
    color: customerColors.palette.amber.gold,
    marginLeft: 6,
  },
  reviewsTotal: {
    fontSize: 11,
    color: customerColors.palette.grey.mid,
    marginTop: 2,
  },
  summaryDivider: {
    width: 1,
    height: 60,
    backgroundColor: customerColors.neutral.neutral300,
    marginRight: 16,
  },
  barsCol: {
    flex: 1,
    gap: 4,
  },
  barRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  barStarNum: {
    fontSize: 10,
    color: customerColors.palette.grey.iron,
    width: 8,
  },
  barStarIcon: {
    fontSize: 10,
    color: customerColors.palette.amber.gold,
    marginHorizontal: 3,
  },
  barTrack: {
    flex: 1,
    height: 5,
    backgroundColor: customerColors.palette.grey.pearl,
    borderRadius: 3,
    overflow: 'hidden',
    marginHorizontal: 6,
  },
  barFill: {
    height: '100%',
    backgroundColor: customerColors.legacy.greenForest,
    borderRadius: 3,
  },
  barPct: {
    fontSize: 10,
    color: customerColors.palette.grey.iron,
    width: 24,
    textAlign: 'right',
  },
  filterPillsRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  filterPill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: customerColors.neutral.neutral300,
    backgroundColor: customerColors.white,
  },
  filterPillActive: {
    borderColor: customerColors.legacy.greenForest,
    backgroundColor: customerColors.palette.green.seafoam,
  },
  filterPillText: {
    fontSize: 11,
    color: customerColors.palette.grey.dim,
  },
  filterPillTextActive: {
    color: customerColors.legacy.greenForest,
    fontWeight: '600',
  },
  reviewsList: {
    maxHeight: 250,
  },
  reviewItem: {
    borderBottomWidth: 1,
    borderBottomColor: customerColors.palette.grey.smoke,
    paddingVertical: 12,
  },
  reviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  avatarCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  avatarText: {
    fontSize: 14,
    fontWeight: 'bold',
  },
  reviewerMeta: {
    flex: 1,
  },
  reviewerName: {
    fontSize: 13,
    fontWeight: 'bold',
    color: customerColors.legacy.charcoal,
  },
  verifiedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 1,
  },
  reviewDate: {
    fontSize: 11,
    color: customerColors.palette.grey.ash,
  },
  verifiedBadge: {
    fontSize: 11,
    color: customerColors.legacy.greenForest,
    fontWeight: '500',
  },
  starBadgeSmall: {
    backgroundColor: customerColors.palette.green.seafoam,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
  },
  starBadgeText: {
    fontSize: 11,
    color: customerColors.legacy.greenForest,
    fontWeight: 'bold',
  },
  reviewBody: {
    fontSize: 12,
    color: customerColors.palette.grey.charcoalSoft,
    lineHeight: 16,
    marginTop: 4,
  },
  reviewPhotosRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
  },
  reviewThumb: {
    width: 44,
    height: 44,
    borderRadius: 6,
  },
  writeReviewBtn: {
    backgroundColor: customerColors.legacy.greenForest,
    borderRadius: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    marginTop: 14,
  },
  writeReviewText: {
    color: customerColors.white,
    fontWeight: 'bold',
    fontSize: 14,
  },
});
