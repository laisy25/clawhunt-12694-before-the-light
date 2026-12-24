import {
  clamp,
  formatMMSS,
  formatStoryTime,
  storyStartSeconds,
  chapterAt,
  activeLinesAt,
  primaryActiveLine,
  extensionCountdown,
  lampPower,
  beamSweep,
} from './film.js';
import { createRenderer } from './renderer.js';
import { Soundscape } from './audio.js';

const VALID_VIEWS = ['all', 'shen', 'lan'];
const VIEW_LABELS = { all: '全貌', shen: '沈泊 / 守灯人', lan: '澜 / 值守系统' };
const MIME_CANDIDATES = [
  { mime: 'video/webm;codecs=vp8,opus', ext: 'webm', label: 'WebM / VP8 + Opus' },
  { mime: 'video/webm;codecs=vp8', ext: 'webm', label: 'WebM / VP8' },
  { mime: 'video/webm', ext: 'webm', label: 'WebM' },
];

const $ = (id) => document.getElementById(id);

const dom = {
  canvas: $('film-canvas'),
  stageFrame: $('stage-frame'),
  stageHint: $('stage-hint'),
  stageLoading: $('stage-loading'),
  loadingText: $('loading-text'),
  stageError: $('stage-error'),
  controls: $('controls'),
  playButton: $('play-button'),
  playLabel: $('play-label'),
  timeCurrent: $('time-current'),
  timeTotal: $('time-total'),
  timeline: $('timeline'),
  muteButton: $('mute-button'),
  fullscreenButton: $('fullscreen-button'),
  chapterRail: $('chapter-rail'),
  viewSwitch: $('view-switch'),
  scriptButton: $('script-button'),
  exportButton: $('export-button'),
  scriptDialog: $('script-dialog'),
  scriptClose: $('script-close'),
  scriptList: $('script-list'),
  exportDialog: $('export-dialog'),
  exportClose: $('export-close'),
  exportNote: $('export-note'),
  exportPng: $('export-png'),
  exportClip: $('export-clip'),
  exportFull: $('export-full'),
  exportClipMeta: $('export-clip-meta'),
  exportFullMeta: $('export-full-meta'),
  exportProgressWrap: $('export-progress-wrap'),
  exportProgress: $('export-progress'),
  exportProgressText: $('export-progress-text'),
  exportStatus: $('export-status'),
  exportResult: $('export-result'),
  exportResultText: $('export-result-text'),
  exportSave: $('export-save'),
  exportCancel: $('export-cancel'),
  liveLine: $('live-line'),
  liveStatus: $('live-status'),
  playerShell: $('player-shell'),
};

const params = new URLSearchParams(window.location.search);
const debugMode = params.get('debug') === '1';
const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

const state = {
  film: null,
  renderer: null,
  exportCanvas: null,
  exportRenderer: null,
  captureCanvas: null,
  captureContext: null,
  exportVideoTrack: null,
  lastExportPaint: 0,
  exportPaintCount: 0,
  duration: 0,
  t: 0,
  playing: false,
  view: 'all',
  muted: false,
  audioAvailable: Soundscape.isSupported(),
  canRecord: false,
  audio: new Soundscape(),
  ready: false,
  reducedMotion: reducedMotionQuery.matches,
  primaryId: null,
  lastChapterId: null,
  lastUiUpdate: 0,
  anchorT: 0,
  anchorTime: 0,
  starting: false,
  needsRender: true,
  lastPaint: 0,
  lastExport: null,
  pendingDownload: null,
  warmupPromise: Promise.resolve(),
  recordingStarting: false,
  exporting: null,
  debug: debugMode,
  hintDismissed: false,
  scriptOpen: false,
  manual: {
    active: false,
    pointerId: null,
    offset: 0,
    releaseOffset: 0,
    releaseStart: 0,
    startX: 0,
    startY: 0,
    startTime: 0,
    dragged: false,
    moved: false,
  },
};

function announce(text) {
  if (!dom.liveStatus) return;
  dom.liveStatus.textContent = '';
  window.setTimeout(() => {
    dom.liveStatus.textContent = text;
  }, 20);
}

function dismissHint() {
  if (state.hintDismissed) return;
  state.hintDismissed = true;
  dom.stageHint.classList.add('is-hidden');
}

function validateFilm(film) {
  if (!film || typeof film !== 'object') throw new Error('台词数据不是有效对象。');
  if (!film.project || typeof film.project.duration !== 'number' || film.project.duration <= 0) {
    throw new Error('缺少合法的影片时长。');
  }
  if (!Array.isArray(film.lines) || !film.lines.length) throw new Error('缺少台词列表。');
  if (!Array.isArray(film.chapters) || !film.chapters.length) throw new Error('缺少章节列表。');
  if (!Array.isArray(film.speakers) || !film.speakers.length) throw new Error('缺少角色表。');
  const speakerIds = new Set(film.speakers.map((speaker) => speaker.id));
  const lineIds = new Set();
  for (const line of film.lines) {
    if (!line.id || lineIds.has(line.id)) throw new Error('台词 id 缺失或重复。');
    lineIds.add(line.id);
    if (!speakerIds.has(line.speaker)) throw new Error(`台词 ${line.id} 的角色未知。`);
    if (!Number.isFinite(line.start) || !Number.isFinite(line.end) || line.start < 0 || line.end <= line.start) {
      throw new Error(`台词 ${line.id} 的时间码无效。`);
    }
    if (line.start > film.project.duration || line.end > film.project.duration) {
      throw new Error(`台词 ${line.id} 超出片长。`);
    }
    if (typeof line.text !== 'string' || !line.text.length) throw new Error(`台词 ${line.id} 缺少文本。`);
  }
}

