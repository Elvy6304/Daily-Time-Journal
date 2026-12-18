(() => {
  "use strict";

  const ENTRIES_KEY = "everydaylog.entries.v1";
  const WATER_KEY = "everydaylog.water.v1";
  const SETTINGS_KEY = "everydaylog.settings.v1";
  const GLASS_ML = 250;
  const DEFAULT_GOAL = 8;
  const MAX_GLASSES = 40;
  const PAGE_DAYS = 30;
  const MAX_NOTE = 5000;
  const MAX_TASK = 300;
  const KINDS = { activity: "Activity", idea: "Idea", task: "Task" };

  const $ = (id) => document.getElementById(id);
  const el = {
    net: $("net-status"),
    // water
    waterBtn: $("water-btn"),
    waterFill: $("water-fill"),
    waterCount: $("water-count"),
    waterMl: $("water-ml"),
    waterNote: $("water-note"),
    waterUndo: $("water-undo"),
    goalInput: $("goal-input"),
    waterMsg: $("water-message"),
    // tasks
    taskForm: $("task-form"),
    taskInput: $("task-input"),
    taskList: $("task-list"),
    taskCount: $("task-count"),
    taskMsg: $("task-message"),
    // entries
    form: $("entry-form"),
    note: $("note"),
    customToggle: $("custom-toggle"),
    customWrap: $("custom-wrap"),
    customTime: $("custom-time"),
    formMsg: $("form-message"),
    timeline: $("timeline"),
    count: $("count"),
    moreBtn: $("more-btn"),
    // export and backup
    exportRange: $("export-range"),
    exportAiBtn: $("export-ai-btn"),
    aiMsg: $("ai-message"),
    exportBtn: $("export-btn"),
    importBtn: $("import-btn"),
    importFile: $("import-file"),
    backupMsg: $("backup-message")
  };

  const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", second: "2-digit" });
  const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric" });
  const fullFmt = new Intl.DateTimeFormat(undefined, { dateStyle: "full", timeStyle: "long" });
  const weekdayFmt = new Intl.DateTimeFormat("en-US", { weekday: "long" });

  let entries = [];
  let water = {};
  let settings = { goal: DEFAULT_GOAL };
  let shownDays = PAGE_DAYS;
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

  function clock24(d) {
    return pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());
  }

  function toLocalInputValue(d) {
    return dateKey(d) + "T" + clock24(d);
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
      (e.doneAt === undefined || Number.isFinite(e.doneAt));
  }

  function cleanEntry(raw) {
    const e = { id: raw.id, kind: raw.kind, note: raw.note, t: raw.t, createdAt: raw.createdAt };
    if (raw.kind === "task") {
      e.done = raw.done === true;
      if (e.done && Number.isFinite(raw.doneAt)) e.doneAt = raw.doneAt;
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
    el.waterNote.textContent = n >= goal
      ? "Goal reached for today. Well done."
      : "Tap the glass each time you drink a glass (250 ml).";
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

  /* ---------- Tasks (today only) ---------- */

  function todaysTasks() {
    const today = dateKey(new Date());
    return entries
      .filter((e) => e.kind === "task" && dateKey(new Date(e.t)) === today)
      .sort((a, b) => a.t - b.t || a.createdAt - b.createdAt);
  }

  function renderTasks() {
    const tasks = todaysTasks();
    el.taskList.replaceChildren();
    for (const t of tasks) {
      const li = document.createElement("li");
      li.className = "task-row";
      li.dataset.done = String(t.done === true);

      const label = document.createElement("label");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.checked = t.done === true;
      box.addEventListener("change", () => toggleTask(t.id, box.checked));
      const text = document.createElement("span");
      text.className = "task-text";
      text.textContent = t.note;
      label.append(box, text);

      const del = document.createElement("button");
      del.type = "button";
      del.className = "link-btn";
      del.textContent = "Delete";
      del.addEventListener("click", () => deleteEntry(t.id));

      li.append(label, del);
      el.taskList.append(li);
    }
    const done = tasks.filter((t) => t.done).length;
    el.taskCount.textContent = tasks.length ? done + " of " + tasks.length + " done" : "";
  }

  el.taskForm.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const note = el.taskInput.value.trim();
    if (!note) {
      setMsg(el.taskMsg, "Write the task first.", "error");
      el.taskInput.focus();
      return;
    }
    const now = Date.now();
    const task = { id: newId(), kind: "task", note: note.slice(0, MAX_TASK), t: now, createdAt: now, done: false };
    entries.push(task);
    sortEntries();
    if (!persistEntries()) {
      entries = entries.filter((e) => e.id !== task.id);
      setMsg(el.taskMsg, "Couldn't save on this device. Your task is still in the box.", "error");
      return;
    }
    el.taskInput.value = "";
    setMsg(el.taskMsg, "");
    renderTasks();
    renderTimeline();
  });

  function toggleTask(id, done) {
    const e = entries.find((x) => x.id === id);
    if (!e) return;
    const prevDone = e.done;
    const prevAt = e.doneAt;
    e.done = done;
    if (done) e.doneAt = Date.now();
    else delete e.doneAt;
    if (!persistEntries()) {
      e.done = prevDone;
      if (prevAt === undefined) delete e.doneAt;
      else e.doneAt = prevAt;
      setMsg(el.taskMsg, "Couldn't save on this device. Try again.", "error");
    } else {
      setMsg(el.taskMsg, "");
    }
    renderTasks();
  }

  /* ---------- Saving an entry ---------- */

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

    const entry = { id: newId(), kind: el.form.elements.kind.value, note, t: when, createdAt: now };
    entries.push(entry);
    sortEntries();

    if (!persistEntries()) {
      entries = entries.filter((e) => e.id !== entry.id);
      setMsg(el.formMsg, "Couldn't save on this device. Your browser may be blocking storage or is out of space. Your text is still here.", "error");
      return;
    }

    el.note.value = "";
    el.customToggle.checked = false;
    el.customWrap.hidden = true;
    el.customTime.value = "";
    setMsg(el.formMsg, "Entry saved.", "ok");
    renderTimeline();
  });

  /* ---------- Timeline ---------- */

  function entryItem(e) {
    const when = new Date(e.t);
    const li = document.createElement("li");
    li.className = "entry";
    li.dataset.kind = e.kind;

    const time = document.createElement("time");
    time.className = "entry-time";
    time.dateTime = when.toISOString();
    time.title = fullFmt.format(when);
    time.textContent = timeFmt.format(when);

    const body = document.createElement("div");
    body.className = "entry-body";

    const kind = document.createElement("p");
    kind.className = "entry-kind";
    let label = KINDS[e.kind];
    if (e.kind === "task") {
      label += e.done ? (e.doneAt ? " \u00b7 done at " + timeFmt.format(new Date(e.doneAt)) : " \u00b7 done") : " \u00b7 not done";
    }
    kind.textContent = label;

    const note = document.createElement("p");
    note.className = "entry-note";
    note.textContent = e.note; // textContent keeps notes from being treated as HTML

    const del = document.createElement("button");
    del.type = "button";
    del.className = "link-btn entry-delete";
    del.textContent = "Delete";
    del.addEventListener("click", () => deleteEntry(e.id));

    body.append(kind, note, del);
    li.append(time, body);
    return li;
  }

  function entryList(list) {
    const ul = document.createElement("ul");
    ul.className = "entries";
    for (const e of list) ul.append(entryItem(e));
    return ul;
  }

  function renderTimeline() {
    const now = new Date();
    const today = dateKey(now);
    renderedDay = today;

    // Group by local day. Today's tasks live in the Today's tasks box, so skip them here.
    const groups = new Map();
    for (const e of entries) {
      const k = dateKey(new Date(e.t));
      if (k === today && e.kind === "task") continue;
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

    // Earlier days: collapsed, tap to open.
    const pastKeys = Array.from(groups.keys()).filter((k) => k !== today);
    for (const key of pastKeys.slice(0, shownDays)) {
      const list = groups.get(key);
      const details = document.createElement("details");
      details.className = "past-day";
      if (openDays.has(key)) details.open = true;

      const summary = document.createElement("summary");
      const title = document.createElement("span");
      title.className = "day-title";
      title.textContent = dayFmt.format(parseKey(key));
      const meta = document.createElement("span");
      meta.className = "day-meta";
      let metaText = list.length + (list.length === 1 ? " entry" : " entries");
      if (water[key]) metaText += " \u00b7 " + water[key] + (water[key] === 1 ? " glass" : " glasses");
      meta.textContent = metaText;
      summary.append(title, meta);

      details.append(summary, entryList(list));
      details.addEventListener("toggle", () => {
        if (details.open) openDays.add(key);
        else openDays.delete(key);
      });
      el.timeline.append(details);
    }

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
    renderTasks();
    renderTimeline();
  }

  el.moreBtn.addEventListener("click", () => {
    shownDays += PAGE_DAYS;
    renderTimeline();
  });

  function renderAll() {
    renderWater();
    renderTasks();
    renderTimeline();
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

  /* ---------- Sharing and downloading files ---------- */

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
    setMsg(msgNode, "Saved as " + file.name + ". " + doneText, "ok");
  }

  /* ---------- File for ChatGPT ---------- */

  function fmtGap(ms) {
    const s = Math.round(ms / 1000);
    if (s < 60) return s + "s";
    const m = Math.floor(s / 60);
    if (m < 60) return m + "m";
    return Math.floor(m / 60) + "h " + (m % 60) + "m";
  }

  function oneLine(text) {
    return text.replace(/\s*\n\s*/g, " / ").trim();
  }

  function buildAnalysisText(rangeDays) {
    const now = new Date();
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "local time";
    let cutoff = "";
    if (rangeDays > 0) {
      cutoff = dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (rangeDays - 1)));
    }

    const days = new Map();
    const dayOf = (k) => {
      if (cutoff && k < cutoff) return null;
      if (!days.has(k)) days.set(k, { items: [], tasks: [], water: 0 });
      return days.get(k);
    };
    for (const e of entries) {
      const d = dayOf(dateKey(new Date(e.t)));
      if (!d) continue;
      (e.kind === "task" ? d.tasks : d.items).push(e);
    }
    for (const [k, n] of Object.entries(water)) {
      if (n > 0) {
        const d = dayOf(k);
        if (d) d.water = n;
      }
    }

    const keys = Array.from(days.keys()).sort();
    let acts = 0, ideas = 0, tasksTotal = 0, tasksDone = 0, glasses = 0;
    for (const d of days.values()) {
      for (const e of d.items) { if (e.kind === "activity") acts += 1; else ideas += 1; }
      tasksTotal += d.tasks.length;
      tasksDone += d.tasks.filter((t) => t.done).length;
      glasses += d.water;
    }

    const lines = [];
    lines.push("EVERYDAY LOG EXPORT");
    lines.push("Exported: " + dateKey(now) + " " + clock24(now) + " (" + tz + ")");
    lines.push("Days covered: " + (keys.length ? keys[0] + " to " + keys[keys.length - 1] : "none") + " (" + keys.length + " days with data)");
    lines.push("Totals: " + acts + " activities, " + ideas + " ideas, " + tasksDone + " of " + tasksTotal + " tasks done, " + glasses + " glasses of water (goal " + settings.goal + " per day, 250 ml each)");
    lines.push("");
    lines.push("INSTRUCTIONS FOR CHATGPT");
    lines.push("This is my personal log. All times are local (" + tz + "), in 24-hour format. Each line is a moment I wrote down, not a duration, so use the gap between consecutive lines as a rough guide to how I spent my time. Gaps are only estimates because I don't log everything.");
    lines.push("Please analyze it and tell me:");
    lines.push("1. Where my time seems to be going, grouped into themes, with rough hours per theme.");
    lines.push("2. Patterns by time of day and day of the week (when I'm most and least productive).");
    lines.push("3. How many of my tasks I finish versus leave undone, and what the unfinished ones have in common.");
    lines.push("4. How my water intake compares to my goal, and whether it lines up with my busy or productive days.");
    lines.push("5. Three specific, realistic changes that would help me use my time better.");
    lines.push("Be honest and concrete. If something is unclear, ask me a question before guessing.");
    lines.push("");
    lines.push("LOG");

    for (const k of keys) {
      const d = days.get(k);
      lines.push("");
      lines.push("=== " + k + " (" + weekdayFmt.format(parseKey(k)) + ") ===");
      lines.push("Water: " + d.water + " of " + settings.goal + " glasses (" + d.water * GLASS_ML + " ml)");
      const items = d.items.slice().sort((a, b) => a.t - b.t || a.createdAt - b.createdAt);
      let prev = null;
      for (const e of items) {
        let line = clock24(new Date(e.t)) + " | " + KINDS[e.kind] + " | " + oneLine(e.note);
        if (prev !== null) line += " | " + fmtGap(e.t - prev) + " after previous entry";
        lines.push(line);
        prev = e.t;
      }
      if (!items.length) lines.push("(no activities or ideas logged)");
      if (d.tasks.length) {
        lines.push("Tasks:");
        for (const t of d.tasks.slice().sort((a, b) => a.t - b.t)) {
          const added = clock24(new Date(t.t));
          let status = "not done";
          if (t.done) {
            if (t.doneAt) {
              const da = new Date(t.doneAt);
              status = "done " + (dateKey(da) === k ? "" : dateKey(da) + " ") + clock24(da);
            } else {
              status = "done";
            }
          }
          lines.push("  [" + (t.done ? "x" : " ") + "] " + oneLine(t.note) + " (added " + added + ", " + status + ")");
        }
      }
    }
    lines.push("");
    return lines.join("\n");
  }

  el.exportAiBtn.addEventListener("click", async () => {
    const range = parseInt(el.exportRange.value, 10);
    const text = buildAnalysisText(Number.isFinite(range) ? range : 7);
    const hasData = entries.length > 0 || Object.keys(water).length > 0;
    if (!hasData) {
      setMsg(el.aiMsg, "There's nothing to export yet.", "error");
      return;
    }
    const name = "everyday-log-for-chatgpt-" + dateKey(new Date()) + ".txt";
    const file = new File([text], name, { type: "text/plain" });
    await deliverFile(file, "Everyday Log for ChatGPT", "Now attach it in ChatGPT and send.", el.aiMsg);
  });

  /* ---------- Backup and restore ---------- */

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
    await deliverFile(file, "Everyday Log backup", "Keep it somewhere safe, such as Drive or email.", el.backupMsg);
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
  renderAll();
})();
