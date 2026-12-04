/**
 * Parametric Lottie v5.7 animation ("Sprouting Farm Seedling & Dew Droplet")
 * used by EmptyState when `lottie-react-native` is available at runtime.
 *
 * Colors are derived at build-call time from the active MobileTheme hex tokens
 * (green for Farmer/Customer, terracotta orange for Admin), avoiding raw
 * hardcoded palette assumptions and platform-specific colorFilter quirks.
 */

export interface LottieAnimationObject {
  v: string;
  fr: number;
  ip: number;
  op: number;
  w: number;
  h: number;
  nm: string;
  ddd: number;
  assets: unknown[];
  layers: unknown[];
}

type RgbaTuple = [number, number, number, number];

function hexToLottieRgba(hexColor: string, alpha = 1): RgbaTuple {
  const cleaned = hexColor.trim().replace('#', '');
  const expanded =
    cleaned.length === 3
      ? cleaned
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : cleaned.slice(0, 6);
  const intVal = Number.parseInt(expanded, 16);
  if (Number.isNaN(intVal)) {
    return [0.18, 0.49, 0.2, alpha];
  }
  const r = Number((((intVal >> 16) & 255) / 255).toFixed(3));
  const g = Number((((intVal >> 8) & 255) / 255).toFixed(3));
  const b = Number(((intVal & 255) / 255).toFixed(3));
  return [r, g, b, alpha];
}

function mixWithWhite(rgba: RgbaTuple, whiteRatio: number, alpha = 1): RgbaTuple {
  const keep = 1 - whiteRatio;
  return [
    Number((rgba[0] * keep + whiteRatio).toFixed(3)),
    Number((rgba[1] * keep + whiteRatio).toFixed(3)),
    Number((rgba[2] * keep + whiteRatio).toFixed(3)),
    alpha,
  ];
}

const EASE_IO = {
  i: { x: [0.42], y: [1] },
  o: { x: [0.58], y: [0] },
};

const EASE_SCALAR = {
  i: { x: [0.42, 0.42, 0.42], y: [1, 1, 1] },
  o: { x: [0.58, 0.58, 0.58], y: [0, 0, 0] },
};