function buildChapterRail() {
  dom.chapterRail.textContent = '';
  for (const chapter of state.film.chapters) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'chapter-button';
    button.dataset.chapterId = chapter.id;
    button.dataset.start = String(chapter.start);
    button.setAttribute('aria-label', `第 ${chapter.number} 章 ${chapter.label}，从 ${formatMMSS(chapter.start)} 开始`);

    const number = document.createElement('span');
    number.className = 'chapter-number';
    number.textContent = `CH.${String(chapter.number).padStart(2, '0')}`;

    const label = document.createElement('span');
    label.className = 'chapter-label';
    label.textContent = chapter.label;

    button.append(number, label);
    dom.chapterRail.append(button);
  }
}

function buildScriptList() {
  dom.scriptList.textContent = '';
  for (const line of state.film.lines) {
    const speaker = state.film.speakers.find((candidate) => candidate.id === line.speaker);
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'script-line';
    button.dataset.lineId = line.id;
    button.dataset.start = String(line.start);

    const number = document.createElement('span');
    number.className = 'script-num';
    number.textContent = String(line.number).padStart(2, '0');

    const time = document.createElement('span');
    time.className = 'script-time';
    time.textContent = formatMMSS(line.start);

    const speakerLabel = document.createElement('span');
    speakerLabel.className = `script-speaker speaker-${speaker.id}`;
    speakerLabel.textContent = speaker.name;

    const text = document.createElement('span');
    text.className = 'script-text';
    text.textContent = line.text;

    button.append(number, time, speakerLabel, text);
    item.append(button);
    dom.scriptList.append(item);
  }
}

function updateViewUI() {
  for (const button of dom.viewSwitch.querySelectorAll('[data-view]')) {
    button.setAttribute('aria-pressed', String(button.dataset.view === state.view));
  }
}

function updateSoundUI() {
  if (!dom.muteButton) return;
  if (!state.audioAvailable) {
    dom.muteButton.disabled = true;
    dom.muteButton.textContent = '无声音';
    dom.muteButton.setAttribute('aria-label', '当前浏览器不支持 Web Audio，影片静音播放');
    return;
  }
  dom.muteButton.disabled = false;
  dom.muteButton.textContent = state.muted ? '声音：关' : '声音：开';
  dom.muteButton.setAttribute('aria-label', state.muted ? '打开声音' : '关闭声音');
}

function updatePlayUI() {
  const ended = !state.playing && state.t >= state.duration - 0.04;
  const label = state.playing ? '暂停' : ended ? '重播' : '播放';
  dom.playLabel.textContent = label;
  dom.playButton.classList.toggle('is-playing', state.playing);
  dom.playButton.setAttribute('aria-label', state.playing ? '暂停影片' : ended ? '从头重播影片' : '播放影片');
}

function updateTimeUI() {
  dom.timeCurrent.textContent = formatMMSS(state.t);
  dom.timeline.value = String(state.t);
  const pct = `${(clamp(state.t / state.duration, 0, 1) * 100).toFixed(2)}%`;
  dom.timeline.style.setProperty('--progress', pct);
}

function updateChapterUI() {
  const chapter = chapterAt(state.film, state.t);
  if (chapter.id === state.lastChapterId) return;
  state.lastChapterId = chapter.id;
  for (const button of dom.chapterRail.querySelectorAll('.chapter-button')) {
    const current = button.dataset.chapterId === chapter.id;
    button.setAttribute('aria-current', current ? 'true' : 'false');
  }
}

function updateScriptActive() {
  for (const button of dom.scriptList.querySelectorAll('.script-line')) {
    const active = button.dataset.lineId === state.primaryId;
    button.classList.toggle('is-active', active);
    if (active) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
  }
}

function updateLineTracking() {
  if (!state.film) return;
  const active = activeLinesAt(state.film, state.t);
  const primary = primaryActiveLine(active);
  const nextId = primary ? primary.id : null;
  if (nextId === state.primaryId) return;

  state.primaryId = nextId;
  if (primary) {
    const speaker = state.film.speakers.find((candidate) => candidate.id === primary.speaker);
    dom.liveLine.textContent = `${speaker.name}：${primary.text}`;
    dom.timeline.setAttribute(
      'aria-valuetext',
      `第 ${primary.number} 句，${speaker.name}，${formatMMSS(primary.start)} 开始：${primary.text}`,
    );
    if (state.playing) state.audio.blip(primary.speaker);
  } else {
    dom.liveLine.textContent = '';
    const chapter = chapterAt(state.film, state.t);
    dom.timeline.setAttribute('aria-valuetext', `第 ${chapter.number} 章 ${chapter.label}，无台词`);
  }
  updateScriptActive();
}

function updateUI(force = false, now = performance.now()) {
  if (!state.ready) return;
  if (!force && now - state.lastUiUpdate < 80) return;
  state.lastUiUpdate = now;
  updateTimeUI();
  updateChapterUI();
  updatePlayUI();
  updateSoundUI();
}

function paint(now = performance.now(), force = false) {
  if (!state.renderer) return;
  if (!force && now - state.lastPaint < 28) return;
  state.lastPaint = now;
  const exporting = state.exporting;
  state.renderer.render({
    t: state.t,
    view: state.view,
    manualOffset: exporting ? 0 : state.manual.offset,
    manual: exporting ? null : state.manual,
    reducedMotion: state.reducedMotion,
  });
  state.needsRender = false;
}

function paintExport(now = performance.now(), force = false) {
  if (!state.exportRenderer) return;
  if (!force && now - state.lastExportPaint < 27) return;
  state.lastExportPaint = now;
  state.exportPaintCount += 1;
  state.exportRenderer.render({
    t: state.t,
    view: state.view,
    manualOffset: 0,
    manual: null,
    reducedMotion: state.reducedMotion,
    noGrain: true,
  });
  if (state.captureContext) {
    state.captureContext.imageSmoothingEnabled = true;
    state.captureContext.imageSmoothingQuality = 'high';
    state.captureContext.drawImage(
      state.exportCanvas,
      0,
      0,
      state.captureCanvas.width,
      state.captureCanvas.height,
    );
  }
  if (state.exporting && state.exportVideoTrack && typeof state.exportVideoTrack.requestFrame === 'function') {
    try {
      state.exportVideoTrack.requestFrame();
    } catch (error) {
      // requestFrame is an optional, but preferred, manual capture path.
    }
  }
}

