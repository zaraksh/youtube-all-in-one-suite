// ==UserScript==
// @name         YouTube All-in-One Suite — Control Hub
// @namespace    https://github.com/yt-suite
// @version      1.3.1
// @description  Hub YouTube : vitesse 0.1x-16x + clavier, qualité max, ad-skip propre, SponsorBlock API, cpu-saver, subtitles-helper (sans innerHTML).
// @match        https://www.youtube.com/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_xmlhttpRequest
// @connect      sponsor.ajay.app
// @run-at       document-idle
// ==/UserScript==

(() => {
  'use strict';

  const STORAGE_KEY = 'yt_suite_live_cfg_v1';
  const MODULES = [
    { id: 'ad-skip', label: 'ad-skip' },
    { id: 'sponsorblock', label: 'sponsorblock' },
    { id: 'quality-pref', label: 'quality-pref' },
    { id: 'cpu-saver', label: 'cpu-saver' },
    { id: 'speed-control', label: 'speed-control' },
    { id: 'subtitles-helper', label: 'subtitles-helper' },
    { id: 'download-helper', label: 'download-helper' },
    { id: 'ui-panel', label: 'ui-panel' }
  ];

  const defaultState = () => ({
    speed: 1.0,
    modules: Object.fromEntries(MODULES.map(m => [m.id, true]))
  });

  function loadState() {
    try {
      const raw = (typeof GM_getValue === 'function')
        ? GM_getValue(STORAGE_KEY, null)
        : localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      return {
        speed: typeof parsed.speed === 'number' ? parsed.speed : 1.0,
        modules: { ...defaultState().modules, ...(parsed.modules || {}) }
      };
    } catch {
      return defaultState();
    }
  }

  function saveState() {
    try {
      const s = JSON.stringify(state);
      if (typeof GM_setValue === 'function') GM_setValue(STORAGE_KEY, s);
      else localStorage.setItem(STORAGE_KEY, s);
    } catch {}
  }

  let state = loadState();
  let panelOpen = false;
  let lastQualityVideoId = '';
  let lastSubtitlesVideoId = '';
  let currentSponsorVideoId = '';
  let sponsorSegments = [];
  let sponsorFetchInFlight = false;
  let skippedSponsorKeys = new Set();
  let loopTimer = null;
  let rafId = null;
  let hostBtn, panelEl, dlBtnEl, speedRangeEl, speedInputEl, statusEl, dlModalEl, canvasCtx, canvasEl;
  let phase = 0;

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'style' && typeof v === 'object') {
        Object.assign(node.style, v);
      } else if (k === 'text') {
        node.textContent = v;
      } else if (k === 'className') {
        node.className = v;
      } else if (k.startsWith('on') && typeof v === 'function') {
        node.addEventListener(k.slice(2).toLowerCase(), v);
      } else {
        node.setAttribute(k, v);
      }
    }
    for (const c of children) {
      if (c) node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return node;
  }

  function injectStyles() {
    if (document.getElementById('yt-suite-hub-style')) return;
    const css = `
      #yt-suite-fab {
        position: fixed; bottom: 22px; right: 22px; z-index: 2147483646;
        background: #14161c; color: #eef1f6; border: 1px solid #2a2f3b;
        border-radius: 999px; padding: 10px 16px; font: 600 13px system-ui, sans-serif;
        cursor: pointer; box-shadow: 0 8px 28px rgba(0,0,0,.55);
        display: flex; align-items: center; gap: 8px; transition: transform .15s, border-color .15s;
      }
      #yt-suite-fab:hover { transform: translateY(-2px); border-color: #ff3b5c; }
      #yt-suite-panel {
        position: fixed; bottom: 72px; right: 22px; width: 420px; max-width: calc(100vw - 32px);
        max-height: calc(100vh - 100px); overflow-y: auto; z-index: 2147483647;
        background: #0c0d10; color: #eef1f6; border: 1px solid #2a2f3b;
        border-radius: 16px; padding: 16px; font-family: system-ui, -apple-system, sans-serif;
        box-shadow: 0 20px 60px rgba(0,0,0,.75);
        opacity: 0; pointer-events: none; transform: translateY(12px) scale(.98);
        transition: opacity .18s ease, transform .18s ease;
      }
      #yt-suite-panel.cpu-saver-ui, #yt-suite-panel.cpu-saver-ui * {
        transition: none !important; animation: none !important;
      }
      #yt-suite-panel.open { opacity: 1; pointer-events: auto; transform: translateY(0) scale(1); }
      .yts-card {
        background: #14161c; border: 1px solid #2a2f3b; border-radius: 12px;
        padding: 12px; margin-bottom: 12px;
      }
      .yts-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
      .yts-title { font-size: 14px; font-weight: 700; margin: 0; }
      .yts-sub { font-size: 11px; color: #9aa3b2; margin-top: 2px; }
      .yts-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
      .yts-btn {
        background: #1b1e26; color: #eef1f6; border: 1px solid #2a2f3b; border-radius: 8px;
        padding: 6px 10px; font: 600 12px system-ui, sans-serif; cursor: pointer;
      }
      .yts-btn:hover { border-color: #38bdf8; }
      .yts-btn.primary { background: #ff3b5c; border-color: #ff3b5c; color: #fff; }
      .yts-btn.ok { background: #14532d; border-color: #22c55e; color: #dcfce7; }
      .yts-canvas {
        width: 100%; height: 92px; border-radius: 8px; background: #07080b;
        border: 1px solid #2a2f3b; display: block; margin-bottom: 10px;
      }
      .yts-range { width: 100%; accent-color: #ff3b5c; cursor: pointer; margin: 6px 0; }
      .yts-speed-badge {
        display: inline-flex; align-items: center; gap: 2px;
        background: #1b1e26; border: 1px solid #38bdf8; border-radius: 7px;
        padding: 2px 6px;
      }
      .yts-speed-input {
        width: 52px; background: transparent; border: none; outline: none;
        color: #eef1f6; font: 700 13px system-ui, sans-serif; text-align: right;
        appearance: textfield; -moz-appearance: textfield;
      }
      .yts-speed-input::-webkit-outer-spin-button,
      .yts-speed-input::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
      .yts-speed-unit { color: #38bdf8; font: 700 12px system-ui, sans-serif; }
      .yts-presets { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 4px; }
      .yts-presets .yts-btn { padding: 4px 8px; font-size: 11px; }
      .yts-mods { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; margin-top: 8px; }
      .yts-mod {
        display: flex; align-items: center; justify-content: space-between; gap: 6px;
        background: #1b1e26; border: 1px solid #2a2f3b; border-radius: 8px;
        padding: 7px 9px; cursor: pointer; font-size: 12px;
      }
      .yts-mod input { width: 15px; height: 15px; accent-color: #22c55e; cursor: pointer; margin: 0; }
      .yts-status { font-size: 11px; color: #22c55e; min-height: 15px; margin-top: 6px; }
      #yts-dl-modal {
        position: fixed; inset: 0; background: rgba(0,0,0,.72); z-index: 2147483647;
        display: none; align-items: center; justify-content: center; padding: 16px;
      }
      #yts-dl-modal.open { display: flex; }
      .yts-modal-box {
        background: #14161c; border: 1px solid #2a2f3b; border-radius: 14px;
        padding: 18px; width: 340px; max-width: 100%; color: #eef1f6;
        font-family: system-ui, sans-serif; display: grid; gap: 10px;
      }
    `;
    document.head.appendChild(el('style', { id: 'yt-suite-hub-style', text: css }));
  }

  function setStatus(msg) {
    if (statusEl) statusEl.textContent = msg;
  }

  function getVideo() {
    return document.querySelector('video.html5-main-video') || document.querySelector('video');
  }

  function getPlayer() {
    return document.getElementById('movie_player');
  }

  function getVideoId() {
    const id = new URLSearchParams(location.search).get('v');
    return id && /^[a-zA-Z0-9_-]{6,}$/.test(id) ? id : '';
  }

  function setSpeedValue(val, fromInput = false) {
    const num = Number(val);
    if (!Number.isFinite(num)) return;
    const clamped = Math.min(16, Math.max(0.1, Math.round(num * 100) / 100));
    state.speed = clamped;
    saveState();
    if (speedRangeEl) speedRangeEl.value = String(Math.min(5, Math.max(0.25, clamped)));
    if (!fromInput && speedInputEl) speedInputEl.value = clamped.toFixed(2);
    applySpeed();
    setStatus('Vitesse en direct : ' + clamped.toFixed(2) + 'x');
  }

  function applySpeed() {
    if (!state.modules['speed-control']) return;
    if (document.querySelector('.ad-showing')) return;
    const v = getVideo();
    if (v && Math.abs(v.playbackRate - state.speed) > 0.01) {
      v.playbackRate = state.speed;
    }
  }

  function applyMaxQuality(force = false) {
    if (!state.modules['quality-pref']) return;
    const player = getPlayer();
    if (!player || typeof player.getAvailableQualityLevels !== 'function') return;

    const vid = getVideoId() || location.pathname;
    if (!force && lastQualityVideoId === vid) return;

    const levels = player.getAvailableQualityLevels();
    if (!Array.isArray(levels) || levels.length === 0) return;

    const target = levels[0];
    try {
      if (typeof player.setPlaybackQualityRange === 'function') {
        player.setPlaybackQualityRange(target, target);
      }
      if (typeof player.setPlaybackQuality === 'function') {
        player.setPlaybackQuality(target);
      }
      lastQualityVideoId = vid;
      setStatus('Qualité demandée : ' + target);
    } catch {}
  }

  function setSubtitlesEnabled(enabled) {
    const btn = document.querySelector('.ytp-subtitles-button');
    if (!btn) return;
    const pressed = btn.getAttribute('aria-pressed') === 'true';
    if (pressed !== enabled) btn.click();
  }

  function applySubtitlesHelper(force = false) {
    if (!state.modules['subtitles-helper']) return;
    const vid = getVideoId();
    if (!vid) return;
    if (!force && lastSubtitlesVideoId === vid) return;
    lastSubtitlesVideoId = vid;
    setSubtitlesEnabled(true);
  }

  function fetchSponsorSegments(vid) {
    if (!vid || sponsorFetchInFlight || typeof GM_xmlhttpRequest !== 'function') return;
    sponsorFetchInFlight = true;
    const cats = encodeURIComponent(JSON.stringify(['sponsor', 'selfpromo', 'interaction']));
    const url = `https://sponsor.ajay.app/api/skipSegments?videoID=${encodeURIComponent(vid)}&categories=${cats}`;

    GM_xmlhttpRequest({
      method: 'GET',
      url,
      timeout: 6000,
      onload: (res) => {
        sponsorFetchInFlight = false;
        if (res.status === 200) {
          try {
            const data = JSON.parse(res.responseText);
            sponsorSegments = Array.isArray(data)
              ? data.filter(s => Array.isArray(s.segment) && s.segment.length === 2)
              : [];
            currentSponsorVideoId = vid;
            skippedSponsorKeys = new Set();
            if (sponsorSegments.length) {
              setStatus(`SponsorBlock : ${sponsorSegments.length} segment(s) chargé(s)`);
            }
          } catch {
            sponsorSegments = [];
          }
        } else {
          sponsorSegments = [];
          currentSponsorVideoId = vid;
        }
      },
      onerror: () => {
        sponsorFetchInFlight = false;
      },
      ontimeout: () => {
        sponsorFetchInFlight = false;
      }
    });
  }

  function runSponsorBlock() {
    if (!state.modules['sponsorblock']) return;
    const vid = getVideoId();
    const v = getVideo();
    if (!vid || !v || document.querySelector('.ad-showing')) return;

    if (currentSponsorVideoId !== vid && !sponsorFetchInFlight) {
      fetchSponsorSegments(vid);
      return;
    }

    const t = v.currentTime;
    for (const seg of sponsorSegments) {
      const [start, end] = seg.segment;
      const key = `${seg.UUID || start}-${end}`;
      if (t >= start && t < end - 0.25 && !skippedSponsorKeys.has(key)) {
        skippedSponsorKeys.add(key);
        v.currentTime = end;
        setStatus(`Sponsor sauté (${seg.category || 'sponsor'})`);
        break;
      }
    }
  }

  function runAdSkip() {
    if (!state.modules['ad-skip']) return;
    const skipBtn = document.querySelector(
      '.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button, button[class*="ytp-skip-ad"]'
    );
    if (skipBtn) {
      skipBtn.click();
      setStatus('Pub ignorée');
    }
    const overlayClose = document.querySelector('.ytp-ad-overlay-close-button');
    if (overlayClose) overlayClose.click();

    const v = getVideo();
    if (v && document.querySelector('.ad-showing')) {
      v.muted = true;
    }
  }

  function applyCpuSaver() {
    const enabled = Boolean(state.modules['cpu-saver']);
    if (panelEl) panelEl.classList.toggle('cpu-saver-ui', enabled);

    const intervalMs = enabled
      ? (document.hidden ? 3000 : 1200)
      : (document.hidden ? 1500 : 600);

    if (loopTimer) clearInterval(loopTimer);
    loopTimer = setInterval(() => {
      const v = getVideo();
      const paused = !v || v.paused;
      runAdSkip();
      if (!paused) {
        applySpeed();
        runSponsorBlock();
      }
      applyMaxQuality(false);
      applySubtitlesHelper(false);
    }, intervalMs);

    if (panelOpen && (!enabled || !document.hidden)) {
      startCanvasLoop();
    } else {
      stopCanvasLoop();
    }
  }

  function startCanvasLoop() {
    if (rafId || !canvasCtx) return;
    const draw = () => {
      if (!panelOpen || !canvasCtx) {
        rafId = null;
        return;
      }
      phase += 0.04 * Math.min(5, state.speed);
      const w = canvasEl.width;
      const h = canvasEl.height;
      canvasCtx.clearRect(0, 0, w, h);
      canvasCtx.strokeStyle = '#38bdf8';
      canvasCtx.lineWidth = 2.5;
      canvasCtx.beginPath();
      for (let x = 0; x < w; x += 4) {
        const y = h / 2 + Math.sin(x * 0.03 + phase) * 26;
        if (x === 0) canvasCtx.moveTo(x, y);
        else canvasCtx.lineTo(x, y);
      }
      canvasCtx.stroke();
      canvasCtx.fillStyle = '#eef1f6';
      canvasCtx.font = '600 12px system-ui, sans-serif';
      canvasCtx.fillText('Vitesse active : ' + state.speed.toFixed(2) + 'x', 10, 18);
      rafId = requestAnimationFrame(draw);
    };
    rafId = requestAnimationFrame(draw);
  }

  function stopCanvasLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function applyModuleVisibility() {
    const dlEnabled = Boolean(state.modules['download-helper']);
    if (dlBtnEl) dlBtnEl.style.display = dlEnabled ? '' : 'none';
    if (!dlEnabled && dlModalEl) dlModalEl.classList.remove('open');

    const fabEnabled = Boolean(state.modules['ui-panel']);
    if (hostBtn) hostBtn.style.display = fabEnabled ? '' : 'none';
  }

  function buildUI() {
    if (document.getElementById('yt-suite-panel')) return;
    injectStyles();

    hostBtn = el('button', {
      id: 'yt-suite-fab',
      onClick: () => togglePanel()
    }, [
      el('span', { text: '⚙' }),
      el('span', { text: 'YT Suite' })
    ]);

    dlBtnEl = el('button', {
      className: 'yts-btn primary',
      text: 'Download',
      onClick: () => dlModalEl.classList.add('open')
    });

    const headerCard = el('div', { className: 'yts-card' }, [
      el('div', { className: 'yts-head' }, [
        el('div', {}, [
          el('div', { className: 'yts-title', text: 'YouTube All-in-One Suite — Hub' }),
          el('div', { className: 'yts-sub', text: 'v1.3.1 • SponsorBlock API • CPU Saver • Sans TrustedHTML' })
        ]),
        el('button', {
          className: 'yts-btn',
          text: '✕',
          onClick: () => togglePanel(false)
        })
      ]),
      el('div', { className: 'yts-actions' }, [
        dlBtnEl,
        el('button', {
          className: 'yts-btn',
          text: 'Export JSON',
          onClick: () => {
            const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = el('a', { href: url, download: 'yt-suite-config.json' });
            a.click();
            URL.revokeObjectURL(url);
            setStatus('Config JSON exportée.');
          }
        }),
        el('button', {
          className: 'yts-btn',
          text: 'Reset',
          onClick: () => {
            state = defaultState();
            lastQualityVideoId = '';
            lastSubtitlesVideoId = '';
            currentSponsorVideoId = '';
            sponsorSegments = [];
            saveState();
            syncUI();
            applyCpuSaver();
            applySpeed();
            applyMaxQuality(true);
            setStatus('Réinitialisé à 1.00x.');
          }
        })
      ])
    ]);

    canvasEl = el('canvas', { className: 'yts-canvas', width: '360', height: '92' });
    canvasCtx = canvasEl.getContext('2d');

    speedInputEl = el('input', {
      className: 'yts-speed-input',
      type: 'number',
      min: '0.1',
      max: '16',
      step: '0.05',
      value: state.speed.toFixed(2),
      title: 'Clique pour taper une vitesse précise',
      onFocus: () => speedInputEl.select(),
      onInput: () => setSpeedValue(speedInputEl.value, true),
      onBlur: () => {
        speedInputEl.value = state.speed.toFixed(2);
      },
      onKeydown: (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          setSpeedValue(speedInputEl.value, false);
          speedInputEl.blur();
        }
      }
    });

    const speedBadge = el('label', { className: 'yts-speed-badge' }, [
      speedInputEl,
      el('span', { className: 'yts-speed-unit', text: 'x' })
    ]);

    speedRangeEl = el('input', {
      className: 'yts-range',
      type: 'range', min: '0.25', max: '5', step: '0.05', value: String(Math.min(5, Math.max(0.25, state.speed))),
      onInput: () => setSpeedValue(speedRangeEl.value, false)
    });

    const presetsEl = el('div', { className: 'yts-presets' },
      [1, 1.5, 2, 3, 5].map(s => el('button', {
        className: 'yts-btn',
        text: s + 'x',
        onClick: () => setSpeedValue(s, false)
      }))
    );

    statusEl = el('div', { className: 'yts-status', text: '' });

    const speedCard = el('div', { className: 'yts-card' }, [
      canvasEl,
      el('div', { className: 'yts-head' }, [
        el('strong', { style: { fontSize: '12px' }, text: 'Vitesse de lecture' }),
        speedBadge
      ]),
      speedRangeEl,
      presetsEl,
      statusEl
    ]);

    const modsGrid = el('div', { className: 'yts-mods' });
    MODULES.forEach(m => {
      const cb = el('input', {
        type: 'checkbox',
        'data-mod': m.id,
        onChange: () => {
          state.modules[m.id] = cb.checked;
          saveState();
          applyModuleVisibility();
          if (m.id === 'speed-control' && cb.checked) applySpeed();
          if (m.id === 'quality-pref' && cb.checked) applyMaxQuality(true);
          if (m.id === 'subtitles-helper') {
            lastSubtitlesVideoId = getVideoId();
            setSubtitlesEnabled(cb.checked);
          }
          if (m.id === 'sponsorblock' && cb.checked) {
            currentSponsorVideoId = '';
            runSponsorBlock();
          }
          if (m.id === 'cpu-saver') applyCpuSaver();
          setStatus(m.label + (cb.checked ? ' activé' : ' désactivé'));
        }
      });
      cb.checked = Boolean(state.modules[m.id]);
      modsGrid.appendChild(el('label', { className: 'yts-mod' }, [
        el('span', { text: m.label }),
        cb
      ]));
    });

    const modsCard = el('div', { className: 'yts-card', style: { marginBottom: '0' } }, [
      el('strong', { style: { fontSize: '12px' }, text: 'Modules (8)' }),
      modsGrid
    ]);

    panelEl = el('div', { id: 'yt-suite-panel' }, [headerCard, speedCard, modsCard]);

    dlModalEl = el('div', { id: 'yts-dl-modal' }, [
      el('div', { className: 'yts-modal-box' }, [
        el('strong', { text: 'Télécharger la vidéo actuelle' }),
        el('div', { className: 'yts-sub', text: 'Copie la commande yt-dlp prête avec l’URL de cette vidéo.' }),
        el('button', {
          className: 'yts-btn ok',
          text: 'Copier commande yt-dlp (meilleure qualité)',
          onClick: async () => {
            const cmd = `yt-dlp -f "bv*+ba/b" "${location.href}"`;
            try {
              await navigator.clipboard.writeText(cmd);
              setStatus('Commande yt-dlp copiée !');
            } catch {
              prompt('Copie cette commande :', cmd);
            }
            dlModalEl.classList.remove('open');
          }
        }),
        el('button', {
          className: 'yts-btn',
          text: 'Copier commande audio MP3',
          onClick: async () => {
            const cmd = `yt-dlp -x --audio-format mp3 "${location.href}"`;
            try {
              await navigator.clipboard.writeText(cmd);
              setStatus('Commande MP3 copiée !');
            } catch {
              prompt('Copie cette commande :', cmd);
            }
            dlModalEl.classList.remove('open');
          }
        }),
        el('button', {
          className: 'yts-btn',
          text: 'Fermer',
          onClick: () => dlModalEl.classList.remove('open')
        })
      ])
    ]);

    document.body.append(hostBtn, panelEl, dlModalEl);
    applyModuleVisibility();

    if (typeof GM_registerMenuCommand === 'function') {
      GM_registerMenuCommand('Ouvrir / Fermer YT Suite Hub', () => togglePanel());
    }
  }

  function syncUI() {
    if (!speedRangeEl) return;
    speedRangeEl.value = String(Math.min(5, Math.max(0.25, state.speed)));
    if (speedInputEl) speedInputEl.value = state.speed.toFixed(2);
    panelEl.querySelectorAll('input[data-mod]').forEach(cb => {
      cb.checked = Boolean(state.modules[cb.getAttribute('data-mod')]);
    });
    applyModuleVisibility();
  }

  function togglePanel(force) {
    panelOpen = typeof force === 'boolean' ? force : !panelOpen;
    if (panelEl) panelEl.classList.toggle('open', panelOpen);
    if (panelOpen) startCanvasLoop();
    else stopCanvasLoop();
  }

  document.addEventListener('visibilitychange', applyCpuSaver);
  document.addEventListener('yt-navigate-finish', () => {
    lastQualityVideoId = '';
    lastSubtitlesVideoId = '';
    currentSponsorVideoId = '';
    sponsorSegments = [];
    buildUI();
    applyCpuSaver();
    applySpeed();
    applyMaxQuality(true);
    applySubtitlesHelper(true);
    runSponsorBlock();
  });

  buildUI();
  applyCpuSaver();
})();
