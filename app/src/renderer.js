import {
  clamp,
  smoothstep,
  formatMMSS,
  formatStoryTime,
  storyStartSeconds,
  chapterAt,
  activeLinesAt,
  primaryActiveLine,
  visibleCharacterCount,
  extensionCountdown,
  lampPower,
  beamSweep,
  isSilentBeat,
} from './film.js';

const W = 1920;
const H = 1080;
const HORIZON = 724;
const LENS = { x: 330, y: 330, r: 154 };
const SERIF = '"Noto Serif CJK SC", "Source Han Serif SC", "Songti SC", "STSong", "SimSun", serif';
const SANS = '"Noto Sans CJK SC", "Source Han Sans SC", "Microsoft YaHei", "PingFang SC", "Segoe UI", sans-serif';
const MONO = '"Cascadia Mono", "IBM Plex Mono", "SFMono-Regular", Consolas, "Liberation Mono", monospace';
const PAPER = '#f3e8d2';
const AMBER = '#ffc46b';
const CYAN = '#7ce7d8';

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function font(ctx, weight, size, family) {
  ctx.font = `${weight} ${size}px ${family}`;
}

function trackedText(ctx, text, x, y, tracking, align = 'left') {
  const chars = Array.from(text);
  const widths = chars.map((char) => ctx.measureText(char).width);
  const total = widths.reduce((sum, width) => sum + width, 0) + tracking * Math.max(0, chars.length - 1);
  let cursor = x;
  if (align === 'right') cursor -= total;
  if (align === 'center') cursor -= total / 2;
  chars.forEach((char, index) => {
    ctx.fillText(char, cursor, y);
    cursor += widths[index] + tracking;
  });
  return total;
}

