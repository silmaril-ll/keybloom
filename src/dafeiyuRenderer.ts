import { CHARACTER, CLOCK_SCALES, type ClockSize, type ClockStyle, type NormPoint } from './characterProfile';

const P = CHARACTER.points;
const C = CHARACTER.colors;
const rgba = (rgb: [number, number, number], a: number | string) => `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${a})`;
const sp = (g: { spritePointToWorld: (x: number, y: number) => { x: number; y: number } }, pt: NormPoint) =>
  g.spritePointToWorld(pt.x, pt.y);

export interface DaFeiYuLayout {
  logicalW: number;
  kbCenterX: number;
  kbCenterY: number;
  kbWidth: number;
  kbHeight: number;
  kbTiltRad: number;
  mouseBtnX: number;
  mouseBtnY: number;
  cursor: { x: number; y: number } | null;
  mouseNX: number;
  mouseLeft: boolean;
  mouseRight: boolean;
  mouseActiveAt: number;
  mouseClickAt: number;
  petEnergy: number;
  privacyMode: boolean;
  privacyTypingAt: number;
  is108: boolean;
  peekAmount?: number;
}

interface HandState {
  x: number;
  y: number;
  tx: number;
  ty: number;
  lastAt: number;
  squash: number;
  heldVks: Set<number>;
}

interface WaterRipple {
  x: number;
  y: number;
  r: number;
  life: number;
}

interface FloatingParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  kind: 'heart' | 'drop';
}

/**
 * BigFish (大肥鱼 / 鲸鱼娘) companion renderer for KuroCat.
 * Uses MIT-licensed `PC2005-cloud/dsh-pet` (via `QCYTSN/dsh-dafeiyu`) armless/tailless sprites
 * with Live2D-style eye gaze tracking toward mouse/keyboard, procedural pure-round chibi hands,
 * plump flared maid sleeves, animated ocean-blue whale tail slapping right-edge keys,
 * calm hysteresis-locked typing-speed cheek blush, 3-limb simultaneous mouse+keyboard+tail
 * support, and adorable hands-covering-eyes password privacy mode.
 */
export class DaFeiYuRenderer {
  private sprites: Record<'idle' | 'blink' | 'shy' | 'happy', HTMLImageElement> | null = null;
  private hairBangsCanvas: HTMLCanvasElement | null = null;
  private hairBangsAttempted = false;

  private lastKeyAt = -10000;
  private lastKeyGazeAt = -10000;
  private lastKeyPtX = 214;
  private lastKeyPtY = 353;
  private lastMouseClickAt = -10000;
  private keyTimes: number[] = [];
  private typingHeat = 0;
  private blushLevel = 0;
  private moodTier: 0 | 1 | 2 = 0;
  private moodChangedAt = -10000;
  private nextBlinkAt = performance.now() + 3600 + Math.random() * 2600;
  private blinkUntil = 0;

  // Live2D eye gaze offset in native 224x278 sprite pixel coordinates
  private eyeGazeX = 0;
  private eyeGazeY = 0;

  private bodyShiftX = 0;
  private bodyShiftVel = 0;
  private bodyShiftTarget = 0;
  private bodyTilt = 0;
  private bodyTiltVel = 0;
  private bodyTiltTarget = 0;
  private bodyDiveY = 0;
  private bodyBob = 0;

  private leftHand: HandState = {
    x: 155,
    y: 312,
    tx: 155,
    ty: 312,
    lastAt: -10000,
    squash: 0,
    heldVks: new Set(),
  };
  private rightHand: HandState = {
    x: 235,
    y: 312,
    tx: 235,
    ty: 312,
    lastAt: -10000,
    squash: 0,
    heldVks: new Set(),
  };

  private tail = {
    relX: 84,
    relY: -36,
    activeWag: 0,
    wagPhaseX: 0,
    wagPhaseY: 0,
    slapAt: -10000,
    releaseAt: -10000,
    slapTargetX: 340,
    slapTargetY: 355,
    heldVks: new Set<number>(),
    squash: 0,
    phase: 0,
  };

  private ripples: WaterRipple[] = [];
  private particles: FloatingParticle[] = [];

  constructor() {
    // Sprites are lazy-loaded on first render so default cat skins never decode 4 PNGs into RAM.
  }

  private ensureSprites(): Record<'idle' | 'blink' | 'shy' | 'happy', HTMLImageElement> {
    if (!this.sprites) {
      const mk = (src: string) => {
        const img = new Image();
        img.decoding = 'async';
        img.src = src;
        return img;
      };
      this.sprites = {
        idle: mk(CHARACTER.sprites.idle),
        blink: mk(CHARACTER.sprites.blink),
        shy: mk(CHARACTER.sprites.shy),
        happy: mk(CHARACTER.sprites.happy),
      };
    }
    return this.sprites;
  }

  public releaseSprites(): void {
    if (this.sprites) {
      for (const img of Object.values(this.sprites)) {
        img.src = '';
      }
      this.sprites = null;
    }
    if (this.hairBangsCanvas) {
      this.hairBangsCanvas.width = 0;
      this.hairBangsCanvas.height = 0;
      this.hairBangsCanvas = null;
    }
    this.hairBangsAttempted = false;
  }

  public onPrivacyModeChanged(active: boolean): void {
    if (active) {
      this.leftHand.heldVks.clear();
      this.rightHand.heldVks.clear();
      this.tail.heldVks.clear();
      this.ripples.length = 0;
    }
  }

  public onPrivacyTyping(): void {
    this.bodyBob = Math.min(0.65, this.bodyBob + 0.42);
  }

  public resetLeftHandForMouse(): void {
    this.leftHand.lastAt = -10000;
  }

  public onMouseAction(now: number = performance.now()): void {
    this.lastMouseClickAt = now;
  }

  public getHandBusyState(now: number): { leftHeld: number; rightHeld: number; rightBusy: boolean } {
    const leftHeld = this.leftHand.heldVks.size;
    const rightHeld = this.rightHand.heldVks.size;
    const rightBusy = rightHeld > 0 || now - this.rightHand.lastAt < 135;
    return { leftHeld, rightHeld, rightBusy };
  }

  public triggerTailPreview(pt: { x: number; y: number }, layout: DaFeiYuLayout): void {
    if (layout.privacyMode) return;
    const now = performance.now();
    this.lastKeyGazeAt = now;
    this.lastKeyPtX = pt.x;
    this.lastKeyPtY = pt.y;
    this.tail.slapAt = now;
    this.tail.releaseAt = now + 220;
    this.tail.slapTargetX = pt.x;
    this.tail.slapTargetY = pt.y;
    this.tail.squash = 1;
    this.bodyBob = Math.min(1.0, this.bodyBob + 0.55);
    const normX = Math.max(-1, Math.min(1, (pt.x - layout.kbCenterX) / (layout.kbWidth * 0.46)));
    this.bodyTiltTarget = normX * 0.065;
    this.bodyShiftTarget = normX * 8;
    this.ripples.push({ x: pt.x, y: pt.y, r: 6, life: 1 });
    this.ripples.push({ x: pt.x, y: pt.y, r: 2, life: 0.85 });
    this.spawnParticles(pt.x, pt.y - 8, 3, true);
  }

