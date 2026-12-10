const radioViewport = document.querySelector(".radio-viewport");
const radioLoopAudio = document.getElementById("radio-audio");
const musicAudio = document.getElementById("music-audio");
const btnPower = document.getElementById("btn-power");
const volumeSlider = document.getElementById("volume-slider");
const tunerSlider = document.getElementById("tuner-slider");
const tunerNeedle = document.getElementById("tuner-needle");
const freqReadout = document.getElementById("freq-readout");
const signalStatus = document.getElementById("signal-status");
const dialHud = document.querySelector(".dial-hud");
const listenersCountEl = document.getElementById("listeners-count");
const TARGET_FREQ = 740;
const MIN_FREQ = Number(tunerSlider.min);
const MAX_FREQ = Number(tunerSlider.max);
const STATION_EPOCH_MS = Date.parse("2026-01-01T00:00:00Z");
const FALLBACK_TRACK_DURATION_SECONDS = 180;
const FALLBACK_AD_DURATION_SECONDS = 25;
const FALLBACK_JINGLE_DURATION_SECONDS = 12;
const MIN_SONGS_BEFORE_AD = 2;
const MAX_SONGS_BEFORE_AD = 5;

const JINGLES = [
  "assets/musicas/jingles/JingleRadio.mp3"
];

const ANUNCIOS = [
  "assets/musicas/anuncios/01.mp3",
  "assets/musicas/anuncios/02.mp3",
  "assets/musicas/anuncios/03.mp3"
];

const PLAYLISTS = {
  madrugada: [],
  manha: [
    "assets/musicas/manha/01.mp3",
    "assets/musicas/manha/02.mp3",
    "assets/musicas/manha/03.mp3",
    "assets/musicas/manha/04.mp3",
    "assets/musicas/manha/05.mp3",
    "assets/musicas/manha/06.mp3",
    "assets/musicas/manha/07.mp3",
    "assets/musicas/manha/08.mp3",
    "assets/musicas/manha/09.mp3",
    "assets/musicas/manha/10.mp3",
    "assets/musicas/manha/11.mp3",
    "assets/musicas/manha/12.mp3"
  ],
  tarde: [
    "assets/musicas/tarde/01.mp3",
    "assets/musicas/tarde/02.mp3",
    "assets/musicas/tarde/03.mp3",
    "assets/musicas/tarde/04.mp3",
    "assets/musicas/tarde/05.mp3",
    "assets/musicas/tarde/06.mp3",
    "assets/musicas/tarde/07.mp3",
    "assets/musicas/tarde/08.mp3",
    "assets/musicas/tarde/09.mp3",
    "assets/musicas/tarde/10.mp3"
  ],
  noite: [
    "assets/musicas/noite/01.mp3",
    "assets/musicas/noite/02.mp3",
    "assets/musicas/noite/03.mp3",
    "assets/musicas/noite/04.mp3",
    "assets/musicas/noite/05.mp3",
    "assets/musicas/noite/06.mp3",
    "assets/musicas/noite/07.mp3",
    "assets/musicas/noite/08.mp3",
    "assets/musicas/noite/09.mp3",
    "assets/musicas/noite/10.mp3",
    "assets/musicas/noite/11.mp3",
    "assets/musicas/noite/12.mp3",
    "assets/musicas/noite/13.mp3",
    "assets/musicas/noite/14.mp3",
    "assets/musicas/noite/natal_01.mp3",
    "assets/musicas/noite/natal_02.mp3"
  ]
};

const PERIOD_LABELS = {
  madrugada: "MADRUGADA",
  manha: "MANHÃ",
  tarde: "TARDE",
  noite: "NOITE"
};

let isPlaying = false;
let realLoopDuration = 0;
let currentPeriod = getTimePeriod();
let currentTrackSrc = "";
let isPlayingAd = false;
let isPlayingJingle = false;
let initialSeekDoneForCurrentTrack = false;
let isAdvancingTrack = false;
let musicLoadToken = 0;

const trackDurationsCache = new Map();
const cycleOrderCache = new Map();

function getTimePeriod(date = new Date()) {
  const hour = date.getHours();
  if (hour >= 0 && hour < 6) return "madrugada";
  if (hour >= 6 && hour < 12) return "manha";
  if (hour >= 12 && hour < 18) return "tarde";
  return "noite";
}