function rgba(hex, alpha) {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function splitClauses(text) {
  const chars = Array.from(text);
  const enders = new Set(Array.from('。！？；，、：'));
  const closers = new Set(Array.from('”’」』）】'));
  const clauses = [];
  let current = '';
  for (let index = 0; index < chars.length; index += 1) {
    const char = chars[index];
    current += char;
    if (enders.has(char)) {
      while (index + 1 < chars.length && closers.has(chars[index + 1])) {
        index += 1;
        current += chars[index];
      }
      clauses.push(current);
      current = '';
    } else if (char === '—' && current.endsWith('——')) {
      while (index + 1 < chars.length && closers.has(chars[index + 1])) {
        index += 1;
        current += chars[index];
      }
      clauses.push(current);
      current = '';
    }
  }
  if (current) clauses.push(current);
  return clauses;
}

function wrapCJK(ctx, text, maxWidth, cssFont) {
  ctx.font = cssFont;
  const clauses = splitClauses(text);
  const lines = [];
  let line = '';
  for (const clause of clauses) {
    if (ctx.measureText(line + clause).width <= maxWidth) {
      line += clause;
      continue;
    }
    if (line) {
      lines.push(line);
      line = '';
    }
    if (ctx.measureText(clause).width <= maxWidth) {
      line = clause;
    } else {
      let segment = '';
      for (const char of Array.from(clause)) {
        if (segment && ctx.measureText(segment + char).width > maxWidth) {
          lines.push(segment);
          segment = char;
        } else {
          segment += char;
        }
      }
      line = segment;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function createRenderer(canvas, film) {
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { alpha: false });
  const storyStart = storyStartSeconds(film);

  const random = mulberry32(0x0c0ffee);
  const stars = Array.from({ length: 130 }, () => ({
    x: random() * W,
    y: 34 + random() * 600,
    size: 0.7 + random() * 1.9,
    alpha: 0.12 + random() * 0.58,
    phase: random() * Math.PI * 2,
    speed: 0.25 + random() * 0.8,
  }));

  const grainCanvas = document.createElement('canvas');
  grainCanvas.width = 220;
  grainCanvas.height = 140;
  const grainCtx = grainCanvas.getContext('2d');
  const grainData = grainCtx.createImageData(220, 140);
  const grainRandom = mulberry32(0x91a7e);
  for (let i = 0; i < grainData.data.length; i += 4) {
    const value = Math.floor(grainRandom() * 255);
    grainData.data[i] = value;
    grainData.data[i + 1] = value;
    grainData.data[i + 2] = value;
    grainData.data[i + 3] = 255;
  }
  grainCtx.putImageData(grainData, 0, 0);
  const grainPattern = ctx.createPattern(grainCanvas, 'repeat');

  const skyGradient = ctx.createLinearGradient(0, 0, 0, HORIZON);
  skyGradient.addColorStop(0, '#02090d');
  skyGradient.addColorStop(0.52, '#06151b');
  skyGradient.addColorStop(1, '#12343a');

  const seaGradient = ctx.createLinearGradient(0, HORIZON, 0, H);
  seaGradient.addColorStop(0, '#12363d');
  seaGradient.addColorStop(0.25, '#0a252b');
  seaGradient.addColorStop(1, '#031014');

  const dialogueScrim = ctx.createRadialGradient(1230, 545, 210, 1230, 545, 1160);
  dialogueScrim.addColorStop(0, 'rgba(3, 12, 16, 0.56)');
  dialogueScrim.addColorStop(0.58, 'rgba(3, 12, 16, 0.38)');
  dialogueScrim.addColorStop(1, 'rgba(3, 12, 16, 0)');

  const titleWash = ctx.createRadialGradient(1190, 510, 190, 1190, 510, 1080);
  titleWash.addColorStop(0, 'rgba(2, 9, 12, 0.44)');
  titleWash.addColorStop(0.6, 'rgba(2, 9, 12, 0.25)');
  titleWash.addColorStop(1, 'rgba(2, 9, 12, 0)');

  const topScrim = ctx.createLinearGradient(0, 0, 0, 240);
  topScrim.addColorStop(0, 'rgba(2, 8, 11, 0.78)');
  topScrim.addColorStop(1, 'rgba(2, 8, 11, 0)');

  const bottomScrim = ctx.createLinearGradient(0, 910, 0, H);
  bottomScrim.addColorStop(0, 'rgba(2, 8, 11, 0)');
  bottomScrim.addColorStop(1, 'rgba(2, 8, 11, 0.62)');

  const vignette = ctx.createRadialGradient(W * 0.52, H * 0.45, 240, W * 0.52, H * 0.45, 1180);
  vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vignette.addColorStop(0.72, 'rgba(0, 0, 0, 0.12)');
  vignette.addColorStop(1, 'rgba(0, 0, 0, 0.52)');

  function drawStars(t, reducedMotion) {
    for (const star of stars) {
      const twinkle = reducedMotion
        ? 0.8
        : 0.7 + 0.3 * Math.sin(t * star.speed + star.phase);
      ctx.fillStyle = rgba('#f4ead6', star.alpha * twinkle);
      ctx.fillRect(star.x, star.y, star.size, star.size);
    }
  }

  function drawSky(t, reducedMotion) {
    ctx.fillStyle = skyGradient;
    ctx.fillRect(0, 0, W, HORIZON);
    drawStars(t, reducedMotion);

    // Two thin, slowly breathing bands of sea fog.
    ctx.save();
    for (let layer = 0; layer < 3; layer += 1) {
      const drift = reducedMotion ? 0 : Math.sin(t * (0.018 + layer * 0.006) + layer * 1.8) * 90;
      const y = 588 + layer * 42;
      const fog = ctx.createLinearGradient(0, y, 0, y + 155);
      fog.addColorStop(0, 'rgba(160, 191, 183, 0)');
      fog.addColorStop(0.5, `rgba(160, 191, 183, ${0.035 + layer * 0.016})`);
      fog.addColorStop(1, 'rgba(160, 191, 183, 0)');
      ctx.fillStyle = fog;
      ctx.fillRect(Math.min(0, drift - 120), y, W + 240, 155);
    }
    ctx.restore();
  }

  function drawSea(t, reducedMotion) {
    ctx.fillStyle = seaGradient;
    ctx.fillRect(0, HORIZON, W, H - HORIZON);

    // Horizon haze.
    const haze = ctx.createLinearGradient(0, HORIZON - 70, 0, HORIZON + 80);
    haze.addColorStop(0, 'rgba(170, 200, 191, 0)');
    haze.addColorStop(0.5, 'rgba(170, 200, 191, 0.10)');
    haze.addColorStop(1, 'rgba(170, 200, 191, 0)');
    ctx.fillStyle = haze;
    ctx.fillRect(0, HORIZON - 70, W, 150);

    ctx.save();
    ctx.lineCap = 'round';
    for (let row = 0; row < 15; row += 1) {
      const y = HORIZON + 10 + row * 24;
      const alpha = 0.035 + row * 0.007;
      const amplitude = 2 + row * 1.05;
      ctx.beginPath();
      const phase = reducedMotion ? row * 0.8 : t * (0.14 + row * 0.012) + row * 1.7;
      for (let x = -20; x <= W + 20; x += 28) {
        const wave = Math.sin(x * 0.0075 + phase) * amplitude
          + Math.sin(x * 0.018 - phase * 0.7) * amplitude * 0.32;
        if (x === -20) ctx.moveTo(x, y + wave);
        else ctx.lineTo(x, y + wave);
      }
      ctx.strokeStyle = `rgba(166, 201, 191, ${alpha})`;
      ctx.lineWidth = row < 3 ? 1.2 : 0.8;
      ctx.stroke();
    }
    ctx.restore();
  }

  function beamPath(angle, spread, reach) {
    ctx.beginPath();
    ctx.moveTo(LENS.x, LENS.y);
    ctx.lineTo(LENS.x + Math.cos(angle - spread) * reach, LENS.y + Math.sin(angle - spread) * reach);
    ctx.lineTo(LENS.x + Math.cos(angle + spread) * reach, LENS.y + Math.sin(angle + spread) * reach);
    ctx.closePath();
  }

  function drawBeam(t, power, view, manualOffset, reducedMotion) {
    const angle = beamSweep(t) + manualOffset;
    if (power <= 0.001) return;

    ctx.save();
    ctx.globalCompositeOperation = 'screen';

    const reach = 2350;
    for (const [beamAngle, spread, strength] of [
      [angle, 0.115, 0.18],
      [angle + Math.PI, 0.085, 0.055],
    ]) {
      const endX = LENS.x + Math.cos(beamAngle) * reach;
      const endY = LENS.y + Math.sin(beamAngle) * reach;
      const beamGradient = ctx.createLinearGradient(LENS.x, LENS.y, endX, endY);
      beamGradient.addColorStop(0, `rgba(255, 213, 142, ${strength * power})`);
      beamGradient.addColorStop(0.3, `rgba(255, 206, 134, ${strength * power * 0.62})`);
      beamGradient.addColorStop(1, 'rgba(255, 204, 130, 0)');
      ctx.fillStyle = beamGradient;
      beamPath(beamAngle, spread, reach);
      ctx.fill();

      if (beamAngle === angle) {
        const core = ctx.createLinearGradient(LENS.x, LENS.y, endX, endY);
        core.addColorStop(0, `rgba(255, 236, 194, ${0.09 * power})`);
        core.addColorStop(0.45, `rgba(255, 224, 165, ${0.035 * power})`);
        core.addColorStop(1, 'rgba(255, 214, 150, 0)');
        ctx.fillStyle = core;
        beamPath(beamAngle, spread * 0.35, reach);
        ctx.fill();
      }
    }

    // Warm haze at the lighthouse, stronger in the keeper's view.
    const warm = view === 'shen' ? 0.9 : view === 'lan' ? 0.35 : 0.62;
    const halo = ctx.createRadialGradient(LENS.x, LENS.y, 35, LENS.x, LENS.y, 640);
    halo.addColorStop(0, `rgba(255, 194, 111, ${0.3 * power * warm})`);
    halo.addColorStop(0.38, `rgba(255, 174, 85, ${0.1 * power * warm})`);
    halo.addColorStop(1, 'rgba(255, 170, 80, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, 1000, H);
    ctx.restore();
  }

  function drawBoat(t) {
    const reveal = film.visual.boat_reveal;
    if (t < reveal - 1.0) return;

    const fade = smoothstep(reveal - 1.0, reveal + 1.2, t);
    const x = 1552 - Math.max(0, t - reveal) * 0.72;
    const y = 722;

    ctx.save();
    ctx.globalAlpha = fade;
    ctx.translate(x, y);

    // Reflection under the boat: broken, deterministically animated lines.
    for (let i = 0; i < 9; i += 1) {
      const rowWidth = 72 - i * 5;
      const wobble = Math.sin(t * 1.5 + i * 1.3) * (4 + i * 2);
      ctx.strokeStyle = `rgba(255, 191, 103, ${0.13 - i * 0.011})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-rowWidth / 2 + wobble, 10 + i * 7);
      ctx.lineTo(rowWidth / 2 + wobble, 10 + i * 7);
      ctx.stroke();
    }

    // Wooden hull and wheelhouse, kept as a silhouette.
    ctx.fillStyle = '#020b0e';
    ctx.beginPath();
    ctx.moveTo(-62, 0);
    ctx.lineTo(62, 0);
    ctx.lineTo(43, 20);
    ctx.lineTo(-40, 20);
    ctx.closePath();
    ctx.fill();

    ctx.fillRect(-22, -30, 28, 30);
    ctx.beginPath();
    ctx.moveTo(-30, -30);
    ctx.lineTo(-22, -42);
    ctx.lineTo(0, -42);
    ctx.lineTo(8, -30);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#020b0e';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(35, 0);
    ctx.lineTo(35, -64);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(35, -60);
    ctx.lineTo(66, -28);
    ctx.lineTo(35, -28);
    ctx.closePath();
    ctx.fill();

    // Mast lamp. This is the only light that remains after the main lamp is out.
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const glow = ctx.createRadialGradient(35, -66, 0, 35, -66, 58);
    glow.addColorStop(0, 'rgba(255, 211, 137, 0.85)');
    glow.addColorStop(0.16, 'rgba(255, 188, 106, 0.38)');
    glow.addColorStop(1, 'rgba(255, 175, 80, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(35, -66, 58, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = '#ffe1ac';
    ctx.beginPath();
    ctx.arc(35, -66, 3.2, 0, Math.PI * 2);
    ctx.fill();

    // Two small cabin windows.
    ctx.fillStyle = 'rgba(255, 193, 115, 0.7)';
    ctx.fillRect(-16, -23, 5, 8);
    ctx.fillRect(-6, -23, 5, 8);

    ctx.restore();
  }

  function drawLighthouse(t, power) {
    ctx.save();

    // Tower: slightly tapered, almost a silhouette with a lit right edge.
    const tower = ctx.createLinearGradient(150, 0, 510, 0);
    tower.addColorStop(0, '#030d11');
    tower.addColorStop(0.48, '#07191e');
    tower.addColorStop(0.8, '#102c30');
    tower.addColorStop(1, '#1b3a3b');
    ctx.fillStyle = tower;
    ctx.beginPath();
    ctx.moveTo(152, H);
    ctx.lineTo(508, H);
    ctx.lineTo(424, 486);
    ctx.lineTo(238, 486);
    ctx.closePath();
    ctx.fill();

    // Masonry divisions and a small lit window.
    ctx.strokeStyle = 'rgba(197, 219, 203, 0.10)';
    ctx.lineWidth = 1.2;
    for (const y of [586, 690, 798, 906]) {
      ctx.beginPath();
      ctx.moveTo(178, y);
      ctx.lineTo(486, y);
      ctx.stroke();
    }

    ctx.fillStyle = 'rgba(255, 196, 110, 0.55)';
    ctx.fillRect(329, 688, 16, 28);
    ctx.fillStyle = 'rgba(4, 14, 17, 0.8)';
    ctx.fillRect(336, 688, 2, 28);
    ctx.fillRect(329, 698, 16, 2);

    // Gallery platform and its rail.
    ctx.fillStyle = '#031014';
    ctx.fillRect(160, 482, 340, 16);
    ctx.fillRect(180, 498, 300, 8);
    ctx.strokeStyle = 'rgba(197, 219, 203, 0.22)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(170, 446);
    ctx.lineTo(490, 446);
    ctx.stroke();
    for (let x = 178; x <= 482; x += 30) {
      ctx.beginPath();
      ctx.moveTo(x, 446);
      ctx.lineTo(x, 484);
      ctx.stroke();
    }

    // The lantern room: an outer casing, a rotating Fresnel lens, and a dark hub.
    ctx.fillStyle = '#020b0e';
    ctx.beginPath();
    ctx.arc(LENS.x, LENS.y, LENS.r + 7, 0, Math.PI * 2);
    ctx.fill();

    const lensGradient = ctx.createRadialGradient(
      LENS.x - 46,
      LENS.y - 54,
      8,
      LENS.x,
      LENS.y,
      LENS.r,
    );
    if (power > 0.001) {
      lensGradient.addColorStop(0, `rgba(255, 242, 204, ${0.88 * power})`);
      lensGradient.addColorStop(0.28, `rgba(255, 206, 132, ${0.6 * power})`);
      lensGradient.addColorStop(0.72, `rgba(119, 105, 74, ${0.25 * power})`);
      lensGradient.addColorStop(1, '#0a2024');
    } else {
      lensGradient.addColorStop(0, '#193c43');
      lensGradient.addColorStop(0.55, '#0d282e');
      lensGradient.addColorStop(1, '#06161a');
    }
    ctx.fillStyle = lensGradient;
    ctx.beginPath();
    ctx.arc(LENS.x, LENS.y, LENS.r, 0, Math.PI * 2);
    ctx.fill();

    const rotation = beamSweep(t);

    ctx.save();
    ctx.translate(LENS.x, LENS.y);
    ctx.rotate(rotation);

    ctx.strokeStyle = `rgba(255, 224, 165, ${0.18 + 0.24 * power})`;
    ctx.lineWidth = 1.1;
    for (let i = 0; i < 32; i += 1) {
      const angle = (i / 32) * Math.PI * 2;
      const inner = i % 2 === 0 ? 58 : 88;
      ctx.beginPath();
      ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
      ctx.lineTo(Math.cos(angle) * (LENS.r - 10), Math.sin(angle) * (LENS.r - 10));
      ctx.stroke();
    }
    for (const radius of [62, 94, 122, 148]) {
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 226, 173, ${0.14 + 0.2 * power})`;
      ctx.lineWidth = radius === 148 ? 1.8 : 1;
      ctx.stroke();
    }
    ctx.restore();

    const centerGlow = ctx.createRadialGradient(LENS.x, LENS.y, 2, LENS.x, LENS.y, 62);
    centerGlow.addColorStop(0, `rgba(255, 248, 220, ${0.9 * power})`);
    centerGlow.addColorStop(0.34, `rgba(255, 210, 139, ${0.46 * power})`);
    centerGlow.addColorStop(1, 'rgba(255, 180, 90, 0)');
    ctx.fillStyle = centerGlow;
    ctx.beginPath();
    ctx.arc(LENS.x, LENS.y, 62, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = power > 0.01 ? '#1a1510' : '#08171b';
    ctx.beginPath();
    ctx.arc(LENS.x, LENS.y, 13, 0, Math.PI * 2);
    ctx.fill();

    // Roof cap above the lantern room.
    ctx.fillStyle = '#020b0e';
    ctx.beginPath();
    ctx.arc(LENS.x, LENS.y, LENS.r + 7, Math.PI * 1.13, Math.PI * 1.87);
    ctx.lineTo(LENS.x + 16, LENS.y - 168);
    ctx.lineTo(LENS.x - 38, LENS.y - 186);
    ctx.lineTo(LENS.x - 80, LENS.y - 150);
    ctx.closePath();
    ctx.fill();

    // A foreground shadow that anchors the tower to the lower edge.
    const base = ctx.createLinearGradient(0, 980, 0, H);
    base.addColorStop(0, 'rgba(2, 9, 12, 0)');
    base.addColorStop(1, 'rgba(2, 9, 12, 0.92)');
    ctx.fillStyle = base;
    ctx.fillRect(0, 980, 590, 100);

    ctx.restore();
  }

  function drawRadar(t, dataWeight) {
    if (dataWeight <= 0.01) return;
    ctx.save();
    ctx.translate(LENS.x, LENS.y);

    ctx.strokeStyle = rgba(CYAN, 0.045 * dataWeight);
    ctx.lineWidth = 1;
    for (const radius of [520, 840, 1180, 1540]) {
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.stroke();
    }

    for (let i = 0; i < 24; i += 1) {
      const angle = (i / 24) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(angle) * 520, Math.sin(angle) * 520);
      ctx.lineTo(Math.cos(angle) * 1540, Math.sin(angle) * 1540);
      ctx.stroke();
    }

    const sweep = beamSweep(t);
    ctx.strokeStyle = rgba(CYAN, 0.1 * dataWeight);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(sweep) * 1540, Math.sin(sweep) * 1540);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = (0.26 + 0.56 * dataWeight) * smoothstep(6.2, 7.4, t);
    const targetCount = t >= film.visual.boat_reveal ? 'TARGETS 01' : 'TARGETS 00';
    font(ctx, 400, 13, MONO);
    ctx.fillStyle = rgba(CYAN, 0.72);
    trackedText(ctx, 'RANGE 400 m', 82, 910, 1.3);
    trackedText(ctx, 'TIDE 1.8 m', 82, 932, 1.3);
    trackedText(ctx, targetCount, 82, 954, 1.3);
    if (t >= film.visual.boat_reveal) {
      trackedText(ctx, 'CLASS / WOOD', 82, 976, 1.3);
    }
    ctx.fillStyle = rgba(CYAN, 0.6);
    ctx.beginPath();
    ctx.arc(84, 996, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = `400 11px ${MONO}`;
    trackedText(ctx, 'AUTO WATCH / LIVE', 96, 1000, 1.1);
    ctx.restore();
  }

  function drawTally(t, warmWeight) {
    if (t < 77 || t > 94) return;
    const fade = smoothstep(77, 78.4, t) * (1 - smoothstep(90.5, 94, t));
    ctx.save();
    ctx.globalAlpha = (0.15 + 0.62 * warmWeight) * fade;
    font(ctx, 400, 12, MONO);
    ctx.fillStyle = rgba(AMBER, 0.82);
    trackedText(ctx, 'NIGHT WATCH / 29 YEARS', 770, 922, 1.5);

    for (let i = 0; i < 29; i += 1) {
      const row = Math.floor(i / 15);
      const column = i % 15;
      const x = 772 + column * 14;
      const y = 941 + row * 24;
      ctx.strokeStyle = rgba(AMBER, i < 15 ? 0.72 : 0.58);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + 14);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawScrims() {
    ctx.save();
    ctx.fillStyle = dialogueScrim;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = topScrim;
    ctx.fillRect(0, 0, W, 240);
    ctx.fillStyle = bottomScrim;
    ctx.fillRect(0, 910, W, H - 910);
    ctx.restore();
  }

  function drawVignette() {
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, W, H);
  }

  function drawGrain(t, reducedMotion) {
    if (!grainPattern) return;
    ctx.save();
    ctx.globalAlpha = reducedMotion ? 0.018 : 0.032;
    ctx.globalCompositeOperation = 'soft-light';
    if (reducedMotion) {
      ctx.fillStyle = grainPattern;
    } else {
      ctx.translate((t * 13) % 220, (t * 7) % 140);
      ctx.fillStyle = grainPattern;
    }
    ctx.fillRect(-240, -160, W + 480, H + 320);
    ctx.restore();
  }

  function drawTitle(t) {
    const fadeOut = 1 - smoothstep(5.25, 6.35, t);
    const alpha = fadeOut;
    if (alpha <= 0.001) return;

    ctx.save();
    ctx.globalAlpha = alpha;

    ctx.fillStyle = titleWash;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = 'rgba(255, 196, 107, 0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(706, 316);
    ctx.lineTo(706, 678);
    ctx.stroke();

    font(ctx, 500, 18, SANS);
    ctx.fillStyle = rgba(PAPER, 0.68);
    trackedText(ctx, '鸥角灯塔 · 最后的值守夜', 758, 340, 3.5);

    font(ctx, 500, 168, SERIF);
    ctx.fillStyle = PAPER;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;
    trackedText(ctx, '熄灯以前', 752, 552, 10);
    ctx.shadowColor = 'transparent';

    ctx.strokeStyle = 'rgba(243, 232, 210, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(760, 602);
    ctx.lineTo(1288, 602);
    ctx.stroke();

    font(ctx, 400, 19, MONO);
    ctx.fillStyle = rgba(AMBER, 0.86);
    trackedText(ctx, 'BEFORE THE LIGHT GOES OUT', 760, 648, 4.2);

    font(ctx, 400, 15, SANS);
    ctx.fillStyle = rgba(PAPER, 0.58);
    ctx.fillText('原创虚构短片  /  代码生成影像  /  无真人配音', 760, 702);

    font(ctx, 400, 13, MONO);
    ctx.fillStyle = rgba(PAPER, 0.52);
    trackedText(ctx, '16:9  ·  03:24  ·  ONE NIGHT', 760, 742, 1.8);

    // A quiet frame marker, not a UI control.
    ctx.strokeStyle = 'rgba(243, 232, 210, 0.26)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(84, 64);
    ctx.lineTo(84, 150);
    ctx.moveTo(84, 64);
    ctx.lineTo(118, 64);
    ctx.stroke();
    ctx.font = `400 11px ${MONO}`;
    ctx.fillStyle = rgba(PAPER, 0.5);
    trackedText(ctx, 'NO. 29 / LAST WATCH', 100, 80, 1.6);

    ctx.restore();
  }

  function drawHeader(t, view, power, reducedMotion) {
    const alpha = smoothstep(6.15, 6.95, t) * (1 - smoothstep(198.4, 199.4, t));
    if (alpha <= 0.001) return;

    ctx.save();
    ctx.globalAlpha = alpha;

    font(ctx, 500, 25, SERIF);
    ctx.fillStyle = rgba(PAPER, 0.82);
    ctx.fillText('熄灯以前', 80, 68);

    font(ctx, 400, 9, MONO);
    ctx.fillStyle = rgba(PAPER, 0.44);
    trackedText(ctx, 'BEFORE THE LIGHT GOES OUT', 80, 90, 1.9);

    const chapter = chapterAt(film, t);
    const chapterFade = smoothstep(chapter.start, chapter.start + 0.55, t) || chapter.start === 0;
    font(ctx, 400, 15, MONO);
    ctx.fillStyle = rgba(AMBER, 0.86);
    trackedText(ctx, `${String(chapter.number).padStart(2, '0')}`, 80, 130, 1.6);
    ctx.fillStyle = rgba(PAPER, 0.6);
    trackedText(ctx, `/  ${chapter.label}`, 110, 130, 1.3);

    // Chapter progress hairline.
    ctx.fillStyle = 'rgba(243, 232, 210, 0.12)';
    ctx.fillRect(80, 146, 420, 1.2);
    ctx.fillStyle = rgba(AMBER, 0.72 * chapterFade);
    ctx.fillRect(80, 146, 420 * clamp((t - chapter.start) / (chapter.end - chapter.start), 0, 1), 1.2);

    const labels = { all: '全貌', shen: '沈泊 / 守灯人', lan: '澜 / 值守系统' };
    font(ctx, 400, 11, MONO);
    ctx.fillStyle = view === 'shen' ? rgba(AMBER, 0.68) : view === 'lan' ? rgba(CYAN, 0.7) : rgba(PAPER, 0.42);
    trackedText(ctx, `VIEW / ${labels[view]}`, 80, 174, 1.3);

    font(ctx, 400, 9, MONO);
    ctx.fillStyle = rgba(PAPER, 0.38);
    trackedText(ctx, '叙事时间', 1840, 38, 1.4, 'right');
    font(ctx, 400, 34, MONO);
    ctx.fillStyle = rgba(PAPER, 0.82);
    ctx.textAlign = 'right';
    ctx.fillText(formatStoryTime(t, storyStart), 1840, 78);
    ctx.textAlign = 'left';

    ctx.fillStyle = 'rgba(243, 232, 210, 0.14)';
    ctx.fillRect(1530, 92, 310, 1);

    // A small lens status lamp beside the clock.
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = power > 0.01 ? rgba(AMBER, 0.86) : rgba(CYAN, 0.45);
    ctx.beginPath();
    ctx.arc(1512, 72, power > 0.01 ? 3.2 : 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // The lighthouse's own light is the only thing that changes at 02:17:28.
    font(ctx, 400, 10, MONO);
    ctx.fillStyle = rgba(PAPER, 0.34);
    trackedText(ctx, `CHAPTER ${String(chapter.number).padStart(2, '0')} / 07`, 80, 194, 1.2);

    // Low-contrast credit line, visible in the exported video as provenance.
    font(ctx, 400, 11, SANS);
    ctx.fillStyle = rgba(PAPER, 0.36);
    ctx.fillText('虚构作品 · 画面与声音由代码生成 · 无真人配音', 80, 1046);
    font(ctx, 400, 10, MONO);
    ctx.fillStyle = rgba(PAPER, 0.3);
    trackedText(ctx, `FILM ${formatMMSS(t)} / ${formatMMSS(film.project.duration)}`, 1840, 1046, 1.2, 'right');

    ctx.restore();
  }

  function drawEcho(activeLines, t) {
    if (activeLines.length < 2) return;
    const previous = activeLines[activeLines.length - 2];
    const speaker = film.speakers.find((item) => item.id === previous.speaker);
    if (!speaker) return;
    const echoAlpha = smoothstep(previous.end - 0.45, previous.end, t) * 0.55;
    if (echoAlpha <= 0.001) return;

    ctx.save();
    ctx.globalAlpha = echoAlpha;
    font(ctx, 400, 20, SANS);
    ctx.fillStyle = speaker.color;
    ctx.fillText(`${speaker.name} /`, 766, 350);
    ctx.fillStyle = rgba(PAPER, 0.62);
    ctx.fillText(previous.text, 848, 350);
    ctx.restore();
  }

  function drawDialogue(t, view) {
    const alpha = smoothstep(6.15, 6.95, t) * (1 - smoothstep(198.4, 199.4, t));
    if (alpha <= 0.001) return;

    const active = activeLinesAt(film, t);
    const primary = primaryActiveLine(active);

    ctx.save();
    ctx.globalAlpha = alpha;

    if (active.length > 1) drawEcho(active, t);

    if (!primary) {
      if (isSilentBeat(film, t)) {
        const silentFade = smoothstep(156.5, 157.6, t) * (1 - smoothstep(176.3, 177.5, t));
        ctx.globalAlpha = alpha * silentFade * 0.44;
        font(ctx, 400, 15, MONO);
        ctx.fillStyle = rgba(PAPER, 0.8);
        trackedText(ctx, '静默', 768, 516, 6);
        ctx.strokeStyle = 'rgba(243, 232, 210, 0.18)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(836, 511);
        ctx.lineTo(1010, 511);
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    const speaker = film.speakers.find((item) => item.id === primary.speaker);
    if (!speaker) {
      ctx.restore();
      return;
    }

    const length = primary.text.length;
    let fontSize = 90;
    if (length > 24) fontSize = 64;
    else if (length > 17) fontSize = 72;
    else if (length > 11) fontSize = 82;

    const maxWidth = 1005;
    const cssFont = `500 ${fontSize}px ${SERIF}`;
    const fullLines = wrapCJK(ctx, primary.text, maxWidth, cssFont);
    const visibleCount = visibleCharacterCount(primary, t);
    const lineHeight = fontSize * 1.32;
    const textBaseline = 512;
    const speakerBaseline = 402;

    // Speaker tag and a hairline that uses the character's colour.
    font(ctx, 500, 20, SANS);
    ctx.fillStyle = speaker.color;
    ctx.fillText(`${speaker.name} / ${speaker.role}`, 766, speakerBaseline);

    const barTop = textBaseline - fontSize * 0.92;
    const barBottom = textBaseline + (fullLines.length - 1) * lineHeight + fontSize * 0.28;
    ctx.save();
    ctx.fillStyle = speaker.color;
    ctx.globalAlpha = 0.76;
    ctx.fillRect(742, barTop, 3, barBottom - barTop);
    ctx.restore();

    ctx.save();
    font(ctx, 500, fontSize, SERIF);
    ctx.fillStyle = PAPER;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 3;
    ctx.textBaseline = 'alphabetic';

    let remaining = visibleCount;
    fullLines.forEach((line, index) => {
      if (remaining <= 0) return;
      const part = Array.from(line).slice(0, remaining).join('');
      ctx.fillText(part, 766, textBaseline + index * lineHeight);
      remaining -= Array.from(line).length;
    });
    ctx.restore();

    ctx.restore();
  }

  function drawCountdown(t) {
    const countdown = extensionCountdown(film, t);
    if (!countdown) return;

    const alpha = smoothstep(150, 150.6, t) * (1 - smoothstep(178.6, 179.6, t));
    if (alpha <= 0.001) return;

    const x = 1778;
    const y = 214;
    const radius = 46;

    ctx.save();
    ctx.globalAlpha = alpha;

    font(ctx, 400, 11, MONO);
    ctx.fillStyle = rgba(PAPER, 0.5);
    trackedText(ctx, '主灯 / 延长', 1778, 146, 1.4, 'center');

    ctx.strokeStyle = 'rgba(243, 232, 210, 0.16)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = rgba(AMBER, 0.86);
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(x, y, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * countdown.fraction);
    ctx.stroke();

    font(ctx, 400, 34, MONO);
    ctx.fillStyle = rgba(PAPER, 0.94);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(countdown.seconds).padStart(2, '0'), x, y - 3);
    font(ctx, 400, 11, SANS);
    ctx.fillStyle = rgba(PAPER, 0.5);
    ctx.fillText('秒', x, y + 25);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    ctx.fillStyle = 'rgba(243, 232, 210, 0.28)';
    ctx.fillRect(1708, 280, 140, 1);
    font(ctx, 400, 10, MONO);
    ctx.fillStyle = rgba(CYAN, 0.54);
    trackedText(ctx, 'HOLDING THE LIGHT', x, 300, 1.15, 'center');

    ctx.restore();
  }

  function drawBoatRevealPulse(t, view) {
    const reveal = film.visual.boat_reveal;
    if (t < reveal) return;
    const x = 1552 - Math.max(0, t - reveal) * 0.72;
    const y = 722;

    // An expanding echo ring at the moment the target is recognised.
    const pulse = clamp((t - reveal) / 1.15, 0, 1);
    if (pulse > 0 && pulse < 1) {
      ctx.save();
      ctx.globalAlpha = (1 - pulse) * 0.52;
      ctx.strokeStyle = view === 'lan' ? CYAN : AMBER;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(x, y - 20, 42 + pulse * 92, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawBoatAnnotationsLate(t, view, dataWeight, warmWeight) {
    if (t < film.visual.boat_reveal) return;
    const x = 1552 - Math.max(0, t - film.visual.boat_reveal) * 0.72;
    const y = 722;
    if (t <= 147) {
      const fade = smoothstep(film.visual.boat_reveal, film.visual.boat_reveal + 0.55, t)
        * (1 - smoothstep(143.5, 147, t));
      if (fade > 0.001) {
        ctx.save();
        ctx.globalAlpha = fade * 0.94;
        font(ctx, 500, 18, SANS);
        ctx.fillStyle = rgba(AMBER, 0.94);
        ctx.fillText('白鹭号', x + 78, y - 64);
        font(ctx, 400, 10, MONO);
        ctx.fillStyle = rgba(PAPER, 0.56);
        trackedText(ctx, 'WOOD / UNREPORTED', x + 78, y - 44, 1.1);
        ctx.restore();
      }
    }
    if (view === 'lan' && t < 190) {
      ctx.save();
      ctx.globalAlpha = 0.38 + dataWeight * 0.4;
      ctx.strokeStyle = rgba(CYAN, 0.5);
      ctx.lineWidth = 1;
      const left = x - 76;
      const right = x + 76;
      const top = y - 74;
      const bottom = y + 24;
      for (const [sx, sy, dx, dy] of [
        [left, top, 16, 0], [left, top, 0, 16],
        [right, top, -16, 0], [right, top, 0, 16],
        [left, bottom, 16, 0], [left, bottom, 0, -16],
        [right, bottom, -16, 0], [right, bottom, 0, -16],
      ]) {
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + dx, sy + dy);
        ctx.stroke();
      }
      font(ctx, 400, 11, MONO);
      ctx.fillStyle = rgba(CYAN, 0.78);
      trackedText(ctx, 'TGT-01', right + 12, top + 4, 1.1);
      trackedText(ctx, 'WOOD', right + 12, top + 22, 1.1);
      ctx.restore();
    } else if (view === 'shen' && t < 190) {
      const fade = smoothstep(film.visual.boat_reveal, film.visual.boat_reveal + 0.55, t)
        * (1 - smoothstep(186, 192, t));
      ctx.save();
      ctx.globalAlpha = (0.26 + 0.34 * warmWeight) * fade;
      font(ctx, 400, 15, SERIF);
      ctx.fillStyle = rgba(AMBER, 0.82);
      ctx.fillText('回来了。', x - 70, y - 92);
      ctx.restore();
    }
  }

  function drawEndCard(t) {
    const fade = smoothstep(199.5, 200.9, t);
    if (fade <= 0.001) return;

    ctx.save();
    ctx.globalAlpha = fade;
    ctx.fillStyle = 'rgba(2, 8, 11, 0.82)';
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = 'rgba(255, 196, 107, 0.52)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(830, 338);
    ctx.lineTo(1090, 338);
    ctx.stroke();

    font(ctx, 400, 14, MONO);
    ctx.fillStyle = rgba(AMBER, 0.74);
    trackedText(ctx, 'FIN', 960, 382, 6, 'center');

    font(ctx, 500, 100, SERIF);
    ctx.fillStyle = PAPER;
    ctx.textAlign = 'center';
    ctx.fillText('熄灯以前', 960, 510);
    ctx.textAlign = 'left';

    font(ctx, 400, 17, MONO);
    ctx.fillStyle = rgba(PAPER, 0.58);
    trackedText(ctx, 'BEFORE THE LIGHT GOES OUT', 960, 562, 4.2, 'center');

    ctx.strokeStyle = 'rgba(243, 232, 210, 0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(780, 610);
    ctx.lineTo(1140, 610);
    ctx.stroke();

    font(ctx, 400, 17, SANS);
    ctx.fillStyle = rgba(PAPER, 0.64);
    ctx.textAlign = 'center';
    ctx.fillText('虚构作品 · 全部画面与声音由代码生成 · 无真人配音', 960, 654);
    ctx.fillText('灯关了。海还在。', 960, 702);
    ctx.textAlign = 'left';

    font(ctx, 400, 12, MONO);
    ctx.fillStyle = rgba(PAPER, 0.36);
    trackedText(ctx, '03:24 / 1920 × 1080 / 30 FPS', 960, 828, 2.1, 'center');
    ctx.restore();
  }

  function drawManualBeam(t, manual) {
    if (!manual || (!manual.active && Math.abs(manual.offset) < 0.0005)) return;
    ctx.save();
    ctx.globalAlpha = 0.7;
    ctx.strokeStyle = rgba(CYAN, 0.42);
    ctx.lineWidth = 1.3;
    ctx.setLineDash([4, 9]);
    ctx.beginPath();
    ctx.arc(LENS.x, LENS.y, LENS.r + 38, -1.25, 0.35);
    ctx.stroke();
    ctx.setLineDash([]);
    const degrees = Math.round((manual.offset * 180) / Math.PI);
    font(ctx, 400, 12, MONO);
    ctx.fillStyle = rgba(CYAN, 0.72);
    trackedText(ctx, `HAND CRANK / ${degrees >= 0 ? '+' : ''}${degrees}°`, 80, 248, 1.3);
    ctx.restore();
  }

  function render(frame) {
    const t = clamp(frame.t, 0, film.project.duration);
    const view = frame.view || 'all';
    const power = lampPower(t, film);
    const manualOffset = frame.manualOffset || 0;
    const reducedMotion = Boolean(frame.reducedMotion);
    const noGrain = Boolean(frame.noGrain);
    const dataWeight = view === 'lan' ? 1 : view === 'shen' ? 0.15 : 0.52;
    const warmWeight = view === 'shen' ? 1 : view === 'lan' ? 0.2 : 0.58;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#02090d';
    ctx.fillRect(0, 0, W, H);

    drawSky(t, reducedMotion);
    drawSea(t, reducedMotion);
    drawBeam(t, power, view, manualOffset, reducedMotion);
    drawBoat(t);
    drawBoatRevealPulse(t, view);
    drawLighthouse(t, power);
    drawRadar(t, dataWeight);
    drawTally(t, warmWeight);
    drawScrims();
    drawVignette();
    if (!noGrain) drawGrain(t, reducedMotion);

    if (t < 6.4) {
      drawTitle(t);
      ctx.save();
      ctx.globalAlpha = 1 - smoothstep(5.25, 6.35, t);
      font(ctx, 400, 11, MONO);
      ctx.fillStyle = rgba(PAPER, 0.38);
      trackedText(ctx, '原创虚构 / 无真人配音 / 声音为本地合成', 1840, 1044, 1.2, 'right');
      ctx.restore();
    } else {
      drawHeader(t, view, power, reducedMotion);
      drawDialogue(t, view);
      drawCountdown(t);
      drawBoatAnnotationsLate(t, view, dataWeight, warmWeight);
    }

    if (t >= 199.5) drawEndCard(t);
    drawManualBeam(t, frame.manual);

    // A hairline at the very bottom is part of the film frame, not a control.
    ctx.save();
    ctx.fillStyle = 'rgba(243, 232, 210, 0.12)';
    ctx.fillRect(0, H - 2, W, 2);
    ctx.fillStyle = rgba(AMBER, 0.52);
    ctx.fillRect(0, H - 2, W * clamp(t / film.project.duration, 0, 1), 2);
    ctx.restore();
  }

  return {
    render,
    width: W,
    height: H,
  };
}

export { createRenderer, SERIF, SANS, MONO };