function syncTime(now = performance.now()) {
  if (!state.playing) return;
  state.t = clamp(state.anchorT + (now - state.anchorTime) / 1000, 0, state.duration);
}

function setPlayheadToEnd() {
  state.t = state.duration;
  state.playing = false;
  state.audio.setPlaying(false);
  state.needsRender = true;
  updateUI(true);
}

function pausePlayback({ fromEnd = false } = {}) {
  if (!state.playing) return;
  if (!fromEnd) syncTime();
  state.playing = false;
  state.audio.setPlaying(false);
  state.needsRender = true;
  updateUI(true);
}

function startPlayback() {
  if (!state.ready) return;
  state.playing = true;
  state.anchorT = state.t;
  state.anchorTime = performance.now();
  state.audio.setPlaying(true);
  state.needsRender = true;
  updateUI(true);
}

async function play() {
  if (!state.ready || state.exporting || state.starting) return;
  if (state.playing) return;
  if (state.t >= state.duration - 0.04) seek(0, { announce: false });

  state.starting = true;
  try {
    if (state.audioAvailable) {
      try {
        await state.audio.ensure();
        state.audio.setMuted(state.muted);
      } catch (error) {
        state.audioAvailable = false;
        updateSoundUI();
        announce('此浏览器无法启动声音，继续静音播放。');
      }
    }
    if (state.playing || state.exporting) return;
    startPlayback();
  } finally {
    state.starting = false;
  }
}

function pause() {
  if (!state.playing) return;
  syncTime();
  pausePlayback();
}

function seek(seconds, options = {}) {
  if (!state.ready || state.exporting) return;
  const next = clamp(Number(seconds) || 0, 0, state.duration);
  state.t = next;
  if (state.playing) {
    state.anchorT = next;
    state.anchorTime = performance.now();
  }
  state.needsRender = true;
  updateLineTracking();
  updateUI(true);
  if (options.announce !== false) {
    const chapter = chapterAt(state.film, state.t);
    announce(`已定位到 ${formatMMSS(state.t)}，第 ${chapter.number} 章 ${chapter.label}。`);
  }
}

function setView(view, options = {}) {
  if (!VALID_VIEWS.includes(view) || view === state.view) return;
  state.view = view;
  updateViewUI();
  state.needsRender = true;
  updateUI(true);
  if (options.announce !== false) announce(`视角：${VIEW_LABELS[view]}`);
}

function cycleView() {
  const current = VALID_VIEWS.indexOf(state.view);
  setView(VALID_VIEWS[(current + 1) % VALID_VIEWS.length]);
}

function toggleMute() {
  if (!state.audioAvailable) return;
  state.muted = !state.muted;
  state.audio.setMuted(state.muted);
  updateSoundUI();
  announce(state.muted ? '声音已关闭' : '声音已打开');
}

async function togglePlayback() {
  if (state.playing) pause();
  else await play();
}

function openScript() {
  if (!state.ready) return;
  if (state.playing) pause();
  if (!dom.scriptDialog.open) dom.scriptDialog.showModal();
  state.scriptOpen = true;
  updateScriptActive();
  const active = dom.scriptList.querySelector('.script-line.is-active');
  if (active) {
    window.setTimeout(() => {
      active.scrollIntoView({ block: 'nearest', behavior: state.reducedMotion ? 'auto' : 'smooth' });
    }, 40);
  }
}

function closeScript() {
  if (dom.scriptDialog.open) dom.scriptDialog.close();
  state.scriptOpen = false;
}

function toggleScript() {
  if (dom.scriptDialog.open) closeScript();
  else openScript();
}

function chooseMimeType() {
  if (typeof window.MediaRecorder === 'undefined') return null;
  return MIME_CANDIDATES.find((candidate) => {
    try {
      return window.MediaRecorder.isTypeSupported(candidate.mime);
    } catch (error) {
      return false;
    }
  }) || null;
}

function updateFormatLabels() {
  const choice = chooseMimeType();
  if (!choice) return;
  if (dom.exportClipMeta) dom.exportClipMeta.textContent = `${choice.label} · 720p / 从当前位置开始`;
  if (dom.exportFullMeta) dom.exportFullMeta.textContent = `${choice.label} · 720p / 03:24 / 含合成声场`;
}

