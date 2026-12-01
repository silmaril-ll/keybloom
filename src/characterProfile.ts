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

/** Clock keycap size chosen in the menu. */
export type ClockSize = 'off' | 's' | 'm' | 'l';
export const CLOCK_SCALES: Record<Exclude<ClockSize, 'off'>, number> = { s: 1.35, m: 1.7, l: 2.05 };
export function normalizeClockSize(raw: unknown): ClockSize {
  return raw === 'off' || raw === 's' || raw === 'l' ? raw : 'm';
}
/** Agent status bubble text size chosen in the menu. */
export type BubbleSize = 's' | 'm' | 'l';
export const BUBBLE_SCALES: Record<BubbleSize, number> = { s: 0.8, m: 0.95, l: 1.1 };
export function normalizeBubbleSize(raw: unknown): BubbleSize {
  return raw === 'm' || raw === 'l' ? raw : 's';
}

/** Clock style chosen in the menu. */
export type ClockStyle = 'plate' | 'tag' | 'keycap';
export function normalizeClockStyle(raw: unknown): ClockStyle {
  return raw === 'tag' || raw === 'keycap' ? raw : 'plate';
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

  /**
   * Sleeve areas of the sprite (normalized ellipses: centre x/y, radius rx/ry).
   * These parts of the sprite are painted again OVER the drawn arms, so the arms
   * appear to come out from underneath the sleeves. Use [] to disable.
   */
  sleeveAreas: Array<{ x: number; y: number; rx: number; ry: number }>;

  /** Face shown while you type a password (her hands cover her eyes). */
  privacyFace: 'idle' | 'blink' | 'shy' | 'happy';
  /** How far (logical px) the arms may stretch to cover her eyes. */
  privacyReach: number;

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
    violaUpper: [string, string];
    violaSide: string;
    violaLower: [string, string];
    violaVeins: string;
    flowerBud: string;
    flowerPetalOutline: string;
    flowerCenter: string;
    /** Soft ring drawn on the key when the vine presses it. */
    pressRing: string;
    pressShadow: string;
  };

  /** Small clock keycap standing on the keyboard (replaces a separate desktop clock widget). */
  clock: {
    enabled: boolean;
    /** Fixed UTC offset in hours (e.g. 8 = Beijing), or null for the computer's own time zone. */
    utcOffset: number | null;
    /**
     * 'keycap' = a wide key standing on the keyboard's top edge (uses corner/inset);
     * 'tag' = a little tag hanging from the middle of the keyboard's front edge, swaying;
     * 'plate' = a slim nameplate fixed to the middle of the front edge.
     */
    style: 'keycap' | 'tag' | 'plate';
    /** Which end of the keyboard's top edge it stands on, and how far in from that end (px). */
    corner: 'left' | 'right';
    inset: number;
    /** Size multiplier (1 = the size of a wide key). */
    scale: number;
    colors: { top: string; wall: string; outline: string; text: string; accent: string };
  };

  /** Little floating particles when typing fast / pressing keys. */
  particles: { heart: string; drop: string };
}

export const CHARACTER: CharacterProfile = {
  sprites: { idle: idleUrl, blink: blinkUrl, shy: shyUrl, happy: happyUrl },
  spriteW: 512,
  spriteH: 768,

  // Measured on the viola girl's idle image (1024×1536 original).
  points: {
    gaze: { x: 0.512, y: 0.545 },
    eyeL: { x: 0.385, y: 0.545 },
    eyeR: { x: 0.64, y: 0.545 },
    shoulderL: { x: 0.303, y: 0.825 },
    shoulderR: { x: 0.723, y: 0.825 },
    vineRoot: { x: 0.64, y: 0.9 },
    cheekL: { x: 0.37, y: 0.6 },
    cheekR: { x: 0.66, y: 0.6 },
  },

  liveEyes: false,

  sleeveAreas: [
    { x: 0.31, y: 0.77, rx: 0.095, ry: 0.085 },
    { x: 0.715, y: 0.77, rx: 0.095, ry: 0.085 },
  ],

  privacyFace: 'shy',
  privacyReach: 130,

  // Sampled from the viola girl's sleeves, skin and outline.
  colors: {
    sleeve: ['#d9719f', '#f08fb4', '#fdb0c8'],
    sleeveOutline: '#551244',
    cuffTrim: 'rgba(255, 228, 238, 0.7)',
    cuffButton: 'transparent',
    cuffFrill: '#fbd3e0',
    cuffFrillOutline: '#551244',
    hand: '#fee7d3',
    handOutline: '#6b2a4f',
    handShade: 'rgba(235, 168, 158, 0.24)',
    blush: [255, 110, 148],
    blushLines: [235, 88, 132],

    vineStem: ['#2f6b2c', '#4f9a3f', '#86c46a'],
    vineOutline: '#24461f',
    vineHighlight: 'rgba(214, 245, 186, 0.55)',
    leaf: '#6fb552',
    leafVein: 'rgba(36, 78, 30, 0.55)',
    // Mini viola at the vine tip: two upper petals (peach, violet), two side petals (pink),
    // one lower petal (white fading to violet), golden centre.
    violaUpper: ['#f7a98a', '#8c72e6'],
    violaSide: '#ee86b8',
    violaLower: ['#fff4ee', '#a66fd8'],
    violaVeins: 'rgba(70, 30, 110, 0.6)',
    flowerBud: '#b77bdc',
    flowerPetalOutline: '#551244',
    flowerCenter: '#ffc93a',
    pressRing: '#d9b8ff',
    pressShadow: 'rgba(36, 70, 31, 0.22)',
  },

  clock: {
    enabled: true,
    utcOffset: 8,
    style: 'plate',
    corner: 'right',
    inset: 10,
    scale: 1.25,
    colors: { top: '#fffaf6', wall: '#e3cfe6', outline: '#551244', text: '#551244', accent: '#ee86b8' },
  },

  particles: { heart: '🌸', drop: '🍃' },
};