  public onKeyDown(
    vk: number,
    pt: { x: number; y: number },
    layout: DaFeiYuLayout,
    repeat: boolean,
    useTail: boolean,
  ): void {
    if (layout.privacyMode || repeat) return;
    const now = performance.now();
    this.lastKeyAt = now;
    this.lastKeyGazeAt = now;
    this.lastKeyPtX = pt.x;
    this.lastKeyPtY = pt.y;
    this.keyTimes.push(now);
    this.bodyBob = Math.min(1.1, this.bodyBob + 0.72);

    const charX = layout.is108 ? 268 : 192;
    const normX = Math.max(-1, Math.min(1, (pt.x - layout.kbCenterX) / (layout.kbWidth * 0.46)));
    const mouseBusy = layout.mouseLeft || layout.mouseRight || now - layout.mouseActiveAt < 900;
    const isLeftSide = pt.x < layout.kbCenterX - 2;

    if (useTail) {
      // Animated ocean-blue whale tail slap onto any configured/smart key!
      this.tail.slapAt = now;
      this.tail.releaseAt = -10000;
      this.tail.heldVks.add(vk);
      this.tail.slapTargetX = pt.x;
      this.tail.slapTargetY = pt.y;
      this.tail.squash = 1;
      if (!mouseBusy) {
        this.bodyTiltTarget = normX >= 0 ? -0.075 : 0.055;
        this.bodyShiftTarget = normX >= 0 ? -7 : 8;
      }
      this.ripples.push({ x: pt.x, y: pt.y, r: 6, life: 1 });
      this.ripples.push({ x: pt.x, y: pt.y, r: 2, life: 0.85 });
      this.spawnParticles(pt.x, pt.y - 8, 3, true);
    } else if (mouseBusy) {
      // Simultaneous mouse + keyboard: left hand stays glued on mouse, right hand taps main keyboard!
      const shiftBase = layout.is108 ? -88 : -38;
      const curCharX = charX + shiftBase;
      const comfortX = Math.max(curCharX - 10, Math.min(curCharX + 92, pt.x));
      const comfortY = Math.min(layout.kbCenterY + 6, pt.y);
      this.rightHand.tx = comfortX;
      this.rightHand.ty = comfortY;
      this.rightHand.lastAt = now;
      this.rightHand.squash = 1;
      this.rightHand.heldVks.add(vk);
    } else {
      // Cozy two-handed typing with gentle micro-sway (±5.5°)
      this.bodyTiltTarget = normX * 0.095;
      this.bodyShiftTarget = normX * (layout.is108 ? 22 : 13);
      const comfortX =
        charX +
        this.bodyShiftTarget +
        Math.max(-76, Math.min(76, (pt.x - charX) * 0.78));
      const comfortY = Math.min(layout.kbCenterY + 10, pt.y);
      if (isLeftSide) {
        this.leftHand.tx = comfortX;
        this.leftHand.ty = comfortY;
        this.leftHand.lastAt = now;
        this.leftHand.squash = 1;
        this.leftHand.heldVks.add(vk);
      } else {
        this.rightHand.tx = comfortX;
        this.rightHand.ty = comfortY;
        this.rightHand.lastAt = now;
        this.rightHand.squash = 1;
        this.rightHand.heldVks.add(vk);
      }
    }
  }

  public onKeyUp(vk: number): void {
    const now = performance.now();
    this.leftHand.heldVks.delete(vk);
    this.rightHand.heldVks.delete(vk);
    if (this.tail.heldVks.has(vk)) {
      this.tail.heldVks.delete(vk);
      if (this.tail.heldVks.size === 0) {
        this.tail.releaseAt = now;
      }
    }
  }

  private spawnParticles(x: number, y: number, count: number, onlyDrop: boolean): void {
    for (let i = 0; i < count; i++) {
      this.particles.push({
        x: x + (Math.random() - 0.5) * (onlyDrop ? 28 : 48),
        y: y + (Math.random() - 0.5) * 16,
        vx: (Math.random() - 0.5) * (onlyDrop ? 2.2 : 0.8),
        vy: -1.1 - Math.random() * 1.2,
        life: 1,
        kind: onlyDrop ? 'drop' : Math.random() > 0.45 ? 'heart' : 'drop',
      });
    }
  }