function formatSize(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function updateExportControls() {
  const recording = Boolean(state.exporting);
  const busy = recording || state.recordingStarting;
  dom.exportPng.disabled = busy;
  dom.exportClip.disabled = busy || !state.canRecord || state.duration - state.t < 0.5;
  dom.exportFull.disabled = busy || !state.canRecord;
  dom.exportCancel.hidden = !recording;
  dom.exportClose.disabled = busy;
  dom.exportButton.disabled = busy;
}

function setExportStatus(message) {
  dom.exportStatus.textContent = message;
}

function clearPendingDownload() {
  if (state.pendingDownload?.url) {
    const staleUrl = state.pendingDownload.url;
    window.setTimeout(() => URL.revokeObjectURL(staleUrl), 60000);
  }
  state.pendingDownload = null;
  dom.exportResult.hidden = true;
  dom.exportResultText.textContent = '';
}

function showPendingDownload(blob, filename, message) {
  clearPendingDownload();
  const url = URL.createObjectURL(blob);
  state.pendingDownload = { url, filename };
  dom.exportResult.hidden = false;
  dom.exportResultText.textContent = message;
  dom.exportSave.textContent = /\.(mp4|webm)$/.test(filename) ? '保存视频' : '保存文件';
}

function savePendingDownload() {
  const pending = state.pendingDownload;
  if (!pending) return;
  triggerDownload(pending.url, pending.filename);
  setExportStatus(`下载已开始：${pending.filename}`);
  announce(`已开始下载 ${pending.filename}`);
}

function openExport() {
  if (!state.ready) return;
  if (state.playing) pause();
  dom.exportProgressWrap.hidden = true;
  dom.exportProgress.value = 0;
  dom.exportProgressText.textContent = '准备录制…';
  setExportStatus(state.canRecord ? '就绪。选择一种导出格式。' : '当前浏览器不能录制视频；仍可导出当前帧 PNG。');
  updateExportControls();
  if (!dom.exportDialog.open) dom.exportDialog.showModal();
}

function closeExport() {
  if (state.exporting || state.recordingStarting) {
    setExportStatus('录制准备中或录制进行中。请等当前任务完成，或先取消录制。');
    return;
  }
  if (dom.exportDialog.open) dom.exportDialog.close();
}

function filenameFor(kind, at, ext = 'webm') {
  if (kind === 'full') return `before-the-light-full.${ext}`;
  if (kind === 'clip') {
    const min = Math.floor(at / 60);
    const sec = Math.floor(at % 60);
    return `before-the-light-clip-${String(min).padStart(2, '0')}m${String(sec).padStart(2, '0')}s.${ext}`;
  }
  const min = Math.floor(at / 60);
  const sec = Math.floor(at % 60);
  return `before-the-light-frame-${String(min).padStart(2, '0')}m${String(sec).padStart(2, '0')}s.png`;
}

function triggerDownload(url, filename) {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
}

function canvasToBlob(canvas, type) {
  return new Promise((resolve, reject) => {
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('PNG 导出失败。'));
      }, type);
      return;
    }
    try {
      const dataUrl = canvas.toDataURL(type);
      const binary = atob(dataUrl.split(',')[1]);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      resolve(new Blob([bytes], { type }));
    } catch (error) {
      reject(error);
    }
  });
}

async function exportPng(download = true) {
  if (!state.ready) return null;
  const exportTime = state.t;
  const filename = filenameFor('frame', exportTime);
  paint(performance.now(), true);
  const manualOffset = state.manual.offset;
  const wasActive = state.manual.active;
  if (wasActive) state.manual.active = false;
  state.manual.offset = 0;
  paint(performance.now(), true);
  try {
    const blob = await canvasToBlob(dom.canvas, 'image/png');
    if (download) {
      const url = URL.createObjectURL(blob);
      triggerDownload(url, filename);
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    }
    const result = { filename, size: blob.size, type: blob.type, at: exportTime, width: dom.canvas.width, height: dom.canvas.height };
    state.lastExport = result;
    setExportStatus(`已生成 ${filename}（${(blob.size / 1024).toFixed(0)} KB）。${download ? '下载已开始。' : ''}`);
    return result;
  } catch (error) {
    setExportStatus(`PNG 导出失败：${error.message}`);
    return null;
  } finally {
    state.manual.offset = manualOffset;
    state.manual.active = wasActive;
    state.needsRender = true;
  }
}

function updateRecordingProgress() {
  const recording = state.exporting;
  if (!recording) return;
  const total = Math.max(0.01, recording.stopAt - recording.from);
  const done = clamp(state.t - recording.from, 0, total);
  const pct = Math.round((done / total) * 100);
  dom.exportProgress.value = pct;
  dom.exportProgressText.textContent =
    `正在录制 ${formatMMSS(state.t)} / ${formatMMSS(recording.stopAt)} · ${pct}% · 请保持本页在前台`;
}

function warmUpVideoEncoder() {
  return new Promise((resolve) => {
    if (!state.canRecord) {
      resolve();
      return;
    }
    const choice = chooseMimeType();
    if (!choice) {
      resolve();
      return;
    }

    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    canvas.className = 'warmup-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.append(canvas);
    const ctx = canvas.getContext('2d', { alpha: false });
    const draw = (index) => {
      ctx.fillStyle = '#07161a';
      ctx.fillRect(0, 0, 640, 360);
      ctx.fillStyle = '#ffc46b';
      ctx.fillRect(40 + ((index * 7) % 520), 120, 80, 120);
    };
    draw(0);

    let stream;
    let recorder;
    try {
      stream = canvas.captureStream(30);
      recorder = new MediaRecorder(stream, {
        mimeType: choice.mime,
        videoBitsPerSecond: 400000,
      });
    } catch (error) {
      resolve();
      return;
    }

    let settled = false;
    let drawTimer = null;
    let guard = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (drawTimer) window.clearInterval(drawTimer);
      if (guard) window.clearTimeout(guard);
      try {
        if (recorder.state !== 'inactive') recorder.stop();
      } catch (error) {
        // The warm-up is best-effort; never block the real export.
      }
      stream.getVideoTracks().forEach((track) => track.stop());
      canvas.remove();
      resolve();
    };

    recorder.addEventListener('stop', finish, { once: true });
    recorder.addEventListener('error', finish, { once: true });
    guard = window.setTimeout(finish, 4600);

    let frame = 0;
    try {
      recorder.start(500);
    } catch (error) {
      finish();
      return;
    }
    drawTimer = window.setInterval(() => {
      frame += 1;
      draw(frame);
    }, 33);
    window.setTimeout(() => {
      try {
        if (recorder.state !== 'inactive') recorder.stop();
        else finish();
      } catch (error) {
        finish();
      }
    }, 3200);
  });
}

function startUiRecording(factory) {
  if (state.recordingStarting || state.exporting) return;
  state.recordingStarting = true;
  updateExportControls();
  let started;
  try {
    started = factory();
  } catch (error) {
    state.recordingStarting = false;
    updateExportControls();
    setExportStatus(`无法开始录制：${error.message}`);
    return;
  }
  Promise.resolve(started)
    .catch((error) => {
      setExportStatus(`录制失败：${error.message}`);
    })
    .finally(() => {
      state.recordingStarting = false;
      updateExportControls();
    });
}

