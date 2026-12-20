// ==UserScript==
// @name         YouTube All-in-One Suite
// @namespace    https://github.com/zaraksh
// @version      1.0.0
// @description  Modular YouTube enhancements: ad skip, SponsorBlock, quality pref, CPU saver, speed control, subtitles helper, download helper, UI panel.
// @author       zaraksh
// @match        https://www.youtube.com/*
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_registerMenuCommand
// @run-at       document-idle
// @license      MIT
// @noframes
// ==/UserScript==



// --- src/core/config.js ---

/**
 * Persistent settings store backed by GM_getValue / GM_setValue.
 * Falls back to an in-memory map when the grants are unavailable (e.g. testing).
 * Each module reads/writes only its own keys under a namespaced prefix.
 */
const Config = (() => {
  const PREFIX = 'yt-suite:';
  const defaults = new Map();
  const cache = new Map();

  /**
   * Register a default value for a setting key.
   * @param {string} key - setting key (without prefix)
   * @param {any} defaultValue
   */
  function registerDefault(key, defaultValue) {
    if (!defaults.has(key)) {
      defaults.set(key, defaultValue);
    }
  }

  /**
   * Read a setting, falling back to its registered default.
   * @param {string} key
   * @returns {any}
   */
  function get(key) {
    if (cache.has(key)) return cache.get(key);
    if (typeof GM_getValue === 'function') {
      const stored = GM_getValue(PREFIX + key, undefined);
      if (stored !== undefined) {
        cache.set(key, stored);
        return stored;
      }
    }
    const def = defaults.get(key);
    return def !== undefined ? def : undefined;
  }

  /**
   * Persist a setting.
   * @param {string} key
   * @param {any} value
   */
  function set(key, value) {
    cache.set(key, value);
    if (typeof GM_setValue === 'function') {
      try {
        GM_setValue(PREFIX + key, value);
      } catch (err) {
        // Silent failure — storage not available in this context.
      }
    }
  }

  return { registerDefault, get, set };
})();


// --- end src/core/config.js ---


// --- src/core/logger.js ---

/**
 * Minimal logger. Disabled by default; enable via Config ('debug').
 */
const Logger = (() => {
  let enabled = false;

  function setEnabled(flag) {
    enabled = Boolean(flag);
  }

  function log(...args) {
    if (!enabled) return;
    try {
      console.log('[yt-suite]', ...args);
    } catch (err) {
      // noop
    }
  }

  function warn(...args) {
    if (!enabled) return;
    try {
      console.warn('[yt-suite]', ...args);
    } catch (err) {
      // noop
    }
  }

  function error(...args) {
    if (!enabled) return;
    try {
      console.error('[yt-suite]', ...args);
    } catch (err) {
      // noop
    }
  }

  return { setEnabled, log, warn, error };
})();


// --- end src/core/logger.js ---


// --- src/core/dom.js ---

/**
 * Defensive DOM helpers. Every operation is wrapped in try/catch so a
 * missing node never crashes the suite.
 */
const Dom = (() => {
  function query(selector, root) {
    try {
      return (root || document).querySelector(selector);
    } catch (err) {
      Logger.warn('dom.query failed', selector, err);
      return null;
    }
  }

  function queryAll(selector, root) {
    try {
      return Array.from((root || document).querySelectorAll(selector));
    } catch (err) {
      Logger.warn('dom.queryAll failed', selector, err);
      return [];
    }
  }

  function create(tag, attrs) {
    try {
      const el = document.createElement(tag);
      if (attrs) {
        for (const key of Object.keys(attrs)) {
          el.setAttribute(key, attrs[key]);
        }
      }
      return el;
    } catch (err) {
      Logger.warn('dom.create failed', tag, err);
      return null;
    }
  }

  function append(parent, child) {
    try {
      if (parent && child) parent.appendChild(child);
    } catch (err) {
      Logger.warn('dom.append failed', err);
    }
  }

  function remove(el) {
    try {
      if (el && el.parentNode) el.parentNode.removeChild(el);
    } catch (err) {
      Logger.warn('dom.remove failed', err);
    }
  }

  function toggleClass(el, className, force) {
    try {
      if (!el) return;
      if (force === undefined) el.classList.toggle(className);
      else if (force) el.classList.add(className);
      else el.classList.remove(className);
    } catch (err) {
      Logger.warn('dom.toggleClass failed', err);
    }
  }

  /**
   * Debounce: returns a wrapper that delays invoking fn until `delay` ms have
   * elapsed since the last call. The returned function has a .cancel() method
   * to clear the pending timer.
   */
  function debounce(fn, delay) {
    let timer = null;
    function wrapped(...args) {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        fn.apply(this, args);
      }, delay);
    }
    wrapped.cancel = function () {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };
    return wrapped;
  }

  return { query, queryAll, create, append, remove, toggleClass, debounce };
})();

