/**
 * Character profile for the sprite companion (the slot originally used by 大肥鱼).
 *
 * EVERYTHING that depends on the character artwork lives here, so swapping in new art
 * only means: drop 4 PNGs into src/assets/character/ and update the numbers below.
 *
 * Coordinates are normalized to the sprite image: x = 0 (left edge) … 1 (right edge),
 * y = 0 (top edge) … 1 (bottom edge). Measure them on the IDLE image.
 */

import idleUrl from './assets/character/idle.png';
import blinkUrl from './assets/character/blink.png';
import shyUrl from './assets/character/shy.png';
import happyUrl from './assets/character/happy.png';

export interface NormPoint {
  x: number;
  y: number;
}

export interface CharacterProfile {
  /** Sprite URLs for the four expressions (all four must share the exact same pose & framing). */
  sprites: { idle: string; blink: string; shy: string; happy: string };
  /** Pixel size of the sprite images (only the aspect ratio matters for drawing). */
  spriteW: number;
  spriteH: number;

  /** Anchor points on the sprite (normalized). */
  points: {
    /** Midpoint between the eyes — where she "looks from". */
    gaze: NormPoint;
    /** Each eye's centre — hands go here to cover her eyes while you type a password. */
    eyeL: NormPoint;
    eyeR: NormPoint;
    /** Where the arms come out of the body. */
    shoulderL: NormPoint;
    shoulderR: NormPoint;
    /** Where the vine grows out from (behind the body, around the waist / hip). */
    vineRoot: NormPoint;
    /** Cheek blush centres. */
    cheekL: NormPoint;
    cheekR: NormPoint;
  };

  /**
   * The original 大肥鱼 had procedurally painted moving eyes traced to her exact sprite.
   * They cannot fit other artwork, so keep this false unless the eye code is re-traced.
   */
  liveEyes: boolean;

  colors: {
    /** Sleeve gradient from shoulder → cuff. */
    sleeve: [string, string, string];
    sleeveOutline: string;
    /** Thin line + tiny button near the cuff (set button to 'transparent' to hide). */
    cuffTrim: string;
    cuffButton: string;
    /** Scalloped cuff frill. */
    cuffFrill: string;
    cuffFrillOutline: string;
    /** Round chibi hand. */
    hand: string;
    handOutline: string;
    handShade: string;
    /** Cheek blush (r, g, b). */
    blush: [number, number, number];
    blushLines: [number, number, number];

    /** Vine stem gradient from root → tip. */
    vineStem: [string, string, string];
    vineOutline: string;
    vineHighlight: string;
    leaf: string;
    leafVein: string;
    /** Flower at the vine tip (the part that presses keys). */
    flowerPetal: string;
    flowerPetalOutline: string;
    flowerCenter: string;
    /** Soft ring drawn on the key when the vine presses it. */
    pressRing: string;
    pressShadow: string;
  };

  /** Little floating particles when typing fast / pressing keys. */
  particles: { heart: string; drop: string };
}

export const CHARACTER: CharacterProfile = {
  sprites: { idle: idleUrl, blink: blinkUrl, shy: shyUrl, happy: happyUrl },
  // TODO(art): set to the real size of the new images.
  spriteW: 224,
  spriteH: 278,

  // TODO(art): re-measure on the new idle image. Current values fit the placeholder art.
  points: {
    gaze: { x: 0.49, y: 0.495 },
    eyeL: { x: 0.39, y: 0.476 },
    eyeR: { x: 0.598, y: 0.476 },
    shoulderL: { x: 0.39, y: 0.653 },
    shoulderR: { x: 0.61, y: 0.653 },
    vineRoot: { x: 0.56, y: 0.785 },
    cheekL: { x: 0.372, y: 0.562 },
    cheekR: { x: 0.616, y: 0.562 },
  },

  liveEyes: false,

  // TODO(art): pick from the new character's dress / skin colours.
  colors: {
    sleeve: ['#e98fae', '#f2a9c0', '#f8c6d4'],
    sleeveOutline: '#7a3b52',
    cuffTrim: 'rgba(255, 240, 246, 0.85)',
    cuffButton: '#f6d36b',
    cuffFrill: '#fffaf3',
    cuffFrillOutline: '#7a3b52',
    hand: '#fde7df',
    handOutline: '#5a3a3f',
    handShade: 'rgba(235, 168, 158, 0.24)',
    blush: [255, 110, 148],
    blushLines: [235, 88, 132],

    vineStem: ['#2f6b2c', '#4f9a3f', '#86c46a'],
    vineOutline: '#24461f',
    vineHighlight: 'rgba(214, 245, 186, 0.55)',
    leaf: '#6fb552',
    leafVein: 'rgba(36, 78, 30, 0.55)',
    flowerPetal: '#ffb3c9',
    flowerPetalOutline: '#a44a68',
    flowerCenter: '#ffd95e',
    pressRing: '#ffc4d6',
    pressShadow: 'rgba(36, 70, 31, 0.22)',
  },

  particles: { heart: '🌸', drop: '🍃' },
};