export function createFarmEmptyAnimation(primaryHex: string, tintHex: string): LottieAnimationObject {
  const primary = hexToLottieRgba(primaryHex, 1);
  const softPrimary = mixWithWhite(primary, 0.55, 1);
  const soil = mixWithWhite(primary, 0.35, 1);
  const tint = hexToLottieRgba(tintHex, 1);

  return {
    v: '5.7.4',
    fr: 30,
    ip: 0,
    op: 120,
    w: 120,
    h: 120,
    nm: 'tohfa-farm-seedling',
    ddd: 0,
    assets: [],
    layers: [
      // 1. Floating morning dew / sunbeam sparkle
      {
        ddd: 0,
        ind: 1,
        ty: 4,
        nm: 'DewSpark',
        sr: 1,
        ks: {
          o: {
            a: 1,
            k: [
              { t: 0, s: [35], ...EASE_IO },
              { t: 60, s: [90], ...EASE_IO },
              { t: 120, s: [35] },
            ],
          },
          r: { a: 0, k: 0 },
          p: {
            a: 1,
            k: [
              { t: 0, s: [88, 32, 0], to: [0, -1, 0], ti: [0, 1, 0], i: { x: 0.42, y: 1 }, o: { x: 0.58, y: 0 } },
              { t: 60, s: [88, 26, 0], to: [0, 1, 0], ti: [0, -1, 0], i: { x: 0.42, y: 1 }, o: { x: 0.58, y: 0 } },
              { t: 120, s: [88, 32, 0] },
            ],
          },
          a: { a: 0, k: [0, 0, 0] },
          s: { a: 0, k: [100, 100, 100] },
        },
        shapes: [
          {
            ty: 'gr',
            nm: 'Dot',
            it: [
              { ty: 'el', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [6, 6] } },
              { ty: 'fl', c: { a: 0, k: primary }, o: { a: 0, k: 100 } },
              { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
            ],
          },
        ],
        ip: 0,
        op: 120,
        st: 0,
      },
      // 2. Gentle falling water droplet nourishing the sprout
      {
        ddd: 0,
        ind: 2,
        ty: 4,
        nm: 'WaterDroplet',
        sr: 1,
        ks: {
          o: {
            a: 1,
            k: [
              { t: 0, s: [0], ...EASE_IO },
              { t: 18, s: [95], ...EASE_IO },
              { t: 48, s: [95], ...EASE_IO },
              { t: 62, s: [0], ...EASE_IO },
              { t: 120, s: [0] },
            ],
          },
          r: { a: 0, k: 0 },
          p: {
            a: 1,
            k: [
              { t: 10, s: [60, 22, 0], to: [0, 4, 0], ti: [0, -4, 0], i: { x: 0.42, y: 1 }, o: { x: 0.58, y: 0 } },
              { t: 60, s: [60, 48, 0] },
            ],
          },
          a: { a: 0, k: [0, 0, 0] },
          s: {
            a: 1,
            k: [
              { t: 10, s: [85, 85, 100], ...EASE_SCALAR },
              { t: 45, s: [100, 105, 100], ...EASE_SCALAR },
              { t: 62, s: [60, 60, 100] },
            ],
          },
        },
        shapes: [
          {
            ty: 'gr',
            nm: 'DropShape',
            it: [
              {
                ty: 'sh',
                ks: {
                  a: 0,
                  k: {
                    c: true,
                    v: [[0, -6], [4.5, 1.5], [0, 5.5], [-4.5, 1.5]],
                    i: [[-1.2, 2], [0, -2.5], [2.5, 0], [0, 2.2]],
                    o: [[1.2, 2], [0, 2.2], [-2.5, 0], [0, -2.5]],
                  },
                },
              },
              { ty: 'fl', c: { a: 0, k: primary }, o: { a: 0, k: 100 } },
              { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
            ],
          },
        ],
        ip: 0,
        op: 120,
        st: 0,
      },
      // 3. Swaying Seedling Group (Stem + Left Leaf + Right Leaf)
      {
        ddd: 0,
        ind: 3,
        ty: 4,
        nm: 'Seedling',
        sr: 1,
        ks: {
          o: { a: 0, k: 100 },
          r: {
            a: 1,
            k: [
              { t: 0, s: [-3.5], ...EASE_IO },
              { t: 40, s: [4.5], ...EASE_IO },
              { t: 80, s: [-4.5], ...EASE_IO },
              { t: 120, s: [-3.5] },
            ],
          },
          p: { a: 0, k: [60, 90, 0] },
          a: { a: 0, k: [60, 90, 0] },
          s: {
            a: 1,
            k: [
              { t: 0, s: [96, 94, 100], ...EASE_SCALAR },
              { t: 55, s: [100, 100, 100], ...EASE_SCALAR },
              { t: 72, s: [104, 105, 100], ...EASE_SCALAR },
              { t: 120, s: [96, 94, 100] },
            ],
          },
        },
        shapes: [
          // Stem
          {
            ty: 'gr',
            nm: 'Stem',
            it: [
              {
                ty: 'sh',
                ks: {
                  a: 0,
                  k: {
                    c: false,
                    v: [[60, 90], [60, 68], [60, 46]],
                    i: [[0, 0], [-1, 8], [0, 6]],
                    o: [[0, -8], [1, -8], [0, 0]],
                  },
                },
              },
              { ty: 'st', c: { a: 0, k: primary }, o: { a: 0, k: 100 }, w: { a: 0, k: 4 }, lc: 2, lj: 2 },
              { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
            ],
          },
          // Left leaf
          {
            ty: 'gr',
            nm: 'LeftLeaf',
            it: [
              {
                ty: 'sh',
                ks: {
                  a: 0,
                  k: {
                    c: true,
                    v: [[60, 68], [41, 63], [36, 48], [54, 52]],
                    i: [[-4, 2], [4, 5], [-4, -4], [4, -4]],
                    o: [[-9, 2], [-6, -4], [7, -2], [3, 6]],
                  },
                },
              },
              { ty: 'fl', c: { a: 0, k: softPrimary }, o: { a: 0, k: 100 } },
              { ty: 'st', c: { a: 0, k: primary }, o: { a: 0, k: 100 }, w: { a: 0, k: 3 }, lc: 2, lj: 2 },
              { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
            ],
          },
          // Right leaf
          {
            ty: 'gr',
            nm: 'RightLeaf',
            it: [
              {
                ty: 'sh',
                ks: {
                  a: 0,
                  k: {
                    c: true,
                    v: [[60, 60], [78, 56], [85, 40], [66, 44]],
                    i: [[4, 2], [-4, 5], [4, -4], [-4, -4]],
                    o: [[9, 2], [6, -4], [-7, -2], [-3, 6]],
                  },
                },
              },
              { ty: 'fl', c: { a: 0, k: primary }, o: { a: 0, k: 85 } },
              { ty: 'st', c: { a: 0, k: primary }, o: { a: 0, k: 100 }, w: { a: 0, k: 3 }, lc: 2, lj: 2 },
              { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
            ],
          },
        ],
        ip: 0,
        op: 120,
        st: 0,
      },
      // 4. Grounded soil ridge
      {
        ddd: 0,
        ind: 4,
        ty: 4,
        nm: 'SoilRidge',
        sr: 1,
        ks: {
          o: { a: 0, k: 80 },
          r: { a: 0, k: 0 },
          p: { a: 0, k: [0, 0, 0] },
          a: { a: 0, k: [0, 0, 0] },
          s: { a: 0, k: [100, 100, 100] },
        },
        shapes: [
          {
            ty: 'gr',
            nm: 'Mound',
            it: [
              {
                ty: 'sh',
                ks: {
                  a: 0,
                  k: {
                    c: false,
                    v: [[36, 92], [60, 88], [84, 92]],
                    i: [[0, 0], [-9, 0], [0, 0]],
                    o: [[0, 0], [9, 0], [0, 0]],
                  },
                },
              },
              { ty: 'st', c: { a: 0, k: soil }, o: { a: 0, k: 100 }, w: { a: 0, k: 4 }, lc: 2, lj: 2 },
              { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
            ],
          },
        ],
        ip: 0,
        op: 120,
        st: 0,
      },
      // 5. Breathing tinted aura disc
      {
        ddd: 0,
        ind: 5,
        ty: 4,
        nm: 'SunHalo',
        sr: 1,
        ks: {
          o: {
            a: 1,
            k: [
              { t: 0, s: [75], ...EASE_IO },
              { t: 60, s: [100], ...EASE_IO },
              { t: 120, s: [75] },
            ],
          },
          r: { a: 0, k: 0 },
          p: { a: 0, k: [60, 62, 0] },
          a: { a: 0, k: [0, 0, 0] },
          s: {
            a: 1,
            k: [
              { t: 0, s: [94, 94, 100], ...EASE_SCALAR },
              { t: 60, s: [103, 103, 100], ...EASE_SCALAR },
              { t: 120, s: [94, 94, 100] },
            ],
          },
        },
        shapes: [
          {
            ty: 'gr',
            nm: 'HaloCircle',
            it: [
              { ty: 'el', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [88, 88] } },
              { ty: 'fl', c: { a: 0, k: tint }, o: { a: 0, k: 100 } },
              { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
            ],
          },
        ],
        ip: 0,
        op: 120,
        st: 0,
      },
    ],
  };
}