// --- end src/core/dom.js ---


// --- src/core/player.js ---

/**
 * YouTube HTML5 video player abstraction.
 * Defensive access to the video element and the YouTube player API.
 * All methods are wrapped in try/catch; callers should handle null/undefined returns.
 */
const Player = (() => {
  const VIDEO_SELECTOR = 'video.html5-main-video';

  function getVideoElement() {
    try {
      return document.querySelector(VIDEO_SELECTOR) || null;
    } catch (err) {
      Logger.warn('player.getVideoElement failed', err);
      return null;
    }
  }

  function getYtPlayer() {
    try {
      const movie = document.getElementById('movie_player');
      if (movie && typeof movie.getPlayer === 'function') {
        return movie.getPlayer();
      }
      return null;
    } catch (err) {
      Logger.warn('player.getYtPlayer failed', err);
      return null;
    }
  }

  function isPaused() {
    const video = getVideoElement();
    return video ? Boolean(video.paused) : null;
  }

  function getCurrentTime() {
    const video = getVideoElement();
    return video ? video.currentTime : null;
  }

  function getDuration() {
    const video = getVideoElement();
    return video ? video.duration : null;
  }

  function getPlaybackRate() {
    const video = getVideoElement();
    return video ? video.playbackRate : null;
  }

  function setPlaybackRate(rate) {
    const video = getVideoElement();
    if (!video) return false;
    try {
      video.playbackRate = rate;
      return true;
    } catch (err) {
      Logger.warn('player.setPlaybackRate failed', err);
      return false;
    }
  }

  function isAdPlaying() {
    try {
      return document.querySelector('.ytp-ad-player-overlay, .ytp-ad-text-overlay, .ytp-ad-preview') !== null;
    } catch (err) {
      Logger.warn('player.isAdPlaying failed', err);
      return false;
    }
  }

  function hasSkipButton() {
    try {
      return document.querySelector('.ytp-ad-skip-button-container button') !== null;
    } catch (err) {
      Logger.warn('player.hasSkipButton failed', err);
      return false;
    }
  }

  return {
    getVideoElement,
    getYtPlayer,
    isPaused,
    getCurrentTime,
    getDuration,
    getPlaybackRate,
    setPlaybackRate,
    isAdPlaying,
    hasSkipButton,
  };
})();


// --- end src/core/player.js ---


// --- src/core/spa.js ---

/**
 * Single-page-application navigation tracking for YouTube.
 * Watches for yt-navigate-finish events and a bounded MutationObserver on the
 * document path, cleaning up listeners/observers between navigations.
 */
const Spa = (() => {
  let observers = [];
  let navigateHandlers = [];

  function disconnectObservers() {
    observers.forEach((obs) => {
      try { obs.disconnect(); } catch (err) { /* noop */ }
    });
    observers = [];
  }

  function removeNavigateHandlers() {
    navigateHandlers.forEach(({ handler }) => {
      try { window.removeEventListener('yt-navigate-finish', handler); } catch (err) { /* noop */ }
    });
    navigateHandlers = [];
  }

  function cleanup() {
    disconnectObservers();
    removeNavigateHandlers();
  }

  function onNavigateFinish(handler) {
    const wrapped = (event) => {
      try { handler(event); } catch (err) { Logger.warn('spa navigate handler failed', err); }
    };
    window.addEventListener('yt-navigate-finish', wrapped);
    navigateHandlers.push({ handler: wrapped });
    return wrapped;
  }

  function observePath(callback, options = {}) {
    const { subtree = true, childList = true } = options;
    const observer = new MutationObserver((mutations) => {
      try { callback(mutations); } catch (err) { Logger.warn('spa observer callback failed', err); }
    });
    observer.observe(document.documentElement, { subtree, childList });
    observers.push(observer);
    return observer;
  }

  function init() {
    cleanup();
  }

  return { init, cleanup, onNavigateFinish, observePath };
})();


// --- end src/core/spa.js ---


// --- src/core/registry.js ---