async function startRecording({ from, seconds, label, download = true } = {}) {  if (!state.ready) return null;
  if (state.exporting) return null;
  if (!state.canRecord) {
    setExportStatus('当前浏览器不支持 Canvas/MediaRecorder 视频录制。');
    return null;
  }
  if (state.warmupPromise) {
    setExportStatus('正在准备编码器…');
    await state.warmupPromise;
  }

  const startAt = clamp(Number(from) || 0, 0, state.duration);
  const requested = Number(seconds);
  const stopAt = clamp(startAt + (Number.isFinite(requested) ? requested : state.duration - startAt), startAt, state.duration);
  if (stopAt - startAt < 0.25) {
    setExportStatus('当前位置距离片尾太近，无法录制。');
    return null;
  }

  clearPendingDownload();
  if (state.playing) pause();
  dismissHint();

  // This call begins inside the click/gesture that starts the export.
  let audioStream = null;
  let audioDestination = null;
  if (state.audioAvailable) {
    try {
      await state.audio.ensure();
      state.audio.setMuted(state.muted);
      audioDestination = state.audio.createRecordingDestination();
      audioStream = audioDestination?.stream || null;
    } catch (error) {
      state.audioAvailable = false;
      updateSoundUI();
      audioStream = null;
    }
  }

  seek(startAt, { announce: false });
  state.manual.active = false;
  state.manual.offset = 0;
  state.exportPaintCount = 0;
  paint(performance.now(), true);
  paintExport(performance.now(), true);

  const exportCanvas = state.captureCanvas;
  let canvasStream = exportCanvas.captureStream(0);
  let videoTrack = canvasStream.getVideoTracks()[0];
  const manualFrames = Boolean(videoTrack && typeof videoTrack.requestFrame === 'function');
  if (!manualFrames) {
    canvasStream.getTracks().forEach((track) => track.stop());
    canvasStream = exportCanvas.captureStream(30);
    videoTrack = canvasStream.getVideoTracks()[0];
  }
  state.exportVideoTrack = manualFrames ? videoTrack : null;
  if (manualFrames && videoTrack) {
    try {
      videoTrack.requestFrame();
    } catch (error) {
      // requestFrame is an optional capture hint.
    }
  }
  // Let a newly-created capture track become active before the muxer starts.
  await new Promise((resolve) => window.setTimeout(resolve, 120));
  if (manualFrames && videoTrack) {
    paintExport(performance.now(), true);
    try {
      videoTrack.requestFrame();
    } catch (error) {
      // requestFrame is an optional capture hint.
    }
  }
  const tracks = [...canvasStream.getVideoTracks()];
  if (audioStream) tracks.push(...audioStream.getAudioTracks());
  const stream = new MediaStream(tracks);
  const mimeChoice = chooseMimeType();
  if (!mimeChoice) {
    canvasStream.getTracks().forEach((track) => track.stop());
    audioDestination?.dispose();
    setExportStatus('此浏览器没有可用的视频编码器。');
    return null;
  }
  const mime = mimeChoice.mime;

  let recorder;
  try {
    recorder = new MediaRecorder(stream, {
      mimeType: mime,
      videoBitsPerSecond: 4500000,
      audioBitsPerSecond: 128000,
    });
  } catch (error) {
    try {
      recorder = new MediaRecorder(stream, { mimeType: mime });
    } catch (fallbackError) {
      canvasStream.getTracks().forEach((track) => track.stop());
      audioDestination?.dispose();
      setExportStatus(`无法启动录制：${fallbackError.message}`);
      return null;
    }
  }

  const filename = filenameFor(label === 'full' ? 'full' : 'clip', startAt, mimeChoice.ext);
  const record = {
    recorder,
    stream,
    canvasStream,
    chunks: [],
    mime,
    from: startAt,
    stopAt,
    label,
    filename,
    download,
    startedAt: performance.now(),
    stopping: false,
    discard: false,
    hasAudio: Boolean(audioStream),
    audioDestination,
    resolve: null,
    reject: null,
  };

  const completed = new Promise((resolve, reject) => {
    record.resolve = resolve;
    record.reject = reject;
  });

  recorder.addEventListener('dataavailable', (event) => {
    if (event.data && event.data.size > 0) record.chunks.push(event.data);
  });
  recorder.addEventListener('error', (event) => {
    record.discard = true;
    record.error = event.error || new Error('MediaRecorder error');
    finishRecording(true, '录制出错。');
  });
  recorder.addEventListener('stop', () => finalizeRecording(record));

  state.exporting = record;
  dom.exportProgressWrap.hidden = false;
  dom.exportProgress.value = 0;
  dom.exportCancel.hidden = false;
  dom.exportClose.disabled = true;
  setExportStatus(`正在准备 ${filename}…`);
  updateExportControls();
  updateRecordingProgress();

  recorder.start(1000);
  state.t = startAt;
  state.anchorT = startAt;
  state.anchorTime = performance.now();
  state.playing = true;
  state.audio.setPlaying(true);
  state.needsRender = true;
  updateUI(true);

  return completed;
}

function finishRecording(discard = false, reason = '') {
  const recording = state.exporting;
  if (!recording || recording.stopping) return;
  recording.stopping = true;
  recording.discard = Boolean(discard || recording.discard);
  if (reason) recording.reason = reason;

  if (state.playing) {
    state.t = Math.min(state.t, recording.stopAt);
    state.playing = false;
    state.audio.setPlaying(false);
    state.needsRender = true;
    updateUI(true);
  }

  try {
    if (recording.recorder.state !== 'inactive') recording.recorder.stop();
    else finalizeRecording(recording);
  } catch (error) {
    recording.error = error;
    finalizeRecording(recording);
  }
}

