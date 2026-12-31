(() => {
  "use strict";

  const ENTRIES_KEY = "everydaylog.entries.v1";
  const WATER_KEY = "everydaylog.water.v1";
  const SETTINGS_KEY = "everydaylog.settings.v1";
  const GLASS_ML = 250;
  const DEFAULT_GOAL = 8;
  const MAX_GLASSES = 40;
  const PAGE_DAYS = 30;
  const PAGE_ITEMS = 100;
  const MAX_NOTE = 5000;
  const KINDS = { activity: "Activity", idea: "Idea", task: "Task", advice: "Advice" };
  const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

  const $ = (id) => document.getElementById(id);
  const el = {
    net: $("net-status"),
    waterBtn: $("water-btn"),
    waterFill: $("water-fill"),
    waterCount: $("water-count"),
    waterMl: $("water-ml"),
    waterUndo: $("water-undo"),
    goalInput: $("goal-input"),
    waterMsg: $("water-message"),
    form: $("entry-form"),
    note: $("note"),
    taskTimes: $("task-times"),
    taskStart: $("task-start"),
    taskEnd: $("task-end"),
    customToggle: $("custom-toggle"),
    customWrap: $("custom-wrap"),
    customTime: $("custom-time"),
    formMsg: $("form-message"),
    timeline: $("timeline"),
    count: $("count"),
    moreBtn: $("more-btn"),
    filters: $("filters"),
    adviceTile: $("advice-tile"),
    adviceCount: $("advice-count"),
    advicePanel: $("advice-panel"),
    adviceList: $("advice-list"),
    exportBtn: $("export-btn"),
    importBtn: $("import-btn"),
    importFile: $("import-file"),
    backupMsg: $("backup-message")
  };

  const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", second: "2-digit" });
  const hmFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
  const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric" });
  const shortDateFmt = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });
  const fullFmt = new Intl.DateTimeFormat(undefined, { dateStyle: "full", timeStyle: "long" });

  let entries = [];
  let water = {};
  let settings = { goal: DEFAULT_GOAL };
  let shownDays = PAGE_DAYS;
  let shownItems = PAGE_ITEMS;
  let filter = "all";
  let adviceOpen = false;
  let renderedDay = "";
  const openDays = new Set();

  /* ---------- Helpers ---------- */

  const pad = (n) => String(n).padStart(2, "0");

  function dateKey(d) {
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }

  function parseKey(key) {
    const [y, m, d] = key.split("-").map(Number);
    return new Date(y, m - 1, d);
  }

  function toLocalInputValue(d) {
    return dateKey(d) + "T" + pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());
  }

  function fmtHM(hm) {
    const [h, m] = hm.split(":").map(Number);
    return hmFmt.format(new Date(2000, 0, 1, h, m));
  }

  function setMsg(node, text, kind) {
    node.textContent = text || "";
    node.dataset.kind = kind || "";
    node.hidden = !text;
  }

  function newId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID();
    return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
  }

  function sortEntries() {
    entries.sort((a, b) => (b.t - a.t) || (b.createdAt - a.createdAt) || (a.id < b.id ? 1 : -1));
  }

  /* ---------- Storage ---------- */

  function isValidEntry(e) {
    return !!e && typeof e === "object" &&
      typeof e.id === "string" && e.id.length > 0 && e.id.length <= 100 &&
      Object.prototype.hasOwnProperty.call(KINDS, e.kind) &&
      typeof e.note === "string" && e.note.trim().length > 0 && e.note.length <= MAX_NOTE &&
      Number.isFinite(e.t) && e.t > 0 && e.t < 4102444800000 &&
      Number.isFinite(e.createdAt) &&
      (e.done === undefined || typeof e.done === "boolean") &&
      (e.start === undefined || (typeof e.start === "string" && HM.test(e.start))) &&
      (e.end === undefined || (typeof e.end === "string" && HM.test(e.end)));
  }

  function cleanEntry(raw) {
    const e = { id: raw.id, kind: raw.kind, note: raw.note, t: raw.t, createdAt: raw.createdAt };
    if (raw.kind === "idea") e.done = raw.done === true;
    if (raw.kind === "task") {
      if (raw.start && raw.end) { e.start = raw.start; e.end = raw.end; }
      if (raw.done === true) e.done = true; // from an earlier version of the app
    }
    return e;
  }

  function readJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function writeJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (_) {
      return false;
    }
  }

  function validWater(obj) {
    const out = {};
    if (obj && typeof obj === "object" && !Array.isArray(obj)) {
      for (const [k, v] of Object.entries(obj)) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(k) && Number.isInteger(v) && v >= 0 && v <= MAX_GLASSES) out[k] = v;
      }
    }
    return out;
  }

  function loadAll() {
    const parsed = readJSON(ENTRIES_KEY, []);
    entries = Array.isArray(parsed) ? parsed.filter(isValidEntry).map(cleanEntry) : [];
    sortEntries();
    water = validWater(readJSON(WATER_KEY, {}));
    const s = readJSON(SETTINGS_KEY, {});
    settings = { goal: Number.isInteger(s.goal) && s.goal >= 1 && s.goal <= 20 ? s.goal : DEFAULT_GOAL };
  }

  const persistEntries = () => writeJSON(ENTRIES_KEY, entries);
  const persistWater = () => writeJSON(WATER_KEY, water);
  const persistSettings = () => writeJSON(SETTINGS_KEY, settings);

  // Ask the browser to keep this data instead of clearing it when space is low.
  if (navigator.storage && typeof navigator.storage.persist === "function") {
    navigator.storage.persist().catch(() => {});
  }

  /* ---------- Water ---------- */

  function renderWater() {
    const n = water[dateKey(new Date())] || 0;
    const goal = settings.goal;
    const pct = Math.min(100, Math.round((n / goal) * 100));
    el.waterFill.style.height = pct + "%";
    el.waterBtn.classList.toggle("full", n >= goal);
    el.waterBtn.setAttribute("aria-label", "Add a glass of water. " + n + " of " + goal + " glasses so far.");
    el.waterCount.textContent = n + " of " + goal + (goal === 1 ? " glass" : " glasses");
    el.waterMl.textContent = n * GLASS_ML + " ml of " + goal * GLASS_ML + " ml";
    el.waterUndo.disabled = n === 0;
  }

  el.waterBtn.addEventListener("click", () => {
    const key = dateKey(new Date());
    const n = water[key] || 0;
    if (n >= MAX_GLASSES) return;
    water[key] = n + 1;
    if (!persistWater()) {
      water[key] = n;
      setMsg(el.waterMsg, "Couldn't save on this device. Try again.", "error");
      return;
    }
    setMsg(el.waterMsg, "");
    renderWater();
  });

  el.waterUndo.addEventListener("click", () => {
    const key = dateKey(new Date());
    const n = water[key] || 0;
    if (n === 0) return;
    water[key] = n - 1;
    if (!persistWater()) {
      water[key] = n;
      setMsg(el.waterMsg, "Couldn't save on this device. Try again.", "error");
      return;
    }
    renderWater();
  });

  el.goalInput.addEventListener("change", () => {
    const g = parseInt(el.goalInput.value, 10);
    if (!Number.isInteger(g) || g < 1 || g > 20) {
      el.goalInput.value = settings.goal;
      setMsg(el.waterMsg, "Choose a goal between 1 and 20 glasses.", "error");
      return;
    }
    settings.goal = g;
    if (!persistSettings()) setMsg(el.waterMsg, "Couldn't save the goal on this device.", "error");
    else setMsg(el.waterMsg, "");
    renderWater();
  });

  /* ---------- New entry ---------- */

  function selectedKind() {
    return el.form.elements.kind.value;
  }

  function updateTaskTimes() {
    el.taskTimes.hidden = selectedKind() !== "task";
  }

  el.form.addEventListener("change", (ev) => {
    if (ev.target && ev.target.name === "kind") updateTaskTimes();
  });

  el.customToggle.addEventListener("change", () => {
    el.customWrap.hidden = !el.customToggle.checked;
    if (el.customToggle.checked && !el.customTime.value) {
      el.customTime.value = toLocalInputValue(new Date());
    }
  });

  el.note.addEventListener("keydown", (ev) => {
    if ((ev.ctrlKey || ev.metaKey) && ev.key === "Enter") {
      ev.preventDefault();
      el.form.requestSubmit();
    }
  });

  el.form.addEventListener("submit", (ev) => {
    ev.preventDefault();

    const note = el.note.value.trim();
    if (!note) {
      setMsg(el.formMsg, "Write something before saving.", "error");
      el.note.focus();
      return;
    }
    if (note.length > MAX_NOTE) {
      setMsg(el.formMsg, "That note is too long. The limit is " + MAX_NOTE + " characters.", "error");
      return;
    }

    const kind = selectedKind();
    let start = "";
    let end = "";
    if (kind === "task") {
      start = el.taskStart.value;
      end = el.taskEnd.value;
      if (!HM.test(start) || !HM.test(end)) {
        setMsg(el.formMsg, "Choose a start time and an end time for the task.", "error");
        return;
      }
      if (end <= start) {
        setMsg(el.formMsg, "The end time must be after the start time.", "error");
        return;
      }
    }

    const now = Date.now();
    let when = now; // The moment you press Save entry.

    if (el.customToggle.checked) {
      const picked = new Date(el.customTime.value);
      if (!el.customTime.value || Number.isNaN(picked.getTime())) {
        setMsg(el.formMsg, "Enter a valid date and time, or turn off the custom time.", "error");
        return;
      }
      if (picked.getTime() > now + 60000) {
        setMsg(el.formMsg, "That time is in the future. Pick a time that has already happened.", "error");
        return;
      }
      when = picked.getTime();
    }

    const entry = { id: newId(), kind, note, t: when, createdAt: now };
    if (kind === "idea") entry.done = false;
    if (kind === "task") { entry.start = start; entry.end = end; }

    entries.push(entry);
    sortEntries();

    if (!persistEntries()) {
      entries = entries.filter((e) => e.id !== entry.id);
      setMsg(el.formMsg, "Couldn't save on this device. Your browser may be blocking storage or is out of space. Your text is still here.", "error");
      return;
    }

    el.note.value = "";
    el.taskStart.value = "";
    el.taskEnd.value = "";
    el.customToggle.checked = false;
    el.customWrap.hidden = true;
    el.customTime.value = "";
    setMsg(el.formMsg, "Entry saved.", "ok");
    renderEntries();
  });

  /* ---------- Timeline ---------- */

  function setIdeaDone(id, done, li, box) {
    const e = entries.find((x) => x.id === id);
    if (!e) return;
    const prev = e.done === true;
    e.done = done;
    if (!persistEntries()) {
      e.done = prev;
      box.checked = prev;
      setMsg(el.formMsg, "Couldn't save on this device. Try again.", "error");
      return;
    }
    li.classList.toggle("is-done", done);
  }

  function entryItem(e, showDate) {
    const when = new Date(e.t);
    const li = document.createElement("li");
    li.className = "entry";
    li.dataset.kind = e.kind;
    if (e.kind === "idea" && e.done) li.classList.add("is-done");

    const time = document.createElement("time");
    time.className = "entry-time";
    time.dateTime = when.toISOString();
    time.title = fullFmt.format(when);
    time.textContent = showDate ? shortDateFmt.format(when) : timeFmt.format(when);

    const body = document.createElement("div");
    body.className = "entry-body";

    const kind = document.createElement("p");
    kind.className = "entry-kind";
    let label = KINDS[e.kind];
    if (e.kind === "task") {
      if (e.start && e.end) label += " \u00b7 " + fmtHM(e.start) + " to " + fmtHM(e.end);
      if (e.done) label += " \u00b7 done";
    }
    kind.textContent = label;

    const note = document.createElement("p");
    note.className = "entry-note";
    note.textContent = e.note; // textContent keeps notes from being treated as HTML

    const actions = document.createElement("div");
    actions.className = "entry-actions";

    if (e.kind === "idea") {
      const wrap = document.createElement("label");
      wrap.className = "idea-done";
      const box = document.createElement("input");
      box.type = "checkbox";
      box.checked = e.done === true;
      box.addEventListener("change", () => setIdeaDone(e.id, box.checked, li, box));
      const txt = document.createElement("span");
      txt.textContent = "Done";
      wrap.append(box, txt);
      actions.append(wrap);
    }

    const del = document.createElement("button");
    del.type = "button";
    del.className = "link-btn entry-delete";
    del.textContent = "Delete";
    del.addEventListener("click", () => deleteEntry(e.id));
    actions.append(del);

    body.append(kind, note, actions);
    li.append(time, body);
    return li;
  }

  function entryList(list, showDate) {
    const ul = document.createElement("ul");
    ul.className = "entries";
    for (const e of list) ul.append(entryItem(e, showDate));
    return ul;
  }

  function emptyNote(text) {
    const p = document.createElement("p");
    p.className = "empty-today";
    p.textContent = text;
    return p;
  }

  // One type only (all ideas, all tasks, ...), newest first, with just the date.
  function renderFiltered() {
    const list = entries.filter((e) => e.kind === filter);
    el.timeline.replaceChildren();
    if (list.length) el.timeline.append(entryList(list.slice(0, shownItems), true));
    else el.timeline.append(emptyNote("Nothing here yet."));
    el.moreBtn.textContent = "Show more";
    el.moreBtn.hidden = list.length <= shownItems;
    el.count.textContent = list.length + (list.length === 1 ? " entry" : " entries");
  }

  function renderAdvice() {
    const list = entries.filter((e) => e.kind === "advice");
    el.adviceCount.textContent = String(list.length);
    el.adviceTile.setAttribute("aria-expanded", String(adviceOpen));
    el.adviceTile.classList.toggle("open", adviceOpen);
    el.advicePanel.hidden = !adviceOpen;
    el.adviceList.replaceChildren();
    if (!adviceOpen) return;
    if (list.length) el.adviceList.append(entryList(list, true));
    else el.adviceList.append(emptyNote("No advice saved yet."));
  }

  function renderEntries() {
    renderTimeline();
    renderAdvice();
  }

  function renderTimeline() {
    const now = new Date();
    const today = dateKey(now);
    renderedDay = today;
    if (filter !== "all") { renderFiltered(); return; }

    const groups = new Map();
    for (const e of entries) {
      const k = dateKey(new Date(e.t));
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(e);
    }

    el.timeline.replaceChildren();

    // Today: always open.
    const todaySection = document.createElement("section");
    todaySection.className = "day";
    const h = document.createElement("h3");
    h.textContent = "Today \u00b7 " + dayFmt.format(now);
    todaySection.append(h);
    const todayList = groups.get(today) || [];
    if (todayList.length) {
      todaySection.append(entryList(todayList));
    } else {
      const p = document.createElement("p");
      p.className = "empty-today";
      p.textContent = "Nothing logged today yet.";
      todaySection.append(p);
    }
    el.timeline.append(todaySection);

    // Earlier days: only the date until you open them.
    const pastKeys = Array.from(groups.keys()).filter((k) => k !== today);
    for (const key of pastKeys.slice(0, shownDays)) {
      const details = document.createElement("details");
      details.className = "past-day";
      if (openDays.has(key)) details.open = true;

      const summary = document.createElement("summary");
      const title = document.createElement("span");
      title.className = "day-title";
      title.textContent = dayFmt.format(parseKey(key));
      summary.append(title);
      details.append(summary);

      const glasses = water[key] || 0;
      if (glasses) {
        const w = document.createElement("p");
        w.className = "day-water";
        w.textContent = glasses + (glasses === 1 ? " glass" : " glasses") + " of water";
        details.append(w);
      }
      details.append(entryList(groups.get(key)));

      details.addEventListener("toggle", () => {
        if (details.open) openDays.add(key);
        else openDays.delete(key);
      });
      el.timeline.append(details);
    }

    el.moreBtn.textContent = "Show older days";
    el.moreBtn.hidden = pastKeys.length <= shownDays;
    el.count.textContent = entries.length
      ? entries.length + (entries.length === 1 ? " entry" : " entries")
      : "";
  }

  function deleteEntry(id) {
    if (!window.confirm("Delete this? This can't be undone.")) return;
    const before = entries;
    entries = entries.filter((e) => e.id !== id);
    if (!persistEntries()) {
      entries = before;
      setMsg(el.formMsg, "Couldn't delete it. Try again.", "error");
      return;
    }
    renderEntries();
  }

  el.moreBtn.addEventListener("click", () => {
    if (filter === "all") shownDays += PAGE_DAYS;
    else shownItems += PAGE_ITEMS;
    renderTimeline();
  });

  el.filters.addEventListener("click", (ev) => {
    const btn = ev.target.closest("button[data-filter]");
    if (!btn) return;
    filter = btn.dataset.filter;
    shownItems = PAGE_ITEMS;
    for (const b of el.filters.querySelectorAll("button[data-filter]")) {
      b.setAttribute("aria-pressed", String(b === btn));
    }
    renderTimeline();
  });

  el.adviceTile.addEventListener("click", () => {
    adviceOpen = !adviceOpen;
    renderAdvice();
    if (adviceOpen && el.advicePanel.scrollIntoView) el.advicePanel.scrollIntoView({ block: "nearest" });
  });

  function renderAll() {
    renderWater();
    renderEntries();
  }

  // If the app is open in two tabs, keep them in step.
  window.addEventListener("storage", (ev) => {
    if ([ENTRIES_KEY, WATER_KEY, SETTINGS_KEY].includes(ev.key)) {
      loadAll();
      el.goalInput.value = settings.goal;
      renderAll();
    }
  });

  // When the date changes (after midnight, or when you come back to the app), start the new day.
  function checkNewDay() {
    if (dateKey(new Date()) !== renderedDay) renderAll();
  }
  setInterval(checkNewDay, 30000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") checkNewDay();
  });

  /* ---------- Backup and restore ---------- */

  async function deliverFile(file, shareTitle, doneText, msgNode) {
    const isPhone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (isPhone && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: shareTitle });
        setMsg(msgNode, doneText, "ok");
        return;
      } catch (err) {
        if (err && err.name === "AbortError") return; // You closed the share sheet.
      }
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    setMsg(msgNode, "Saved as " + file.name + ".", "ok");
  }

  el.exportBtn.addEventListener("click", async () => {
    if (!entries.length && !Object.keys(water).length) {
      setMsg(el.backupMsg, "There's nothing to back up yet.", "error");
      return;
    }
    const payload = JSON.stringify(
      { app: "everyday-log", version: 2, exportedAt: new Date().toISOString(), entries, water, settings },
      null,
      2
    );
    const name = "everyday-log-backup-" + dateKey(new Date()) + ".json";
    const file = new File([payload], name, { type: "application/json" });
    await deliverFile(file, "Everyday Log backup", "Backup ready.", el.backupMsg);
  });

  el.importBtn.addEventListener("click", () => el.importFile.click());

  el.importFile.addEventListener("change", async () => {
    const file = el.importFile.files && el.importFile.files[0];
    el.importFile.value = "";
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      setMsg(el.backupMsg, "That file is too large to be an Everyday Log backup.", "error");
      return;
    }
    try {
      const data = JSON.parse(await file.text());
      const incoming = Array.isArray(data) ? data : data && data.entries;
      if (!Array.isArray(incoming)) throw new Error("not a backup");

      const known = new Set(entries.map((e) => e.id));
      let added = 0;
      let skipped = 0;
      const merged = entries.slice();
      for (const raw of incoming) {
        if (!isValidEntry(raw)) { skipped += 1; continue; }
        if (known.has(raw.id)) continue;
        known.add(raw.id);
        merged.push(cleanEntry(raw));
        added += 1;
      }

      const prevEntries = entries;
      const prevWater = water;
      entries = merged;
      sortEntries();
      const incomingWater = validWater(!Array.isArray(data) && data ? data.water : null);
      water = Object.assign({}, water);
      for (const [k, n] of Object.entries(incomingWater)) water[k] = Math.max(water[k] || 0, n);

      if (!persistEntries() || !persistWater()) {
        entries = prevEntries;
        water = prevWater;
        persistEntries();
        persistWater();
        setMsg(el.backupMsg, "Couldn't store the restored data on this device.", "error");
        return;
      }
      renderAll();
      let text = "Restored " + added + (added === 1 ? " entry." : " entries.");
      if (skipped) text += " Skipped " + skipped + " that weren't valid.";
      setMsg(el.backupMsg, text, "ok");
    } catch (_) {
      setMsg(el.backupMsg, "That file isn't a valid Everyday Log backup.", "error");
    }
  });

  /* ---------- Online status and offline support ---------- */

  function updateNet() {
    el.net.textContent = navigator.onLine ? "Saved on this device" : "Offline. Still saving on this device";
  }
  window.addEventListener("online", updateNet);
  window.addEventListener("offline", updateNet);
  updateNet();

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    });
  }

  loadAll();
  el.goalInput.value = settings.goal;
  updateTaskTimes();
  renderAll();
})();