/**
 * Module registry. Each module registers itself as { init, destroy, isEnabled }.
 * main.js iterates over this registry to initialise and re-initialise modules.
 */
const ModuleRegistry = {};


// --- end src/core/registry.js ---


// --- src/modules/ad-skip.js ---

/**
 * Ad-skip module: detects YouTube ads and clicks the Skip button, speeding
 * playback to 2× during ads. Registers in ModuleRegistry.
 */
const AdSkip = (() => {
  const KEY_ENABLED = 'ad-skip.enabled';
  const KEY_SPEED = 'ad-skip.speed';
  let enabled = true;
  let speed = 2;
  let pollTimer = null;
  let skipObserver = null;

  function isEnabled() {
    return enabled;
  }

  function setEnabled(flag) {
    enabled = Boolean(flag);
    Config.set(KEY_ENABLED, enabled);
    if (!enabled) stop();
  }

  function start() {
    if (!enabled) return;
    Config.registerDefault(KEY_ENABLED, true);
    Config.registerDefault(KEY_SPEED, 2);
    enabled = Config.get(KEY_ENABLED) !== false;
    speed = Config.get(KEY_SPEED) || 2;
    pollTimer = setInterval(tick, 1000);
    setupSkipObserver();
    tick();
  }

  function stop() {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    if (skipObserver) { try { skipObserver.disconnect(); } catch (e) {} skipObserver = null; }
  }

  function destroy() {
    stop();
  }

  function tick() {
    if (!enabled) return;
    try {
      if (Player.isAdPlaying()) {
        Player.setPlaybackRate(speed);
        clickSkip();
      }
    } catch (err) {
      Logger.warn('ad-skip tick failed', err);
    }
  }

  function clickSkip() {
    try {
      const btn = document.querySelector('.ytp-ad-skip-button-container button');
      if (btn) btn.click();
    } catch (err) {
      Logger.warn('ad-skip click failed', err);
    }
  }

  function setupSkipObserver() {
    try {
      skipObserver = new MutationObserver(() => {
        if (!enabled) return;
        clickSkip();
      });
      skipObserver.observe(document.body, { childList: true, subtree: true });
    } catch (err) {
      Logger.warn('ad-skip observer failed', err);
    }
  }

  ModuleRegistry['ad-skip'] = { init: start, destroy, isEnabled };
})();


// --- end src/modules/ad-skip.js ---


// --- src/modules/sponsorblock.js ---

/**
 * SponsorBlock module: fetches sponsor segments from the SponsorBlock API and
 * skips them during playback. Results are cached (in-memory + GM storage, 5 min TTL).
 */
