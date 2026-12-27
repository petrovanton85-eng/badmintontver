(function () {
  "use strict";

  const STORAGE_KEY = "badminton_3leagues_v1";
  const ONLINE_CFG_KEY = "badminton_3leagues_online_v1";
  const CLIENT_ID = `cli_${Math.random().toString(36).slice(2, 10)}`;

  const GAME_FORMATS = {
    "21x3": { id: "21x3", label: "21×3", fullLabel: "21×3 (до 2 побед)", bestOf: 3, targetPoints: 21 },
    "15x3": { id: "15x3", label: "15×3", fullLabel: "15×3 (до 2 побед)", bestOf: 3, targetPoints: 15 },
    "30x1": { id: "30x1", label: "1 до 30", fullLabel: "1 гейм до 30", bestOf: 1, targetPoints: 30 }
  };

  function getFormatSpec(formatId) {
    return GAME_FORMATS[formatId] || GAME_FORMATS["21x3"];
  }

  function getGroupFormatId(leagueId, groupId) {
    const gf = state.leagues[leagueId]?.groupFormats;
    if (gf && GAME_FORMATS[gf[groupId]]) return gf[groupId];
    return state.defaultGroupFormat || "21x3";
  }

  function getGroupFormatSpec(leagueId, groupId) {
    return getFormatSpec(getGroupFormatId(leagueId, groupId));
  }

  function getPlayoffFormatSpec() {
    return getFormatSpec(state.playoffFormat || "21x3");
  }

  function getLeagueGroups(leagueId) {
    const lState = state.leagues[leagueId];
    if (lState && Array.isArray(lState.groups) && lState.groups.length > 0) {
      return lState.groups;
    }
    return LEAGUE_META[leagueId].groups;
  }

  const LEAGUE_META = {
    league1: {
      id: "league1",
      title: "Лига 1",
      subtitle: "7 пар: Группа A (4 пары) + Группа B (3 пары)",
      description:
        "1–2 места каждой группы выходят в полуфинал (A1–B2, B1–A2), затем разыгрывается финал и матч за 3-е место. Пары, занявшие 3–4 места (A3, A4, B3), играют круговой турнир за 5–7 места.",
      groups: [
        { id: "A", name: "Группа A", size: 4 },
        { id: "B", name: "Группа B", size: 3 }
      ],
      defaultPairs: [
        "Соколов / Волков",
        "Лебедев / Морозов",
        "Новиков / Петров",
        "Кузнецов / Попов",
        "Васильев / Смирнов",
        "Фёдоров / Михайлов",
        "Зайцев / Беляев"
      ]
    },
    league2: {
      id: "league2",
      title: "Лига 2",
      subtitle: "6 пар: Группа A (3 пары) + Группа B (3 пары)",
      description:
        "1-е места (A1, B1) выходят в полуфинал напрямую. 2–3 места разных групп играют стыки (A2–B3 и B2–A3) за выход в полуфинал. Проигравшие в стыках играют матч за 5-е место.",
      groups: [
        { id: "A", name: "Группа A", size: 3 },
        { id: "B", name: "Группа B", size: 3 }
      ],
      defaultPairs: [
        "Тарасов / Макаров",
        "Крылов / Жуков",
        "Тихонов / Данилов",
        "Ковалёва / Орлова",
        "Семёнова / Егорова",
        "Павлова / Комарова"
      ]
    },
    league3: {
      id: "league3",
      title: "Лига 3",
      subtitle: "9 пар: 3 группы по 3 пары (A, B, C)",
      description:
        "1–2 места групп (6 пар) играют 3 полуфинала (A1–B2, B1–C2, C1–A2). Победители разыгрывают финал 3-х команд за 1–3 места, проигравшие — малый финал за 4–6 места. Третьи места (A3, B3, C3) играют утешительный турнир за 7–9 места.",
      groups: [
        { id: "A", name: "Группа A", size: 3 },
        { id: "B", name: "Группа B", size: 3 },
        { id: "C", name: "Группа C", size: 3 }
      ],
      defaultPairs: [
        "Морозов И. / Морозова П.",
        "Кукуть Д. / Кукуть А.",
        "Голубкова Н. / Голубкова А.",
        "Новикова А. / Новикова А.",
        "Палков А. / Палков С.",
        "Беляева Т. / Тюсова И.",
        "Родионова Е. / Родионова В.",
        "Желтов С. / Желтов К.",
        "Палкова А. / Палков А."
      ]
    }
  };

  const LEAGUE_IDS = ["league1", "league2", "league3"];

  // Circle schedules
  const RR_3 = [[0, 1], [1, 2], [0, 2]];
  const RR_4 = [[0, 3], [1, 2], [0, 2], [1, 3], [0, 1], [2, 3]];

  function roundRobinPairs(size) {
    return size === 4 ? RR_4 : RR_3;
  }

  let state = loadState();
  // One-time seed of ALL tournament results for full preview (after state is initialized)
  if (!state.demoAllResultsApplied_v1) {
    applyDemoAllResults(state);
    state.demoAllResultsApplied_v1 = true;
    saveState();
  }
  let activeLeague = "league1";
  let activeSubtab = "setup";
  let scheduleLeagueFilter = "ALL";
  let scheduleHideDone = true;
  let currentScoreContext = null; // { leagueId, kind, matchId }
  let currentProtocolMatches = []; // array of match descriptors for preview/print
  let bulkTargetLeagueId = null;

  // Online sync runtime state
  let onlineCfg = loadOnlineConfig();
  let onlineConnected = false;
  let onlineError = false;
  let onlineEventSource = null;
  let onlinePollTimer = null;
  let onlinePushTimer = null;
  let lastRemoteTs = 0;

  function loadOnlineConfig() {
    try {
      const raw = localStorage.getItem(ONLINE_CFG_KEY);
      if (raw) return JSON.parse(raw);
    } catch {
      // ignore
    }
    return { dbUrl: "", room: "family-2026", role: "admin", pin: "", enabled: false };
  }

  function saveOnlineConfig() {
    try {
      localStorage.setItem(ONLINE_CFG_KEY, JSON.stringify(onlineCfg));
    } catch {
      // ignore
    }
  }

  function isViewerMode() {
    return onlineCfg.enabled && onlineCfg.role === "viewer";
  }

  function normalizeDbUrl(url) {
    return String(url || "").trim().replace(/\/+$/, "");
  }

  function getFirebaseRoomUrl() {
    const base = normalizeDbUrl(onlineCfg.dbUrl);
    const room = encodeURIComponent((onlineCfg.room || "family-2026").trim().replace(/[^\w\-]/g, "_"));
    return `${base}/tournaments/${room}.json`;
  }

  function updateOnlineStatusUI() {
    const btn = document.getElementById("onlineStatusBtn");
    const label = document.getElementById("onlineStatusLabel");
    if (!btn || !label) return;

    btn.classList.remove("is-admin", "is-viewer", "is-error");
    document.body.classList.toggle("viewer-mode", isViewerMode());

    if (!onlineCfg.enabled) {
      label.textContent = "Локально";
    } else if (onlineError) {
      btn.classList.add("is-error");
      label.textContent = "Ошибка связи";
    } else if (isViewerMode()) {
      btn.classList.add("is-viewer");
      label.textContent = onlineConnected ? "Онлайн (зритель)" : "Подключение...";
    } else {
      btn.classList.add("is-admin");
      label.textContent = onlineConnected ? "Онлайн (организатор)" : "Подключение...";
    }

    const shareBox = document.getElementById("onlineShareBox");
    const shareInput = document.getElementById("onlineShareUrlInput");
    if (shareBox && shareInput) {
      if (onlineCfg.dbUrl && onlineCfg.room) {
        const u = new URL(window.location.href);
        u.search = "";
        u.searchParams.set("db", normalizeDbUrl(onlineCfg.dbUrl));
        u.searchParams.set("room", onlineCfg.room.trim());
        u.searchParams.set("mode", "view");
        shareInput.value = u.toString();
        shareBox.classList.remove("hidden");
      } else {
        shareBox.classList.add("hidden");
      }
    }
  }

  function schedulePushToOnline(force = false) {
    if (!onlineCfg.enabled || onlineCfg.role !== "admin" || !onlineCfg.dbUrl) return;
    clearTimeout(onlinePushTimer);
    const delay = force ? 10 : 320;
    onlinePushTimer = setTimeout(async () => {
      try {
        const ts = Date.now();
        lastRemoteTs = ts;
        const payload = {
          updatedAt: ts,
          updatedBy: CLIENT_ID,
          state
        };
        const res = await fetch(getFirebaseRoomUrl(), {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        onlineConnected = true;
        onlineError = false;
        updateOnlineStatusUI();
        if (force) showToast("Данные отправлены в онлайн-табло");
      } catch {
        onlineError = true;
        updateOnlineStatusUI();
        if (force) showToast("Не удалось отправить данные в Firebase");
      }
    }, delay);
  }

  function applyRemotePayload(data) {
    if (!data || typeof data !== "object") return;
    const remoteState = data.state || (data.leagues ? data : null);
    if (!remoteState || !remoteState.leagues) return;
    if (data.updatedBy === CLIENT_ID && data.updatedAt && data.updatedAt === lastRemoteTs) return;
    if (data.updatedBy === CLIENT_ID && data.updatedAt && data.updatedAt <= lastRemoteTs) return;

    lastRemoteTs = Math.max(lastRemoteTs, data.updatedAt || Date.now());
    state = remoteState;
    LEAGUE_IDS.forEach((id) => {
      if (state.leagues[id] && !state.leagues[id].playoffScores) state.leagues[id].playoffScores = {};
      if (state.leagues[id] && !state.leagues[id].groupFormats) {
        state.leagues[id].groupFormats = {};
        getLeagueGroups(id).forEach((g) => {
          state.leagues[id].groupFormats[g.id] = state.defaultGroupFormat || "21x3";
        });
      }
    });
    if (!state.courtAssignments) state.courtAssignments = {};
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore
    }
    if (!currentScoreContext) {
      render();
    }
  }
  async function patchMatchToOnline(leagueId, kind, matchId, sets) {
    if (!onlineCfg.enabled || onlineCfg.role !== "admin" || !onlineCfg.dbUrl) return;
    const base = normalizeDbUrl(onlineCfg.dbUrl);
    const room = encodeURIComponent((onlineCfg.room || "family-2026").trim().replace(/[^\w\-]/g, "_"));
    const ts = Date.now();
    lastRemoteTs = ts;

    try {
      let path = "";
      if (kind === "group") {
        const mIdx = state.leagues[leagueId].groupMatches.findIndex((x) => x.id === matchId);
        if (mIdx < 0) return;
        path = `${base}/tournaments/${room}/state/leagues/${leagueId}/groupMatches/${mIdx}/sets.json`;
      } else {
        path = `${base}/tournaments/${room}/state/leagues/${leagueId}/playoffScores/${matchId}.json`;
      }

      const res = await fetch(path, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sets)
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      await fetch(`${base}/tournaments/${room}.json`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ updatedAt: ts, updatedBy: CLIENT_ID })
      });

      onlineConnected = true;
      onlineError = false;
      updateOnlineStatusUI();
    } catch {
      onlineError = true;
      updateOnlineStatusUI();
    }
  }


  async function pullOnlineOnce() {
    if (!onlineCfg.dbUrl) return false;
    const res = await fetch(getFirebaseRoomUrl(), { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (data) applyRemotePayload(data);
    return data;
  }

  function stopOnlineListeners() {
    if (onlineEventSource) {
      try { onlineEventSource.close(); } catch {}
      onlineEventSource = null;
    }
    if (onlinePollTimer) {
      clearInterval(onlinePollTimer);
      onlinePollTimer = null;
    }
  }

  function startOnlineListeners() {
    stopOnlineListeners();
    if (!onlineCfg.enabled || !onlineCfg.dbUrl) return;

    const url = getFirebaseRoomUrl();
    try {
      onlineEventSource = new EventSource(url);
      onlineEventSource.addEventListener("put", (evt) => {
        try {
          const parsed = JSON.parse(evt.data);
          onlineConnected = true;
          onlineError = false;
          updateOnlineStatusUI();
          if (parsed && parsed.path === "/" && parsed.data) {
            applyRemotePayload(parsed.data);
          } else if (parsed && parsed.path && parsed.path !== "/") {
            pullOnlineOnce().catch(() => {});
          }
        } catch {
          // ignore parse error
        }
      });
      onlineEventSource.onerror = () => {
        // Silent fallback polling will keep viewers updated
      };
    } catch {
      // EventSource unsupported -> fallback poll
    }

    // Light safety polling every 8 seconds in case SSE drops on mobile networks
    onlinePollTimer = setInterval(() => {
      pullOnlineOnce()
        .then(() => {
          onlineConnected = true;
          onlineError = false;
          updateOnlineStatusUI();
        })
        .catch(() => {
          onlineError = true;
          updateOnlineStatusUI();
        });
    }, 8000);
  }

  async function connectOnline({ dbUrl, room, role, pin }) {
    const cleanUrl = normalizeDbUrl(dbUrl);
    if (!cleanUrl || !cleanUrl.startsWith("https://")) {
      throw new Error("Укажите корректный URL базы, начинающийся с https://");
    }
    onlineCfg = {
      dbUrl: cleanUrl,
      room: (room || "family-2026").trim(),
      role: role === "viewer" ? "viewer" : "admin",
      pin: String(pin || "").trim(),
      enabled: true
    };
    saveOnlineConfig();
    onlineConnected = false;
    onlineError = false;
    updateOnlineStatusUI();

    const existing = await pullOnlineOnce();
    if (onlineCfg.role === "admin" && !existing) {
      await schedulePushToOnline(true);
    }
    onlineConnected = true;
    onlineError = false;
    updateOnlineStatusUI();
    startOnlineListeners();
  }

  function disconnectOnline() {
    stopOnlineListeners();
    onlineCfg.enabled = false;
    onlineConnected = false;
    onlineError = false;
    saveOnlineConfig();
    updateOnlineStatusUI();
    showToast("Переключено в локальный режим");
  }

  function initOnlineFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const db = params.get("db");
    const room = params.get("room");
    const mode = params.get("mode");
    if (db) {
      const role = mode === "admin" ? "admin" : "viewer";
      connectOnline({ dbUrl: db, room: room || "family-2026", role, pin: "" })
        .then(() => showToast(role === "viewer" ? "Открыто онлайн-табло (режим зрителя)" : "Подключено к онлайн-табло"))
        .catch(() => {
          onlineError = true;
          updateOnlineStatusUI();
        });
      return;
    }
    if (onlineCfg.enabled && onlineCfg.dbUrl) {
      connectOnline(onlineCfg).catch(() => {
        onlineError = true;
        updateOnlineStatusUI();
      });
    } else {
      updateOnlineStatusUI();
    }
  }

  // ---------- State Creation ----------
  function createLeagueState(leagueId) {
    const meta = LEAGUE_META[leagueId];
    const pairs = [];
    const groupMatches = [];
    let idx = 0;

    meta.groups.forEach((g) => {
      const ids = [];
      for (let slot = 0; slot < g.size; slot++) {
        const id = `${leagueId}_${g.id}_${slot}`;
        pairs.push({
          id,
          name: meta.defaultPairs[idx] || `Пара ${idx + 1}`,
          group: g.id,
          slot
        });
        ids.push(id);
        idx++;
      }
      roundRobinPairs(g.size).forEach(([a, b], mIdx) => {
        groupMatches.push({
          id: `${leagueId}_g_${g.id}_${mIdx}`,
          group: g.id,
          p1Id: ids[a],
          p2Id: ids[b],
          sets: []
        });
      });
    });

    const groupFormats = {};
    meta.groups.forEach((g) => {
      groupFormats[g.id] = "21x3";
    });

    return {
      pairs,
      groupMatches,
      groupFormats,
      playoffScores: {} // matchId -> sets array [[s1,s2], ...]
    };
  }

  function createDefaultState() {
    return {
      name: "Турнир по бадминтону (3 лиги)",
      defaultGroupFormat: "21x3",
      playoffFormat: "21x3",
      groupBestOf: 3,
      playoffBestOf: 3,
      targetPoints: 21,
      courtsCount: 3,
      courtAssignments: {}, // { "1": { leagueId, kind, matchId } }
      league3PairsApplied_v1: true,
      demoFirst10Applied_v1: true,
      demoAllResultsApplied_v1: true,
      leagues: {
        league1: createLeagueState("league1"),
        league2: createLeagueState("league2"),
        league3: createLeagueState("league3")
      }
    };
  }

  function applyDemoFirst10Matches(targetState) {
    // Interleaved first 10 group matches across leagues & groups
    const demoTargets = [
      { lid: "league1", gid: "A", idx: 0, sets: [[21, 16], [21, 18]] },
      { lid: "league2", gid: "A", idx: 0, sets: [[21, 14], [18, 21], [21, 17]] },
      { lid: "league3", gid: "A", idx: 0, sets: [[21, 12], [21, 15]] },
      { lid: "league1", gid: "B", idx: 0, sets: [[19, 21], [21, 17], [21, 14]] },
      { lid: "league2", gid: "B", idx: 0, sets: [[21, 19], [21, 16]] },
      { lid: "league3", gid: "B", idx: 0, sets: [[16, 21], [19, 21]] },
      { lid: "league1", gid: "A", idx: 1, sets: [[21, 11], [21, 13]] },
      { lid: "league2", gid: "A", idx: 1, sets: [[21, 15], [14, 21], [21, 18]] },
      { lid: "league3", gid: "C", idx: 0, sets: [[21, 17], [21, 12]] },
      { lid: "league1", gid: "B", idx: 1, sets: [[18, 21], [21, 14], [19, 21]] }
    ];

    demoTargets.forEach((t) => {
      const lState = targetState.leagues[t.lid];
      if (!lState) return;
      const gMatches = lState.groupMatches.filter((m) => m.group === t.gid);
      const m = gMatches[t.idx];
      if (!m) return;
      const fmtId = lState.groupFormats?.[t.gid] || targetState.defaultGroupFormat || "21x3";
      if (fmtId === "30x1") {
        m.sets = [[30, 22 + (t.idx * 2)]];
      } else if (fmtId === "15x3") {
        m.sets = t.sets.map(([a, b]) => [
          a > b ? 15 : Math.min(13, Math.max(8, Math.round((a / 21) * 15))),
          b > a ? 15 : Math.min(13, Math.max(8, Math.round((b / 21) * 15)))
        ]);
      } else {
        m.sets = t.sets;
      }
    });
  }

  function generateRandomSetsForFormat(fmt) {
    const target = fmt.targetPoints || 21;
    const randWin = () => [target, Math.max(0, Math.floor(Math.random() * (target - 2)))];
    if (fmt.bestOf === 1) {
      const [w, l] = randWin();
      return Math.random() < 0.5 ? [[w, l]] : [[l, w]];
    }
    const win1 = Math.random() < 0.5;
    const three = Math.random() < 0.35;
    const [w1, l1] = randWin();
    const [w2, l2] = randWin();
    const sets = [win1 ? [w1, l1] : [l1, w1]];
    if (three) {
      const [w3, l3] = randWin();
      sets.push(win1 ? [l2, w2] : [w2, l2]);
      sets.push(win1 ? [w3, l3] : [l3, w3]);
    } else {
      sets.push(win1 ? [w2, l2] : [l2, w2]);
    }
    return sets;
  }

  function applyDemoAllResults(targetState) {
    const prevState = state;
    state = targetState;

    // 1. Fill all remaining group matches in all 3 leagues
    LEAGUE_IDS.forEach((lid) => {
      const lState = targetState.leagues[lid];
      lState.groupMatches.forEach((m) => {
        const fmt = getGroupFormatSpec(lid, m.group);
        if (!evaluateMatch(m.sets, fmt.bestOf).completed) {
          m.sets = generateRandomSetsForFormat(fmt);
        }
      });
    });

    // 2. Fill all playoff matches iteratively (until semifinals/finals/consolation are all resolved)
    const poFmt = getPlayoffFormatSpec();
    LEAGUE_IDS.forEach((lid) => {
      const ps = targetState.leagues[lid].playoffScores;
      for (let pass = 0; pass < 5; pass++) {
        const model = buildPlayoffModel(lid);
        let filledAny = false;
        model.allPlayoffMatches.forEach((m) => {
          if (m.p1Id && m.p2Id && !evaluateMatch(ps[m.id] || [], poFmt.bestOf).completed) {
            ps[m.id] = generateRandomSetsForFormat(poFmt);
            filledAny = true;
          }
        });
        if (!filledAny) break;
      }
    });

    targetState.courtAssignments = {};
    state = prevState;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createDefaultState();
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.leagues || !LEAGUE_IDS.every((id) => parsed.leagues[id])) {
        return createDefaultState();
      }
      LEAGUE_IDS.forEach((id) => {
        if (!parsed.leagues[id].playoffScores) parsed.leagues[id].playoffScores = {};
        if (!parsed.leagues[id].groupFormats) {
          parsed.leagues[id].groupFormats = {};
          getLeagueGroups(id).forEach((g) => {
            parsed.leagues[id].groupFormats[g.id] = parsed.defaultGroupFormat || "21x3";
          });
        }
      });
      if (!parsed.defaultGroupFormat) parsed.defaultGroupFormat = "21x3";
      if (!parsed.playoffFormat) parsed.playoffFormat = parsed.playoffBestOf === 1 ? "30x1" : "21x3";
      if (!parsed.courtsCount || parsed.courtsCount < 1) parsed.courtsCount = 3;
      if (!parsed.courtAssignments || typeof parsed.courtAssignments !== "object") parsed.courtAssignments = {};

      // One-time auto-load of real League 3 participants
      if (!parsed.league3PairsApplied_v1) {
        const l3Defaults = LEAGUE_META.league3.defaultPairs;
        parsed.leagues.league3.pairs.forEach((p, idx) => {
          if (l3Defaults[idx]) p.name = l3Defaults[idx];
        });
        parsed.league3PairsApplied_v1 = true;
      }

      // One-time seed of first 10 played matches for testing
      if (!parsed.demoFirst10Applied_v1) {
        applyDemoFirst10Matches(parsed);
        parsed.demoFirst10Applied_v1 = true;
      }

      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
      } catch {
        // ignore
      }
      return parsed;
    } catch {
      return createDefaultState();
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore quota error
    }
    schedulePushToOnline(false);
  }

  // ---------- Helpers ----------
  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.add("hidden"), 2500);
  }

  function getPair(leagueId, pairId) {
    if (!pairId) return null;
    return state.leagues[leagueId].pairs.find((p) => p.id === pairId) || null;
  }

  function getGroupPairs(leagueId, groupId) {
    return state.leagues[leagueId].pairs
      .filter((p) => p.group === groupId)
      .sort((a, b) => a.slot - b.slot);
  }

  function evaluateMatch(sets, bestOf) {
    const validSets = (sets || []).filter(
      (s) => Array.isArray(s) && Number.isFinite(s[0]) && Number.isFinite(s[1]) && s[0] !== s[1]
    );
    if (!validSets.length) {
      return { completed: false, setsWon1: 0, setsWon2: 0, pts1: 0, pts2: 0, winner: 0, validSets: [] };
    }
    const need = bestOf === 1 ? 1 : 2;
    let sw1 = 0, sw2 = 0, p1 = 0, p2 = 0;
    validSets.forEach(([a, b]) => {
      p1 += a;
      p2 += b;
      if (a > b) sw1++;
      else sw2++;
    });
    let winner = 0;
    if (sw1 >= need && sw1 > sw2) winner = 1;
    else if (sw2 >= need && sw2 > sw1) winner = 2;
    return { completed: winner !== 0, setsWon1: sw1, setsWon2: sw2, pts1: p1, pts2: p2, winner, validSets };
  }

  function compareStats(a, b, h2h) {
    if (b.wins !== a.wins) return b.wins - a.wins;
    const sdA = a.setsWon - a.setsLost;
    const sdB = b.setsWon - b.setsLost;
    if (sdB !== sdA) return sdB - sdA;
    if (b.setsWon !== a.setsWon) return b.setsWon - a.setsWon;
    const pdA = a.ptsFor - a.ptsAgainst;
    const pdB = b.ptsFor - b.ptsAgainst;
    if (pdB !== pdA) return pdB - pdA;
    if (b.ptsFor !== a.ptsFor) return b.ptsFor - a.ptsFor;
    if (h2h) {
      const k = `${a.pair.id}|${b.pair.id}`;
      if (h2h[k] === 1) return -1;
      if (h2h[k] === 2) return 1;
    }
    return a.pair.name.localeCompare(b.pair.name, "ru");
  }

  function computeRoundRobinStandings(leagueId, pairIds, matches, bestOf) {
    const map = {};
    const h2h = {};
    pairIds.forEach((id) => {
      const pair = getPair(leagueId, id);
      if (!pair) return;
      map[id] = { pair, played: 0, wins: 0, losses: 0, setsWon: 0, setsLost: 0, ptsFor: 0, ptsAgainst: 0 };
    });

    matches.forEach((m) => {
      if (!m.p1Id || !m.p2Id) return;
      const ev = evaluateMatch(m.sets, bestOf);
      if (!ev.completed) return;
      const s1 = map[m.p1Id];
      const s2 = map[m.p2Id];
      if (!s1 || !s2) return;

      s1.played++; s2.played++;
      s1.setsWon += ev.setsWon1; s1.setsLost += ev.setsWon2;
      s2.setsWon += ev.setsWon2; s2.setsLost += ev.setsWon1;
      s1.ptsFor += ev.pts1; s1.ptsAgainst += ev.pts2;
      s2.ptsFor += ev.pts2; s2.ptsAgainst += ev.pts1;

      if (ev.winner === 1) {
        s1.wins++; s2.losses++;
        h2h[`${m.p1Id}|${m.p2Id}`] = 1;
        h2h[`${m.p2Id}|${m.p1Id}`] = 2;
      } else {
        s2.wins++; s1.losses++;
        h2h[`${m.p1Id}|${m.p2Id}`] = 2;
        h2h[`${m.p2Id}|${m.p1Id}`] = 1;
      }
    });

    const list = Object.values(map);
    list.sort((a, b) => compareStats(a, b, h2h));
    list.forEach((r, i) => {
      r.rank = i + 1;
      r.setDiff = r.setsWon - r.setsLost;
      r.ptDiff = r.ptsFor - r.ptsAgainst;
    });
    return list;
  }

  function computeLeagueGroupStandings(leagueId) {
    const meta = LEAGUE_META[leagueId];
    const lState = state.leagues[leagueId];
    const result = {};
    meta.groups.forEach((g) => {
      const pairIds = getGroupPairs(leagueId, g.id).map((p) => p.id);
      const matches = lState.groupMatches.filter((m) => m.group === g.id);
      const fmt = getGroupFormatSpec(leagueId, g.id);
      result[g.id] = computeRoundRobinStandings(leagueId, pairIds, matches, fmt.bestOf);
    });
    return result;
  }

  function getPlayoffOutcome(leagueId, matchId, p1Id, p2Id) {
    const sets = state.leagues[leagueId].playoffScores[matchId] || [];
    const ev = evaluateMatch(sets, getPlayoffFormatSpec().bestOf);
    if (!ev.completed || !p1Id || !p2Id) {
      return { ev, winnerId: null, loserId: null, sets };
    }
    return {
      ev,
      winnerId: ev.winner === 1 ? p1Id : p2Id,
      loserId: ev.winner === 1 ? p2Id : p1Id,
      sets
    };
  }

  // ---------- Dynamic Playoff Blueprints per League ----------
  function buildPlayoffModel(leagueId) {
    const standings = computeLeagueGroupStandings(leagueId);
    const lState = state.leagues[leagueId];
    const ps = lState.playoffScores;

    if (leagueId === "league1") {
      const A = standings.A;
      const B = standings.B;
      const sf1 = { id: "sf1", label: "Полуфинал 1", p1Seed: "A1", p2Seed: "B2", p1Id: A[0]?.pair.id, p2Id: B[1]?.pair.id };
      const sf2 = { id: "sf2", label: "Полуфинал 2", p1Seed: "B1", p2Seed: "A2", p1Id: B[0]?.pair.id, p2Id: A[1]?.pair.id };
      const o1 = getPlayoffOutcome(leagueId, "sf1", sf1.p1Id, sf1.p2Id);
      const o2 = getPlayoffOutcome(leagueId, "sf2", sf2.p1Id, sf2.p2Id);

      const finalM = { id: "final", label: "ФИНАЛ (1–2 места)", p1Seed: "Поб. ПФ1", p2Seed: "Поб. ПФ2", p1Id: o1.winnerId, p2Id: o2.winnerId };
      const thirdM = { id: "third", label: "Матч за 3-е место", p1Seed: "Проиг. ПФ1", p2Seed: "Проиг. ПФ2", p1Id: o1.loserId, p2Id: o2.loserId };
      const oFin = getPlayoffOutcome(leagueId, "final", finalM.p1Id, finalM.p2Id);
      const oThird = getPlayoffOutcome(leagueId, "third", thirdM.p1Id, thirdM.p2Id);

      const cIds = [A[2]?.pair.id, A[3]?.pair.id, B[2]?.pair.id].filter(Boolean);
      const cLabels = ["A3", "A4", "B3"];
      const cMatches = [
        { id: "c1", label: "A3 vs B3", p1Seed: "A3", p2Seed: "B3", p1Id: cIds[0], p2Id: cIds[2], sets: ps.c1 || [] },
        { id: "c2", label: "A4 vs B3", p1Seed: "A4", p2Seed: "B3", p1Id: cIds[1], p2Id: cIds[2], sets: ps.c2 || [] },
        { id: "c3", label: "A3 vs A4", p1Seed: "A3", p2Seed: "A4", p1Id: cIds[0], p2Id: cIds[1], sets: ps.c3 || [] }
      ];
      const cTable = computeRoundRobinStandings(leagueId, cIds, cMatches, state.playoffBestOf);

      const allMatches = [
        { ...sf1, sets: ps.sf1 || [] },
        { ...sf2, sets: ps.sf2 || [] },
        { ...finalM, sets: ps.final || [] },
        { ...thirdM, sets: ps.third || [] },
        ...cMatches
      ];

      const placements = [];
      if (oFin.winnerId) placements.push({ place: 1, pairId: oFin.winnerId, stage: "Чемпион" });
      if (oFin.loserId) placements.push({ place: 2, pairId: oFin.loserId, stage: "Финалист" });
      if (oThird.winnerId) placements.push({ place: 3, pairId: oThird.winnerId, stage: "3-е место" });
      if (oThird.loserId) placements.push({ place: 4, pairId: oThird.loserId, stage: "4-е место (1/2)" });
      cTable.forEach((r, idx) => placements.push({ place: 5 + idx, pairId: r.pair.id, stage: `Утешит. 5–7 (${r.wins} поб.)` }));

      return {
        type: "league1",
        standings,
        sf1: { ...sf1, ...o1 },
        sf2: { ...sf2, ...o2 },
        finalM: { ...finalM, ...oFin },
        thirdM: { ...thirdM, ...oThird },
        consol: { title: "Утешительный финал (5–7 места)", labels: cLabels, matches: cMatches, table: cTable },
        allPlayoffMatches: allMatches,
        placements
      };
    }

    if (leagueId === "league2") {
      const A = standings.A;
      const B = standings.B;
      // Стыки: 2–3 места разных групп за выход в полуфинал
      const pi1 = { id: "pi1", label: "Стык 1 (за 1/2)", p1Seed: "A2", p2Seed: "B3", p1Id: A[1]?.pair.id, p2Id: B[2]?.pair.id };
      const pi2 = { id: "pi2", label: "Стык 2 (за 1/2)", p1Seed: "B2", p2Seed: "A3", p1Id: B[1]?.pair.id, p2Id: A[2]?.pair.id };
      const oPi1 = getPlayoffOutcome(leagueId, "pi1", pi1.p1Id, pi1.p2Id);
      const oPi2 = getPlayoffOutcome(leagueId, "pi2", pi2.p1Id, pi2.p2Id);

      // Полуфиналы: 1 место выходит напрямую
      const sf1 = { id: "sf1", label: "Полуфинал 1", p1Seed: "A1", p2Seed: "Поб. (B2–A3)", p1Id: A[0]?.pair.id, p2Id: oPi2.winnerId };
      const sf2 = { id: "sf2", label: "Полуфинал 2", p1Seed: "B1", p2Seed: "Поб. (A2–B3)", p1Id: B[0]?.pair.id, p2Id: oPi1.winnerId };
      const oSf1 = getPlayoffOutcome(leagueId, "sf1", sf1.p1Id, sf1.p2Id);
      const oSf2 = getPlayoffOutcome(leagueId, "sf2", sf2.p1Id, sf2.p2Id);

      const finalM = { id: "final", label: "ФИНАЛ (1–2 места)", p1Seed: "Поб. ПФ1", p2Seed: "Поб. ПФ2", p1Id: oSf1.winnerId, p2Id: oSf2.winnerId };
      const thirdM = { id: "third", label: "Матч за 3-е место", p1Seed: "Проиг. ПФ1", p2Seed: "Проиг. ПФ2", p1Id: oSf1.loserId, p2Id: oSf2.loserId };
      const fifthM = { id: "fifth", label: "Матч за 5-е место", p1Seed: "Проиг. (A2–B3)", p2Seed: "Проиг. (B2–A3)", p1Id: oPi1.loserId, p2Id: oPi2.loserId };

      const oFin = getPlayoffOutcome(leagueId, "final", finalM.p1Id, finalM.p2Id);
      const oThird = getPlayoffOutcome(leagueId, "third", thirdM.p1Id, thirdM.p2Id);
      const oFifth = getPlayoffOutcome(leagueId, "fifth", fifthM.p1Id, fifthM.p2Id);

      const allMatches = [
        { ...pi1, sets: ps.pi1 || [] },
        { ...pi2, sets: ps.pi2 || [] },
        { ...sf1, sets: ps.sf1 || [] },
        { ...sf2, sets: ps.sf2 || [] },
        { ...finalM, sets: ps.final || [] },
        { ...thirdM, sets: ps.third || [] },
        { ...fifthM, sets: ps.fifth || [] }
      ];

      const placements = [];
      if (oFin.winnerId) placements.push({ place: 1, pairId: oFin.winnerId, stage: "Чемпион" });
      if (oFin.loserId) placements.push({ place: 2, pairId: oFin.loserId, stage: "Финалист" });
      if (oThird.winnerId) placements.push({ place: 3, pairId: oThird.winnerId, stage: "3-е место" });
      if (oThird.loserId) placements.push({ place: 4, pairId: oThird.loserId, stage: "4-е место (1/2)" });
      if (oFifth.winnerId) placements.push({ place: 5, pairId: oFifth.winnerId, stage: "5-е место" });
      if (oFifth.loserId) placements.push({ place: 6, pairId: oFifth.loserId, stage: "6-е место" });

      return {
        type: "league2",
        standings,
        pi1: { ...pi1, ...oPi1 },
        pi2: { ...pi2, ...oPi2 },
        sf1: { ...sf1, ...oSf1 },
        sf2: { ...sf2, ...oSf2 },
        finalM: { ...finalM, ...oFin },
        thirdM: { ...thirdM, ...oThird },
        fifthM: { ...fifthM, ...oFifth },
        allPlayoffMatches: allMatches,
        placements
      };
    }

    // league3
    const A = standings.A;
    const B = standings.B;
    const C = standings.C;

    // 3 полуфинала (1–2 места разных групп)
    const sf1 = { id: "sf1", label: "Полуфинал 1", p1Seed: "A1", p2Seed: "B2", p1Id: A[0]?.pair.id, p2Id: B[1]?.pair.id };
    const sf2 = { id: "sf2", label: "Полуфинал 2", p1Seed: "B1", p2Seed: "C2", p1Id: B[0]?.pair.id, p2Id: C[1]?.pair.id };
    const sf3 = { id: "sf3", label: "Полуфинал 3", p1Seed: "C1", p2Seed: "A2", p1Id: C[0]?.pair.id, p2Id: A[1]?.pair.id };

    const oSf1 = getPlayoffOutcome(leagueId, "sf1", sf1.p1Id, sf1.p2Id);
    const oSf2 = getPlayoffOutcome(leagueId, "sf2", sf2.p1Id, sf2.p2Id);
    const oSf3 = getPlayoffOutcome(leagueId, "sf3", sf3.p1Id, sf3.p2Id);

    // Финал 3-х команд (1–3 места)
    const finIds = [oSf1.winnerId, oSf2.winnerId, oSf3.winnerId].filter(Boolean);
    const finMatches = [
      { id: "f1", label: "Поб. ПФ1 vs Поб. ПФ2", p1Seed: "Поб. ПФ1", p2Seed: "Поб. ПФ2", p1Id: oSf1.winnerId, p2Id: oSf2.winnerId, sets: ps.f1 || [] },
      { id: "f2", label: "Поб. ПФ2 vs Поб. ПФ3", p1Seed: "Поб. ПФ2", p2Seed: "Поб. ПФ3", p1Id: oSf2.winnerId, p2Id: oSf3.winnerId, sets: ps.f2 || [] },
      { id: "f3", label: "Поб. ПФ1 vs Поб. ПФ3", p1Seed: "Поб. ПФ1", p2Seed: "Поб. ПФ3", p1Id: oSf1.winnerId, p2Id: oSf3.winnerId, sets: ps.f3 || [] }
    ];
    const finTable = computeRoundRobinStandings(leagueId, finIds, finMatches, state.playoffBestOf);

    // Малый финал (4–6 места)
    const midIds = [oSf1.loserId, oSf2.loserId, oSf3.loserId].filter(Boolean);
    const midMatches = [
      { id: "m1", label: "Проиг. ПФ1 vs Проиг. ПФ2", p1Seed: "Проиг. ПФ1", p2Seed: "Проиг. ПФ2", p1Id: oSf1.loserId, p2Id: oSf2.loserId, sets: ps.m1 || [] },
      { id: "m2", label: "Проиг. ПФ2 vs Проиг. ПФ3", p1Seed: "Проиг. ПФ2", p2Seed: "Проиг. ПФ3", p1Id: oSf2.loserId, p2Id: oSf3.loserId, sets: ps.m2 || [] },
      { id: "m3", label: "Проиг. ПФ1 vs Проиг. ПФ3", p1Seed: "Проиг. ПФ1", p2Seed: "Проиг. ПФ3", p1Id: oSf1.loserId, p2Id: oSf3.loserId, sets: ps.m3 || [] }
    ];
    const midTable = computeRoundRobinStandings(leagueId, midIds, midMatches, state.playoffBestOf);

    // Утешительный турнир (7–9 места): A3, B3, C3
    const lowIds = [A[2]?.pair.id, B[2]?.pair.id, C[2]?.pair.id].filter(Boolean);
    const lowMatches = [
      { id: "l1", label: "A3 vs B3", p1Seed: "A3", p2Seed: "B3", p1Id: A[2]?.pair.id, p2Id: B[2]?.pair.id, sets: ps.l1 || [] },
      { id: "l2", label: "B3 vs C3", p1Seed: "B3", p2Seed: "C3", p1Id: B[2]?.pair.id, p2Id: C[2]?.pair.id, sets: ps.l2 || [] },
      { id: "l3", label: "A3 vs C3", p1Seed: "A3", p2Seed: "C3", p1Id: A[2]?.pair.id, p2Id: C[2]?.pair.id, sets: ps.l3 || [] }
    ];
    const lowTable = computeRoundRobinStandings(leagueId, lowIds, lowMatches, state.playoffBestOf);

    const allMatches = [
      { ...sf1, sets: ps.sf1 || [] },
      { ...sf2, sets: ps.sf2 || [] },
      { ...sf3, sets: ps.sf3 || [] },
      ...finMatches,
      ...midMatches,
      ...lowMatches
    ];

    const placements = [];
    finTable.forEach((r, idx) => placements.push({ place: 1 + idx, pairId: r.pair.id, stage: `Финал 1–3 (${r.wins} поб.)` }));
    midTable.forEach((r, idx) => placements.push({ place: 4 + idx, pairId: r.pair.id, stage: `Финал 4–6 (${r.wins} поб.)` }));
    lowTable.forEach((r, idx) => placements.push({ place: 7 + idx, pairId: r.pair.id, stage: `Утешит. 7–9 (${r.wins} поб.)` }));

    return {
      type: "league3",
      standings,
      sf1: { ...sf1, ...oSf1 },
      sf2: { ...sf2, ...oSf2 },
      sf3: { ...sf3, ...oSf3 },
      finGroup: { title: "Финал 3-х команд (1–3 места)", matches: finMatches, table: finTable },
      midGroup: { title: "Малый финал (4–6 места)", matches: midMatches, table: midTable },
      lowGroup: { title: "Утешительный финал (7–9 места)", matches: lowMatches, table: lowTable },
      allPlayoffMatches: allMatches,
      placements
    };
  }

  function getLeagueProgress(leagueId) {
    const lState = state.leagues[leagueId];
    const gDone = lState.groupMatches.filter((m) => {
      const fmt = getGroupFormatSpec(leagueId, m.group);
      return evaluateMatch(m.sets, fmt.bestOf).completed;
    }).length;
    const gTotal = lState.groupMatches.length;
    const model = buildPlayoffModel(leagueId);
    const poBestOf = getPlayoffFormatSpec().bestOf;
    const pDone = model.allPlayoffMatches.filter((m) => evaluateMatch(m.sets, poBestOf).completed).length;
    const pTotal = model.allPlayoffMatches.length;
    return { gDone, gTotal, pDone, pTotal, done: gDone + pDone, total: gTotal + pTotal };
  }

  // ---------- Rendering Helpers ----------
  function renderStandingsTableHtml(rows, leagueId, rankStyleFn) {
    const body = rows
      .map((r) => {
        const cls = rankStyleFn ? rankStyleFn(r) : { tr: "", pill: "" };
        const sd = r.setDiff > 0 ? `+${r.setDiff}` : `${r.setDiff}`;
        const pd = r.ptDiff > 0 ? `+${r.ptDiff}` : `${r.ptDiff}`;
        return `
          <tr class="${cls.tr}">
            <td><span class="rank-pill ${cls.pill}">${r.rank}</span></td>
            <td class="name-col"><strong>${escapeHtml(r.pair.name)}</strong></td>
            <td>${r.played}</td>
            <td><strong>${r.wins}</strong></td>
            <td class="col-hide-sm">${r.losses}</td>
            <td>${r.setsWon}:${r.setsLost}</td>
            <td class="col-hide-sm">${sd}</td>
            <td class="col-hide-sm">${r.ptsFor}:${r.ptsAgainst}</td>
            <td>${pd}</td>
          </tr>
        `;
      })
      .join("");

    if (!body) {
      return `<p class="muted" style="padding:10px 0;">Участники определятся после завершения предыдущих матчей.</p>`;
    }

    return `
      <div class="table-wrap">
        <table class="standings-table standings-rr">
          <thead>
            <tr>
              <th>#</th>
              <th class="name-col">Пара</th>
              <th title="Игры">И</th>
              <th title="Победы">В</th>
              <th class="col-hide-sm" title="Поражения">П</th>
              <th>Партии</th>
              <th class="col-hide-sm">±П</th>
              <th class="col-hide-sm">Очки</th>
              <th>±О</th>
            </tr>
          </thead>
          <tbody>${body}</tbody>
        </table>
      </div>
    `;
  }

  function renderMatchRowHtml(leagueId, kind, m, bestOf) {
    const p1 = getPair(leagueId, m.p1Id);
    const p2 = getPair(leagueId, m.p2Id);
    const canEdit = Boolean(p1 && p2);
    const ev = evaluateMatch(m.sets, bestOf);
    const setsStr = ev.validSets.map((s) => `${s[0]}:${s[1]}`).join(", ");
    const scoreText = !canEdit
      ? "ожидает"
      : ev.completed
      ? `${ev.setsWon1} : ${ev.setsWon2}<span class="match-sets-detail">${setsStr}</span>`
      : "ввести счёт";

    return `
      <div class="match-row ${ev.completed ? "completed" : ""} ${!canEdit ? "disabled" : ""}"
           ${canEdit ? `data-open-match="${m.id}" data-match-kind="${kind}" data-league-id="${leagueId}"` : ""}>
        <div class="match-player p1 ${ev.winner === 1 ? "winner" : ev.winner === 2 ? "loser" : ""}">
          ${p1 ? escapeHtml(p1.name) : `<span class="muted">${escapeHtml(m.p1Seed || "Ожидает")}</span>`}
        </div>
        <div class="match-score-box">${scoreText}</div>
        <div class="match-player p2 ${ev.winner === 2 ? "winner" : ev.winner === 1 ? "loser" : ""}">
          ${p2 ? escapeHtml(p2.name) : `<span class="muted">${escapeHtml(m.p2Seed || "Ожидает")}</span>`}
        </div>
        <span class="match-edit-icon no-print">${canEdit ? (ev.completed ? "✎" : "+") : ""}</span>
        ${canEdit ? `<button class="match-print-btn no-print" title="Протокол для судьи" data-print-match="${m.id}" data-match-kind="${kind}" data-league-id="${leagueId}">🖨</button>` : `<span class="no-print"></span>`}
      </div>
    `;
  }

  function renderBracketCardHtml(leagueId, m, isFinal = false) {
    const p1 = getPair(leagueId, m.p1Id);
    const p2 = getPair(leagueId, m.p2Id);
    const canEdit = Boolean(p1 && p2);
    const ev = m.ev || evaluateMatch(m.sets, state.playoffBestOf);

    const setChips = (idx) => {
      if (!ev.validSets.length) return "";
      return ev.validSets
        .map((s) => `<span class="set-chip ${s[idx] > s[1 - idx] ? "set-won" : ""}">${s[idx]}</span>`)
        .join("");
    };

    return `
      <div class="bracket-match ${isFinal ? "final-match" : ""}">
        <div class="bracket-match-head">
          <span>${escapeHtml(m.label)}</span>
          ${ev.completed ? `<span class="badge badge-success">Готово</span>` : ""}
        </div>
        <div class="bracket-slot ${ev.winner === 1 ? "winner" : ev.winner === 2 ? "loser" : ""}">
          <div class="slot-info">
            <span class="slot-seed">${escapeHtml(m.p1Seed || "—")}</span>
            <span class="slot-name">${p1 ? escapeHtml(p1.name) : "Ожидает пару"}</span>
          </div>
          <div class="slot-score">${setChips(0)}</div>
        </div>
        <div class="bracket-slot ${ev.winner === 2 ? "winner" : ev.winner === 1 ? "loser" : ""}">
          <div class="slot-info">
            <span class="slot-seed">${escapeHtml(m.p2Seed || "—")}</span>
            <span class="slot-name">${p2 ? escapeHtml(p2.name) : "Ожидает пару"}</span>
          </div>
          <div class="slot-score">${setChips(1)}</div>
        </div>
        ${canEdit ? `<div class="bracket-match-foot no-print" style="display:flex; justify-content:space-between; align-items:center;">
          <button class="btn btn-ghost btn-sm" data-print-match="${m.id}" data-match-kind="playoff" data-league-id="${leagueId}" title="Печать протокола">🖨 Протокол</button>
          <button class="btn btn-ghost btn-sm" data-open-match="${m.id}" data-match-kind="playoff" data-league-id="${leagueId}">
            ${ev.completed ? "Изменить счёт" : "Ввести счёт"}
          </button>
        </div>` : ""}
      </div>
    `;
  }

  function renderPodiumHtml(leagueId, placements, titlePrefix) {
    const getP = (pl) => {
      const found = placements.find((x) => x.place === pl);
      return found ? getPair(leagueId, found.pairId) : null;
    };
    const p1 = getP(1);
    const p2 = getP(2);
    const p3 = getP(3);

    const card = (medal, place, pair, extra = "") => `
      <div class="podium-card ${extra}">
        <div class="podium-medal">${medal}</div>
        <div class="podium-place">${place}</div>
        <div class="podium-name">${pair ? escapeHtml(pair.name) : "—"}</div>
        <div class="podium-group">${pair ? `Группа ${pair.group}` : ""}</div>
      </div>
    `;

    return `
      <div class="podium-banner">
        <h2>🏆 ${escapeHtml(titlePrefix)} — Призёры</h2>
        <div class="podium-grid">
          ${card("🥈", "2 место", p2)}
          ${card("🥇", "1 место", p1, "first")}
          ${card("🥉", "3 место", p3)}
        </div>
      </div>
    `;
  }

  // ---------- Views ----------
  function renderHeader() {
    document.getElementById("tournamentTitleDisplay").textContent = state.name || "Турнир по бадминтону (3 лиги)";
    let totalDone = 0;
    let totalAll = 0;
    LEAGUE_IDS.forEach((id) => {
      const p = getLeagueProgress(id);
      totalDone += p.done;
      totalAll += p.total;
    });
    document.getElementById("globalProgressText").textContent = `${totalDone} / ${totalAll}`;
    const pct = totalAll ? Math.round((totalDone / totalAll) * 100) : 0;
    document.getElementById("overallProgressBar").style.width = `${pct}%`;

    document.querySelectorAll(".league-tab").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.league === activeLeague);
    });

    const subnav = document.getElementById("leagueSubnav");
    if (activeLeague === "all-results" || activeLeague === "schedule") {
      subnav.classList.add("hidden");
    } else {
      subnav.classList.remove("hidden");
      document.querySelectorAll(".subtab-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.subtab === activeSubtab);
      });
      const lp = getLeagueProgress(activeLeague);
      document.getElementById("leagueProgressBadge").textContent =
        `Группы: ${lp.gDone}/${lp.gTotal} • Плей-офф: ${lp.pDone}/${lp.pTotal}`;
    }
  }

  function renderGroupFormatSelectHtml(leagueId, groupId) {
    const current = getGroupFormatId(leagueId, groupId);
    const opts = Object.values(GAME_FORMATS)
      .map((f) => `<option value="${f.id}" ${current === f.id ? "selected" : ""}>${f.label}</option>`)
      .join("");
    return `<select class="group-format-select no-print" data-group-format="${groupId}" data-league-id="${leagueId}" title="Формат игр для этой группы">${opts}</select>`;
  }

  function renderSetupView(leagueId) {
    const meta = LEAGUE_META[leagueId];
    const groupsHtml = getLeagueGroups(leagueId)
      .map((g) => {
        const pairs = getGroupPairs(leagueId, g.id);
        const rows = pairs
          .map(
            (p, idx) => `
            <div class="pair-edit-row">
              <span class="pair-slot-num">${idx + 1}</span>
              <input type="text" data-edit-pair="${p.id}" data-league-id="${leagueId}" value="${escapeHtml(p.name)}" placeholder="Фамилия 1 / Фамилия 2">
            </div>
          `
          )
          .join("");
        return `
          <div class="group-setup-card">
            <div class="group-card-head">
              <h3>${g.name}</h3>
              <div class="toolbar" style="gap:6px;">
                ${renderGroupFormatSelectHtml(leagueId, g.id)}
                <span class="badge">${g.size} пары</span>
                <button class="btn btn-danger-outline btn-sm no-print" data-remove-group="${g.id}" data-league-id="${leagueId}" title="Удалить группу">✕</button>
              </div>
            </div>
            <div class="pair-edit-list">${rows}</div>
          </div>
        `;
      })
      .join("");

    return `
      <div class="panel-card">
        <div class="card-header compact">
          <div>
            <h2>${meta.title}: ${meta.subtitle}</h2>
            <p class="muted">${meta.description}</p>
          </div>
          <div class="toolbar no-print">
            <button class="btn btn-secondary" id="addGroup3Btn">+ Группа (3 пары)</button>
            <button class="btn btn-secondary" id="addGroup4Btn">+ Группа (4 пары)</button>
            <button class="btn btn-secondary" id="shuffleLeagueBtn">Случайная жеребьёвка</button>
            <button class="btn btn-secondary" id="bulkLeagueBtn">Загрузить списком</button>
            <button class="btn btn-danger-outline" id="resetLeagueScoresBtn">Сбросить счёт лиги</button>
          </div>
        </div>
      </div>

      <div class="groups-setup-grid">${groupsHtml}</div>

      <div class="bottom-actions no-print">
        <button class="btn btn-primary btn-lg" id="goToLeagueGroupsBtn">Перейти к групповому этапу →</button>
      </div>
    `;
  }

  function renderGroupsView(leagueId) {
    const meta = LEAGUE_META[leagueId];
    const lState = state.leagues[leagueId];
    const standings = computeLeagueGroupStandings(leagueId);

    const blocks = getLeagueGroups(leagueId)
      .map((g) => {
        const rows = standings[g.id];
        const matches = lState.groupMatches.filter((m) => m.group === g.id);
        const fmt = getGroupFormatSpec(leagueId, g.id);
        const doneCount = matches.filter((m) => evaluateMatch(m.sets, fmt.bestOf).completed).length;

        const styleFn = (r) => {
          if (leagueId === "league1") {
            return r.rank <= 2
              ? { tr: "row-q-top", pill: "green" }
              : { tr: "row-q-consol", pill: "amber" };
          }
          if (leagueId === "league2") {
            return r.rank === 1
              ? { tr: "row-q-top", pill: "green" }
              : { tr: "row-q-playoff", pill: "blue" };
          }
          return r.rank <= 2
            ? { tr: "row-q-top", pill: "green" }
            : { tr: "row-q-consol", pill: "amber" };
        };

        const legendHtml =
          leagueId === "league2"
            ? `<span><span class="legend-dot" style="background: var(--success);"></span>1 место — напрямую в 1/2</span>
               <span><span class="legend-dot" style="background: var(--blue);"></span>2–3 места — стыки за 1/2</span>`
            : leagueId === "league1"
            ? `<span><span class="legend-dot" style="background: var(--success);"></span>1–2 места — в 1/2 финала</span>
               <span><span class="legend-dot" style="background: var(--amber);"></span>3–4 места — за 5–7 места</span>`
            : `<span><span class="legend-dot" style="background: var(--success);"></span>1–2 места — в полуфинал (за 1–6)</span>
               <span><span class="legend-dot" style="background: var(--amber);"></span>3 место — утешит. за 7–9 места</span>`;

        return `
          <div class="group-block">
            <div class="group-block-head">
              <h3>${g.name} (${g.size} пары)</h3>
              <div class="toolbar" style="gap:8px;">
                ${renderGroupFormatSelectHtml(leagueId, g.id)}
                <span class="badge ${doneCount === matches.length ? "badge-success" : ""}">Матчей: ${doneCount} / ${matches.length}</span>
              </div>
            </div>
            <div class="group-block-body">
              <div>
                <div class="section-mini-title">Турнирная таблица</div>
                ${renderStandingsTableHtml(rows, leagueId, styleFn)}
                <div class="legend-row">${legendHtml}</div>
              </div>
              <div>
                <div class="section-mini-title">Матчи — ${fmt.fullLabel} (нажмите для ввода счёта)</div>
                ${matches.map((m) => renderMatchRowHtml(leagueId, "group", m, fmt.bestOf)).join("")}
              </div>
            </div>
          </div>
        `;
      })
      .join("");

    return `
      <div class="panel-card">
        <div class="card-header compact">
          <div>
            <h2>${meta.title} — Групповой этап</h2>
            <p class="muted">Таблицы и пары плей-офф обновляются автоматически по мере ввода результатов.</p>
          </div>
          <div class="toolbar no-print">
            <button class="btn btn-secondary btn-sm" id="printLeagueGroupProtocolsBtn">🖨 Протоколы групп</button>
            <button class="btn btn-ghost btn-sm" id="simulateGroupsBtn">Тест: заполнить счёт</button>
            <button class="btn btn-primary btn-sm" id="goToPlayoffBtn">Открыть плей-офф →</button>
          </div>
        </div>
      </div>
      ${blocks}
    `;
  }

  function renderMiniGroupBlock(leagueId, groupData, headClass, startPlace) {
    const styleFn = (r) => ({
      tr: startPlace === 1 && r.rank === 1 ? "row-q-top" : "",
      pill: startPlace === 1 ? (r.rank <= 3 ? "green" : "") : startPlace === 4 ? "blue" : "amber"
    });

    const matchesDone = groupData.matches.filter((m) => evaluateMatch(m.sets, state.playoffBestOf).completed).length;

    return `
      <div class="group-block">
        <div class="group-block-head ${headClass}">
          <h3>${groupData.title}</h3>
          <span class="badge">Матчей: ${matchesDone} / ${groupData.matches.length}</span>
        </div>
        <div class="group-block-body">
          <div>
            <div class="section-mini-title">Таблица (места ${startPlace}–${startPlace + 2})</div>
            ${renderStandingsTableHtml(groupData.table, leagueId, styleFn)}
          </div>
          <div>
            <div class="section-mini-title">Матчи кругового финала</div>
            ${groupData.matches.map((m) => renderMatchRowHtml(leagueId, "playoff", m, state.playoffBestOf)).join("")}
          </div>
        </div>
      </div>
    `;
  }

  function renderPlayoffView(leagueId) {
    const meta = LEAGUE_META[leagueId];
    const model = buildPlayoffModel(leagueId);
    const lp = getLeagueProgress(leagueId);
    const warnBanner =
      lp.gDone < lp.gTotal
        ? `<div class="info-banner">В группах сыграно <strong>${lp.gDone} из ${lp.gTotal}</strong> матчей. Ниже показаны текущие предварительные пары — после завершения групп сетка обновится автоматически.</div>`
        : "";

    if (leagueId === "league1") {
      return `
        <div class="panel-card">
          <div class="card-header compact">
            <div>
              <h2>${meta.title} — Плей-офф и утешительные</h2>
              <p class="muted">1–2 места разыгрывают 1–4 места, 3–4 места (A3, A4, B3) — круговой турнир за 5–7 места.</p>
            </div>
            <div class="toolbar no-print">
              <button class="btn btn-secondary btn-sm" id="printLeaguePlayoffProtocolsBtn">🖨 Протоколы плей-офф</button>
              <button class="btn btn-ghost btn-sm" id="simulateAllPlayoffsBtn">Тест: заполнить плей-офф (все лиги)</button>
            </div>
          </div>
        </div>
        ${warnBanner}
        <div class="playoff-grid">
          <div class="bracket-col-card">
            <div class="bracket-col-title">1/2 финала</div>
            ${renderBracketCardHtml(leagueId, model.sf1)}
            ${renderBracketCardHtml(leagueId, model.sf2)}
          </div>
          <div class="bracket-col-card">
            <div class="bracket-col-title">Финал и 3-е место</div>
            ${renderBracketCardHtml(leagueId, model.finalM, true)}
            ${renderBracketCardHtml(leagueId, model.thirdM)}
          </div>
        </div>
        ${renderMiniGroupBlock(leagueId, model.consol, "gray-head", 5)}
      `;
    }

    if (leagueId === "league2") {
      return `
        <div class="panel-card">
          <div class="card-header compact">
            <div>
              <h2>${meta.title} — Плей-офф</h2>
              <p class="muted">1-е места (A1, B1) сразу в полуфинале. 2–3 места разных групп играют стыковые матчи за выход в 1/2.</p>
            </div>
            <div class="toolbar no-print">
              <button class="btn btn-secondary btn-sm" id="printLeaguePlayoffProtocolsBtn">🖨 Протоколы плей-офф</button>
              <button class="btn btn-ghost btn-sm" id="simulateAllPlayoffsBtn">Тест: заполнить плей-офф (все лиги)</button>
            </div>
          </div>
        </div>
        ${warnBanner}
        <div class="playoff-grid">
          <div class="bracket-col-card">
            <div class="bracket-col-title">Стыки (за выход в 1/2)</div>
            ${renderBracketCardHtml(leagueId, model.pi1)}
            ${renderBracketCardHtml(leagueId, model.pi2)}
          </div>
          <div class="bracket-col-card">
            <div class="bracket-col-title">1/2 финала</div>
            ${renderBracketCardHtml(leagueId, model.sf1)}
            ${renderBracketCardHtml(leagueId, model.sf2)}
          </div>
          <div class="bracket-col-card">
            <div class="bracket-col-title">Финальные матчи</div>
            ${renderBracketCardHtml(leagueId, model.finalM, true)}
            ${renderBracketCardHtml(leagueId, model.thirdM)}
            ${renderBracketCardHtml(leagueId, model.fifthM)}
          </div>
        </div>
      `;
    }

    // league3
    return `
      <div class="panel-card">
        <div class="card-header compact">
          <div>
            <h2>${meta.title} — Полуфиналы и финалы 3-х команд</h2>
            <p class="muted">1–2 места групп играют 3 полуфинала. Победители — круговой финал за 1–3 места, проигравшие — за 4–6 места. Третьи места — утешительный за 7–9 места.</p>
          </div>
          <div class="toolbar no-print">
            <button class="btn btn-secondary btn-sm" id="printLeaguePlayoffProtocolsBtn">🖨 Протоколы плей-офф</button>
              <button class="btn btn-ghost btn-sm" id="simulateAllPlayoffsBtn">Тест: заполнить плей-офф (все лиги)</button>
          </div>
        </div>
      </div>
      ${warnBanner}
      <div class="panel-card">
        <div class="bracket-col-title" style="max-width: 300px; margin: 0 auto 12px;">Полуфиналы (1–2 места групп)</div>
        <div class="playoff-grid" style="margin-bottom: 0;">
          ${renderBracketCardHtml(leagueId, model.sf1)}
          ${renderBracketCardHtml(leagueId, model.sf2)}
          ${renderBracketCardHtml(leagueId, model.sf3)}
        </div>
      </div>
      ${renderMiniGroupBlock(leagueId, model.finGroup, "gold-head", 1)}
      ${renderMiniGroupBlock(leagueId, model.midGroup, "blue-head", 4)}
      ${renderMiniGroupBlock(leagueId, model.lowGroup, "gray-head", 7)}
    `;
  }

  function renderLeagueResultsView(leagueId) {
    const meta = LEAGUE_META[leagueId];
    const model = buildPlayoffModel(leagueId);
    const totalPairs = state.leagues[leagueId].pairs.length;

    const placedIds = new Set(model.placements.map((p) => p.pairId));
    const rowsHtml = model.placements
      .sort((a, b) => a.place - b.place)
      .map((pl) => {
        const pair = getPair(leagueId, pl.pairId);
        if (!pair) return "";
        const medal = pl.place === 1 ? "🥇 " : pl.place === 2 ? "🥈 " : pl.place === 3 ? "🥉 " : "";
        return `
          <tr>
            <td><strong>${medal}${pl.place}</strong></td>
            <td class="name-col"><strong>${escapeHtml(pair.name)}</strong></td>
            <td><span class="badge">${pair.group}</span></td>
            <td style="text-align:left; color: var(--text-muted);">${escapeHtml(pl.stage)}</td>
          </tr>
        `;
      })
      .join("");

    const missingHtml =
      placedIds.size < totalPairs
        ? `<p class="muted" style="margin-top: 10px;">Не все места ещё разыграны (${placedIds.size} из ${totalPairs}). Завершите оставшиеся матчи.</p>`
        : "";

    return `
      ${renderPodiumHtml(leagueId, model.placements, meta.title)}
      <div class="panel-card">
        <div class="card-header">
          <h2>Итоговые места — ${meta.title}</h2>
        </div>
        <div class="table-wrap">
          <table class="standings-table">
            <thead>
              <tr>
                <th>Место</th>
                <th class="name-col">Пара</th>
                <th>Группа</th>
                <th style="text-align:left;">Этап</th>
              </tr>
            </thead>
            <tbody>${rowsHtml || `<tr><td colspan="4" class="muted" style="padding:16px;">Результатов пока нет.</td></tr>`}</tbody>
          </table>
        </div>
        ${missingHtml}
      </div>
    `;
  }

  function renderAllResultsView() {
    const cards = LEAGUE_IDS.map((leagueId) => {
      const meta = LEAGUE_META[leagueId];
      const model = buildPlayoffModel(leagueId);
      const lp = getLeagueProgress(leagueId);

      const rows = model.placements
        .sort((a, b) => a.place - b.place)
        .map((pl) => {
          const pair = getPair(leagueId, pl.pairId);
          if (!pair) return "";
          const medal = pl.place === 1 ? "🥇 " : pl.place === 2 ? "🥈 " : pl.place === 3 ? "🥉 " : "";
          return `
            <tr>
              <td><strong>${medal}${pl.place}</strong></td>
              <td class="name-col">${escapeHtml(pair.name)}</td>
              <td><span class="badge">${pair.group}</span></td>
            </tr>
          `;
        })
        .join("");

      return `
        <div class="panel-card">
          <div class="card-header">
            <div>
              <h3>${meta.title}</h3>
              <p class="muted">${meta.subtitle}</p>
            </div>
            <span class="badge ${lp.done === lp.total ? "badge-success" : ""}">${lp.done} / ${lp.total}</span>
          </div>
          <div class="table-wrap">
            <table class="standings-table">
              <thead>
                <tr><th>Место</th><th class="name-col">Пара</th><th>Гр.</th></tr>
              </thead>
              <tbody>${rows || `<tr><td colspan="3" class="muted" style="padding:12px;">Матчи ещё не завершены</td></tr>`}</tbody>
            </table>
          </div>
        </div>
      `;
    }).join("");

    return `
      <div class="panel-card">
        <div class="card-header compact">
          <div>
            <h2>Сводные итоги всех 3 лиг</h2>
            <p class="muted">Лига 1 (7 пар) • Лига 2 (6 пар) • Лига 3 (9 пар)</p>
          </div>
        </div>
      </div>
      <div class="summary-leagues-grid">${cards}</div>
    `;
  }

  // ---------- Schedule & Courts Helpers ----------
  function matchKey(leagueId, kind, matchId) {
    return `${leagueId}|${kind}|${matchId}`;
  }

  function extractPlayerNames(pairName) {
    return String(pairName || "")
      .split("/")
      .map((s) => s.trim())
      .filter(Boolean);
  }

  function normalizePlayerToken(name) {
    return String(name || "")
      .trim()
      .toLowerCase()
      .replace(/ё/g, "е")
      .replace(/\s+/g, " ");
  }

  function getMatchPlayerTokens(item) {
    const names = [...extractPlayerNames(item.p1Name), ...extractPlayerNames(item.p2Name)];
    const unique = new Map();
    names.forEach((n) => {
      const tok = normalizePlayerToken(n);
      if (tok && !unique.has(tok)) unique.set(tok, n);
    });
    return unique; // Map<normalizedToken, displayName>
  }

  function getPairConflicts(pairId, pairName, busyPairIds, busyPlayers, excludeCourt = null) {
    const hits = [];
    const seenCourts = new Set();
    if (busyPairIds[pairId] && busyPairIds[pairId] !== excludeCourt) {
      return [{ court: busyPairIds[pairId], label: `Корт ${busyPairIds[pairId]}` }];
    }
    extractPlayerNames(pairName).forEach((name) => {
      const tok = normalizePlayerToken(name);
      const busyCourt = busyPlayers[tok];
      if (busyCourt && busyCourt !== excludeCourt) {
        const k = `${tok}|${busyCourt}`;
        if (!seenCourts.has(k)) {
          seenCourts.add(k);
          hits.push({ court: busyCourt, name, label: `${name} — корт ${busyCourt}` });
        }
      }
    });
    return hits;
  }

  function hasAnyMatchConflict(item, busyPairIds, busyPlayers) {
    return (
      getPairConflicts(item.p1Id, item.p1Name, busyPairIds, busyPlayers).length > 0 ||
      getPairConflicts(item.p2Id, item.p2Name, busyPairIds, busyPlayers).length > 0
    );
  }

  function getAllScheduleItems() {
    const items = [];

    // 1. Interleave group matches wave-by-wave across all 3 leagues (and across groups within each league)
    const groupQueues = {};
    let maxGroupLen = 0;
    LEAGUE_IDS.forEach((lid) => {
      const lState = state.leagues[lid];
      const byGroup = getLeagueGroups(lid).map((g) => lState.groupMatches.filter((m) => m.group === g.id));
      const maxInG = Math.max(0, ...byGroup.map((arr) => arr.length));
      const interleaved = [];
      for (let r = 0; r < maxInG; r++) {
        byGroup.forEach((arr) => {
          if (arr[r]) interleaved.push(arr[r]);
        });
      }
      groupQueues[lid] = interleaved;
      if (interleaved.length > maxGroupLen) maxGroupLen = interleaved.length;
    });

    for (let i = 0; i < maxGroupLen; i++) {
      LEAGUE_IDS.forEach((lid) => {
        const m = groupQueues[lid][i];
        if (!m) return;
        const p1 = getPair(lid, m.p1Id);
        const p2 = getPair(lid, m.p2Id);
        if (!p1 || !p2) return;
        const fmt = getGroupFormatSpec(lid, m.group);
        const ev = evaluateMatch(m.sets, fmt.bestOf);
        items.push({
          key: matchKey(lid, "group", m.id),
          leagueId: lid,
          leagueTitle: LEAGUE_META[lid].title,
          kind: "group",
          matchId: m.id,
          stageLabel: `Группа ${m.group} (${fmt.label})`,
          fullStage: `${LEAGUE_META[lid].title} • Группа ${m.group}`,
          p1Id: m.p1Id,
          p2Id: m.p2Id,
          p1Name: p1.name,
          p2Name: p2.name,
          bestOf: fmt.bestOf,
          targetPoints: fmt.targetPoints,
          completed: ev.completed,
          scoreSummary: ev.completed
            ? `${ev.setsWon1}:${ev.setsWon2} (${ev.validSets.map((s) => `${s[0]}:${s[1]}`).join(", ")})`
            : ""
        });
      });
    }

    // 2. Interleave ready playoff matches across all 3 leagues so no league waits for another
    const playoffQueues = {};
    let maxPoLen = 0;
    LEAGUE_IDS.forEach((lid) => {
      const model = buildPlayoffModel(lid);
      const ready = model.allPlayoffMatches.filter((m) => getPair(lid, m.p1Id) && getPair(lid, m.p2Id));
      playoffQueues[lid] = ready;
      if (ready.length > maxPoLen) maxPoLen = ready.length;
    });

    for (let i = 0; i < maxPoLen; i++) {
      LEAGUE_IDS.forEach((lid) => {
        const m = playoffQueues[lid][i];
        if (!m) return;
        const p1 = getPair(lid, m.p1Id);
        const p2 = getPair(lid, m.p2Id);
        const ev = evaluateMatch(m.sets, state.playoffBestOf);
        items.push({
          key: matchKey(lid, "playoff", m.id),
          leagueId: lid,
          leagueTitle: LEAGUE_META[lid].title,
          kind: "playoff",
          matchId: m.id,
          stageLabel: m.label,
          fullStage: `${LEAGUE_META[lid].title} • ${m.label}`,
          p1Id: m.p1Id,
          p2Id: m.p2Id,
          p1Name: p1.name,
          p2Name: p2.name,
          bestOf: state.playoffBestOf,
          completed: ev.completed,
          scoreSummary: ev.completed
            ? `${ev.setsWon1}:${ev.setsWon2} (${ev.validSets.map((s) => `${s[0]}:${s[1]}`).join(", ")})`
            : ""
        });
      });
    }

    return items;
  }

  function getAssignedCourtMap(allItems) {
    const itemByKey = {};
    allItems.forEach((it) => (itemByKey[it.key] = it));

    const courtToItem = {};
    const keyToCourt = {};
    const busyPairIds = {}; // pairId -> courtStr
    const busyPlayers = {}; // normalizedPlayerName -> courtStr

    const courts = Math.max(1, Number(state.courtsCount) || 3);
    for (let c = 1; c <= courts; c++) {
      const cStr = String(c);
      const asgn = state.courtAssignments?.[cStr];
      if (!asgn) continue;
      const k = matchKey(asgn.leagueId, asgn.kind, asgn.matchId);
      const it = itemByKey[k];
      if (it && !it.completed) {
        courtToItem[cStr] = it;
        keyToCourt[k] = cStr;
        busyPairIds[it.p1Id] = cStr;
        busyPairIds[it.p2Id] = cStr;
        getMatchPlayerTokens(it).forEach((_, tok) => {
          busyPlayers[tok] = cStr;
        });
      } else {
        // clean stale assignment
        delete state.courtAssignments[cStr];
      }
    }

    return { courtToItem, keyToCourt, busyPairIds, busyPlayers };
  }

  function getNextCandidateForQueue(allItems, keyToCourt, busyPairIds, busyPlayers, preferredLeague = "ALL") {
    const pending = allItems.filter((it) => {
      if (it.completed) return false;
      if (keyToCourt[it.key]) return false;
      if (preferredLeague !== "ALL" && it.leagueId !== preferredLeague) return false;
      return true;
    });
    if (!pending.length) return null;

    // Strictly avoid scheduling any player who is already playing on another court (across all leagues!)
    const free = pending.filter((it) => !hasAnyMatchConflict(it, busyPairIds, busyPlayers));
    if (!free.length) return null;
    const pool = free;

    // Count how many live matches each league currently has on courts
    const activeCountByLeague = { league1: 0, league2: 0, league3: 0 };
    Object.keys(keyToCourt).forEach((k) => {
      const lid = k.split("|")[0];
      if (activeCountByLeague[lid] !== undefined) activeCountByLeague[lid]++;
    });

    // Pick a match from the league with the fewest currently active matches (balances all 3 leagues in parallel!)
    if (preferredLeague === "ALL") {
      let best = pool[0];
      let bestCount = activeCountByLeague[best.leagueId] ?? 0;
      for (let i = 1; i < pool.length; i++) {
        const cnt = activeCountByLeague[pool[i].leagueId] ?? 0;
        if (cnt < bestCount) {
          best = pool[i];
          bestCount = cnt;
        }
      }
      return best;
    }

    return pool[0];
  }

  function assignMatchToCourt(courtNum, leagueId, kind, matchId) {
    const cStr = String(courtNum);
    const allItems = getAllScheduleItems();
    const { busyPairIds, busyPlayers } = getAssignedCourtMap(allItems);
    const target = allItems.find((it) => it.leagueId === leagueId && it.kind === kind && it.matchId === matchId);
    if (target) {
      const conflicts = [
        ...getPairConflicts(target.p1Id, target.p1Name, busyPairIds, busyPlayers, cStr),
        ...getPairConflicts(target.p2Id, target.p2Name, busyPairIds, busyPlayers, cStr)
      ];
      if (conflicts.length > 0) {
        const details = conflicts.map((c) => c.label).join(", ");
        const ok = confirm(
          `Пересечение игроков!\nСейчас на другом корте уже играют: ${details}.\nВсё равно вызвать этот матч на Корт №${cStr}?`
        );
        if (!ok) return;
      }
    }

    // Remove this match from any other court first
    Object.keys(state.courtAssignments || {}).forEach((k) => {
      const a = state.courtAssignments[k];
      if (a && a.leagueId === leagueId && a.kind === kind && a.matchId === matchId) {
        delete state.courtAssignments[k];
      }
    });
    state.courtAssignments[cStr] = { leagueId, kind, matchId };
    saveState();
    render();
    showToast(`Матч вызван на Корт №${cStr}`);
  }

  function releaseCourt(courtNum) {
    delete state.courtAssignments[String(courtNum)];
    saveState();
    render();
    showToast(`Корт №${courtNum} освобождён`);
  }

  function callNextToCourt(courtNum) {
    const allItems = getAllScheduleItems();
    const { keyToCourt, busyPairIds, busyPlayers } = getAssignedCourtMap(allItems);
    const next = getNextCandidateForQueue(allItems, keyToCourt, busyPairIds, busyPlayers, scheduleLeagueFilter);
    if (!next) {
      showToast("Нет доступных матчей без пересечения игроков");
      return;
    }
    assignMatchToCourt(courtNum, next.leagueId, next.kind, next.matchId);
  }

  function autoFillFreeCourts() {
    const courts = Math.max(1, Number(state.courtsCount) || 3);
    let filled = 0;
    for (let c = 1; c <= courts; c++) {
      const cStr = String(c);
      const allItems = getAllScheduleItems();
      const { courtToItem, keyToCourt, busyPairIds, busyPlayers } = getAssignedCourtMap(allItems);
      if (courtToItem[cStr]) continue;
      const next = getNextCandidateForQueue(allItems, keyToCourt, busyPairIds, busyPlayers, scheduleLeagueFilter);
      if (!next) break;
      state.courtAssignments[cStr] = { leagueId: next.leagueId, kind: next.kind, matchId: next.matchId };
      filled++;
    }
    saveState();
    render();
    showToast(filled ? `Назначено матчей на корты: ${filled}` : "Нет свободных кортов или матчей без пересечений");
  }

  function renderScheduleView() {
    const courts = Math.max(1, Number(state.courtsCount) || 3);
    const allItems = getAllScheduleItems();
    const { courtToItem, keyToCourt, busyPairIds, busyPlayers } = getAssignedCourtMap(allItems);

    const previewNext = getNextCandidateForQueue(allItems, keyToCourt, busyPairIds, busyPlayers, scheduleLeagueFilter);

    const courtCards = [];
    for (let c = 1; c <= courts; c++) {
      const cStr = String(c);
      const liveItem = courtToItem[cStr];
      if (liveItem) {
        courtCards.push(`
          <div class="court-card live">
            <div class="court-card-head">
              <span class="court-title">Корт №${c}</span>
              <span class="court-status-pill"><span class="live-dot"></span>Идёт игра</span>
            </div>
            <div class="court-card-body">
              <div>
                <div class="court-match-stage">${escapeHtml(liveItem.fullStage)}</div>
                <div class="court-vs-box">
                  <div class="court-pair-name">${escapeHtml(liveItem.p1Name)}</div>
                  <div class="court-vs-divider">vs</div>
                  <div class="court-pair-name">${escapeHtml(liveItem.p2Name)}</div>
                </div>
              </div>
              <div class="court-actions no-print">
                <button class="btn btn-primary btn-sm" data-open-match="${liveItem.matchId}" data-match-kind="${liveItem.kind}" data-league-id="${liveItem.leagueId}">✎ Ввести счёт</button>
                <button class="btn btn-secondary btn-sm" data-print-match="${liveItem.matchId}" data-match-kind="${liveItem.kind}" data-league-id="${liveItem.leagueId}">🖨 Протокол</button>
                <button class="btn btn-ghost btn-sm" data-release-court="${c}">Освободить</button>
              </div>
            </div>
          </div>
        `);
      } else {
        const nextHint = previewNext
          ? `<div class="court-next-hint"><strong>Следующие:</strong> ${escapeHtml(previewNext.fullStage)}<br>${escapeHtml(previewNext.p1Name)} — ${escapeHtml(previewNext.p2Name)}</div>`
          : "";
        courtCards.push(`
          <div class="court-card">
            <div class="court-card-head">
              <span class="court-title">Корт №${c}</span>
              <span class="court-status-pill">Свободен</span>
            </div>
            <div class="court-card-body">
              <div class="court-empty-box">Корт свободен — можно вызывать следующую пару</div>
              ${nextHint}
              <div class="court-actions no-print">
                <button class="btn btn-primary" style="width:100%;" data-call-next="${c}" ${!previewNext ? "disabled" : ""}>▶ Вызвать следующий матч</button>
              </div>
            </div>
          </div>
        `);
      }
    }

    const filteredQueue = allItems.filter((it) => {
      if (scheduleLeagueFilter !== "ALL" && it.leagueId !== scheduleLeagueFilter) return false;
      if (scheduleHideDone && it.completed) return false;
      return true;
    });

    const filterPills = [
      { id: "ALL", label: "Все лиги" },
      ...LEAGUE_IDS.map((id) => ({ id, label: LEAGUE_META[id].title }))
    ]
      .map(
        (p) =>
          `<button class="subtab-btn ${scheduleLeagueFilter === p.id ? "active" : ""}" data-sched-filter="${p.id}">${p.label}</button>`
      )
      .join("");

    const queueRows = filteredQueue
      .map((it, idx) => {
        const onCourt = keyToCourt[it.key];
        const c1List = !onCourt ? getPairConflicts(it.p1Id, it.p1Name, busyPairIds, busyPlayers) : [];
        const c2List = !onCourt ? getPairConflicts(it.p2Id, it.p2Name, busyPairIds, busyPlayers) : [];
        const c1Badge = c1List.map((c) => `<span class="queue-conflict-badge">${escapeHtml(c.label)}</span>`).join("");
        const c2Badge = c2List.map((c) => `<span class="queue-conflict-badge">${escapeHtml(c.label)}</span>`).join("");
        const rowClass = onCourt ? "is-live" : it.completed ? "is-done" : "";

        const statusCell = onCourt
          ? `<span class="badge badge-success">На корте №${onCourt}</span>`
          : it.completed
          ? `<span class="badge">${escapeHtml(it.scoreSummary)}</span>`
          : c1List.length || c2List.length
          ? `<span class="badge badge-amber">Игрок занят</span>`
          : `<span class="muted">Ожидает</span>`;

        const courtBtns = !it.completed
          ? Array.from({ length: courts }, (_, i) => i + 1)
              .map(
                (cNum) =>
                  `<button class="court-mini-btn ${onCourt === String(cNum) ? "active" : ""}" data-assign-court="${cNum}" data-match-id="${it.matchId}" data-match-kind="${it.kind}" data-league-id="${it.leagueId}" title="Вызвать на корт №${cNum}">${cNum}</button>`
              )
              .join("")
          : "—";

        return `
          <tr class="queue-table-row ${rowClass}">
            <td class="col-hide-sm">${idx + 1}</td>
            <td><span class="badge">${escapeHtml(it.leagueTitle)}</span></td>
            <td class="col-hide-sm" style="text-align:left; font-size:12.5px; color: var(--text-muted);">${escapeHtml(it.stageLabel)}</td>
            <td class="name-col">
              <strong>${escapeHtml(it.p1Name)}</strong>${c1Badge}
              <span class="muted"> vs </span>
              <strong>${escapeHtml(it.p2Name)}</strong>${c2Badge}
            </td>
            <td>${statusCell}</td>
            <td class="no-print"><div class="court-assign-btns">${courtBtns}</div></td>
            <td class="no-print">
              <div class="toolbar" style="justify-content:center; gap:4px;">
                <button class="btn btn-ghost btn-sm" data-print-match="${it.matchId}" data-match-kind="${it.kind}" data-league-id="${it.leagueId}" title="Протокол для судьи">🖨</button>
                <button class="btn btn-ghost btn-sm" data-open-match="${it.matchId}" data-match-kind="${it.kind}" data-league-id="${it.leagueId}" title="Ввести счёт">✎</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");

    const pendingCount = allItems.filter((i) => !i.completed).length;

    return `
      <div class="panel-card">
        <div class="card-header compact">
          <div>
            <h2>Корты сейчас (онлайн-табло)</h2>
            <p class="muted">Наглядный статус каждого корта. Осталось несыгранных матчей: <strong>${pendingCount}</strong>.</p>
          </div>
          <div class="toolbar no-print">
            <label class="checkbox-label" style="gap:6px;">
              Кортов:
              <input type="number" id="scheduleCourtsCountInput" min="1" max="16" value="${courts}" style="width:60px; padding:5px 7px; border:1px solid var(--border); border-radius:6px;">
            </label>
            <button class="btn btn-primary btn-sm" id="autoFillCourtsBtn">▶ Заполнить свободные корты</button>
          </div>
        </div>
      </div>

      <div class="courts-grid">${courtCards.join("")}</div>

      <div class="panel-card">
        <div class="queue-filter-row no-print">
          <div class="subnav-pills">${filterPills}</div>
          <label class="checkbox-label">
            <input type="checkbox" id="scheduleHideDoneCheckbox" ${scheduleHideDone ? "checked" : ""}>
            Скрыть завершённые
          </label>
        </div>

        <div class="table-wrap">
          <table class="standings-table queue-table">
            <thead>
              <tr>
                <th class="col-hide-sm">#</th>
                <th>Лига</th>
                <th class="col-hide-sm" style="text-align:left;">Стадия</th>
                <th class="name-col">Встреча</th>
                <th>Статус / Счёт</th>
                <th class="no-print">На корт №</th>
                <th class="no-print">Действия</th>
              </tr>
            </thead>
            <tbody>
              ${queueRows || `<tr><td colspan="7" class="muted" style="padding:18px;">Нет матчей по выбранному фильтру.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function render() {
    renderHeader();
    const root = document.getElementById("appRoot");

    if (activeLeague === "all-results") {
      root.innerHTML = renderAllResultsView();
      return;
    }

    if (activeLeague === "schedule") {
      root.innerHTML = renderScheduleView();
      bindDynamicEvents();
      return;
    }

    if (activeSubtab === "setup") root.innerHTML = renderSetupView(activeLeague);
    else if (activeSubtab === "groups") root.innerHTML = renderGroupsView(activeLeague);
    else if (activeSubtab === "playoff") root.innerHTML = renderPlayoffView(activeLeague);
    else root.innerHTML = renderLeagueResultsView(activeLeague);

    bindDynamicEvents();
  }

  function bindDynamicEvents() {
    const root = document.getElementById("appRoot");

    root.querySelectorAll("[data-group-format]").forEach((sel) => {
      sel.addEventListener("change", () => {
        const lid = sel.dataset.leagueId;
        const gid = sel.dataset.groupFormat;
        if (!state.leagues[lid].groupFormats) state.leagues[lid].groupFormats = {};
        state.leagues[lid].groupFormats[gid] = sel.value;
        saveState();
        render();
        showToast(`${LEAGUE_META[lid].title}, Группа ${gid}: формат ${getFormatSpec(sel.value).fullLabel}`);
      });
    });

    root.querySelectorAll("[data-edit-pair]").forEach((inp) => {
      inp.addEventListener("input", () => {
        const pair = getPair(inp.dataset.leagueId, inp.dataset.editPair);
        if (pair) {
          pair.name = inp.value.trim() || "Без названия";
          saveState();
        }
      });
    });

    root.querySelectorAll("[data-print-match]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        openProtocolForMatch(btn.dataset.leagueId, btn.dataset.matchKind, btn.dataset.printMatch);
      });
    });

    root.querySelectorAll("[data-open-match]").forEach((el) => {
      el.addEventListener("click", () =>
        openScoreModal(el.dataset.leagueId, el.dataset.matchKind, el.dataset.openMatch)
      );
    });

    const printGrpBtn = document.getElementById("printLeagueGroupProtocolsBtn");
    if (printGrpBtn) printGrpBtn.addEventListener("click", () => openProtocolsForLeagueGroups(activeLeague));

    const printPoBtn = document.getElementById("printLeaguePlayoffProtocolsBtn");
    if (printPoBtn) printPoBtn.addEventListener("click", () => openProtocolsForLeaguePlayoff(activeLeague));

    const goGroups = document.getElementById("goToLeagueGroupsBtn");
    if (goGroups) goGroups.addEventListener("click", () => { activeSubtab = "groups"; render(); });

    const goPlayoff = document.getElementById("goToPlayoffBtn");
    if (goPlayoff) goPlayoff.addEventListener("click", () => { activeSubtab = "playoff"; render(); });

    const addG3 = document.getElementById("addGroup3Btn");
    if (addG3) addG3.addEventListener("click", () => addGroupToLeague(activeLeague, 3));

    const addG4 = document.getElementById("addGroup4Btn");
    if (addG4) addG4.addEventListener("click", () => addGroupToLeague(activeLeague, 4));

    root.querySelectorAll("[data-remove-group]").forEach((btn) => {
      btn.addEventListener("click", () =>
        removeGroupFromLeague(btn.dataset.leagueId, btn.dataset.removeGroup)
      );
    });

    const shuffleBtn = document.getElementById("shuffleLeagueBtn");
    if (shuffleBtn) shuffleBtn.addEventListener("click", () => shuffleLeague(activeLeague));

    const bulkBtn = document.getElementById("bulkLeagueBtn");
    if (bulkBtn) bulkBtn.addEventListener("click", () => openBulkModal(activeLeague));

    const resetBtn = document.getElementById("resetLeagueScoresBtn");
    if (resetBtn) resetBtn.addEventListener("click", () => resetLeagueScores(activeLeague));

    const simBtn = document.getElementById("simulateGroupsBtn");
    if (simBtn) simBtn.addEventListener("click", () => simulateGroupMatches(activeLeague));

    const simAllPoBtn = document.getElementById("simulateAllPlayoffsBtn");
    if (simAllPoBtn) simAllPoBtn.addEventListener("click", simulateAllPlayoffs);

    // Schedule & Courts bindings
    root.querySelectorAll("[data-call-next]").forEach((btn) => {
      btn.addEventListener("click", () => callNextToCourt(btn.dataset.callNext));
    });
    root.querySelectorAll("[data-release-court]").forEach((btn) => {
      btn.addEventListener("click", () => releaseCourt(btn.dataset.releaseCourt));
    });
    root.querySelectorAll("[data-assign-court]").forEach((btn) => {
      btn.addEventListener("click", () =>
        assignMatchToCourt(btn.dataset.assignCourt, btn.dataset.leagueId, btn.dataset.matchKind, btn.dataset.matchId)
      );
    });
    root.querySelectorAll("[data-sched-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        scheduleLeagueFilter = btn.dataset.schedFilter;
        render();
      });
    });
    const autoFillBtn = document.getElementById("autoFillCourtsBtn");
    if (autoFillBtn) autoFillBtn.addEventListener("click", autoFillFreeCourts);

    const hideDoneCb = document.getElementById("scheduleHideDoneCheckbox");
    if (hideDoneCb) {
      hideDoneCb.addEventListener("change", () => {
        scheduleHideDone = hideDoneCb.checked;
        render();
      });
    }

    const schedCourtsInput = document.getElementById("scheduleCourtsCountInput");
    if (schedCourtsInput) {
      schedCourtsInput.addEventListener("change", () => {
        state.courtsCount = Math.min(16, Math.max(1, Number(schedCourtsInput.value) || 3));
        saveState();
        render();
      });
    }
  }

  // ---------- Actions ----------
  function addGroupToLeague(leagueId, size = 3) {
    const lState = state.leagues[leagueId];
    if (!Array.isArray(lState.groups)) {
      lState.groups = LEAGUE_META[leagueId].groups.map((g) => ({ ...g }));
    }

    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    const usedIds = new Set(lState.groups.map((g) => g.id));
    let nextId = null;
    for (const ch of alphabet) {
      if (!usedIds.has(ch)) {
        nextId = ch;
        break;
      }
    }
    if (!nextId) {
      showToast("Достигнут лимит групп");
      return;
    }

    const groupObj = { id: nextId, name: `Группа ${nextId}`, size: size === 4 ? 4 : 3 };
    lState.groups.push(groupObj);

    if (!lState.groupFormats) lState.groupFormats = {};
    lState.groupFormats[nextId] = state.defaultGroupFormat || "21x3";

    const ids = [];
    for (let slot = 0; slot < groupObj.size; slot++) {
      const id = `${leagueId}_${nextId}_${slot}`;
      lState.pairs.push({
        id,
        name: `Пара ${nextId}${slot + 1}`,
        group: nextId,
        slot
      });
      ids.push(id);
    }

    roundRobinPairs(groupObj.size).forEach(([a, b], mIdx) => {
      lState.groupMatches.push({
        id: `${leagueId}_g_${nextId}_${mIdx}`,
        group: nextId,
        p1Id: ids[a],
        p2Id: ids[b],
        sets: []
      });
    });

    saveState();
    render();
    showToast(`Добавлена ${groupObj.name} (${groupObj.size} пары)`);
  }

  function removeGroupFromLeague(leagueId, groupId) {
    const lState = state.leagues[leagueId];
    if (!Array.isArray(lState.groups)) {
      lState.groups = LEAGUE_META[leagueId].groups.map((g) => ({ ...g }));
    }
    if (lState.groups.length <= 1) {
      showToast("В лиге должна остаться хотя бы одна группа");
      return;
    }

    const hasScores = lState.groupMatches.some((m) => m.group === groupId && m.sets && m.sets.length > 0);
    if (hasScores && !confirm(`В Группе ${groupId} уже есть сыгранные матчи. Удалить группу и её результаты?`)) {
      return;
    }

    lState.groups = lState.groups.filter((g) => g.id !== groupId);
    lState.pairs = lState.pairs.filter((p) => p.group !== groupId);
    lState.groupMatches = lState.groupMatches.filter((m) => m.group !== groupId);
    if (lState.groupFormats) delete lState.groupFormats[groupId];

    if (state.courtAssignments) {
      Object.keys(state.courtAssignments).forEach((cStr) => {
        const a = state.courtAssignments[cStr];
        if (a && a.leagueId === leagueId && a.kind === "group" && a.matchId.includes(`_g_${groupId}_`)) {
          delete state.courtAssignments[cStr];
        }
      });
    }

    saveState();
    render();
    showToast(`Группа ${groupId} удалена`);
  }

  function shuffleLeague(leagueId) {
    const lState = state.leagues[leagueId];
    const hasScores = lState.groupMatches.some((m) => m.sets && m.sets.length) ||
      Object.values(lState.playoffScores).some((s) => s && s.length);
    if (hasScores) {
      if (!confirm(`В ${LEAGUE_META[leagueId].title} уже есть результаты. Жеребьёвка сбросит счёт этой лиги. Продолжить?`)) return;
    }
    const names = lState.pairs.map((p) => p.name);
    for (let i = names.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [names[i], names[j]] = [names[j], names[i]];
    }
    lState.pairs.forEach((p, idx) => (p.name = names[idx]));
    lState.groupMatches.forEach((m) => (m.sets = []));
    lState.playoffScores = {};
    saveState();
    render();
    showToast(`Проведена жеребьёвка: ${LEAGUE_META[leagueId].title}`);
  }

  function resetLeagueScores(leagueId) {
    if (!confirm(`Сбросить все результаты в ${LEAGUE_META[leagueId].title}? Названия пар сохранятся.`)) return;
    const lState = state.leagues[leagueId];
    lState.groupMatches.forEach((m) => (m.sets = []));
    lState.playoffScores = {};
    saveState();
    render();
    showToast(`Результаты ${LEAGUE_META[leagueId].title} сброшены`);
  }

  function simulateGroupMatches(leagueId) {
    const lState = state.leagues[leagueId];
    const rem = lState.groupMatches.filter((m) => {
      const fmt = getGroupFormatSpec(leagueId, m.group);
      return !evaluateMatch(m.sets, fmt.bestOf).completed;
    });
    if (!rem.length) {
      showToast("Все матчи в группах уже сыграны");
      return;
    }
    rem.forEach((m) => {
      const fmt = getGroupFormatSpec(leagueId, m.group);
      const target = fmt.targetPoints;
      const randSet = () => [target, Math.max(0, Math.floor(Math.random() * (target - 2)))];
      if (fmt.bestOf === 1) {
        const [w, l] = randSet();
        m.sets = Math.random() < 0.5 ? [[w, l]] : [[l, w]];
      } else {
        const win1 = Math.random() < 0.5;
        const three = Math.random() < 0.35;
        const [w1, l1] = randSet();
        const [w2, l2] = randSet();
        const sets = [win1 ? [w1, l1] : [l1, w1]];
        if (three) {
          const [w3, l3] = randSet();
          sets.push(win1 ? [l2, w2] : [w2, l2]);
          sets.push(win1 ? [w3, l3] : [l3, w3]);
        } else {
          sets.push(win1 ? [w2, l2] : [l2, w2]);
        }
        m.sets = sets;
      }
    });
    saveState();
    render();
    showToast(`Заполнено тестовых матчей: ${rem.length}`);
  }

  function simulateAllPlayoffs() {
    let groupsFilled = 0;
    let playoffsFilled = 0;

    // 1. Заполняем незавершённые групповые матчи во всех лигах, чтобы сформировались все пары плей-офф
    LEAGUE_IDS.forEach((lid) => {
      const lState = state.leagues[lid];
      lState.groupMatches.forEach((m) => {
        const fmt = getGroupFormatSpec(lid, m.group);
        if (!evaluateMatch(m.sets, fmt.bestOf).completed) {
          m.sets = generateRandomSetsForFormat(fmt);
          groupsFilled++;
        }
      });
    });

    // 2. Итеративно заполняем все стадии плей-офф (стыки, 1/2, финалы, утешительные) во всех лигах
    const poFmt = getPlayoffFormatSpec();
    LEAGUE_IDS.forEach((lid) => {
      const ps = state.leagues[lid].playoffScores;
      for (let pass = 0; pass < 5; pass++) {
        const model = buildPlayoffModel(lid);
        let filledInPass = false;
        model.allPlayoffMatches.forEach((m) => {
          if (m.p1Id && m.p2Id && !evaluateMatch(ps[m.id] || [], poFmt.bestOf).completed) {
            ps[m.id] = generateRandomSetsForFormat(poFmt);
            playoffsFilled++;
            filledInPass = true;
          }
        });
        if (!filledInPass) break;
      }
    });

    // Освобождаем корты, если на них были завершённые матчи
    if (playoffsFilled > 0 || groupsFilled > 0) {
      state.courtAssignments = {};
    }

    saveState();
    render();
    if (playoffsFilled === 0 && groupsFilled === 0) {
      showToast("Все матчи групп и плей-офф во всех лигах уже заполнены");
    } else {
      showToast(`Тест выполнен: групп +${groupsFilled}, плей-офф +${playoffsFilled}`);
    }
  }

  // ---------- Modals ----------
  function closeModal(id) {
    document.getElementById(id).classList.add("hidden");
  }

  function openBulkModal(leagueId) {
    bulkTargetLeagueId = leagueId;
    const meta = LEAGUE_META[leagueId];
    const lState = state.leagues[leagueId];
    document.getElementById("bulkModalTitle").textContent = `Список пар — ${meta.title} (${lState.pairs.length} пар)`;
    document.getElementById("bulkModalHint").textContent =
      `Вставьте по одной паре на строку (всего ${lState.pairs.length}). Они распределятся по группам по порядку.`;
    document.getElementById("bulkNamesTextarea").value = lState.pairs.map((p) => p.name).join("\n");
    document.getElementById("bulkModal").classList.remove("hidden");
  }

  function findMatchForScore(leagueId, kind, matchId) {
    if (kind === "group") {
      return state.leagues[leagueId].groupMatches.find((m) => m.id === matchId) || null;
    }
    const model = buildPlayoffModel(leagueId);
    return model.allPlayoffMatches.find((m) => m.id === matchId) || null;
  }

  function openScoreModal(leagueId, kind, matchId) {
    if (isViewerMode()) {
      showToast("Режим зрителя: редактирование недоступно");
      return;
    }
    const match = findMatchForScore(leagueId, kind, matchId);
    if (!match || !match.p1Id || !match.p2Id) return;
    currentScoreContext = { leagueId, kind, matchId };

    const p1 = getPair(leagueId, match.p1Id);
    const p2 = getPair(leagueId, match.p2Id);
    const fmt = kind === "group" ? getGroupFormatSpec(leagueId, match.group) : getPlayoffFormatSpec();
    const maxSets = fmt.bestOf === 1 ? 1 : 3;

    document.getElementById("scoreModalBadge").textContent =
      kind === "group"
        ? `${LEAGUE_META[leagueId].title} • Группа ${match.group} • ${fmt.label}`
        : `${LEAGUE_META[leagueId].title} • ${match.label} • ${fmt.label}`;
    document.getElementById("scoreModalTitle").textContent = `Счёт: ${fmt.fullLabel}`;
    document.getElementById("scoreModalP1").textContent = p1.name;
    document.getElementById("scoreModalP2").textContent = p2.name;

    const currentSets = kind === "group" ? (match.sets || []) : (state.leagues[leagueId].playoffScores[matchId] || []);
    const quickVal = fmt.targetPoints || 21;
    let html = "";
    for (let i = 0; i < maxSets; i++) {
      const s = currentSets[i] || ["", ""];
      html += `
        <div class="set-row">
          <label>Партия ${i + 1}</label>
          <div style="display:flex; align-items:center; gap:4px;">
            <input type="number" min="0" max="40" data-set-idx="${i}" data-side="0" value="${s[0] !== "" ? s[0] : ""}" placeholder="—" style="width:100%;">
            <button type="button" class="btn btn-secondary btn-sm" data-quick-set="${i}" data-quick-side="0" data-quick-val="${quickVal}" title="Поставить ${quickVal} очков" style="padding:4px 7px; font-weight:700; min-width:34px; flex-shrink:0;">${quickVal}</button>
          </div>
          <span class="set-colon">:</span>
          <div style="display:flex; align-items:center; gap:4px;">
            <button type="button" class="btn btn-secondary btn-sm" data-quick-set="${i}" data-quick-side="1" data-quick-val="${quickVal}" title="Поставить ${quickVal} очков" style="padding:4px 7px; font-weight:700; min-width:34px; flex-shrink:0;">${quickVal}</button>
            <input type="number" min="0" max="40" data-set-idx="${i}" data-side="1" value="${s[1] !== "" ? s[1] : ""}" placeholder="—" style="width:100%;">
          </div>
        </div>
      `;
    }
    const setsContainer = document.getElementById("scoreSetsContainer");
    setsContainer.innerHTML = html;
    setsContainer.querySelectorAll("[data-quick-set]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = btn.dataset.quickSet;
        const side = btn.dataset.quickSide;
        const otherSide = side === "0" ? "1" : "0";
        const val = btn.dataset.quickVal;
        const targetInput = setsContainer.querySelector(`input[data-set-idx="${idx}"][data-side="${side}"]`);
        const otherInput = setsContainer.querySelector(`input[data-set-idx="${idx}"][data-side="${otherSide}"]`);
        if (targetInput) targetInput.value = val;
        if (otherInput) otherInput.focus();
      });
    });
    document.getElementById("scoreValidationMsg").textContent = "";
    document.getElementById("scoreModal").classList.remove("hidden");
    const first = document.querySelector("#scoreSetsContainer input");
    if (first) first.focus();
  }

  function saveScoreFromModal(clearAll = false) {
    if (!currentScoreContext) return;
    const { leagueId, kind, matchId } = currentScoreContext;
    const matchObj = findMatchForScore(leagueId, kind, matchId);
    const fmt = kind === "group" && matchObj ? getGroupFormatSpec(leagueId, matchObj.group) : getPlayoffFormatSpec();
    const bestOf = fmt.bestOf;
    const maxSets = bestOf === 1 ? 1 : 3;
    const msgEl = document.getElementById("scoreValidationMsg");

    const sets = [];
    if (!clearAll) {
      for (let i = 0; i < maxSets; i++) {
        const aRaw = document.querySelector(`#scoreSetsContainer input[data-set-idx="${i}"][data-side="0"]`).value.trim();
        const bRaw = document.querySelector(`#scoreSetsContainer input[data-set-idx="${i}"][data-side="1"]`).value.trim();
        if (aRaw === "" && bRaw === "") continue;
        if (aRaw === "" || bRaw === "") {
          msgEl.textContent = `Партия ${i + 1}: заполните оба значения.`;
          return;
        }
        const a = Number(aRaw);
        const b = Number(bRaw);
        if (!Number.isFinite(a) || !Number.isFinite(b) || a < 0 || b < 0) {
          msgEl.textContent = `Партия ${i + 1}: некорректный счёт.`;
          return;
        }
        if (a === b) {
          msgEl.textContent = `Партия ${i + 1}: в бадминтоне не бывает ничьей (${a}:${b}).`;
          return;
        }
        sets.push([a, b]);
      }

      if (sets.length > 0 && !evaluateMatch(sets, bestOf).completed) {
        msgEl.textContent = bestOf === 3
          ? "Нужно выиграть 2 партии для завершения матча."
          : "Укажите счёт партии.";
        return;
      }
    }

    if (kind === "group") {
      const m = state.leagues[leagueId].groupMatches.find((x) => x.id === matchId);
      if (m) m.sets = sets;
    } else {
      state.leagues[leagueId].playoffScores[matchId] = sets;
    }

    // Automatically free the court when match score is finalized
    if (sets.length > 0 && state.courtAssignments) {
      Object.keys(state.courtAssignments).forEach((cStr) => {
        const a = state.courtAssignments[cStr];
        if (a && a.leagueId === leagueId && a.kind === kind && a.matchId === matchId) {
          delete state.courtAssignments[cStr];
        }
      });
    }

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore
    }
    patchMatchToOnline(leagueId, kind, matchId, sets);
    currentScoreContext = null;
    closeModal("scoreModal");
    render();
    showToast(sets.length ? "Счёт сохранён" : "Результат очищен");
  }

  // ---------- Referee Protocols (A4 upper half) ----------
  function splitDoublesNames(name) {
    const clean = String(name || "").trim();
    if (clean.includes("/")) {
      return clean.split("/").map((s) => s.trim()).filter(Boolean);
    }
    return [clean || "—"];
  }

  function buildProtocolSheetHtml(item, courtVal, refVal) {
    const p1Parts = splitDoublesNames(item.p1Name);
    const p2Parts = splitDoublesNames(item.p2Name);
    const renderPairLines = (parts) =>
      parts.map((line) => `<div class="protocol-player-line">${escapeHtml(line)}</div>`).join("");

    const formatHint = item.formatLabel || (item.bestOf === 1 ? "1 гейм до 30" : "до 2 побед в партиях");
    const targetPts = item.targetPoints || (item.bestOf === 1 ? 30 : 21);
    const isSingleGame = item.bestOf === 1;
    const resolvedCourt = courtVal || item.autoCourt || "";
    const courtDisplay = resolvedCourt ? escapeHtml(resolvedCourt) : "&nbsp;";
    const refDisplay = refVal ? escapeHtml(refVal) : "&nbsp;";

    const headCols = isSingleGame
      ? `<th>Гейм (до ${targetPts})</th><th style="width: 12%;">Победа</th>`
      : `<th>Партия 1</th><th>Партия 2</th><th>Партия 3</th><th style="width: 11%;">Партии</th><th style="width: 10%;">Победа</th>`;
    const bodyCols = isSingleGame
      ? `<td class="protocol-score-cell">&nbsp;</td><td><div class="protocol-winner-box"></div></td>`
      : `<td class="protocol-score-cell">&nbsp;</td><td class="protocol-score-cell">&nbsp;</td><td class="protocol-score-cell">&nbsp;</td><td class="protocol-score-cell">&nbsp;</td><td><div class="protocol-winner-box"></div></td>`;

    return `
      <div class="protocol-sheet">
        <div>
          <div class="protocol-head">
            <div>
              <h3 class="protocol-title">Протокол встречи • Бадминтон (пары)</h3>
              <p class="protocol-subtitle">${escapeHtml(state.name || "Турнир по бадминтону")} • ${escapeHtml(formatHint)}</p>
            </div>
            <div class="protocol-meta-boxes">
              <div class="protocol-box">
                <span class="protocol-box-label">Корт №</span>
                <span class="protocol-box-val">${courtDisplay}</span>
              </div>
            </div>
          </div>

          <div class="protocol-stage-row" style="margin-top: 8px;">
            <div>Стадия турнира: <span class="protocol-stage-tag">${escapeHtml(item.stageLabel)}</span></div>
            <div style="font-size: 11px; color: #333;">До ${targetPts} очков</div>
          </div>
        </div>

        <table class="protocol-table">
          <thead>
            <tr>
              <th style="width: ${isSingleGame ? "60%" : "44%"}; text-align: left; padding-left: 10px;">Пара / Игроки</th>
              ${headCols}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td class="pair-cell">
                <div class="protocol-pair-title">Пара 1</div>
                ${renderPairLines(p1Parts)}
              </td>
              ${bodyCols}
            </tr>
            <tr>
              <td class="pair-cell">
                <div class="protocol-pair-title">Пара 2</div>
                ${renderPairLines(p2Parts)}
              </td>
              ${bodyCols}
            </tr>
          </tbody>
        </table>

        <div class="protocol-notes">Замечания / пометки судьи:</div>

        <div class="protocol-footer">
          <div class="protocol-sign-field">
            <div class="protocol-sign-line">${refDisplay}</div>
            <div class="protocol-sign-label">ФИО судьи</div>
          </div>
          <div class="protocol-sign-field">
            <div class="protocol-sign-line">&nbsp;</div>
            <div class="protocol-sign-label">Подпись судьи</div>
          </div>
          <div class="protocol-sign-field">
            <div class="protocol-sign-line">&nbsp;</div>
            <div class="protocol-sign-label">Подписи команд</div>
          </div>
        </div>
      </div>
    `;
  }

  function renderProtocolPreview() {
    const courtVal = document.getElementById("protocolCourtInput").value.trim();
    const refVal = document.getElementById("protocolRefInput").value.trim();
    const box = document.getElementById("protocolPreviewBox");
    box.innerHTML = currentProtocolMatches.map((item) => buildProtocolSheetHtml(item, courtVal, refVal)).join("");
    const count = currentProtocolMatches.length;
    document.getElementById("protocolCountHint").textContent =
      `${count} ${count === 1 ? "лист" : count < 5 ? "листа" : "листов"} A4 (занимает верхнюю половину листа)`;
  }

  function openProtocolModalWithItems(title, items) {
    if (!items.length) {
      showToast("Нет готовых матчей для печати протоколов");
      return;
    }
    currentProtocolMatches = items;
    document.getElementById("protocolModalTitle").textContent = title;
    // Pre-fill input for single match; for batch leave empty so each match uses its autoCourt
    document.getElementById("protocolCourtInput").value =
      items.length === 1 ? String(items[0].autoCourt || "") : "";
    document.getElementById("protocolRefInput").value = "";
    renderProtocolPreview();
    document.getElementById("protocolPreviewModal").classList.remove("hidden");
  }

  function makeProtocolDescriptor(leagueId, kind, match, autoCourtNum) {
    const p1 = getPair(leagueId, match.p1Id);
    const p2 = getPair(leagueId, match.p2Id);
    if (!p1 || !p2) return null;
    const courts = Math.max(1, Number(state.courtsCount) || 3);
    const courtNum = autoCourtNum ? ((autoCourtNum - 1) % courts) + 1 : 1;
    const stageLabel =
      kind === "group"
        ? `${LEAGUE_META[leagueId].title} • Группа ${match.group}`
        : `${LEAGUE_META[leagueId].title} • ${match.label}`;
    const fmt = kind === "group" ? getGroupFormatSpec(leagueId, match.group) : getPlayoffFormatSpec();
    return {
      stageLabel,
      p1Name: p1.name,
      p2Name: p2.name,
      bestOf: fmt.bestOf,
      targetPoints: fmt.targetPoints,
      formatLabel: fmt.fullLabel,
      autoCourt: String(courtNum)
    };
  }

  function getAssignedCourtForMatch(leagueId, kind, matchId) {
    if (!state.courtAssignments) return null;
    for (const [cStr, a] of Object.entries(state.courtAssignments)) {
      if (a && a.leagueId === leagueId && a.kind === kind && a.matchId === matchId) {
        return cStr;
      }
    }
    return null;
  }

  function openProtocolForMatch(leagueId, kind, matchId) {
    const match = findMatchForScore(leagueId, kind, matchId);
    if (!match) return;
    let idx = 0;
    if (kind === "group") {
      idx = state.leagues[leagueId].groupMatches.findIndex((m) => m.id === matchId);
    } else {
      const model = buildPlayoffModel(leagueId);
      idx = model.allPlayoffMatches.findIndex((m) => m.id === matchId);
    }
    const item = makeProtocolDescriptor(leagueId, kind, match, idx >= 0 ? idx + 1 : 1);
    if (!item) {
      showToast("Обе пары матча ещё не определены");
      return;
    }
    const assignedCourt = getAssignedCourtForMatch(leagueId, kind, matchId);
    if (assignedCourt) item.autoCourt = assignedCourt;
    openProtocolModalWithItems(`Протокол: ${item.stageLabel}`, [item]);
  }

  function openProtocolsForLeagueGroups(leagueId) {
    const matches = state.leagues[leagueId].groupMatches;
    const items = matches
      .map((m, idx) => makeProtocolDescriptor(leagueId, "group", m, idx + 1))
      .filter(Boolean);
    openProtocolModalWithItems(`Протоколы групп — ${LEAGUE_META[leagueId].title}`, items);
  }

  function openProtocolsForLeaguePlayoff(leagueId) {
    const model = buildPlayoffModel(leagueId);
    const items = model.allPlayoffMatches
      .map((m, idx) => makeProtocolDescriptor(leagueId, "playoff", m, idx + 1))
      .filter(Boolean);
    openProtocolModalWithItems(`Протоколы плей-офф — ${LEAGUE_META[leagueId].title}`, items);
  }

  function triggerProtocolPrint() {
    const courtVal = document.getElementById("protocolCourtInput").value.trim();
    const refVal = document.getElementById("protocolRefInput").value.trim();
    const printArea = document.getElementById("protocolPrintArea");

    printArea.innerHTML = currentProtocolMatches
      .map(
        (item) => `
        <div class="protocol-page">
          ${buildProtocolSheetHtml(item, courtVal, refVal)}
          <div class="protocol-cut-line">нижняя половина листа А4 оставлена пустой</div>
        </div>
      `
      )
      .join("");

    document.body.classList.add("printing-protocol");
    const cleanup = () => {
      document.body.classList.remove("printing-protocol");
      window.removeEventListener("afterprint", cleanup);
    };
    window.addEventListener("afterprint", cleanup);
    setTimeout(() => {
      window.print();
      setTimeout(cleanup, 1200);
    }, 80);
  }

  // ---------- Global Events ----------
  function bindGlobalEvents() {
    document.querySelectorAll(".league-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeLeague = btn.dataset.league;
        render();
      });
    });

    document.querySelectorAll(".subtab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeSubtab = btn.dataset.subtab;
        render();
      });
    });

    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
    });

    document.getElementById("settingsBtn").addEventListener("click", () => {
      document.getElementById("tournamentNameInput").value = state.name;
      document.getElementById("groupFormatSelect").value = state.defaultGroupFormat || "21x3";
      document.getElementById("playoffFormatSelect").value = state.playoffFormat || "21x3";
      document.getElementById("targetPointsInput").value = state.targetPoints;
      document.getElementById("courtsCountInput").value = state.courtsCount || 3;
      document.getElementById("settingsModal").classList.remove("hidden");
    });

    document.getElementById("tournamentNameInput").addEventListener("input", (e) => {
      state.name = e.target.value;
      saveState();
      renderHeader();
    });
    document.getElementById("groupFormatSelect").addEventListener("change", (e) => {
      const fmtId = e.target.value;
      state.defaultGroupFormat = fmtId;
      LEAGUE_IDS.forEach((lid) => {
        if (!state.leagues[lid].groupFormats) state.leagues[lid].groupFormats = {};
        getLeagueGroups(lid).forEach((g) => {
          state.leagues[lid].groupFormats[g.id] = fmtId;
        });
      });
      saveState();
      render();
      showToast(`Формат всех групп изменён на ${getFormatSpec(fmtId).fullLabel}`);
    });
    document.getElementById("playoffFormatSelect").addEventListener("change", (e) => {
      state.playoffFormat = e.target.value;
      state.playoffBestOf = getPlayoffFormatSpec().bestOf;
      saveState();
      render();
    });
    document.getElementById("targetPointsInput").addEventListener("change", (e) => {
      state.targetPoints = Math.min(30, Math.max(5, Number(e.target.value) || 21));
      saveState();
    });
    document.getElementById("courtsCountInput").addEventListener("change", (e) => {
      state.courtsCount = Math.min(16, Math.max(1, Number(e.target.value) || 3));
      saveState();
    });

    document.getElementById("resetEntireTournamentBtn").addEventListener("click", () => {
      if (!confirm("Полностью сбросить все 3 лиги к исходному состоянию?")) return;
      state = createDefaultState();
      saveState();
      closeModal("settingsModal");
      render();
      showToast("Турнир сброшен");
    });

    document.getElementById("applyBulkBtn").addEventListener("click", () => {
      if (!bulkTargetLeagueId) return;
      const lState = state.leagues[bulkTargetLeagueId];
      const lines = document
        .getElementById("bulkNamesTextarea")
        .value.split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      while (lines.length < lState.pairs.length) {
        lines.push(`Пара ${lines.length + 1}`);
      }
      const names = lines.slice(0, lState.pairs.length);
      if (document.getElementById("bulkShuffleCheckbox").checked) {
        for (let i = names.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [names[i], names[j]] = [names[j], names[i]];
        }
      }
      lState.pairs.forEach((p, idx) => (p.name = names[idx]));
      saveState();
      closeModal("bulkModal");
      render();
      showToast("Список пар обновлён");
    });

    document.getElementById("saveScoreBtn").addEventListener("click", () => saveScoreFromModal(false));
    document.getElementById("clearMatchScoreBtn").addEventListener("click", () => saveScoreFromModal(true));
    document.getElementById("printScoreModalProtocolBtn").addEventListener("click", () => {
      if (!currentScoreContext) return;
      const { leagueId, kind, matchId } = currentScoreContext;
      openProtocolForMatch(leagueId, kind, matchId);
    });
    document.getElementById("protocolCourtInput").addEventListener("input", renderProtocolPreview);
    document.getElementById("protocolRefInput").addEventListener("input", renderProtocolPreview);
    document.getElementById("confirmPrintProtocolBtn").addEventListener("click", triggerProtocolPrint);

    document.getElementById("exportJsonBtn").addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `badminton-3-leagues-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast("Файл турнира сохранён");
    });

    document.getElementById("importJsonInput").addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          if (!parsed || !parsed.leagues || !LEAGUE_IDS.every((id) => parsed.leagues[id])) {
            throw new Error("bad format");
          }
          state = parsed;
          saveState();
          render();
          showToast("Турнир загружен из JSON");
        } catch {
          alert("Неверный формат файла JSON.");
        }
      };
      reader.readAsText(file);
      e.target.value = "";
    });

    document.getElementById("printBtn").addEventListener("click", () => window.print());

    // Online realtime sync modal
    document.getElementById("onlineStatusBtn").addEventListener("click", () => {
      document.getElementById("onlineDbUrlInput").value = onlineCfg.dbUrl || "";
      document.getElementById("onlineRoomInput").value = onlineCfg.room || "family-2026";
      document.getElementById("onlineRoleSelect").value = onlineCfg.role || "admin";
      document.getElementById("onlinePinInput").value = onlineCfg.pin || "";
      document.getElementById("onlineConnectionMsg").textContent = onlineCfg.enabled
        ? onlineConnected
          ? `Подключено (${onlineCfg.role === "viewer" ? "Зритель" : "Организатор"}) • комната: ${onlineCfg.room}`
          : "Нет связи с базой данных"
        : "Сейчас турнир работает локально в этом браузере.";
      updateOnlineStatusUI();
      document.getElementById("onlineModal").classList.remove("hidden");
    });

    document.getElementById("connectOnlineBtn").addEventListener("click", async () => {
      const dbUrl = document.getElementById("onlineDbUrlInput").value.trim();
      const room = document.getElementById("onlineRoomInput").value.trim() || "family-2026";
      const role = document.getElementById("onlineRoleSelect").value;
      const pin = document.getElementById("onlinePinInput").value.trim();
      const msgEl = document.getElementById("onlineConnectionMsg");

      if (role === "admin" && onlineCfg.enabled && onlineCfg.pin && pin !== onlineCfg.pin) {
        msgEl.textContent = "Неверный PIN-код организатора.";
        return;
      }

      msgEl.textContent = "Подключение...";
      try {
        await connectOnline({ dbUrl, room, role, pin });
        msgEl.textContent = `Успешно подключено! Режим: ${role === "viewer" ? "Зритель" : "Организатор"}.`;
        showToast("Онлайн-табло подключено");
      } catch (err) {
        onlineError = true;
        updateOnlineStatusUI();
        msgEl.textContent = `Ошибка подключения: ${err.message || "проверьте URL и правила доступа Firebase"}`;
      }
    });

    document.getElementById("disconnectOnlineBtn").addEventListener("click", () => {
      disconnectOnline();
      document.getElementById("onlineConnectionMsg").textContent = "Отключено. Турнир работает локально.";
    });

    document.getElementById("forcePushOnlineBtn").addEventListener("click", () => {
      if (!onlineCfg.enabled || onlineCfg.role !== "admin") {
        showToast("Сначала подключитесь как Организатор");
        return;
      }
      schedulePushToOnline(true);
    });

    document.getElementById("copyShareUrlBtn").addEventListener("click", async () => {
      const inp = document.getElementById("onlineShareUrlInput");
      try {
        await navigator.clipboard.writeText(inp.value);
        showToast("Ссылка для зрителей скопирована");
      } catch {
        inp.select();
        document.execCommand("copy");
        showToast("Ссылка для зрителей скопирована");
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeModal("scoreModal");
        closeModal("bulkModal");
        closeModal("settingsModal");
        closeModal("protocolPreviewModal");
        closeModal("onlineModal");
      }
      if (e.key === "Enter" && !document.getElementById("scoreModal").classList.contains("hidden")) {
        saveScoreFromModal(false);
      }
    });
  }

  bindGlobalEvents();
  render();
  initOnlineFromUrl();
})();