function getPeriodStartMs(date = new Date()) {
  const start = new Date(date.getTime());
  const hour = start.getHours();
  let startHour = 0;
  if (hour >= 0 && hour < 6) startHour = 0;
  else if (hour >= 6 && hour < 12) startHour = 6;
  else if (hour >= 12 && hour < 18) startHour = 12;
  else startHour = 18;
  start.setHours(startHour, 0, 0, 0);
  return start.getTime();
}

function applyPeriodTheme(period) {
  if (radioViewport) {
    radioViewport.setAttribute("data-period", period);
  }
}

const PRESENCE_STORAGE_KEY = "nationwars_krieg_radio_active_tabs_v2";
const PRESENCE_TTL_MS = 5000;
const tabId = `tab_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
const stationChannel = typeof BroadcastChannel !== "undefined"
  ? new BroadcastChannel("nationwars_krieg_radio_listeners_v2")
  : null;

let externalListenersCount = null;

function readStoredTabs() {
  try {
    const raw = localStorage.getItem(PRESENCE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (_) {
    return {};
  }
}

function writeStoredTabs(tabsMap) {
  try {
    localStorage.setItem(PRESENCE_STORAGE_KEY, JSON.stringify(tabsMap));
  } catch (_) {
  }
}

function pruneAndCountTabs(nowMs = Date.now(), includeSelf = true) {
  const rawTabs = readStoredTabs();
  if (includeSelf) {
    rawTabs[tabId] = nowMs;
  }

  const cleaned = {};
  let count = 0;

  for (const [id, lastSeen] of Object.entries(rawTabs)) {
    if (typeof lastSeen === "number" && nowMs - lastSeen <= PRESENCE_TTL_MS) {
      cleaned[id] = lastSeen;
      count += 1;
    }
  }

  writeStoredTabs(cleaned);
  return Math.max(includeSelf ? 1 : 0, count);
}

function setExternalListenersCount(count) {
  externalListenersCount = typeof count === "number" && count >= 0
    ? Math.floor(count)
    : null;
  updateListenersDisplay();
}

function updateListenersDisplay() {
  if (!listenersCountEl) return;
  const total = externalListenersCount !== null
    ? externalListenersCount
    : pruneAndCountTabs(Date.now(), true);
  listenersCountEl.textContent = String(Math.max(1, total));
}

function heartbeatPresence() {
  pruneAndCountTabs(Date.now(), true);
  if (stationChannel) {
    stationChannel.postMessage({ type: "ping", tabId, ts: Date.now() });
  }
  updateListenersDisplay();
}

function removePresence() {
  const tabs = readStoredTabs();
  delete tabs[tabId];
  writeStoredTabs(tabs);
  if (stationChannel) {
    stationChannel.postMessage({ type: "bye", tabId });
  }
  updateListenersDisplay();
}

if (stationChannel) {
  stationChannel.addEventListener("message", (event) => {
    const msg = event.data;
    if (!msg || !msg.tabId || msg.tabId === tabId) return;
    if (msg.type === "bye") {
      const tabs = readStoredTabs();
      delete tabs[msg.tabId];
      writeStoredTabs(tabs);
    }
    updateListenersDisplay();
  });
}

window.addEventListener("storage", (event) => {
  if (event.key === PRESENCE_STORAGE_KEY) {
    updateListenersDisplay();
  }
});

window.addEventListener("beforeunload", removePresence);
window.addEventListener("pagehide", removePresence);

function createSeededRandom(seed) {
  let state = seed >>> 0;
  return function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashStringToSeed(str) {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function getNextAdInterval(period, step) {
  const seed = hashStringToSeed(`ad-interval:${STATION_EPOCH_MS}:${period}:${step}`);
  const rand = createSeededRandom(seed);
  const span = MAX_SONGS_BEFORE_AD - MIN_SONGS_BEFORE_AD + 1;
  return MIN_SONGS_BEFORE_AD + Math.floor(rand() * span);
}

function pickDeterministicAd(period, step, lastAdSrc) {
  if (!Array.isArray(ANUNCIOS) || ANUNCIOS.length === 0) return "";
  if (ANUNCIOS.length === 1) return ANUNCIOS[0];

  const candidates = ANUNCIOS.filter((src) => src !== lastAdSrc);
  const pool = candidates.length > 0 ? candidates : ANUNCIOS;
  const seed = hashStringToSeed(`ad-pick:${STATION_EPOCH_MS}:${period}:${step}`);
  const rand = createSeededRandom(seed);
  return pool[Math.floor(rand() * pool.length)];
}

function pickDeterministicJingle(period, periodStartMs) {
  if (!Array.isArray(JINGLES) || JINGLES.length === 0) return "";
  if (JINGLES.length === 1) return JINGLES[0];

  const seed = hashStringToSeed(`jingle-pick:${STATION_EPOCH_MS}:${period}:${periodStartMs}`);
  const rand = createSeededRandom(seed);
  return JINGLES[Math.floor(rand() * JINGLES.length)];
}

function buildCycleOrder(tracks, period, cycleIndex, prevLastTrack = "") {
  const cacheKey = `${period}:${cycleIndex}:${prevLastTrack}`;
  if (cycleOrderCache.has(cacheKey)) {
    return cycleOrderCache.get(cacheKey);
  }

  const n = tracks.length;
  if (n === 0) return [];
  if (n === 1) {
    const single = [tracks[0]];
    cycleOrderCache.set(cacheKey, single);
    return single;
  }

  const seed = hashStringToSeed(`${period}:${STATION_EPOCH_MS}:cycle:${cycleIndex}`);
  const rand = createSeededRandom(seed);
  const order = tracks.slice();

  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const temp = order[i];
    order[i] = order[j];
    order[j] = temp;
  }

  if (prevLastTrack && order[0] === prevLastTrack) {
    const swapIdx = 1 + Math.floor(rand() * (n - 1));
    const temp = order[0];
    order[0] = order[swapIdx];
    order[swapIdx] = temp;
  }

  cycleOrderCache.set(cacheKey, order);
  return order;
}

function getItemDurationSec(src, kind = "song") {
  const cached = trackDurationsCache.get(src);
  if (cached && cached > 0) return cached;
  if (kind === "ad") return FALLBACK_AD_DURATION_SECONDS;
  if (kind === "jingle") return FALLBACK_JINGLE_DURATION_SECONDS;
  return FALLBACK_TRACK_DURATION_SECONDS;
}

function preloadAllDurations() {
  const allSources = [
    ...JINGLES,
    ...ANUNCIOS,
    ...PLAYLISTS.madrugada,
    ...PLAYLISTS.manha,
    ...PLAYLISTS.tarde,
    ...PLAYLISTS.noite
  ];
  const uniqueSources = Array.from(new Set(allSources));

  for (let i = 0; i < uniqueSources.length; i++) {
    const src = uniqueSources[i];
    if (!src || trackDurationsCache.has(src)) continue;
    const probe = new Audio();
    probe.preload = "metadata";
    probe.src = src;
    probe.addEventListener("loadedmetadata", () => {
      if (probe.duration && !isNaN(probe.duration) && isFinite(probe.duration)) {
        trackDurationsCache.set(src, probe.duration);
        if (isPlaying) {
          syncToLiveClock();
        }
      }
    }, { once: true });
  }
}

function getLiveBroadcastState(nowMs = Date.now()) {
  const nowDate = new Date(nowMs);
  const period = getTimePeriod(nowDate);
  const periodStartMs = getPeriodStartMs(nowDate);
  const elapsedInPeriodSec = Math.max(0, (nowMs - periodStartMs) / 1000);
  let cursorSec = 0;

  if (JINGLES.length > 0) {
    const jingleSrc = pickDeterministicJingle(period, periodStartMs);
    const jingleDur = getItemDurationSec(jingleSrc, "jingle");
    if (elapsedInPeriodSec < jingleDur) {
      return {
        period,
        trackSrc: jingleSrc,
        offsetSec: elapsedInPeriodSec,
        isAd: false,
        isJingle: true
      };
    }
    cursorSec += jingleDur;
  }

  const tracks = PLAYLISTS[period] || [];
  if (tracks.length === 0) {
    return {
      period,
      trackSrc: "",
      offsetSec: 0,
      isAd: false,
      isJingle: false
    };
  }

  const epochSecBeforePeriod = Math.max(0, (periodStartMs - STATION_EPOCH_MS) / 1000);
  let avgTrackDur = 0;
  for (let i = 0; i < tracks.length; i++) {
    avgTrackDur += getItemDurationSec(tracks[i], "song");
  }
  avgTrackDur = Math.max(1, avgTrackDur / tracks.length);

  let cycleIndex = Math.floor(epochSecBeforePeriod / (avgTrackDur * tracks.length));
  let prevLastTrack = "";
  if (cycleIndex > 0) {
    const prevCycle = buildCycleOrder(tracks, period, cycleIndex - 1, "");
    prevLastTrack = prevCycle[prevCycle.length - 1] || "";
  }

  let songsSinceAd = 0;
  let adStep = Math.floor(epochSecBeforePeriod / (avgTrackDur * 3.5));
  let targetSongsForAd = getNextAdInterval(period, adStep);
  let lastAdSrc = "";

  let guard = 0;
  while (guard < 2000) {
    const cycleOrder = buildCycleOrder(tracks, period, cycleIndex, prevLastTrack);

    for (let pos = 0; pos < cycleOrder.length; pos++) {
      const songSrc = cycleOrder[pos];
      const songDur = getItemDurationSec(songSrc, "song");

      if (cursorSec + songDur > elapsedInPeriodSec) {
        return {
          period,
          trackSrc: songSrc,
          offsetSec: Math.max(0, elapsedInPeriodSec - cursorSec),
          isAd: false,
          isJingle: false
        };
      }

      cursorSec += songDur;
      songsSinceAd += 1;

      if (songsSinceAd >= targetSongsForAd && ANUNCIOS.length > 0) {
        const adSrc = pickDeterministicAd(period, adStep, lastAdSrc);
        const adDur = getItemDurationSec(adSrc, "ad");

        if (cursorSec + adDur > elapsedInPeriodSec) {
          return {
            period,
            trackSrc: adSrc,
            offsetSec: Math.max(0, elapsedInPeriodSec - cursorSec),
            isAd: true,
            isJingle: false
          };
        }

        cursorSec += adDur;
        lastAdSrc = adSrc;
        songsSinceAd = 0;
        adStep += 1;
        targetSongsForAd = getNextAdInterval(period, adStep);
      }
    }

    prevLastTrack = cycleOrder[cycleOrder.length - 1] || "";
    cycleIndex += 1;
    guard += 1;
  }

  return {
    period,
    trackSrc: tracks[0],
    offsetSec: 0,
    isAd: false,
    isJingle: false
  };
}

function getMusicClarity(freq) {
  const diff = Math.abs(freq - TARGET_FREQ);
  if (diff <= 15) return 1;
  if (diff >= 110) return 0;
  return Number((1 - (diff - 15) / 95).toFixed(3));
}

function getStaticLevel(freq, hasMusicTrack) {
  if (!hasMusicTrack) return 1;
  const diff = Math.abs(freq - TARGET_FREQ);
  if (diff <= 15) return 0.08;
  if (diff >= 110) return 1;
  return Number((0.08 + ((diff - 15) / 95) * 0.92).toFixed(3));
}

function updateAudioMix() {
  const baseVolume = Number(volumeSlider.value);
  const freq = Number(tunerSlider.value);
  const hasMusicTrack = Boolean(currentTrackSrc);

  const musicMix = hasMusicTrack ? getMusicClarity(freq) : 0;
  const staticMix = getStaticLevel(freq, hasMusicTrack);

  musicAudio.volume = Math.max(0, Math.min(1, baseVolume * musicMix));
  radioLoopAudio.volume = Math.max(0, Math.min(1, baseVolume * staticMix));
}

function getLiveLoopPosition() {
  if (!realLoopDuration || isNaN(realLoopDuration) || realLoopDuration <= 0) return 0;
  const elapsedSeconds = Math.max(0, (Date.now() - STATION_EPOCH_MS) / 1000);
  return elapsedSeconds % realLoopDuration;
}

function seekMusicToOffset(offsetSec) {
  if (!musicAudio.duration || isNaN(musicAudio.duration) || !isFinite(musicAudio.duration) || musicAudio.duration <= 0) {
    return false;
  }
  const safeOffset = Math.min(Math.max(0, offsetSec), Math.max(0, musicAudio.duration - 0.35));
  if (Math.abs(musicAudio.currentTime - safeOffset) > 0.45) {
    musicAudio.currentTime = safeOffset;
  }
  initialSeekDoneForCurrentTrack = true;
  return true;
}

function triggerMusicPlay(src, token) {
  if (!isPlaying || !currentTrackSrc || token !== musicLoadToken) return;
  if (!musicAudio.paused) return;

  const playPromise = musicAudio.play();
  if (playPromise && typeof playPromise.catch === "function") {
    playPromise.catch((err) => {
      if (token !== musicLoadToken || (err && err.name === "AbortError")) {
        return;
      }
      console.warn("Não foi possível reproduzir o áudio:", src, err);
    });
  }
}

function loadTrack(src, startOffsetSec = 0, autoplay = false, options = {}) {
  const { isAd = false, isJingle = false } = options;
  const token = ++musicLoadToken;

  if (!src) {
    currentTrackSrc = "";
    isPlayingAd = false;
    isPlayingJingle = false;
    initialSeekDoneForCurrentTrack = false;
    musicAudio.pause();
    musicAudio.removeAttribute("src");
    musicAudio.load();
    updateAudioMix();
    return;
  }

  const sameSrcAlreadyLoaded = currentTrackSrc === src && Boolean(musicAudio.getAttribute("src"));

  currentTrackSrc = src;
  isPlayingAd = isAd;
  isPlayingJingle = isJingle;

  if (sameSrcAlreadyLoaded) {
    initialSeekDoneForCurrentTrack = seekMusicToOffset(startOffsetSec);
    if (!initialSeekDoneForCurrentTrack) {
      musicAudio.currentTime = Math.max(0, startOffsetSec);
      initialSeekDoneForCurrentTrack = true;
    }
    updateAudioMix();
    if (autoplay && isPlaying) {
      triggerMusicPlay(src, token);
    }
    return;
  }

  initialSeekDoneForCurrentTrack = false;
  musicAudio.src = src;
  musicAudio.load();
  updateAudioMix();

  if (autoplay && isPlaying) {
    triggerMusicPlay(src, token);
  }
}

function syncToLiveClock(forceSeek = false) {
  const live = getLiveBroadcastState(Date.now());
  const periodChanged = live.period !== currentPeriod;
  const enteredJingle = live.isJingle && !isPlayingJingle;

  currentPeriod = live.period;
  applyPeriodTheme(live.period);

  if (!live.trackSrc) {
    loadTrack("", 0, false, { isAd: false, isJingle: false });
    updateTunerUI();
    return;
  }

  const sameTrack =
    live.trackSrc === currentTrackSrc &&
    Boolean(musicAudio.getAttribute("src")) &&
    !periodChanged &&
    !enteredJingle;

  if (sameTrack) {
    isPlayingAd = live.isAd;
    isPlayingJingle = live.isJingle;
    if (forceSeek || !initialSeekDoneForCurrentTrack) {
      seekMusicToOffset(live.offsetSec);
    } else if (musicAudio.duration > 0 && Math.abs(musicAudio.currentTime - live.offsetSec) > 1.5) {
      seekMusicToOffset(live.offsetSec);
    }
    updateAudioMix();
    if (isPlaying && musicAudio.paused) {
      triggerMusicPlay(live.trackSrc, musicLoadToken);
    }
  } else {
    initialSeekDoneForCurrentTrack = false;
    loadTrack(live.trackSrc, live.offsetSec, isPlaying, {
      isAd: live.isAd,
      isJingle: live.isJingle
    });
  }

  updateTunerUI();
}

function updateTunerUI() {
  const freq = Number(tunerSlider.value);
  const percent = ((freq - MIN_FREQ) / (MAX_FREQ - MIN_FREQ)) * 100;
  const diff = Math.abs(freq - TARGET_FREQ);
  const periodLabel = PERIOD_LABELS[currentPeriod] || "MADRUGADA";

  tunerNeedle.style.left = `${percent}%`;
  freqReadout.textContent = `AM • ${freq} kHz • ${periodLabel}`;

  if (diff <= 15) {
    signalStatus.textContent = "SINAL FIRME";
    signalStatus.classList.remove("weak");
    dialHud.classList.remove("off-station");
  } else if (diff <= 65) {
    signalStatus.textContent = "INTERFERÊNCIA";
    signalStatus.classList.add("weak");
    dialHud.classList.add("off-station");
  } else {
    signalStatus.textContent = "FORA DE SINTONIA";
    signalStatus.classList.add("weak");
    dialHud.classList.add("off-station");
  }

  updateAudioMix();
}

radioLoopAudio.addEventListener("loadedmetadata", () => {
  if (radioLoopAudio.duration && !isNaN(radioLoopAudio.duration) && isFinite(radioLoopAudio.duration)) {
    realLoopDuration = radioLoopAudio.duration;
    if (isPlaying) {
      const expectedLoop = getLiveLoopPosition();
      radioLoopAudio.currentTime = expectedLoop < realLoopDuration - 0.05 ? expectedLoop : 0;
    }
  }
});

radioLoopAudio.addEventListener("ended", () => {
  if (!isPlaying) return;
  if (realLoopDuration > 0) {
    const expectedLoop = getLiveLoopPosition();
    radioLoopAudio.currentTime = expectedLoop < realLoopDuration - 0.05 ? expectedLoop : 0;
  } else {
    radioLoopAudio.currentTime = 0;
  }
  radioLoopAudio.play().catch((err) => {
    if (err && err.name === "AbortError") return;
    console.warn("Erro ao reiniciar loop:", err);
  });
});

musicAudio.addEventListener("loadedmetadata", () => {
  if (
    musicAudio.duration &&
    !isNaN(musicAudio.duration) &&
    isFinite(musicAudio.duration) &&
    currentTrackSrc
  ) {
    trackDurationsCache.set(currentTrackSrc, musicAudio.duration);
  }

  if (!initialSeekDoneForCurrentTrack && musicAudio.duration > 0) {
    const live = getLiveBroadcastState(Date.now());
    if (live.trackSrc === currentTrackSrc) {
      seekMusicToOffset(live.offsetSec);
      if (isPlaying && musicAudio.paused) {
        triggerMusicPlay(currentTrackSrc, musicLoadToken);
      }
    } else {
      syncToLiveClock(true);
    }
  }
});

musicAudio.addEventListener("ended", () => {
  if (!isPlaying || isAdvancingTrack) return;
  isAdvancingTrack = true;
  try {
    syncToLiveClock(true);
  } finally {
    isAdvancingTrack = false;
  }
});

musicAudio.addEventListener("error", () => {
  if (!currentTrackSrc || isAdvancingTrack) return;
  console.warn("Falha ao carregar áudio, avançando para próxima faixa:", currentTrackSrc);
  isAdvancingTrack = true;
  try {
    syncToLiveClock(true);
  } finally {
    isAdvancingTrack = false;
  }
});

function startSyncedRadio() {
  isPlaying = true;
  btnPower.textContent = "❚❚ DESLIGAR";
  btnPower.classList.add("playing");

  if (!realLoopDuration && radioLoopAudio.duration && !isNaN(radioLoopAudio.duration) && isFinite(radioLoopAudio.duration)) {
    realLoopDuration = radioLoopAudio.duration;
  }

  if (realLoopDuration > 0) {
    const expectedLoop = getLiveLoopPosition();
    radioLoopAudio.currentTime = expectedLoop < realLoopDuration - 0.05 ? expectedLoop : 0;
  }

  syncToLiveClock(true);

  const tokenAtStart = musicLoadToken;
  const playLoopPromise = radioLoopAudio.play();
  const playMusicPromise = currentTrackSrc
    ? musicAudio.play().catch((err) => {
        if (tokenAtStart !== musicLoadToken || (err && err.name === "AbortError")) {
          return Promise.resolve();
        }
        return Promise.reject(err);
      })
    : Promise.resolve();

  Promise.allSettled([playLoopPromise, playMusicPromise]).then(([loopRes]) => {
    if (loopRes.status !== "fulfilled") {
      isPlaying = false;
      btnPower.textContent = "▶ SINTONIZAR";
      btnPower.classList.remove("playing");
      console.warn("Clique em SINTONIZAR para liberar o áudio:", loopRes.reason);
    }
  });
}

function stopRadio() {
  musicLoadToken += 1;
  radioLoopAudio.pause();
  musicAudio.pause();
  isPlaying = false;
  isPlayingJingle = false;
  isPlayingAd = false;
  initialSeekDoneForCurrentTrack = false;
  btnPower.textContent = "▶ SINTONIZAR";
  btnPower.classList.remove("playing");
}

btnPower.addEventListener("click", () => {
  if (!isPlaying) {
    startSyncedRadio();
  } else {
    stopRadio();
  }
});

tunerSlider.addEventListener("input", updateTunerUI);
volumeSlider.addEventListener("input", updateAudioMix);

setInterval(() => {
  if (isPlaying) {
    syncToLiveClock(false);
  } else {
    const periodNow = getTimePeriod();
    if (periodNow !== currentPeriod) {
      currentPeriod = periodNow;
      applyPeriodTheme(periodNow);
      updateTunerUI();
    }
  }
}, 2500);

setInterval(heartbeatPresence, 2000);

document.addEventListener("visibilitychange", () => {
  if (!document.hidden && isPlaying) {
    if (radioLoopAudio.paused) {
      radioLoopAudio.play().catch(() => {});
    }
    syncToLiveClock(true);
  }
  heartbeatPresence();
});

preloadAllDurations();
applyPeriodTheme(currentPeriod);
updateTunerUI();
heartbeatPresence();