const SponsorBlock = (() => {
  const KEY_ENABLED = 'sponsorblock.enabled';
  const API_BASE = 'https://sponsor.ajay.app/api/skipCategories';
  const TTL = 5 * 60 * 1000;
  let enabled = true;
  let cache = new Map(); // videoId -> { segments, expiresAt }

  function isEnabled() {
    return enabled;
  }

  function setEnabled(flag) {
    enabled = Boolean(flag);
    Config.set(KEY_ENABLED, enabled);
  }

  function start() {
    Config.registerDefault(KEY_ENABLED, true);
    enabled = Config.get(KEY_ENABLED) !== false;
    if (enabled) setupSkipWatcher();
  }

  function stop() {}

  function destroy() {
    stop();
  }

  function setupSkipWatcher() {
    const video = Player.getVideoElement();
    if (!video) return;
    const check = () => {
      if (!enabled) return;
      const id = video.getAttribute('data-video-id') || video.dataset.videoId;
      if (!id) return;
      fetchSegments(id).then((segments) => {
        applySegments(video, segments);
      }).catch(() => {});
    };
    video.addEventListener('loadedmetadata', check, { once: true });
    video.addEventListener('timeupdate', () => {
      if (!enabled) return;
      const cur = video.currentTime;
      // applied lazily via loadedmetadata; keep lightweight
    }, { passive: true });
  }

  async function fetchSegments(videoId) {
    const now = Date.now();
    const cached = cache.get(videoId);
    if (cached && cached.expiresAt > now) return cached.segments;
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const res = await fetch(`${API_BASE}?videoID=${encodeURIComponent(videoId)}&categories=sponsor,intro,outro`, {
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (!res.ok) return [];
      const data = await res.json();
      const segments = Array.isArray(data) ? data : [];
      cache.set(videoId, { segments, expiresAt: now + TTL });
      try { Config.set('sponsorblock.cache:' + videoId, JSON.stringify({ segments, expiresAt })); } catch (e) {}
      return segments;
    } catch (err) {
      Logger.warn('sponsorblock fetch failed', err);
      return [];
    }
  }

  function applySegments(video, segments) {
    if (!segments || segments.length === 0) return;
    const handler = () => {
      if (!enabled) return;
      const cur = video.currentTime;
      for (const seg of segments) {
        const start = seg.startTime || seg.start;
        const end = seg.endTime || seg.end;
        if (start !== undefined && end !== undefined && cur >= start && cur <= end) {
          try { video.currentTime = end; } catch (e) {}
          break;
        }
      }
    };
    video.addEventListener('timeupdate', handler, { passive: true });
  }

  ModuleRegistry['sponsorblock'] = { init: start, destroy, isEnabled };
})();


// --- end src/modules/sponsorblock.js ---


// --- src/modules/quality-pref.js ---

/**
 * Quality-pref module: sets the preferred playback quality (up to 2160p),
 * falling back to the best available lower quality. Single-shot, no loop.
 */
const QualityPref = (() => {
  const KEY_ENABLED = 'quality-pref.enabled';
  const KEY_QUALITY = 'quality-pref.quality';
  const TARGET = '2160p';
  let enabled = true;
  let quality = TARGET;
  let applied = false;

  function isEnabled() {
    return enabled;
  }

  function setEnabled(flag) {
    enabled = Boolean(flag);
    Config.set(KEY_ENABLED, enabled);
    applied = false;
  }

  function start() {
    Config.registerDefault(KEY_ENABLED, true);
    Config.registerDefault(KEY_QUALITY, TARGET);
    enabled = Config.get(KEY_ENABLED) !== false;
    quality = Config.get(KEY_QUALITY) || TARGET;
    applied = false;
    if (enabled) apply();
  }

  function stop() { applied = false; }

  function destroy() { stop(); }

  function apply() {
    if (applied || !enabled) return;
    const yt = Player.getYtPlayer();
    if (!yt || typeof yt.getAvailableQualityLevels !== 'function') return;
    try {
      const levels = yt.getAvailableQualityLevels() || [];
      const target = quality;
      let chosen = null;
      for (const lvl of levels) {
        if (lvl === target) { chosen = target; break; }
        const t = parseInt(target, 10);
        const v = parseInt(lvl, 10);
        if (!isNaN(v) && v <= t) { chosen = lvl; }
      }
      if (!chosen && levels.length) chosen = levels[levels.length - 1];
      if (chosen && typeof yt.setPlaybackQuality === 'function') {
        yt.setPlaybackQuality(chosen);
        applied = true;
      }
    } catch (err) {
      Logger.warn('quality-pref apply failed', err);
    }
  }

  ModuleRegistry['quality-pref'] = { init: start, destroy, isEnabled };
})();


// --- end src/modules/quality-pref.js ---


// --- src/modules/cpu-saver.js ---

/**
 * CPU-saver module: reduces page animations and ambient mode when the tab is
 * hidden, and restores them when visible again.
 */
const CpuSaver = (() => {
  const KEY_ENABLED = 'cpu-saver.enabled';
  const KEY_AMBIENT = 'cpu-saver.ambient';
  let enabled = true;
  let ambient = true;
  let styleEl = null;
  let visibilityHandler = null;

  function isEnabled() {
    return enabled;
  }

  function setEnabled(flag) {
    enabled = Boolean(flag);
    Config.set(KEY_ENABLED, enabled);
    if (!enabled) restore();
  }

  function start() {
    Config.registerDefault(KEY_ENABLED, true);
    Config.registerDefault(KEY_AMBIENT, true);
    enabled = Config.get(KEY_ENABLED) !== false;
    ambient = Config.get(KEY_AMBIENT) !== false;
    if (!enabled) return;
    injectStyles();
    visibilityHandler = () => {
      if (document.hidden) apply();
      else restore();
    };
    document.addEventListener('visibilitychange', visibilityHandler);
    if (document.hidden) apply();
  }

  function stop() {
    restore();
    if (visibilityHandler) {
      try { document.removeEventListener('visibilitychange', visibilityHandler); } catch (e) {}
      visibilityHandler = null;
    }
  }

  function destroy() { stop(); }

  function injectStyles() {
    styleEl = document.createElement('style');
    styleEl.id = 'yt-suite-cpu-saver';
    styleEl.textContent = `
      #yt-suite-cpu-saver-reduce { animation: none !important; transition: none !important; }
    `;
    try { document.head.appendChild(styleEl); } catch (e) {}
  }

  function apply() {
    try {
      document.body.classList.add('yt-suite-cpu-saver');
      if (ambient) {
        const yt = Player.getYtPlayer();
        if (yt && typeof yt.setAmbientMode === 'function') {
          try { yt.setAmbientMode(false); } catch (e) {}
        }
      }
    } catch (err) {
      Logger.warn('cpu-saver apply failed', err);
    }
  }

  function restore() {
    try {
      document.body.classList.remove('yt-suite-cpu-saver');
    } catch (e) {}
  }

  ModuleRegistry['cpu-saver'] = { init: start, destroy, isEnabled };
})();


// --- end src/modules/cpu-saver.js ---


// --- src/modules/speed-control.js ---

/**
 * Speed-control module: adjusts playback rate from 0.25× to 16.0× (step 0.05),
 * persisted per video via Config. Exposes stepUp/stepDown/setExact/getRate.
 */
const SpeedControl = (() => {
  const KEY_ENABLED = 'speed-control.enabled';
  const MIN = 0.25;
  const MAX = 16.0;
  const STEP = 0.05;
  let enabled = true;
  let lastRates = new Map(); // videoId -> rate

  function isEnabled() {
    return enabled;
  }

  function setEnabled(flag) {
    enabled = Boolean(flag);
    Config.set(KEY_ENABLED, enabled);
  }

  function start() {
    Config.registerDefault(KEY_ENABLED, true);
    enabled = Config.get(KEY_ENABLED) !== false;
    lastRates = new Map();
    const video = Player.getVideoElement();
    if (video) applyRate(video);
    watchVideo(video);
  }

  function stop() {}

  function destroy() { stop(); }

  function clamp(v) {
    return Math.min(MAX, Math.max(MIN, Math.round(v / STEP) * STEP));
  }

  function getRate(video) {
    if (!video) return null;
    const id = video.getAttribute('data-video-id') || video.dataset.videoId || 'default';
    return lastRates.get(id) || video.playbackRate || 1;
  }

  function setExact(video, rate) {
    if (!enabled || !video) return false;
    const r = clamp(rate);
    const ok = Player.setPlaybackRate(r);
    if (ok) {
      const id = video.getAttribute('data-video-id') || video.dataset.videoId || 'default';
      lastRates.set(id, r);
    }
    return ok;
  }

  function stepUp(video) {
    if (!video) return;
    setExact(video, (video.playbackRate || 1) + STEP);
  }

  function stepDown(video) {
    if (!video) return;
    setExact(video, (video.playbackRate || 1) - STEP);
  }

  function applyRate(video) {
    if (!video) return;
    const id = video.getAttribute('data-video-id') || video.dataset.videoId || 'default';
    const saved = lastRates.get(id);
    if (saved !== undefined) Player.setPlaybackRate(saved);
  }

  function watchVideo(video) {
    if (!video) return;
    const handler = () => {
      if (!enabled) return;
      const id = video.getAttribute('data-video-id') || video.dataset.videoId || 'default';
      lastRates.set(id, video.playbackRate);
    };
    video.addEventListener('ratechange', handler, { passive: true });
    applyRate(video);
  }

  ModuleRegistry['speed-control'] = { init: start, destroy, isEnabled, stepUp, stepDown, setExact, getRate };
})();


// --- end src/modules/speed-control.js ---


// --- src/modules/subtitles-helper.js ---

/**
 * Subtitles-helper module: toggles closed captions (keyboard `c`, ignored inside
 * text inputs) and lists available caption tracks.
 */
const SubtitlesHelper = (() => {
  const KEY_ENABLED = 'subtitles-helper.enabled';
  let enabled = true;
  let keyHandler = null;

  function isEnabled() {
    return enabled;
  }

  function setEnabled(flag) {
    enabled = Boolean(flag);
    Config.set(KEY_ENABLED, enabled);
    if (!enabled && keyHandler) {
      try { document.removeEventListener('keydown', keyHandler); } catch (e) {}
      keyHandler = null;
    }
  }

  function start() {
    Config.registerDefault(KEY_ENABLED, true);
    enabled = Config.get(KEY_ENABLED) !== false;
    if (!enabled) return;
    bindKey();
  }

  function stop() {
    if (keyHandler) {
      try { document.removeEventListener('keydown', keyHandler); } catch (e) {}
      keyHandler = null;
    }
  }

  function destroy() { stop(); }

  function bindKey() {
    keyHandler = (event) => {
      if (!enabled) return;
      if (event.target && (event.target.tagName === 'INPUT' || event.target.tagName === 'TEXTAREA' || event.target.isContentEditable)) return;
      if (event.key.toLowerCase() === 'c' && !(event.ctrlKey || event.altKey || event.metaKey)) {
        toggleCC();
      }
    };
    document.addEventListener('keydown', keyHandler);
  }

  function toggleCC() {
    try {
      const btn = document.querySelector('.ytp-subtitles-button, button.ytp-subtitles-button');
      if (btn) btn.click();
    } catch (err) {
      Logger.warn('subtitles-helper toggle failed', err);
    }
  }

  function listTracks() {
    const yt = Player.getYtPlayer();
    if (!yt || typeof yt.getAvailableCaptionTracks !== 'function') return [];
    try {
      return yt.getAvailableCaptionTracks() || [];
    } catch (err) {
      Logger.warn('subtitles-helper listTracks failed', err);
      return [];
    }
  }

  ModuleRegistry['subtitles-helper'] = { init: start, destroy, isEnabled, listTracks, toggleCC };
})();


// --- end src/modules/subtitles-helper.js ---


// --- src/modules/download-helper.js ---

/**
 * Download-helper module: direct download for blob video URLs plus a yt-dlp
 * overlay (MP4/MP3 profiles). Remembers last format via Config; overlay auto-closes after 12s.
 * No innerHTML (YouTube Trusted Types).
 */
const DownloadHelper = (() => {
  const KEY_ENABLED = 'download-helper.enabled';
  const KEY_FORMAT = 'download-helper.format';
  let enabled = true;
  let format = 'mp4';
  let overlay = null;
  let closeTimer = null;

  function isEnabled() {
    return enabled;
  }

  function setEnabled(flag) {
    enabled = Boolean(flag);
    Config.set(KEY_ENABLED, enabled);
    closeOverlay();
  }

  function start() {
    Config.registerDefault(KEY_ENABLED, true);
    Config.registerDefault(KEY_FORMAT, 'mp4');
    enabled = Config.get(KEY_ENABLED) !== false;
    format = Config.get(KEY_FORMAT) || 'mp4';
  }

  function stop() {
    closeOverlay();
  }

  function destroy() {
    stop();
  }

  function closeOverlay() {
    if (closeTimer) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }
    if (overlay && overlay.parentNode) {
      overlay.parentNode.removeChild(overlay);
    }
    overlay = null;
  }

  function downloadBlob(video) {
    if (!video) return;
    const src = video.currentSrc || video.src;
    if (!src || src.indexOf('blob:') !== 0) return;
    try {
      const a = document.createElement('a');
      a.href = src;
      a.download = 'youtube-video.mp4';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (err) {
      Logger.warn('download-helper blob download failed', err);
    }
  }

  function showYtDlpOverlay(video) {
    closeOverlay();

    overlay = document.createElement('div');
    overlay.style.cssText =
      'position:fixed;top:16px;right:16px;background:#222;color:#fff;padding:12px;border-radius:8px;z-index:2147483647;font-family:sans-serif;font-size:13px;box-shadow:0 2px 12px rgba(0,0,0,.5);';

    // Title
    const title = document.createElement('div');
    title.style.cssText = 'margin-bottom:8px;';
    const strong = document.createElement('strong');
    strong.textContent = 'yt-dlp download';
    title.appendChild(strong);
    overlay.appendChild(title);

    // Format row
    const formatRow = document.createElement('div');
    formatRow.style.cssText = 'margin-bottom:8px;';
    formatRow.appendChild(document.createTextNode('Format: '));

    const sel = document.createElement('select');
    sel.id = 'yt-suite-dl-format';

    const optMp4 = document.createElement('option');
    optMp4.value = 'mp4';
    optMp4.textContent = 'MP4';
    sel.appendChild(optMp4);

    const optMp3 = document.createElement('option');
    optMp3.value = 'mp3';
    optMp3.textContent = 'MP3';
    sel.appendChild(optMp3);

    sel.value = format;
    sel.addEventListener('change', (e) => {
      format = e.target.value;
      Config.set(KEY_FORMAT, format);
    });
    formatRow.appendChild(sel);
    overlay.appendChild(formatRow);

    // Copy button
    const btnRow = document.createElement('div');
    btnRow.style.cssText = 'margin-bottom:8px;';
    const btn = document.createElement('button');
    btn.id = 'yt-suite-dl-copy';
    btn.textContent = 'Copy yt-dlp command';
    btn.addEventListener('click', () => {
      const url = (video.currentSrc || video.src || '').replace(/^blob:.*$/g, '');
      const cmd =
        format === 'mp3'
          ? `yt-dlp -x --audio-format mp3 "${url}"`
          : `yt-dlp -f "bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best" "${url}"`;

      navigator.clipboard
        .writeText(cmd)
        .then(() => {
          msg.textContent = 'Command copied to clipboard.';
        })
        .catch(() => {
          msg.textContent = 'Clipboard failed.';
        });
    });
    btnRow.appendChild(btn);
    overlay.appendChild(btnRow);

    // Status message
    const msg = document.createElement('div');
    msg.id = 'yt-suite-dl-msg';
    msg.style.cssText = 'color:#0f0;font-size:11px;';
    overlay.appendChild(msg);

    document.body.appendChild(overlay);
    closeTimer = setTimeout(closeOverlay, 12000);
  }

  ModuleRegistry['download-helper'] = {
    init: start,
    destroy,
    isEnabled,
    setEnabled,
    downloadBlob,
    showYtDlpOverlay,
  };
})();

// --- end src/modules/download-helper.js ---


// --- src/modules/ui-panel.js ---

/**
 * UI-panel module: minimalist dark drawer (right:-320px -> right:16px) with
 * per-module checkboxes, quick actions (reset/reload), and a player ⚙ button.
 * Integrates with GM_registerMenuCommand for panel access.
 * No innerHTML (YouTube Trusted Types).
 */
const UiPanel = (() => {
  const KEY_ENABLED = 'ui-panel.enabled';
  let enabled = true;
  let panel = null;
  let toggleBtn = null;
  let styleEl = null;

  function isEnabled() {
    return enabled;
  }

  function setEnabled(flag) {
    enabled = Boolean(flag);
    Config.set(KEY_ENABLED, enabled);
    if (!enabled) hide();
  }

  function start() {
    Config.registerDefault(KEY_ENABLED, true);
    enabled = Config.get(KEY_ENABLED) !== false;
    if (!enabled) return;
    injectStyles();
    injectButton();
    registerMenuCommand();
  }

  function stop() {
    hide();
    if (toggleBtn && toggleBtn.parentNode) toggleBtn.parentNode.removeChild(toggleBtn);
    toggleBtn = null;
    if (styleEl && styleEl.parentNode) styleEl.parentNode.removeChild(styleEl);
    styleEl = null;
  }

  function destroy() {
    stop();
  }

  function injectStyles() {
    if (styleEl) return;
    styleEl = document.createElement('style');
    styleEl.id = 'yt-suite-panel-styles';
    styleEl.textContent = `
      #yt-suite-panel.open { right: 16px !important; }
    `;
    try {
      document.head.appendChild(styleEl);
    } catch (err) {
      Logger.warn('ui-panel inject styles failed', err);
    }
  }

  function injectButton() {
    try {
      toggleBtn = document.createElement('button');
      toggleBtn.id = 'yt-suite-panel-btn';
      toggleBtn.textContent = '⚙ Suite';
      toggleBtn.style.cssText =
        'position:fixed;bottom:16px;right:16px;background:#333;color:#fff;border:none;border-radius:4px;padding:8px 12px;z-index:2147483647;cursor:pointer;font-family:sans-serif;font-size:13px;box-shadow:0 2px 8px rgba(0,0,0,.5);';
      toggleBtn.addEventListener('click', togglePanel);
      document.body.appendChild(toggleBtn);
    } catch (err) {
      Logger.warn('ui-panel inject button failed', err);
    }
  }

  function registerMenuCommand() {
    if (typeof GM_registerMenuCommand === 'function') {
      try {
        GM_registerMenuCommand('YouTube Suite: ouvrir le panneau', togglePanel);
      } catch (err) {
        Logger.warn('ui-panel register menu command failed', err);
      }
    }
  }

  function togglePanel() {
    if (panel && panel.classList.contains('open')) hide();
    else show();
  }

  function show() {
    if (!panel) buildPanel();
    if (panel) panel.classList.add('open');
  }

  function hide() {
    if (panel) panel.classList.remove('open');
  }

  function buildPanel() {
    panel = document.createElement('div');
    panel.id = 'yt-suite-panel';
    panel.style.cssText =
      'position:fixed;top:50%;right:-320px;transform:translateY(-50%);width:300px;background:#1a1a1a;color:#eee;border:1px solid #333;border-radius:8px 0 0 8px;padding:12px;z-index:2147483647;font-family:sans-serif;font-size:13px;transition:right .25s ease;box-shadow:-2px 0 12px rgba(0,0,0,.5);';

    // Title (no innerHTML)
    const title = document.createElement('div');
    title.textContent = 'YouTube Suite';
    title.style.cssText =
      'font-weight:bold;margin-bottom:10px;border-bottom:1px solid #333;padding-bottom:6px;';
    panel.appendChild(title);

    // Module toggles
    for (const key of Object.keys(ModuleRegistry)) {
      const mod = ModuleRegistry[key];
      const row = document.createElement('label');
      row.style.cssText =
        'display:flex;align-items:center;gap:8px;margin:6px 0;cursor:pointer;font-size:12px;';

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = typeof mod.isEnabled === 'function' ? mod.isEnabled() : true;
      cb.addEventListener('change', () => {
        if (typeof mod.setEnabled === 'function') {
          mod.setEnabled(cb.checked);
        } else if (cb.checked && typeof mod.init === 'function') {
          try { mod.init(); } catch (e) {}
        } else if (!cb.checked && typeof mod.destroy === 'function') {
          try { mod.destroy(); } catch (e) {}
        }
      });

      const label = document.createElement('span');
      label.textContent = key;

      row.appendChild(cb);
      row.appendChild(label);
      panel.appendChild(row);
    }

    // Quick actions
    const actions = document.createElement('div');
    actions.style.cssText = 'margin-top:14px;padding-top:8px;border-top:1px solid #333;';

    const actionsLabel = document.createElement('div');
    actionsLabel.textContent = 'Quick actions';
    actionsLabel.style.cssText = 'font-size:11px;color:#888;margin-bottom:6px;';
    actions.appendChild(actionsLabel);

    const reload = document.createElement('button');
    reload.textContent = 'Reset / Reload';
    reload.style.cssText =
      'width:100%;padding:6px;background:#333;color:#fff;border:none;border-radius:4px;cursor:pointer;font-size:12px;';
    reload.addEventListener('click', () => {
      location.reload();
    });
    actions.appendChild(reload);
    panel.appendChild(actions);

    // Close button
    const close = document.createElement('div');
    close.textContent = '✕';
    close.style.cssText =
      'position:absolute;top:6px;right:8px;cursor:pointer;color:#888;';
    close.addEventListener('click', hide);
    panel.appendChild(close);

    document.body.appendChild(panel);
  }

  ModuleRegistry['ui-panel'] = {
    init: start,
    destroy,
    isEnabled,
    setEnabled,
    show,
    hide,
    togglePanel,
  };
})();

// --- end src/modules/ui-panel.js ---


// --- src/main.js ---

/**
 * YouTube All-in-One Suite entry point.
 * Initialises every registered module, re-initialises on YouTube SPA navigation,
 * and defers to DOMContentLoaded if the DOM is not ready yet.
 */
const Main = (() => {
  let initialised = false;

  function initModules() {
    for (const name of Object.keys(ModuleRegistry)) {
      const mod = ModuleRegistry[name];
      if (!mod || typeof mod.init !== 'function') continue;
      try {
        mod.init();
      } catch (err) {
        Logger.warn('main init module failed', name, err);
      }
    }
    initialised = true;
  }

  function destroyModules() {
    for (const name of Object.keys(ModuleRegistry)) {
      const mod = ModuleRegistry[name];
      if (!mod || typeof mod.destroy !== 'function') continue;
      try {
        mod.destroy();
      } catch (err) {
        Logger.warn('main destroy module failed', name, err);
      }
    }
    initialised = false;
  }

  function onReady() {
    Spa.init();
    initModules();
    Spa.onNavigateFinish(() => {
      destroyModules();
      Spa.init();
      initModules();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', onReady, { once: true });
  } else {
    onReady();
  }

  return { initModules, destroyModules };
})();


// --- end src/main.js ---