function finalizeRecording(recording) {
  if (!state.exporting || state.exporting !== recording) return;
  if (recording.finalized) return;
  recording.finalized = true;

  try {
    recording.canvasStream.getTracks().forEach((track) => track.stop());
  } catch (error) {
    // Nothing to clean up.
  }

  const blob = new Blob(recording.chunks, { type: recording.mime || 'video/webm' });
  state.exporting = null;
  state.exportVideoTrack = null;
  recording.audioDestination?.dispose();
  dom.exportCancel.hidden = true;
  dom.exportClose.disabled = false;
  dom.exportButton.disabled = false;

  if (recording.discard) {
    const message = recording.reason || '录制已取消。';
    clearPendingDownload();
    setExportStatus(message);
    dom.exportProgressWrap.hidden = true;
    updateExportControls();
    state.needsRender = true;
    recording.resolve({ cancelled: true, reason: message });
    return;
  }

  if (!blob.size) {
    clearPendingDownload();
    setExportStatus('录制未产生数据。请保持页面在前台后重试。');
    updateExportControls();
    recording.resolve(null);
    return;
  }

  const extras = `${formatSize(blob.size)}${recording.hasAudio ? '，含合成声场' : '，无声'}`;

  if (recording.download) {
    const url = URL.createObjectURL(blob);
    triggerDownload(url, recording.filename);
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    clearPendingDownload();
    setExportStatus(`已生成 ${recording.filename}（${extras}）。下载已开始。`);
  } else {
    showPendingDownload(
      blob,
      recording.filename,
      `${recording.filename} · ${extras}。点击“保存视频”下载。`,
    );
    setExportStatus(`已生成 ${recording.filename}（${extras}）。点击“保存视频”下载。`);
  }

  dom.exportProgress.value = 100;
  dom.exportProgressText.textContent = '录制完成。';
  const result = {
    filename: recording.filename,
    size: blob.size,
    type: blob.type || recording.mime,
    from: recording.from,
    stopAt: recording.stopAt,
    seconds: recording.stopAt - recording.from,
    hasAudio: recording.hasAudio,
    width: state.captureCanvas.width,
    height: state.captureCanvas.height,
    download: recording.download,
  };
  state.lastExport = result;
  updateExportControls();
  state.needsRender = true;
  recording.resolve(result);
}

function tick(now) {
  window.requestAnimationFrame(tick);
  if (!state.ready) return;

  if (state.playing) {
    syncTime(now);
    if (state.t >= state.duration) {
      setPlayheadToEnd();
    } else {
      state.needsRender = true;
      const active = activeLinesAt(state.film, state.t);
      state.audio.update(state.t, active.map((line) => line.speaker), true);
    }
  }

  if (!state.manual.active) {
    if (state.manual.offset !== 0) {
      const elapsed = now - state.manual.releaseStart;
      const progress = clamp(elapsed / 880, 0, 1);
      const eased = 1 - (1 - progress) ** 3;
      state.manual.offset = state.manual.releaseOffset * (1 - eased);
      if (progress >= 1) {
        state.manual.offset = 0;
        state.manual.releaseOffset = 0;
      }
      state.needsRender = true;
    }
  }

  updateLineTracking();

  if (state.playing) {
    updateUI(false, now);
    if (state.exporting) updateRecordingProgress();
  }

  if (state.exporting && state.t >= state.exporting.stopAt - 0.0005) {
    finishRecording(false);
  }

  if (state.needsRender) paint(now);
  if (state.exporting) paintExport(now);
}

function onPointerDown(event) {
  if (!state.ready || state.exporting) return;
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  if (state.manual.active) return;
  dismissHint();

  state.manual.active = true;
  state.manual.pointerId = event.pointerId;
  state.manual.startX = event.clientX;
  state.manual.startY = event.clientY;
  state.manual.startTime = performance.now();
  state.manual.dragged = false;
  state.manual.moved = false;
  state.manual.offset = 0;
  state.manual.releaseOffset = 0;
  state.needsRender = true;

  try {
    dom.canvas.setPointerCapture(event.pointerId);
  } catch (error) {
    // Pointer capture is a convenience; the controls still work without it.
  }
}

function onPointerMove(event) {
  if (!state.manual.active || event.pointerId !== state.manual.pointerId) return;
  const dx = event.clientX - state.manual.startX;
  const dy = event.clientY - state.manual.startY;
  if (Math.hypot(dx, dy) > 6) state.manual.moved = true;
  if (Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(dy)) {
    state.manual.dragged = true;
    const rect = dom.canvas.getBoundingClientRect();
    state.manual.offset = clamp((dx / rect.width) * 2.8, -1.15, 1.15);
    state.needsRender = true;
  }
}

function endPointer(event, cancelled = false) {
  if (!state.manual.active || (event.pointerId !== undefined && event.pointerId !== state.manual.pointerId)) return;
  const duration = performance.now() - state.manual.startTime;
  const wasDragged = state.manual.dragged;
  const wasMoved = state.manual.moved;
  const offset = state.manual.offset;
  state.manual.active = false;
  state.manual.pointerId = null;
  try {
    if (event.pointerId !== undefined && dom.canvas.hasPointerCapture(event.pointerId)) {
      dom.canvas.releasePointerCapture(event.pointerId);
    }
  } catch (error) {
    // Ignore capture failures.
  }
  dom.canvas.classList.remove('is-dragging');

  if (!wasDragged && !wasMoved && !cancelled && duration < 500) {
    state.manual.offset = 0;
    state.needsRender = true;
    void togglePlayback();
    return;
  }

  if (Math.abs(offset) > 0.0001) {
    state.manual.releaseOffset = offset;
    state.manual.releaseStart = performance.now();
  } else {
    state.manual.offset = 0;
    state.needsRender = true;
  }
}

function onPointerUp(event) {
  endPointer(event, false);
}

function onPointerCancel(event) {
  endPointer(event, true);
}