  public update(dt: number, now: number, layout: DaFeiYuLayout): void {
    this.bodyBob *= Math.exp(-12 * dt);

    const isHappy = !layout.privacyMode && layout.petEnergy > 0.25;
    const isTyping =
      !layout.privacyMode &&
      (now - this.lastKeyAt < 550 ||
        this.tail.heldVks.size > 0 ||
        this.leftHand.heldVks.size > 0 ||
        this.rightHand.heldVks.size > 0);
    const mouseMode =
      !layout.privacyMode &&
      !isHappy &&
      (layout.mouseLeft || layout.mouseRight || now - layout.mouseActiveAt < 900);

    // 1) Calm 2.8s typing-speed window + hysteresis-locked blush mood (min 2.2s dwell, zero flicker!)
    while (this.keyTimes.length && now - this.keyTimes[0] > 2800) {
      this.keyTimes.shift();
    }
    const typingCPS = this.keyTimes.length / 2.8;
    const heatTarget = layout.privacyMode
      ? 0
      : Math.min(1, Math.max(0, (typingCPS - 2.4) / 5.4));
    if (heatTarget > this.typingHeat) {
      this.typingHeat += (heatTarget - this.typingHeat) * (1 - Math.exp(-2.2 * dt));
    } else {
      this.typingHeat += (heatTarget - this.typingHeat) * (1 - Math.exp(-0.65 * dt));
    }

    const dwell = now - this.moodChangedAt;
    if (this.moodTier === 0) {
      if (this.typingHeat >= 0.40 && dwell >= 1400) {
        this.moodTier = 1;
        this.moodChangedAt = now;
      }
    } else if (this.moodTier === 1) {
      if (this.typingHeat >= 0.78 && dwell >= 1800) {
        this.moodTier = 2;
        this.moodChangedAt = now;
      } else if (this.typingHeat < 0.22 && dwell >= 2200) {
        this.moodTier = 0;
        this.moodChangedAt = now;
      }
    } else if (this.moodTier === 2) {
      if (this.typingHeat < 0.55 && dwell >= 2200) {
        this.moodTier = 1;
        this.moodChangedAt = now;
      }
    }

    const targetBlush = Math.max(
      this.typingHeat * 0.92,
      isHappy ? 0.45 : 0,
      layout.privacyMode ? 0.46 : 0,
      this.moodTier === 1 ? 0.55 : this.moodTier === 2 ? 0.85 : 0,
    );
    this.blushLevel += (targetBlush - this.blushLevel) * (1 - Math.exp(-3.2 * dt));

    // Natural calm blinking every 4.5 - 7.2s
    if (now >= this.nextBlinkAt) {
      this.blinkUntil = now + 135;
      this.nextBlinkAt = now + 4500 + Math.random() * 2700;
    }

    const charX = layout.is108 ? 268 : 192;
    if (isHappy && Math.random() < 0.06) {
      this.spawnParticles(charX + this.bodyShiftX, 120, 1, false);
    } else if (!layout.privacyMode && this.moodTier === 2 && Math.random() < 0.025) {
      this.spawnParticles(charX + this.bodyShiftX, 124, 1, false);
    }

    const peekAmt = Math.max(0, Math.min(1, layout.peekAmount ?? 0));
    const isPeeking = peekAmt > 0.08;

    // 2) Body spring physics
    if (isPeeking) {
      // Keep head cleanly anchored on the peek pivot (no off-center mouse-lean shift or typing dive)
      this.bodyShiftTarget = 0;
      this.bodyTiltTarget = Math.sin(now * 0.0026) * 0.025;
      this.bodyDiveY *= Math.exp(-10 * dt);
    } else if (layout.privacyMode) {
      this.bodyShiftTarget = 0;
      const shySway =
        Math.sin(now * 0.0042) * 0.032 +
        (now - layout.privacyTypingAt < 240 ? Math.sin(now * 0.04) * 0.024 : 0);
      this.bodyTiltTarget = shySway;
      this.bodyDiveY *= Math.exp(-9 * dt);
    } else if (mouseMode) {
      const baseShift = layout.is108 ? -125 : -38;
      this.bodyShiftTarget = baseShift + (layout.mouseNX - 0.5) * 12;
      this.bodyTiltTarget = -0.10;
      this.bodyDiveY += (8 - this.bodyDiveY) * (1 - Math.exp(-10 * dt));
    } else if (!isTyping) {
      this.bodyShiftTarget = 0;
      this.bodyTiltTarget = 0;
      this.bodyDiveY *= Math.exp(-9 * dt);
    } else {
      this.bodyDiveY *= Math.exp(-9 * dt);
    }

    const shiftAcc = (this.bodyShiftTarget - this.bodyShiftX) * 160 - this.bodyShiftVel * 18;
    this.bodyShiftVel += shiftAcc * dt;
    this.bodyShiftX += this.bodyShiftVel * dt;

    const tiltAcc = (this.bodyTiltTarget - this.bodyTilt) * 180 - this.bodyTiltVel * 17;
    this.bodyTiltVel += tiltAcc * dt;
    this.bodyTilt += this.bodyTiltVel * dt;

    // 2a) Follow the pointer between glances at keys and tail slap targets.
    const lastClickTs = Math.max(this.lastMouseClickAt, layout.mouseClickAt || -10000);
    const activeMouseClick =
      !layout.privacyMode &&
      !isHappy &&
      !isPeeking &&
      (layout.mouseLeft || layout.mouseRight || now - lastClickTs < 950);
    const activeKeyGaze =
      !layout.privacyMode &&
      !isHappy &&
      !isPeeking &&
      (now - this.lastKeyGazeAt < 950 ||
        this.leftHand.heldVks.size > 0 ||
        this.rightHand.heldVks.size > 0 ||
        this.tail.heldVks.size > 0);

    let gazeTarget = !layout.privacyMode && !isHappy ? layout.cursor : null;
    if (activeKeyGaze && (!activeMouseClick || this.lastKeyGazeAt > lastClickTs)) {
      gazeTarget = { x: this.lastKeyPtX, y: this.lastKeyPtY };
    } else if (!gazeTarget && !isPeeking && (activeMouseClick || mouseMode)) {
      gazeTarget = { x: layout.mouseBtnX, y: layout.mouseBtnY };
    }

    let gazeTx = 0;
    let gazeTy = 0;
    if (gazeTarget) {
      const g = this.computeGeom(now, layout);
      const eyeWorld = sp(g, P.gaze);
      const wdx = gazeTarget.x - eyeWorld.x;
      const wdy = gazeTarget.y - eyeWorld.y;
      const c = Math.cos(-this.bodyTilt);
      const s = Math.sin(-this.bodyTilt);
      const localDx = wdx * c - wdy * s;
      const localDy = wdx * s + wdy * c;
      gazeTx = Math.max(-4.6, Math.min(4.6, localDx / 21));
      gazeTy = Math.max(-4.3, Math.min(4.3, localDy / 29));
    }

    const gazeRate = gazeTarget ? 24 : 8.5;
    const gazeLerp = 1 - Math.exp(-gazeRate * dt);
    this.eyeGazeX += (gazeTx - this.eyeGazeX) * gazeLerp;
    this.eyeGazeY += (gazeTy - this.eyeGazeY) * gazeLerp;

    // 2b) Whale tail physics (relative to waist anchor so rapid body shifts NEVER detach the tail!)
    const gTail = this.computeGeom(now, layout);
    const tailRoot = sp(gTail, P.vineRoot);
    const wagSpeed = isHappy
      ? 0.015
      : this.typingHeat > 0.45
        ? 0.014
        : isTyping
          ? 0.0082
          : 0.0042;
    const wagRate = wagSpeed * 1000;
    this.tail.wagPhaseX = (this.tail.wagPhaseX + dt * wagRate) % (Math.PI * 2);
    this.tail.wagPhaseY = (this.tail.wagPhaseY + dt * wagRate * 1.15) % (Math.PI * 2);
    const idleWag = Math.sin(this.tail.wagPhaseX) * (isHappy ? 0.34 : 0.16 + this.typingHeat * 0.16);
    const maxIdleOffX = Math.max(54, Math.min(86, layout.logicalW - 26 - tailRoot.x));
    const idleOffX = maxIdleOffX + Math.sin(this.tail.wagPhaseX) * 9;
    const idleOffY = -36 + Math.cos(this.tail.wagPhaseY) * 7;

    const tailAge = Math.max(0, now - this.tail.slapAt);
    const holdingSlap =
      !layout.privacyMode &&
      (this.tail.heldVks.size > 0 || (this.tail.slapAt > 0 && tailAge < 260));
    let targetPhase = 0;
    if (holdingSlap) {
      targetPhase = Math.min(1, tailAge / 65);
    } else if (!layout.privacyMode && this.tail.slapAt > 0) {
      const holdEnd = Math.max(this.tail.slapAt + 260, this.tail.releaseAt);
      const retElapsed = Math.max(0, now - holdEnd);
      targetPhase = Math.max(0, 1 - retElapsed / 220);
    }
    this.tail.phase += (targetPhase - this.tail.phase) * (1 - Math.exp(-34 * dt));
    if (this.tail.phase < 0.002 && targetPhase === 0) this.tail.phase = 0;

    const slapOffX = this.tail.slapTargetX - tailRoot.x;
    const slapOffY = this.tail.slapTargetY - tailRoot.y;
    const targetRelX = idleOffX + (slapOffX - idleOffX) * this.tail.phase;
    const targetRelY = idleOffY + (slapOffY - idleOffY) * this.tail.phase;
    const tLerp = 1 - Math.exp(-36 * dt);
    this.tail.relX += (targetRelX - this.tail.relX) * tLerp;
    this.tail.relY += (targetRelY - this.tail.relY) * tLerp;
    this.tail.squash *= Math.exp(-11 * dt);
    this.tail.activeWag = idleWag * (1 - this.tail.phase) + -0.08 * this.tail.phase;

    // 3) Ripples & particles
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const rp = this.ripples[i];
      rp.r += 58 * dt;
      rp.life -= 2.2 * dt;
      if (rp.life <= 0) this.ripples.splice(i, 1);
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.life -= 0.022 * (dt * 60);
      if (p.life <= 0) this.particles.splice(i, 1);
    }
  }

  private computeGeom(now: number, layout: DaFeiYuLayout) {
    const charX = layout.is108 ? 268 : 192;
    const baseCharY = layout.is108 ? 366 : 364;
    const breath = Math.sin(now * 0.0034) * 2.2 + this.bodyBob * 3.8 + this.bodyDiveY;
    const charCenterX = charX + this.bodyShiftX;
    const charBaseY = baseCharY + breath;
    const drawW = layout.is108 ? 268 : 262;
    const drawH = drawW * (CHARACTER.spriteH / CHARACTER.spriteW);
    const pivotOff = 48;
    const pivotY = charBaseY - pivotOff;

    const spritePointToWorld = (normX: number, normY: number) => {
      const lx = (normX - 0.5) * drawW;
      const ly = normY * drawH - drawH + pivotOff;
      const c = Math.cos(this.bodyTilt);
      const s = Math.sin(this.bodyTilt);
      return {
        x: charCenterX + lx * c - ly * s,
        y: pivotY + lx * s + ly * c,
      };
    };

    return {
      charCenterX,
      charBaseY,
      drawW,
      drawH,
      pivotOff,
      pivotY,
      spritePointToWorld,
    };
  }

  private ensureHairBangsCanvas(img: HTMLImageElement): HTMLCanvasElement | null {
    if (this.hairBangsAttempted) return this.hairBangsCanvas;
    if (!img.complete || img.naturalWidth <= 0) return null;
    this.hairBangsAttempted = true;
    try {
      const cropX = 60;
      const cropY = 105;
      const cropW = 102;
      const cropH = 42;
      const srcCanvas = document.createElement('canvas');
      srcCanvas.width = 224;
      srcCanvas.height = 278;
      const sctx = srcCanvas.getContext('2d', { willReadFrequently: true });
      if (!sctx) return null;
      sctx.drawImage(img, 0, 0, 224, 278);
      const idata = sctx.getImageData(cropX, cropY, cropW, cropH);
      const d = idata.data;
      for (let ly = 0; ly < cropH; ly++) {
        const y = cropY + ly;
        for (let lx = 0; lx < cropW; lx++) {
          const x = cropX + lx;
          const idx = (ly * cropW + lx) * 4;
          const r = d[idx];
          const g = d[idx + 1];
          const b = d[idx + 2];
          const a = d[idx + 3];
          const inCenterBangs =
            (x >= 96 && x <= 122 && y <= 137) || (x >= 100 && x <= 118 && y <= 141);
          const inOuterHair = (x <= 69 || x >= 149) && y <= 145;
          const isHairPixel =
            a > 90 && ((r < 175 && b >= r - 6) || (r < 125 && g < 120 && b < 165));
          if (!((inCenterBangs || inOuterHair) && isHairPixel)) {
            d[idx + 3] = 0;
          }
        }
      }
      const out = document.createElement('canvas');
      out.width = cropW;
      out.height = cropH;
      const octx = out.getContext('2d');
      if (!octx) return null;
      octx.putImageData(idata, 0, 0);
      this.hairBangsCanvas = out;
      return out;
    } catch {
      return null;
    }
  }

  private traceClosedSpline(
    ctx: CanvasRenderingContext2D,
    pts: ReadonlyArray<readonly [number, number]>,
  ): void {
    const n = pts.length;
    if (n < 3) return;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 0; i < n; i++) {
      const p0 = pts[(i - 1 + n) % n];
      const p1 = pts[i];
      const p2 = pts[(i + 1) % n];
      const p3 = pts[(i + 2) % n];
      const cp1x = p1[0] + (p2[0] - p0[0]) / 6;
      const cp1y = p1[1] + (p2[1] - p0[1]) / 6;
      const cp2x = p2[0] - (p3[0] - p1[0]) / 6;
      const cp2y = p2[1] - (p3[1] - p1[1]) / 6;
      ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2[0], p2[1]);
    }
    ctx.closePath();
  }

  /**
   * Draws Live2D-style moving sapphire eyes in native 224x278 sprite space when looking toward mouse/keyboard.
   * Smoothly crossfades to 100% original untouched sprite pixels when looking straight ahead at rest.
   */
  private renderLiveEyes(
    ctx: CanvasRenderingContext2D,
    gazeX: number,
    gazeY: number,
    idleImg: HTMLImageElement,
  ): void {
    const gazeMag = Math.hypot(gazeX, gazeY);
    const alpha = Math.min(1, gazeMag / 0.55);
    if (alpha <= 0.02) return;

    const eyes: Array<{
      side: -1 | 1;
      ix: number;
      iy: number;
      irx: number;
      iry: number;
      pts: ReadonlyArray<readonly [number, number]>;
    }> = [
      {
        side: -1,
        ix: 84.5,
        iy: 137.4,
        irx: 9.7,
        iry: 10.2,
        pts: [
          [69.8, 132.8],
          [76.0, 128.0],
          [85.0, 127.4],
          [93.5, 129.4],
          [97.2, 134.5],
          [95.5, 143.5],
          [89.0, 147.2],
          [80.0, 147.2],
          [72.5, 143.8],
          [69.8, 138.0],
        ],
      },
      {
        side: 1,
        ix: 133.5,
        iy: 137.2,
        irx: 9.8,
        iry: 10.2,
        pts: [
          [120.8, 134.5],
          [124.5, 129.2],
          [133.5, 127.2],
          [142.5, 128.0],
          [148.2, 132.8],
          [148.2, 138.0],
          [145.5, 143.8],
          [138.0, 147.2],
          [129.0, 147.2],
          [122.5, 143.5],
        ],
      },
    ];

    ctx.save();
    ctx.globalAlpha = alpha;

    for (const e of eyes) {
      ctx.save();
      this.traceClosedSpline(ctx, e.pts);
      ctx.clip();

      // 1) Warm anime sclera + cool-lavender upper-lash cast shadow
      const scleraGrad = ctx.createLinearGradient(0, 127, 0, 146);
      scleraGrad.addColorStop(0.0, '#c0b4c8');
      scleraGrad.addColorStop(0.28, '#e8dce2');
      scleraGrad.addColorStop(0.58, '#f6ecf0');
      scleraGrad.addColorStop(1.0, '#faf3f5');
      ctx.fillStyle = scleraGrad;
      ctx.fillRect(e.ix - 18, 125, 36, 25);

      // 2) Moving ocean-sapphire iris (matched 1:1 to notail_idle.png)
      const icx = e.ix + gazeX;
      const icy = e.iy + gazeY;
      const irx = e.irx;
      const iry = e.iry;

      ctx.fillStyle = '#1a2446';
      ctx.beginPath();
      ctx.ellipse(icx, icy, irx, iry, 0, 0, Math.PI * 2);
      ctx.fill();

      const irisGrad = ctx.createLinearGradient(icx, icy - iry * 0.92, icx, icy + iry * 0.92);
      irisGrad.addColorStop(0.0, '#162654');
      irisGrad.addColorStop(0.36, '#28407c');
      irisGrad.addColorStop(0.66, '#5898ca');
      irisGrad.addColorStop(0.88, '#b6e4f6');
      irisGrad.addColorStop(1.0, '#90b8cc');
      ctx.fillStyle = irisGrad;
      ctx.beginPath();
      ctx.ellipse(icx, icy, irx * 0.91, iry * 0.91, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(164, 226, 248, 0.62)';
      ctx.beginPath();
      ctx.ellipse(icx, icy + iry * 0.44, irx * 0.62, iry * 0.30, 0, 0, Math.PI * 2);
      ctx.fill();

      // Deep central pupil with subtle gaze parallax
      const pcx = icx + gazeX * 0.22;
      const pcy = icy + gazeY * 0.22 - 0.4;
      const prx = irx * 0.42;
      const pry = iry * 0.46;
      ctx.fillStyle = 'rgba(10, 30, 74, 0.92)';
      ctx.beginPath();
      ctx.ellipse(pcx, pcy, prx, pry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(4, 18, 52, 0.96)';
      ctx.beginPath();
      ctx.ellipse(pcx, pcy, prx * 0.52, pry * 0.52, 0, 0, Math.PI * 2);
      ctx.fill();

      // Soft upper-lash shadow across top of iris
      ctx.fillStyle = 'rgba(18, 28, 64, 0.40)';
      ctx.beginPath();
      ctx.ellipse(icx, icy - iry * 0.72, irx * 0.95, iry * 0.48, 0, 0, Math.PI * 2);
      ctx.fill();

      // Glossy starlight catchlights
      const hlX = icx + (e.side === -1 ? 0.6 : -0.3);
      const hlY = icy - iry * 0.50;
      ctx.fillStyle = 'rgba(244, 250, 255, 0.97)';
      ctx.beginPath();
      ctx.arc(hlX, hlY, 2.1, 0, Math.PI * 2);
      ctx.fill();

      const hl2X = icx + (e.side === -1 ? -3.4 : 3.4);
      const hl2Y = icy + iry * 0.30;
      ctx.fillStyle = 'rgba(235, 250, 255, 0.78)';
      ctx.beginPath();
      ctx.arc(hl2X, hl2Y, 0.85, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }

    // Re-composite exact center bangs & outer side hair ON TOP of eye sockets!
    const bangs = this.ensureHairBangsCanvas(idleImg);
    if (bangs) {
      ctx.drawImage(bangs, 60, 105);
    }

    ctx.restore();
  }

  /** Layer 1 (drawn BEFORE keyboard & mouse): waist-anchored whale tail + BigFish sprite + Live2D eyes + soft blush. */
  public renderBody(
    ctx: CanvasRenderingContext2D,
    now: number,
    layout: DaFeiYuLayout,
    peekAmount = 0,
  ): void {
    const g = this.computeGeom(now, layout);
    const isHappy = !layout.privacyMode && layout.petEnergy > 0.25;
    const isBlinking = now < this.blinkUntil;
    const peekP = Math.max(0, Math.min(1, peekAmount));

    // Draw whale tail behind body sprite & keyboard so its root emerges naturally from her waist
    // and NEVER floats on top of the keyboard or detaches when shifting left for mouseMode (Fixes #11).
    // Fade and hide smoothly while peeking from the screen edge so only her whale-hooded head shows.
    if (peekP <= 0.35) {
      const tailRoot = sp(g, P.vineRoot);
      const tipX = tailRoot.x + this.tail.relX;
      const tipY = tailRoot.y + this.tail.relY;
      ctx.save();
      if (peekP > 0.05) {
        ctx.globalAlpha *= Math.max(0, 1 - (peekP - 0.05) / 0.30);
      }
      this.drawVine(
        ctx,
        tailRoot.x,
        tailRoot.y,
        tipX,
        tipY,
        this.tail.phase,
        this.tail.activeWag,
        layout.logicalW,
        'back',
      );
      ctx.restore();
    }

    let exprKey: 'idle' | 'blink' | 'shy' | 'happy' = 'idle';
    if (layout.privacyMode) exprKey = CHARACTER.privacyFace;
    else if (isHappy || this.moodTier === 2) exprKey = 'happy';
    else if (this.moodTier === 1) exprKey = 'shy';
    else if (isBlinking) exprKey = 'blink';

    const sprites = this.ensureSprites();
    const img = sprites[exprKey] || sprites.idle;
    if (img && img.complete && img.naturalWidth > 0) {
      ctx.save();
      if (peekP < 0.05) {
        ctx.beginPath();
        ctx.rect(0, 0, layout.logicalW, layout.kbCenterY - layout.kbHeight * 0.36);
        ctx.clip();
      }
      ctx.translate(g.charCenterX, g.pivotY);
      ctx.rotate(this.bodyTilt);
      ctx.scale(1 + this.bodyBob * 0.022, 1 - this.bodyBob * 0.018);
      ctx.drawImage(img, -g.drawW * 0.5, -g.drawH + g.pivotOff, g.drawW, g.drawH);

      // Live2D eye gaze toward mouse/keyboard when eyes are open
      if (CHARACTER.liveEyes && exprKey === 'idle') {
        ctx.save();
        ctx.translate(-g.drawW * 0.5, -g.drawH + g.pivotOff);
        ctx.scale(g.drawW / 224, g.drawH / 278);
        this.renderLiveEyes(ctx, this.eyeGazeX, this.eyeGazeY, sprites.idle);
        ctx.restore();
      }

      // Soft natural watercolor cheek blush strictly BELOW her eyes
      if (this.blushLevel > 0.08) {
        const cheeks = [
          { x: (P.cheekL.x - 0.5) * g.drawW, y: P.cheekL.y * g.drawH - g.drawH + g.pivotOff },
          { x: (P.cheekR.x - 0.5) * g.drawW, y: P.cheekR.y * g.drawH - g.drawH + g.pivotOff },
        ];
        for (const ch of cheeks) {
          const rX = 11.5 + this.blushLevel * 4.5;
          const rY = 6.2 + this.blushLevel * 2.2;
          const grad = ctx.createRadialGradient(ch.x, ch.y, 1, ch.x, ch.y, rX);
          grad.addColorStop(0, rgba(C.blush, (this.blushLevel * 0.46).toFixed(3)));
          grad.addColorStop(0.55, rgba(C.blush, (this.blushLevel * 0.22).toFixed(3)));
          grad.addColorStop(1, rgba(C.blush, 0));
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.ellipse(ch.x, ch.y, rX, rY, 0, 0, Math.PI * 2);
          ctx.fill();

          if (this.blushLevel > 0.52) {
            const lineA = Math.min(1, (this.blushLevel - 0.52) / 0.40) * 0.36;
            ctx.strokeStyle = rgba(C.blushLines, lineA.toFixed(3));
            ctx.lineWidth = 1.05;
            ctx.lineCap = 'round';
            ctx.beginPath();
            for (const ox of [-3.4, 0, 3.4]) {
              ctx.moveTo(ch.x + ox - 0.9, ch.y + 1.8);
              ctx.lineTo(ch.x + ox + 1.0, ch.y - 1.5);
            }
            ctx.stroke();
          }
        }
      }
      ctx.restore();
    }
  }

  /** Layer 2 (drawn AFTER keyboard & mouse): water ripples, animated whale tail, plump round hands, particles. */
  public renderForeground(
    ctx: CanvasRenderingContext2D,
    dt: number,
    now: number,
    layout: DaFeiYuLayout,
  ): void {
    const g = this.computeGeom(now, layout);
    const shL = sp(g, P.shoulderL);
    const shR = sp(g, P.shoulderR);
    const tailRoot = sp(g, P.vineRoot);

    const isHappy = !layout.privacyMode && layout.petEnergy > 0.25;
    const mouseMode =
      !layout.privacyMode &&
      !isHappy &&
      (layout.mouseLeft || layout.mouseRight || now - layout.mouseActiveAt < 900);

    // 1) Water slap ripples on keyboard
    for (const rp of this.ripples) {
      ctx.save();
      ctx.globalAlpha = rp.life * 0.82;
      ctx.strokeStyle = C.pressRing;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(rp.x, rp.y, rp.r, rp.r * 0.55, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 2) Only draw the arching front half & fluke of the whale tail in foreground while slapping a key,
    // keeping the waist root strictly behind her body & keyboard bezel!
    if (this.tail.phase > 0.12) {
      const tipX = tailRoot.x + this.tail.relX;
      const tipY = tailRoot.y + this.tail.relY;
      this.drawVine(
        ctx,
        tailRoot.x,
        tailRoot.y,
        tipX,
        tipY,
        this.tail.phase,
        this.tail.activeWag,
        layout.logicalW,
        'front',
      );
    }

    // 3) Pure round chibi hands (covering closed eyes in privacyMode!)
    const leftTyping =
      !layout.privacyMode &&
      !mouseMode &&
      (now - this.leftHand.lastAt < 380 || this.leftHand.heldVks.size > 0);
    const rightTyping =
      !layout.privacyMode &&
      (now - this.rightHand.lastAt < 380 || this.rightHand.heldVks.size > 0);

    let lTargetX: number;
    let lTargetY: number;
    let rTargetX: number;
    let rTargetY: number;
    if (layout.privacyMode) {
      const eyeL = sp(g, P.eyeL);
      const eyeR = sp(g, P.eyeR);
      const shyBob = Math.sin(now * 0.008) * 1.4;
      lTargetX = eyeL.x;
      lTargetY = eyeL.y + shyBob;
      rTargetX = eyeR.x;
      rTargetY = eyeR.y - shyBob;
    } else if (isHappy) {
      const cheer = Math.sin(now * 0.016) * 5.0;
      lTargetX = shL.x - 14;
      lTargetY = shL.y + 4 + cheer;
      rTargetX = shR.x + 14;
      rTargetY = shR.y + 4 - cheer;
    } else {
      if (mouseMode) {
        const pressOff = layout.mouseLeft || layout.mouseRight ? 2.5 : 0;
        lTargetX = layout.mouseBtnX;
        lTargetY = layout.mouseBtnY + pressOff;
      } else if (leftTyping) {
        lTargetX = this.leftHand.tx;
        lTargetY = this.leftHand.ty;
      } else {
        lTargetX = shL.x - 15;
        lTargetY = shL.y + 34;
      }
      if (rightTyping) {
        rTargetX = this.rightHand.tx;
        rTargetY = this.rightHand.ty;
      } else {
        rTargetX = shR.x + 15;
        rTargetY = shR.y + 34;
      }
    }

    const hLerp = 1 - Math.exp(-26 * dt);
    this.leftHand.x += (lTargetX - this.leftHand.x) * hLerp;
    this.leftHand.y += (lTargetY - this.leftHand.y) * hLerp;
    this.rightHand.x += (rTargetX - this.rightHand.x) * hLerp;
    this.rightHand.y += (rTargetY - this.rightHand.y) * hLerp;
    this.leftHand.squash *= Math.exp(-14 * dt);
    this.rightHand.squash *= Math.exp(-14 * dt);

    const maxMouseReach = layout.is108 ? 96 : 88;
    // Arms must reach all the way up to her eyes while covering them for a password.
    const reachL = layout.privacyMode ? CHARACTER.privacyReach : mouseMode ? maxMouseReach : 72;
    const reachR = layout.privacyMode ? CHARACTER.privacyReach : mouseMode ? 86 : 72;
    this.drawChubbyArm(
      ctx,
      shL.x,
      shL.y,
      this.leftHand.x,
      this.leftHand.y,
      'left',
      this.leftHand.squash,
      reachL,
    );
    this.drawChubbyArm(
      ctx,
      shR.x,
      shR.y,
      this.rightHand.x,
      this.rightHand.y,
      'right',
      this.rightHand.squash,
      reachR,
    );

    // 3b) The sprite's own puffy sleeves go back on top of the arm roots,
    // so the drawn arms look like they come out from under the sleeves.
    this.repaintSleeves(ctx, g, layout);
    this.drawChubbyArm(ctx, shL.x, shL.y, this.leftHand.x, this.leftHand.y, 'left', this.leftHand.squash, reachL, true);
    this.drawChubbyArm(ctx, shR.x, shR.y, this.rightHand.x, this.rightHand.y, 'right', this.rightHand.squash, reachR, true);

    // 4) Water droplets & hearts
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.font = '14px sans-serif';
      ctx.fillText(p.kind === 'heart' ? CHARACTER.particles.heart : CHARACTER.particles.drop, p.x, p.y);
      ctx.restore();
    }

    // 5) Little clock keycap sitting on the keyboard
    if (CHARACTER.clock.enabled && this.clockSize !== 'off') {
      const style = this.clockStyle ?? CHARACTER.clock.style;
      if (style === 'keycap') this.drawClockKeycap(ctx, layout);
      else this.drawClockUnderKeyboard(ctx, layout, style);
    }
  }

  /** Set from the menu ('off' hides the clock). */
  private clockSize: ClockSize = 'm';
  public setClockSize(size: ClockSize): void {
    this.clockSize = size;
  }
  /** Set from the menu; null = use CHARACTER.clock.style. */
  private clockStyle: ClockStyle | null = null;
  public setClockStyle(style: ClockStyle): void {
    this.clockStyle = style;
  }

  /** HH:MM in CHARACTER.clock's time zone (fixed UTC offset, or the computer's local time). */
  private clockText(): string {
    const d = new Date();
    const off = CHARACTER.clock.utcOffset;
    const t = off === null ? d : new Date(d.getTime() + d.getTimezoneOffset() * 60000 + off * 3600000);
    return `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
  }

  /**
   * Clock below the keyboard: a tag hanging from the front edge on a short string (swaying gently),
   * or a slim nameplate fixed to the front edge. Same tilt as the keyboard.
   */
  private drawClockUnderKeyboard(
    ctx: CanvasRenderingContext2D,
    layout: DaFeiYuLayout,
    style: 'tag' | 'plate',
  ): void {
    const c = CHARACTER.clock;
    let k = this.clockSize === 'off' ? c.scale : CLOCK_SCALES[this.clockSize];
    const text = this.clockText();
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    ctx.save();
    ctx.translate(layout.kbCenterX, layout.kbCenterY);
    ctx.rotate(layout.kbTiltRad);
    const edgeY = layout.kbHeight / 2 - 2;

    if (style === 'tag') {
      // the hanging tag needs string + body height; keep it inside the ~50px below the keyboard
      k = Math.min(k, 1.75);
      ctx.font = `700 ${12.5 * k}px "Segoe UI", system-ui, sans-serif`;
      const w = Math.ceil(ctx.measureText(text).width) + 20 * k;
      const h = 21 * k;
      const string = 7 * k;
      // gentle pendulum sway around the hanging point
      const sway = Math.sin(now * 0.0017) * 0.07 + Math.sin(now * 0.0041) * 0.025;
      ctx.translate(0, edgeY);
      ctx.rotate(sway);
      // string (two strands meeting at the tag hole)
      ctx.strokeStyle = c.colors.outline;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(-5 * k, -1);
      ctx.lineTo(0, string - 2.6 * k);
      ctx.lineTo(5 * k, -1);
      ctx.stroke();
      const x = -w / 2;
      const y = string;
      // shadow, body
      ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
      ctx.beginPath();
      ctx.roundRect(x + 1.2, y + 2.2, w, h, h / 2);
      ctx.fill();
      ctx.fillStyle = c.colors.top;
      ctx.strokeStyle = c.colors.outline;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, h / 2);
      ctx.fill();
      ctx.stroke();
      // little ring the string goes through, sitting on the tag's top edge
      ctx.fillStyle = c.colors.wall;
      ctx.beginPath();
      ctx.arc(0, y - 1.2 * k, 2 * k, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // flower dot + digits
      ctx.fillStyle = c.colors.accent;
      ctx.beginPath();
      ctx.arc(x + 7.5 * k, y + h / 2, 2.2 * k, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = c.colors.text;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 2.5 * k, y + h / 2 + 0.5);
    } else {
      ctx.font = `700 ${11.5 * k}px "Segoe UI", system-ui, sans-serif`;
      const w = Math.ceil(ctx.measureText(text).width) + 22 * k;
      const h = 16 * k;
      const x = -w / 2;
      const y = edgeY - 3;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
      ctx.beginPath();
      ctx.roundRect(x + 1, y + 2, w, h, 5 * k);
      ctx.fill();
      const grad = ctx.createLinearGradient(0, y, 0, y + h);
      grad.addColorStop(0, '#4a2a52');
      grad.addColorStop(1, '#2c1834');
      ctx.fillStyle = grad;
      ctx.strokeStyle = c.colors.outline;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 5 * k);
      ctx.fill();
      ctx.stroke();
      // little screws, like a mounted badge
      ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
      for (const sx of [x + 4 * k, x + w - 4 * k]) {
        ctx.beginPath();
        ctx.arc(sx, y + h / 2, 1.1 * k, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.shadowColor = c.colors.accent;
      ctx.shadowBlur = 3;
      ctx.fillStyle = '#ffe3ee';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 0, y + h / 2 + 0.5);
    }
    ctx.restore();
  }

  /**
   * A wide keycap showing the time, standing on the keyboard's top edge (same tilt as the keyboard),
   * styled like the floating key bubbles so it reads as part of the scene.
   */
  private drawClockKeycap(ctx: CanvasRenderingContext2D, layout: DaFeiYuLayout): void {
    const c = CHARACTER.clock;
    const text = this.clockText();
    const k = this.clockSize === 'off' ? c.scale : CLOCK_SCALES[this.clockSize];
    const h = 22 * k;
    ctx.save();
    ctx.font = `700 ${13 * k}px "Segoe UI", system-ui, sans-serif`;
    const w = Math.ceil(ctx.measureText(text).width) + 18 * k;
    const side = c.corner === 'left' ? -1 : 1;
    ctx.translate(layout.kbCenterX, layout.kbCenterY);
    ctx.rotate(layout.kbTiltRad);
    const x = side * (layout.kbWidth / 2 - w / 2 - c.inset) - w / 2;
    const y = -layout.kbHeight / 2 - h + 4;
    const r = 6 * k;
    // drop shadow + darker key wall (gives the keycap its height)
    ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
    ctx.beginPath();
    ctx.roundRect(x + 1, y + 4 * k, w, h, r);
    ctx.fill();
    ctx.fillStyle = c.colors.wall;
    ctx.beginPath();
    ctx.roundRect(x, y + 2.5 * k, w, h, r);
    ctx.fill();
    // key top
    ctx.fillStyle = c.colors.top;
    ctx.strokeStyle = c.colors.outline;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
    ctx.stroke();
    // tiny accent (a flower dot on the left of the digits)
    ctx.fillStyle = c.colors.accent;
    ctx.beginPath();
    ctx.arc(x + 7 * k, y + h / 2, 2.2 * k, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = c.colors.text;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + w / 2 + 3 * k, y + h / 2 + 0.5);
    ctx.restore();
  }

  /**
   * Flower vine (replaces the whale tail). Same motion inputs as before: it grows from the waist,
   * sways gently while idle, and reaches over to press keys with the little flower at its tip.
   * 'back' layer = whole vine behind body & keyboard; 'front' layer = the reaching half + flower,
   * drawn over the keyboard only while pressing a key.
   */
  private drawVine(
    ctx: CanvasRenderingContext2D,
    rootX: number,
    rootY: number,
    tipX: number,
    tipY: number,
    slapPhase: number,
    wagAngle: number,
    logicalW: number,
    layer: 'back' | 'front',
  ): void {
    // Control point: identical routing to the old tail so it wraps round the right hip
    // and never cuts across her body or face.
    const idleCtrlX = rootX + 52;
    const idleCtrlY = rootY - 6;
    const crossLeft = Math.max(0, Math.min(1, (rootX + 24 - tipX) / 145));
    const nearSlapCtrlX = Math.min(logicalW - 18, Math.max(rootX + 94, tipX + 42));
    const nearSlapCtrlY = Math.min(rootY - 42, (rootY + tipY) * 0.5 - 64);
    const farSlapCtrlX = Math.min(logicalW - 16, rootX + 104);
    const farSlapCtrlY = Math.max(rootY + 28, tipY - 14);
    const slapCtrlX = nearSlapCtrlX + (farSlapCtrlX - nearSlapCtrlX) * crossLeft;
    const slapCtrlY = nearSlapCtrlY + (farSlapCtrlY - nearSlapCtrlY) * crossLeft;
    const ctrlX = idleCtrlX + (slapCtrlX - idleCtrlX) * slapPhase;
    const ctrlY = idleCtrlY + (slapCtrlY - idleCtrlY) * slapPhase;

    const at = (t: number) => {
      const omt = 1 - t;
      const x = omt * omt * rootX + 2 * omt * t * ctrlX + t * t * tipX;
      const y = omt * omt * rootY + 2 * omt * t * ctrlY + t * t * tipY;
      const tx = 2 * omt * (ctrlX - rootX) + 2 * t * (tipX - ctrlX);
      const ty = 2 * omt * (ctrlY - rootY) + 2 * t * (tipY - ctrlY);
      const len = Math.max(0.001, Math.hypot(tx, ty));
      return { x, y, nx: -ty / len, ny: tx / len, ang: Math.atan2(ty, tx) };
    };

    const steps = 18;
    const pts: Array<{ x: number; y: number; nx: number; ny: number; r: number }> = [];
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * 0.94;
      const p = at(t);
      pts.push({ ...p, r: 5.4 - t * 3.0 });
    }

    const startIdx = layer === 'front' ? Math.floor(steps * 0.42) : 0;
    const startT = (startIdx / steps) * 0.94;
    const drawTip = layer === 'front' ? true : slapPhase <= 0.12;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Soft shadow on the key being pressed
    if (layer === 'front' && slapPhase > 0.25) {
      ctx.fillStyle = C.pressShadow;
      ctx.beginPath();
      ctx.ellipse(tipX, tipY + 5, 16, 9, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 1) Stem
    const stemGrad = ctx.createLinearGradient(rootX, rootY, tipX, tipY);
    stemGrad.addColorStop(0, C.vineStem[0]);
    stemGrad.addColorStop(0.5, C.vineStem[1]);
    stemGrad.addColorStop(1, C.vineStem[2]);
    ctx.beginPath();
    ctx.moveTo(pts[startIdx].x + pts[startIdx].nx * pts[startIdx].r, pts[startIdx].y + pts[startIdx].ny * pts[startIdx].r);
    for (let i = startIdx + 1; i < pts.length; i++) ctx.lineTo(pts[i].x + pts[i].nx * pts[i].r, pts[i].y + pts[i].ny * pts[i].r);
    for (let i = pts.length - 1; i >= startIdx; i--) ctx.lineTo(pts[i].x - pts[i].nx * pts[i].r, pts[i].y - pts[i].ny * pts[i].r);
    ctx.closePath();
    ctx.fillStyle = stemGrad;
    ctx.fill();

    ctx.strokeStyle = C.vineOutline;
    ctx.lineWidth = 1.8;
    for (const side of [1, -1]) {
      ctx.beginPath();
      for (let i = Math.max(1, startIdx); i < pts.length; i++) {
        const px = pts[i].x + side * pts[i].nx * pts[i].r;
        const py = pts[i].y + side * pts[i].ny * pts[i].r;
        if (i === Math.max(1, startIdx)) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    ctx.strokeStyle = C.vineHighlight;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = Math.max(2, startIdx); i < pts.length - 1; i++) {
      const hx = pts[i].x + pts[i].nx * pts[i].r * 0.4;
      const hy = pts[i].y + pts[i].ny * pts[i].r * 0.4;
      if (i === Math.max(2, startIdx)) ctx.moveTo(hx, hy);
      else ctx.lineTo(hx, hy);
    }
    ctx.stroke();

    // 2) Curly tendril
    const tendrilT = 0.62;
    if (tendrilT >= startT) {
      const b = at(tendrilT);
      const curlDir = -1;
      ctx.strokeStyle = C.vineStem[1];
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      const ox = b.x - b.nx * 3;
      const oy = b.y - b.ny * 3;
      ctx.moveTo(ox, oy);
      const baseAng = b.ang + curlDir * (1.2 + wagAngle * 0.6);
      for (let k = 1; k <= 16; k++) {
        const u = k / 16;
        const r = 11 * (1 - u * 0.75);
        const a = baseAng + curlDir * u * Math.PI * 2.2;
        ctx.lineTo(ox + Math.cos(baseAng) * 10 * u + Math.cos(a) * r * u, oy + Math.sin(baseAng) * 10 * u + Math.sin(a) * r * u);
      }
      ctx.stroke();
    }

    // 3) Leaves, alternating sides, swaying with the wag
    const leaves: Array<[number, 1 | -1, number]> = [
      [0.26, 1, 9.5],
      [0.46, -1, 8.6],
      [0.7, 1, 7.4],
    ];
    for (const [t, side, size] of leaves) {
      if (t < startT) continue;
      const b = at(t);
      const r = 5.4 - t * 3.0;
      const lx = b.x + side * b.nx * r * 0.8;
      const ly = b.y + side * b.ny * r * 0.8;
      const ang = b.ang + side * (0.95 + wagAngle * 0.9);
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(size * 0.5, -size * 0.55, size * 1.35, 0);
      ctx.quadraticCurveTo(size * 0.5, size * 0.55, 0, 0);
      ctx.fillStyle = C.leaf;
      ctx.fill();
      ctx.strokeStyle = C.vineOutline;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.strokeStyle = C.leafVein;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(1, 0);
      ctx.lineTo(size * 1.1, 0);
      ctx.stroke();
      ctx.restore();
    }

    // 4) Flower at the tip: a closed bud while idle, opens up while pressing a key
    if (drawTip) {
      const end = at(1);
      const open = Math.max(0, Math.min(1, slapPhase));
      const sq = this.tail.squash;
      ctx.save();
      ctx.translate(tipX, tipY);
      ctx.rotate(end.ang + wagAngle);
      ctx.scale(1 + sq * 0.18, 1 - sq * 0.12);

      // sepals
      ctx.fillStyle = C.vineStem[1];
      ctx.strokeStyle = C.vineOutline;
      ctx.lineWidth = 1.2;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(-5, 0);
        ctx.quadraticCurveTo(-1, s * 5, 3, s * 2.5);
        ctx.quadraticCurveTo(-1, s * 1.2, -5, 0);
        ctx.fill();
        ctx.stroke();
      }

      // Mini viola. Local frame: +x points along the vine toward the key, the flower faces the viewer.
      // Closed bud while idle; opens into the five-petal viola face while pressing.
      if (open < 0.2) {
        ctx.fillStyle = C.flowerBud;
        ctx.strokeStyle = C.flowerPetalOutline;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(-1, 0);
        ctx.quadraticCurveTo(3, -5.5, 9, 0);
        ctx.quadraticCurveTo(3, 5.5, -1, 0);
        ctx.fill();
        ctx.stroke();
      } else {
        const k = 0.55 + open * 0.55; // petal size
        ctx.save();
        ctx.translate(5, 0);
        ctx.rotate(-end.ang - wagAngle); // keep the viola upright on screen
        ctx.scale(k, k);
        ctx.strokeStyle = C.flowerPetalOutline;
        ctx.lineWidth = 1.3 / k;
        const petal = (cx: number, cy: number, rx: number, ry: number, rot: number, fill: string | CanvasGradient) => {
          ctx.beginPath();
          ctx.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2);
          ctx.fillStyle = fill;
          ctx.fill();
          ctx.stroke();
        };
        // upper pair (back), side pair, lower petal (front)
        petal(-3.4, -5.2, 5.4, 4.6, -0.5, C.violaUpper[0]);
        petal(3.4, -5.2, 5.4, 4.6, 0.5, C.violaUpper[1]);
        petal(-5.4, 0.6, 4.4, 3.6, -0.25, C.violaSide);
        petal(5.4, 0.6, 4.4, 3.6, 0.25, C.violaSide);
        const lowGrad = ctx.createLinearGradient(0, 0, 0, 9);
        lowGrad.addColorStop(0, C.violaLower[0]);
        lowGrad.addColorStop(1, C.violaLower[1]);
        petal(0, 4.4, 5.2, 4.4, 0, lowGrad);
        // little dark whisker lines on the lower petal
        ctx.strokeStyle = C.violaVeins;
        ctx.lineWidth = 0.8 / k;
        ctx.beginPath();
        for (const dx of [-1.8, 0, 1.8]) {
          ctx.moveTo(dx * 0.4, 2);
          ctx.lineTo(dx, 5.6);
        }
        ctx.stroke();
        ctx.globalAlpha *= Math.min(1, (open - 0.2) / 0.4);
        ctx.fillStyle = C.flowerCenter;
        ctx.strokeStyle = C.flowerPetalOutline;
        ctx.lineWidth = 1 / k;
        ctx.beginPath();
        ctx.arc(0, 1.2, 1.9, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    }

    ctx.restore();
  }

  /** Re-draws only the sleeve areas of the body sprite (CHARACTER.sleeveAreas) on top of the arms. */
  private repaintSleeves(
    ctx: CanvasRenderingContext2D,
    g: ReturnType<DaFeiYuRenderer['computeGeom']>,
    layout: DaFeiYuLayout,
  ): void {
    const img = this.ensureSprites().idle;
    if (!img || !img.complete || img.naturalWidth <= 0) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, layout.logicalW, layout.kbCenterY - layout.kbHeight * 0.36);
    ctx.clip();
    ctx.translate(g.charCenterX, g.pivotY);
    ctx.rotate(this.bodyTilt);
    ctx.scale(1 + this.bodyBob * 0.022, 1 - this.bodyBob * 0.018);
    const ox = -g.drawW * 0.5;
    const oy = -g.drawH + g.pivotOff;
    ctx.beginPath();
    for (const a of CHARACTER.sleeveAreas) {
      const cx = ox + a.x * g.drawW;
      const cy = oy + a.y * g.drawH;
      ctx.moveTo(cx + a.rx * g.drawW, cy);
      ctx.ellipse(cx, cy, a.rx * g.drawW, a.ry * g.drawH, 0, 0, Math.PI * 2);
    }
    ctx.clip();
    ctx.drawImage(img, ox, oy, g.drawW, g.drawH);
    ctx.restore();
  }

  private drawChubbyArm(
    ctx: CanvasRenderingContext2D,
    sx: number,
    sy: number,
    targetX: number,
    targetY: number,
    side: 'left' | 'right',
    squash: number,
    maxLen: number,
    handOnly = false,
  ): void {
    const dx = targetX - sx;
    const dy = targetY - sy;
    const rawLen = Math.max(1, Math.hypot(dx, dy));
    const len = Math.min(rawLen, maxLen);
    const ux = dx / rawLen;
    const uy = dy / rawLen;
    const px = sx + ux * len;
    const py = sy + uy * len;
    const nx = -uy;
    const ny = ux;
    const ang = Math.atan2(dy, dx);
    const sgn = side === 'left' ? -1 : 1;

    const wristDist = Math.max(14, len - 9);
    const wx = sx + ux * wristDist;
    const wy = sy + uy * wristDist;
    const rSh = 9.2;
    const rCuff = 12.0;
    const midX = (sx + wx) * 0.5 + nx * (sgn * 2.5);
    const midY = (sy + wy) * 0.5 + ny * (sgn * 2.5);

    ctx.save();
    if (!handOnly) {
    const grad = ctx.createLinearGradient(sx, sy, wx, wy);
    grad.addColorStop(0, C.sleeve[0]);
    grad.addColorStop(0.65, C.sleeve[1]);
    grad.addColorStop(1, C.sleeve[2]);

    ctx.beginPath();
    ctx.moveTo(sx + nx * rSh, sy + ny * rSh);
    ctx.quadraticCurveTo(midX + nx * 11.0, midY + ny * 11.0, wx + nx * rCuff, wy + ny * rCuff);
    ctx.lineTo(wx - nx * rCuff, wy - ny * rCuff);
    ctx.quadraticCurveTo(midX - nx * 11.0, midY - ny * 11.0, sx - nx * rSh, sy - ny * rSh);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(sx, sy, rSh, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = C.sleeveOutline;
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sx + nx * rSh, sy + ny * rSh);
    ctx.quadraticCurveTo(midX + nx * 11.0, midY + ny * 11.0, wx + nx * rCuff, wy + ny * rCuff);
    ctx.moveTo(sx - nx * rSh, sy - ny * rSh);
    ctx.quadraticCurveTo(midX - nx * 11.0, midY - ny * 11.0, wx - nx * rCuff, wy - ny * rCuff);
    ctx.stroke();

    const trimDist = Math.max(8, wristDist - 5.5);
    ctx.save();
    ctx.translate(sx + ux * trimDist, sy + uy * trimDist);
    ctx.rotate(ang + Math.PI / 2);
    ctx.strokeStyle = C.cuffTrim;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-rCuff + 2, 0);
    ctx.lineTo(rCuff - 2, 0);
    ctx.stroke();
    ctx.fillStyle = C.cuffButton;
    ctx.beginPath();
    ctx.arc(0, 0, 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(wx, wy);
    ctx.rotate(ang + Math.PI / 2);
    ctx.fillStyle = C.cuffFrill;
    ctx.strokeStyle = C.cuffFrillOutline;
    ctx.lineWidth = 1.8;
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.arc(i * 4.4, 0, 4.7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.ellipse(0, -0.5, 10.2, 3.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    }

    // Pure round chibi hand (zero thumb!)
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(ang);
    ctx.fillStyle = C.hand;
    ctx.strokeStyle = C.handOutline;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.ellipse(0, 0, 8.4 * (1 + squash * 0.14), 8.2 * (1 - squash * 0.10), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.beginPath();
    ctx.arc(-2.2, -2.2, 2.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.restore();
  }

  /**
   * Draws two adorable 大肥鱼 chibi sailor hands wrapping flush around the vertical left/right
   * screen edge cleanly above & below her peeking head (midY ± 72) so they never overlap her face.
   */
  public renderEdgePeekHands(
    ctx: CanvasRenderingContext2D,
    edgeX: number,
    midY: number,
    isLeft: boolean,
    peekP: number,
    now: number,
  ): void {
    const alpha = Math.max(0, Math.min(1, (peekP - 0.22) / 0.38));
    if (alpha <= 0.001) return;

    const dir = isLeft ? 1 : -1;
    const slide = (1 - Math.min(1, peekP)) * 24;

    ctx.save();
    ctx.globalAlpha *= alpha;

    for (const side of [-1, 1] as const) {
      const bob = Math.sin(now * 0.0032 + (side < 0 ? 0 : Math.PI)) * 1.4;
      const py = midY + side * 72 + bob;
      const anchorX = edgeX - dir * slide;

      ctx.save();
      ctx.translate(anchorX, py);
      ctx.scale(dir, 1);

      // Subtle soft shadow behind the gripping chibi hand & cuff
      ctx.fillStyle = 'rgba(24, 26, 46, 0.14)';
      ctx.beginPath();
      ctx.ellipse(12.8, 2.2, 10.6, 8.2, 0, 0, Math.PI * 2);
      ctx.fill();

      // 1) Navy sailor sleeve stub emerging from behind the vertical screen border (x = -18 .. +5.2)
      const sleeveGrad = ctx.createLinearGradient(-18, 0, 5.2, 0);
      sleeveGrad.addColorStop(0, C.sleeve[0]);
      sleeveGrad.addColorStop(0.55, C.sleeve[1]);
      sleeveGrad.addColorStop(1, C.sleeve[2]);

      ctx.fillStyle = sleeveGrad;
      ctx.beginPath();
      ctx.moveTo(-18, -9.4);
      ctx.quadraticCurveTo(-4, -10.2, 5.2, -11.4);
      ctx.lineTo(5.2, 11.4);
      ctx.quadraticCurveTo(-4, 10.2, -18, 9.4);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = C.sleeveOutline;
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-18, -9.4);
      ctx.quadraticCurveTo(-4, -10.2, 5.2, -11.4);
      ctx.moveTo(-18, 9.4);
      ctx.quadraticCurveTo(-4, 10.2, 5.2, 11.4);
      ctx.stroke();

      // Subtle silver sailor cuff trim + tiny gold button right inside the border edge
      ctx.strokeStyle = C.cuffTrim;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(2.0, -9.4);
      ctx.lineTo(2.0, 9.4);
      ctx.stroke();
      ctx.fillStyle = C.cuffButton;
      ctx.beginPath();
      ctx.arc(2.0, 0, 1.5, 0, Math.PI * 2);
      ctx.fill();

      // 2) Scalloped white ruffled lace cuff flush along the border edge
      ctx.fillStyle = C.cuffFrill;
      ctx.strokeStyle = C.cuffFrillOutline;
      ctx.lineWidth = 1.8;
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath();
        ctx.arc(6.6, i * 4.2, 4.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.ellipse(6.1, 0, 3.2, 9.4, 0, 0, Math.PI * 2);
      ctx.fill();

      // 3) Plump round peach chibi hand gripping inward onto the screen (x ≈ +6 .. +22)
      ctx.fillStyle = C.hand;
      ctx.strokeStyle = C.handOutline;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.ellipse(14.0, 0, 8.2, 7.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Soft warm blush shade on the lower curve of the plump hand
      ctx.fillStyle = C.handShade;
      ctx.beginPath();
      ctx.ellipse(14.8, 3.0, 5.2, 2.4, 0.12, 0, Math.PI * 2);
      ctx.fill();

      // Glossy white highlight dot
      ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
      ctx.beginPath();
      ctx.arc(12.0, -2.3, 2.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }

    ctx.restore();
  }
}
