const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function lerp(a, b, amount) {
  return a + (b - a) * amount;
}

function parseClock(clock) {
  const parts = String(clock).split(':').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return 0;
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

function formatMMSS(seconds) {
  const whole = Math.max(0, Math.floor(seconds));
  return `${pad2(Math.floor(whole / 60))}:${pad2(whole % 60)}`;
}

function formatStoryTime(seconds, startSeconds) {
  const whole = Math.max(0, startSeconds + Math.floor(seconds));
  const h = Math.floor(whole / 3600) % 24;
  const m = Math.floor((whole % 3600) / 60);
  const s = whole % 60;
  return `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
}

function storyStartSeconds(film) {
  return parseClock(film.visual.clock_start);
}

function chapterAt(film, t) {
  return film.chapters.find((chapter) => t >= chapter.start && t < chapter.end)
    || film.chapters[film.chapters.length - 1];
}

function activeLinesAt(film, t) {
  return film.lines
    .filter((line) => t >= line.start && t < line.end)
    .sort((a, b) => a.start - b.start);
}

function primaryActiveLine(activeLines) {
  if (!activeLines.length) return null;
  return activeLines.reduce((latest, line) => (line.start >= latest.start ? line : latest), activeLines[0]);
}

function lineProgress(line, t) {
  return clamp((t - line.start) / (line.end - line.start), 0, 1);
}

function revealDuration(line) {
  return Math.min(1.4, Math.max(0.7, line.text.length * 0.04));
}

function visibleCharacterCount(line, t) {
  const progress = clamp((t - line.start) / revealDuration(line), 0, 1);
  return Math.ceil(progress * line.text.length);
}

function extensionCountdown(film, t) {
  const [start, end] = film.visual.extension_window;
  if (t < start) return null;
  const remaining = Math.max(0, end - t);
  return {
    active: t < end + 1.2,
    remaining,
    seconds: clamp(Math.ceil(remaining), 0, film.visual.extension_seconds),
    fraction: clamp(remaining / film.visual.extension_seconds, 0, 1),
    signed: t < end,
  };
}

function lampPower(t, film) {
  const off = film.visual.lamp_off;
  if (t <= off + 0.25) return 1;
  if (t >= off + 2.25) return 0;
  return 1 - smoothstep(off + 0.25, off + 2.25, t);
}

function beamSweep(t) {
  let angle = 0.22 + 0.4 * Math.sin(t * 0.035) + 0.11 * Math.sin(t * 0.081 + 1.3);
  const lock = smoothstep(136, 139.2, t) * (1 - smoothstep(178, 179.2, t));
  const target = 0.275 + 0.006 * Math.sin(t * 0.9);
  angle = lerp(angle, target, lock);
  return angle;
}

function chapterProgress(film, t) {
  const chapter = chapterAt(film, t);
  return {
    chapter,
    progress: clamp((t - chapter.start) / (chapter.end - chapter.start), 0, 1),
  };
}

function isSilentBeat(film, t) {
  return t > 156.5 && t < 177.5;
}

export {
  clamp,
  smoothstep,
  lerp,
  parseClock,
  formatMMSS,
  formatStoryTime,
  storyStartSeconds,
  chapterAt,
  activeLinesAt,
  primaryActiveLine,
  lineProgress,
  revealDuration,
  visibleCharacterCount,
  extensionCountdown,
  lampPower,
  beamSweep,
  chapterProgress,
  isSilentBeat,
};