function onTimelineInput(event) {
  if (!state.ready || state.exporting) return;
  seek(Number(event.currentTarget.value), { announce: false });
}

function onKeyDown(event) {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
  const target = event.target;
  if (target && typeof target.closest === 'function') {
    if (target.closest('input, textarea, select, button, a, summary, [contenteditable="true"], dialog')) return;
  }
  if (document.querySelector('dialog[open]')) return;

  const key = event.key;
  if (key === ' ' || key === 'Spacebar') {
    event.preventDefault();
    void togglePlayback();
  } else if (key === 'ArrowLeft') {
    event.preventDefault();
    seek(state.t - 2, { announce: false });
  } else if (key === 'ArrowRight') {
    event.preventDefault();
    seek(state.t + 2, { announce: false });
  } else if (key === 'Home') {
    event.preventDefault();
    seek(0, { announce: false });
  } else if (key === 'c' || key === 'C') {
    event.preventDefault();
    toggleScript();
  } else if (key === 'v' || key === 'V') {
    event.preventDefault();
    cycleView();
  } else if (key === 'm' || key === 'M') {
    event.preventDefault();
    toggleMute();
  } else if (key === 'f' || key === 'F') {
    event.preventDefault();
    void toggleFullscreen();
  }
}

async function toggleFullscreen() {
  const target = dom.playerShell;
  try {
    const isFullscreen = document.fullscreenElement || document.webkitFullscreenElement;
    if (!isFullscreen) {
      if (target.requestFullscreen) await target.requestFullscreen();
      else if (target.webkitRequestFullscreen) target.webkitRequestFullscreen();
      else throw new Error('此浏览器不支持全屏。');
    } else if (document.exitFullscreen) {
      await document.exitFullscreen();
    } else if (document.webkitExitFullscreen) {
      document.webkitExitFullscreen();
    }
  } catch (error) {
    announce('此浏览器没有允许进入全屏。');
  }
}

function updateFullscreenUI() {
  const active = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
  dom.fullscreenButton.textContent = active ? '退出全屏' : '全屏';
  dom.fullscreenButton.setAttribute('aria-label', active ? '退出全屏' : '进入全屏');
}

function onVisibilityChange() {
  if (document.hidden && state.playing) {
    pause();
  }
  if (document.hidden && state.exporting) {
    finishRecording(true, '页面被切到后台，录制已取消。');
  }
}

function bindEvents() {
  dom.playButton.addEventListener('click', () => {
    dismissHint();
    void togglePlayback();
  });
  dom.timeline.addEventListener('input', onTimelineInput);
  dom.muteButton.addEventListener('click', toggleMute);
  dom.fullscreenButton.addEventListener('click', () => void toggleFullscreen());
  dom.scriptButton.addEventListener('click', openScript);
  dom.exportButton.addEventListener('click', openExport);
  dom.scriptClose.addEventListener('click', closeScript);
  dom.exportClose.addEventListener('click', closeExport);
  dom.exportCancel.addEventListener('click', () => finishRecording(true, '录制已取消。'));
  dom.exportSave.addEventListener('click', savePendingDownload);
  dom.exportPng.addEventListener('click', () => void exportPng(true));
  dom.exportClip.addEventListener('click', () => startUiRecording(() => {
    const remaining = state.duration - state.t;
    return startRecording({
      from: state.t,
      seconds: Math.min(15, remaining),
      label: 'clip',
      download: false,
    });
  }));
  dom.exportFull.addEventListener('click', () => startUiRecording(() => startRecording({
    from: 0,
    seconds: state.duration,
    label: 'full',
    download: false,
  })));

  dom.chapterRail.addEventListener('click', (event) => {
    const button = event.target.closest('.chapter-button');
    if (!button || !state.ready || state.exporting) return;
    seek(Number(button.dataset.start), { announce: true });
  });

  dom.viewSwitch.addEventListener('click', (event) => {
    const button = event.target.closest('[data-view]');
    if (!button) return;
    setView(button.dataset.view);
  });

  dom.scriptList.addEventListener('click', (event) => {
    const button = event.target.closest('.script-line');
    if (!button || !state.ready) return;
    const start = Number(button.dataset.start);
    closeScript();
    seek(start, { announce: false });
    void play();
  });

  dom.canvas.addEventListener('pointerdown', onPointerDown);
  dom.canvas.addEventListener('pointermove', onPointerMove);
  dom.canvas.addEventListener('pointerup', onPointerUp);
  dom.canvas.addEventListener('pointercancel', onPointerCancel);

  dom.scriptDialog.addEventListener('close', () => {
    state.scriptOpen = false;
  });
  dom.scriptDialog.addEventListener('click', (event) => {
    if (event.target === dom.scriptDialog) closeScript();
  });
  dom.exportDialog.addEventListener('cancel', (event) => {
    if (state.exporting || state.recordingStarting) {
      event.preventDefault();
      setExportStatus('录制准备中或录制进行中。请等当前任务完成，或先取消录制。');
    }
  });
  dom.exportDialog.addEventListener('close', () => {
    updateExportControls();
    clearPendingDownload();
  });
  dom.exportDialog.addEventListener('click', (event) => {
    if (event.target === dom.exportDialog) closeExport();
  });

  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('visibilitychange', onVisibilityChange);
  document.addEventListener('fullscreenchange', updateFullscreenUI);
  document.addEventListener('webkitfullscreenchange', updateFullscreenUI);
  window.addEventListener('beforeunload', (event) => {
    if (state.exporting || state.recordingStarting) {
      event.preventDefault();
      event.returnValue = '';
    }
  });

  reducedMotionQuery.addEventListener('change', (event) => {
    state.reducedMotion = event.matches;
    state.needsRender = true;
  });
}

function showError(message) {
  dom.stageLoading.hidden = true;
  dom.stageError.hidden = false;
  dom.stageError.textContent = message;
  dom.exportButton.disabled = true;
  dom.playButton.disabled = true;
  dom.scriptButton.disabled = true;
  document.documentElement.dataset.ready = 'error';
}

