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
const MIN_SONGS_BEFORE_AD = 2;
const MAX_SONGS_BEFORE_AD = 5;

const JINGLES = [
  "assets/musicas/jingles/JingleRadio.mp3"
];

const ANUNCIOS = [
  "assets/musicas/anuncios/01.mp3",
  "assets/musicas/anuncios/02.mp3"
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
    "assets/musicas/tarde/09.mp3"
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
    "assets/musicas/manha/10.mp3"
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
let lastSongSrc = "";
let lastAdSrc = "";
let lastJingleSrc = "";
let isPlayingAd = false;
let isPlayingJingle = false;
let songsPlayedSinceLastAd = 0;
let adBreakStep = 0;
let jingleStep = 0;
let songsTargetForNextAd = getNextAdInterval(0);
let initialSeekDoneForCurrentTrack = false;
let isAdvancingTrack = false;

const trackDurationsCache = new Map();
const cycleOrderCache = new Map();

function getTimePeriod(date = new Date()) {
  const hour = date.getHours();
  if (hour >= 0 && hour < 6) return "madrugada";
  if (hour >= 6 && hour < 12) return "manha";
  if (hour >= 12 && hour < 18) return "tarde";
  return "noite";
}

function applyPeriodTheme(period) {
  if (radioViewport) {
    radioViewport.setAttribute("data-period", period);
  }
}

// =========================================
// CONTADOR DE OUVINTES ATIVOS NO SITE
// =========================================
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
    // Ignora caso storage não esteja disponível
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

// =========================================
// PROGRAMAÇÃO SINCRONIZADA SEM REPETIÇÃO
// =========================================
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

// Sorteia quantas músicas (entre 2 e 5) vão tocar antes do próximo anúncio
function getNextAdInterval(step) {
  const seed = hashStringToSeed(`ad-interval:${STATION_EPOCH_MS}:${step}`);
  const rand = createSeededRandom(seed);
  const span = MAX_SONGS_BEFORE_AD - MIN_SONGS_BEFORE_AD + 1;
  return MIN_SONGS_BEFORE_AD + Math.floor(rand() * span);
}

// Escolhe um anúncio aleatório da pasta musicas/anuncios evitando repetir o último
function pickRandomAd(step) {
  if (!Array.isArray(ANUNCIOS) || ANUNCIOS.length === 0) return "";
  if (ANUNCIOS.length === 1) {
    lastAdSrc = ANUNCIOS[0];
    return ANUNCIOS[0];
  }

  const candidates = ANUNCIOS.filter((src) => src !== lastAdSrc);
  const pool = candidates.length > 0 ? candidates : ANUNCIOS;
  const seed = hashStringToSeed(`ad-pick:${STATION_EPOCH_MS}:${step}:${Date.now()}`);
  const rand = createSeededRandom(seed);
  const chosen = pool[Math.floor(rand() * pool.length)];
  lastAdSrc = chosen;
  return chosen;
}

// Escolhe um jingle aleatório da pasta musicas/jingles evitando repetir o último
function pickRandomJingle(period, step) {
  if (!Array.isArray(JINGLES) || JINGLES.length === 0) return "";
  if (JINGLES.length === 1) {
    lastJingleSrc = JINGLES[0];
    return JINGLES[0];
  }

  const candidates = JINGLES.filter((src) => src !== lastJingleSrc);
  const pool = candidates.length > 0 ? candidates : JINGLES;
  const seed = hashStringToSeed(`jingle-pick:${STATION_EPOCH_MS}:${period}:${step}:${Date.now()}`);
  const rand = createSeededRandom(seed);
  const chosen = pool[Math.floor(rand() * pool.length)];
  lastJingleSrc = chosen;
  return chosen;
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

function getTrackDurationSec(src) {
  const cached = trackDurationsCache.get(src);
  if (cached && cached > 0) return cached;
  return FALLBACK_TRACK_DURATION_SECONDS;
}

function getLiveScheduleState(period, nowMs = Date.now()) {
  const tracks = PLAYLISTS[period] || [];
  if (tracks.length === 0) {
    return { trackSrc: "", offsetSec: 0, globalTrackIndex: 0 };
  }

  const elapsedSec = Math.max(0, (nowMs - STATION_EPOCH_MS) / 1000);

  if (tracks.length === 1) {
    const dur = getTrackDurationSec(tracks[0]);
    return {
      trackSrc: tracks[0],
      offsetSec: elapsedSec % dur,
      globalTrackIndex: Math.floor(elapsedSec / dur)
    };
  }

  let avgTrackDur = 0;
  for (let i = 0; i < tracks.length; i++) {
    avgTrackDur += getTrackDurationSec(tracks[i]);
  }
  avgTrackDur = Math.max(1, avgTrackDur / tracks.length);
  const cycleDurEstimate = avgTrackDur * tracks.length;

  let cycleIndex = Math.max(0, Math.floor(elapsedSec / cycleDurEstimate) - 1);
  let cursorSec = cycleIndex * cycleDurEstimate;
  let prevLastTrack = "";

  if (cycleIndex > 0) {
    const beforeCycle = buildCycleOrder(tracks, period, cycleIndex - 1, "");
    prevLastTrack = beforeCycle[beforeCycle.length - 1] || "";
  }

  if (cursorSec > elapsedSec) {
    cycleIndex = 0;
    cursorSec = 0;
    prevLastTrack = "";
  }

  let guard = 0;
  while (guard < 5000) {
    const cycleOrder = buildCycleOrder(tracks, period, cycleIndex, prevLastTrack);

    for (let posInCycle = 0; posInCycle < cycleOrder.length; posInCycle++) {
      const candidateSrc = cycleOrder[posInCycle];
      const dur = getTrackDurationSec(candidateSrc);
      const globalTrackIndex = cycleIndex * tracks.length + posInCycle;

      if (cursorSec + dur > elapsedSec) {
        return {
          trackSrc: candidateSrc,
          offsetSec: Math.max(0, elapsedSec - cursorSec),
          globalTrackIndex
        };
      }

      cursorSec += dur;
    }

    prevLastTrack = cycleOrder[cycleOrder.length - 1] || "";
    cycleIndex += 1;
    guard += 1;
  }

  return { trackSrc: tracks[0], offsetSec: 0, globalTrackIndex: 0 };
}

function getNextNonRepeatingTrack(period, currentSrc) {
  const tracks = PLAYLISTS[period] || [];
  if (tracks.length === 0) return "";
  if (tracks.length === 1) return tracks[0];

  const liveState = getLiveScheduleState(period);
  if (liveState.trackSrc && liveState.trackSrc !== currentSrc) {
    return liveState.trackSrc;
  }

  const idx = tracks.indexOf(currentSrc);
  if (idx >= 0) {
    return tracks[(idx + 1) % tracks.length];
  }
  return tracks[0];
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

function loadTrack(src, startOffsetSec = 0, autoplay = false, options = {}) {
  const { isAd = false, isJingle = false } = options;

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

  currentTrackSrc = src;
  isPlayingAd = isAd;
  isPlayingJingle = isJingle;
  if (!isAd && !isJingle) {
    lastSongSrc = src;
  }

  initialSeekDoneForCurrentTrack = startOffsetSec <= 0.05;
  musicAudio.src = src;
  musicAudio.load();
  updateAudioMix();

  if (autoplay && isPlaying) {
    musicAudio.play().catch((err) => {
      console.warn("Não foi possível reproduzir o áudio:", src, err);
    });
  }
}

function enterPeriodProgram(periodNow, autoplay) {
  const tracks = PLAYLISTS[periodNow] || [];
  if (tracks.length === 0) {
    loadTrack("", 0, false, { isAd: false, isJingle: false });
    updateTunerUI();
    return;
  }

  const liveState = getLiveScheduleState(periodNow);
  const chosenTrack = liveState.trackSrc || tracks[0];
  loadTrack(chosenTrack, liveState.offsetSec, autoplay, { isAd: false, isJingle: false });
  updateTunerUI();
}

function syncSchedule(options = { reason: "init" }) {
  const { reason = "init" } = options;
  const periodNow = getTimePeriod();
  currentPeriod = periodNow;
  applyPeriodTheme(periodNow);

  if (isPlaying && radioLoopAudio.paused) {
    if (realLoopDuration > 0 && (reason === "start" || reason === "period")) {
      const expectedLoop = getLiveLoopPosition();
      radioLoopAudio.currentTime = expectedLoop < realLoopDuration - 0.05 ? expectedLoop : 0;
    }
    radioLoopAudio.play().catch(() => {});
  }

  const tracks = PLAYLISTS[periodNow] || [];
  if (tracks.length === 0 && reason !== "period") {
    songsPlayedSinceLastAd = 0;
    loadTrack("", 0, false, { isAd: false, isJingle: false });
    updateTunerUI();
    return;
  }

  const hasActiveLoadedTrack = Boolean(currentTrackSrc) && Boolean(musicAudio.getAttribute("src"));
  if (
    hasActiveLoadedTrack &&
    reason !== "start" &&
    reason !== "ended" &&
    reason !== "period"
  ) {
    updateAudioMix();
    if (isPlaying && musicAudio.paused) {
      musicAudio.play().catch(() => {});
    }
    return;
  }

  if (reason === "period") {
    songsPlayedSinceLastAd = 0;
    updateTunerUI();

    if (JINGLES.length > 0) {
      jingleStep += 1;
      const jingleSrc = pickRandomJingle(periodNow, jingleStep);
      if (jingleSrc) {
        loadTrack(jingleSrc, 0, isPlaying, { isAd: false, isJingle: true });
        return;
      }
    }

    enterPeriodProgram(periodNow, isPlaying);
    return;
  }

  if (reason === "ended") {
    if (isPlayingJingle) {
      enterPeriodProgram(periodNow, isPlaying);
      return;
    }

    if (isPlayingAd) {
      songsPlayedSinceLastAd = 0;
      adBreakStep += 1;
      songsTargetForNextAd = getNextAdInterval(adBreakStep);

      const nextSong = getNextNonRepeatingTrack(periodNow, lastSongSrc);
      loadTrack(nextSong, 0, isPlaying, { isAd: false, isJingle: false });
      updateTunerUI();
      return;
    }

    songsPlayedSinceLastAd += 1;
    if (songsPlayedSinceLastAd >= songsTargetForNextAd && ANUNCIOS.length > 0) {
      const adSrc = pickRandomAd(adBreakStep);
      if (adSrc) {
        loadTrack(adSrc, 0, isPlaying, { isAd: true, isJingle: false });
        updateTunerUI();
        return;
      }
    }

    const nextTrack = getNextNonRepeatingTrack(periodNow, currentTrackSrc);
    loadTrack(nextTrack, 0, isPlaying, { isAd: false, isJingle: false });
    updateTunerUI();
    return;
  }

  const liveState = getLiveScheduleState(periodNow);
  const chosenTrack = liveState.trackSrc || tracks[0];

  if (chosenTrack === currentTrackSrc && hasActiveLoadedTrack && !musicAudio.paused && reason !== "start") {
    updateAudioMix();
    return;
  }

  loadTrack(chosenTrack, liveState.offsetSec, isPlaying, { isAd: false, isJingle: false });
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
  radioLoopAudio.play().catch((err) => console.warn("Erro ao reiniciar loop:", err));
});

musicAudio.addEventListener("loadedmetadata", () => {
  if (
    musicAudio.duration &&
    !isNaN(musicAudio.duration) &&
    isFinite(musicAudio.duration) &&
    currentTrackSrc &&
    !isPlayingAd &&
    !isPlayingJingle
  ) {
    trackDurationsCache.set(currentTrackSrc, musicAudio.duration);
  }

  if (!initialSeekDoneForCurrentTrack && !isPlayingAd && !isPlayingJingle && musicAudio.duration > 0) {
    const liveState = getLiveScheduleState(getTimePeriod());
    if (liveState.trackSrc === currentTrackSrc) {
      const safeOffset = Math.min(liveState.offsetSec, Math.max(0, musicAudio.duration - 0.5));
      musicAudio.currentTime = safeOffset;
    }
    initialSeekDoneForCurrentTrack = true;
  }
});

musicAudio.addEventListener("ended", () => {
  if (!isPlaying || isAdvancingTrack) return;
  isAdvancingTrack = true;
  try {
    syncSchedule({ reason: "ended" });
  } finally {
    isAdvancingTrack = false;
  }
});

musicAudio.addEventListener("error", () => {
  if (!currentTrackSrc || isAdvancingTrack) return;
  console.warn("Falha ao carregar áudio, avançando para próxima faixa:", currentTrackSrc);
  const failedSrc = currentTrackSrc;
  const wasAd = isPlayingAd;
  const wasJingle = isPlayingJingle;
  isAdvancingTrack = true;
  try {
    if (wasJingle) {
      enterPeriodProgram(getTimePeriod(), isPlaying);
    } else if (wasAd) {
      songsPlayedSinceLastAd = 0;
      adBreakStep += 1;
      songsTargetForNextAd = getNextAdInterval(adBreakStep);
      const nextSong = getNextNonRepeatingTrack(getTimePeriod(), lastSongSrc);
      loadTrack(nextSong, 0, isPlaying, { isAd: false, isJingle: false });
    } else {
      const nextTrack = getNextNonRepeatingTrack(getTimePeriod(), failedSrc);
      if (nextTrack && nextTrack !== failedSrc) {
        loadTrack(nextTrack, 0, isPlaying, { isAd: false, isJingle: false });
      } else {
        loadTrack("", 0, false, { isAd: false, isJingle: false });
      }
    }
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

  syncSchedule({ reason: "start" });

  const playLoopPromise = radioLoopAudio.play();
  const playMusicPromise = currentTrackSrc ? musicAudio.play() : Promise.resolve();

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
  radioLoopAudio.pause();
  musicAudio.pause();
  isPlaying = false;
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
  const periodNow = getTimePeriod();
  if (periodNow !== currentPeriod) {
    syncSchedule({ reason: "period" });
  }
}, 10000);

setInterval(heartbeatPresence, 2000);

document.addEventListener("visibilitychange", () => {
  if (!document.hidden && isPlaying) {
    if (radioLoopAudio.paused) {
      radioLoopAudio.play().catch(() => {});
    }
    if (currentTrackSrc && musicAudio.paused) {
      musicAudio.play().catch(() => {});
    }
  }
  heartbeatPresence();
});

applyPeriodTheme(currentPeriod);
syncSchedule({ reason: "init" });
updateTunerUI();
heartbeatPresence();