function makeDebugApi() {
  if (!debugMode) return;
  window.__film = {
    getState() {
      const active = state.film ? activeLinesAt(state.film, state.t) : [];
      const primary = primaryActiveLine(active);
      const chapter = state.film ? chapterAt(state.film, state.t) : null;
      return {
        ready: state.ready,
        t: state.t,
        duration: state.duration,
        playing: state.playing,
        view: state.view,
        muted: state.muted,
        primaryLine: primary
          ? { id: primary.id, number: primary.number, speaker: primary.speaker, text: primary.text }
          : null,
        activeLineIds: active.map((line) => line.id),
        chapter: chapter ? { id: chapter.id, number: chapter.number, label: chapter.label } : null,
        storyClock: state.film ? formatStoryTime(state.t, storyStartSeconds(state.film)) : null,
        countdown: state.film ? extensionCountdown(state.film, state.t) : null,
        lampPower: state.film ? lampPower(state.t, state.film) : null,
        beamAngle: state.film ? beamSweep(state.t) : null,
        manualOffset: state.manual.offset,
        manualActive: state.manual.active,
        audioAvailable: state.audioAvailable,
        audioState: state.audio.ctx ? state.audio.ctx.state : null,
        canRecord: state.canRecord,
        reducedMotion: state.reducedMotion,
        exporting: Boolean(state.exporting),
        exportPaintCount: state.exportPaintCount,
        hintDismissed: state.hintDismissed,
        primaryId: state.primaryId,
        width: dom.canvas.width,
        height: dom.canvas.height,
        lineCount: state.film ? state.film.lines.length : 0,
        chapterCount: state.film ? state.film.chapters.length : 0,
        lastExport: state.lastExport,
      };
    },
    seek,
    play,
    pause,
    setView,
    setMuted(muted) {
      state.muted = Boolean(muted);
      state.audio.setMuted(state.muted);
      updateSoundUI();
    },
    recordClip(from, seconds, options = {}) {
      return startRecording({
        from,
        seconds,
        label: 'debug',
        download: options.download !== false,
      });
    },
    exportPng(download = true) {
      return exportPng(download);
    },
    openScript,
    closeScript,
    openExport,
    closeExport,
    setTime(t) {
      pause();
      seek(t, { announce: false });
    },
    repaint() {
      paint(performance.now(), true);
    },
  };
  window.__film.ready = new Promise((resolve) => {
    if (state.ready) resolve();
    else window.addEventListener('film:ready', resolve, { once: true });
  });
}

async function init() {
  const response = await fetch('./data/dialogue.json', { cache: 'no-store' });
  if (!response.ok) throw new Error(`台词数据请求失败（HTTP ${response.status}）。`);
  const film = await response.json();
  validateFilm(film);

  state.film = film;
  state.duration = film.project.duration;
  const requestedTime = Number.parseFloat(params.get('t') || '0');
  if (Number.isFinite(requestedTime)) state.t = clamp(requestedTime, 0, state.duration);
  const requestedView = params.get('view');
  if (VALID_VIEWS.includes(requestedView)) state.view = requestedView;
  state.lastChapterId = null;

  dom.timeTotal.textContent = formatMMSS(state.duration);
  dom.timeline.max = String(state.duration);
  dom.timeline.step = '0.1';
  dom.timeline.value = String(state.t);
  dom.timeline.setAttribute('aria-label', '影片时间轴');
  dom.scriptButton.setAttribute('aria-label', '打开完整台词本');
  dom.exportButton.setAttribute('aria-label', '导出当前帧或视频');

  state.renderer = createRenderer(dom.canvas, film);
  state.exportCanvas = document.createElement('canvas');
  state.exportCanvas.className = 'export-canvas';
  state.exportCanvas.width = 1920;
  state.exportCanvas.height = 1080;
  state.exportCanvas.setAttribute('aria-hidden', 'true');
  document.body.append(state.exportCanvas);
  state.exportRenderer = createRenderer(state.exportCanvas, film);
  state.captureCanvas = document.createElement('canvas');
  state.captureCanvas.className = 'export-canvas';
  state.captureCanvas.width = 1280;
  state.captureCanvas.height = 720;
  state.captureCanvas.setAttribute('aria-hidden', 'true');
  document.body.append(state.captureCanvas);
  state.captureContext = state.captureCanvas.getContext('2d', { alpha: false });
  state.canRecord = typeof window.MediaRecorder !== 'undefined'
    && typeof dom.canvas.captureStream === 'function'
    && Boolean(chooseMimeType());
  if (!state.canRecord) {
    dom.exportFull.title = '此浏览器不支持视频录制';
    dom.exportClip.title = '此浏览器不支持视频录制';
    dom.exportNote.textContent = '当前浏览器不能录制视频；当前帧 PNG 仍可导出。建议使用桌面版 Chrome、Edge 或 Firefox。';
  } else {
    updateFormatLabels();
  }

  buildChapterRail();
  buildScriptList();
  updateViewUI();
  updateSoundUI();
  bindEvents();
  makeDebugApi();

  state.ready = true;
  state.warmupPromise = warmUpVideoEncoder();
  dom.stageLoading.hidden = true;
  dom.stageError.hidden = true;
  updateLineTracking();
  updateUI(true);
  state.needsRender = true;
  paint(performance.now(), true);
  window.requestAnimationFrame(tick);
  document.documentElement.dataset.ready = 'true';
  window.dispatchEvent(new Event('film:ready'));
}

init().catch((error) => {
  console.error(error);
  const reason = error && error.message ? error.message : '未知错误';
  showError(
    `影片无法启动：${reason}\n请从仓库根目录运行 npm start，再打开 /app/；不要直接双击 index.html（浏览器会阻止读取同目录的台词数据）。`,
  );
});
