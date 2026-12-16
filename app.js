(() => {
  "use strict";

  const STORAGE_KEY = "everydaylog.entries.v1";
  const PAGE_SIZE = 50;
  const MAX_NOTE = 5000;
  const KINDS = { activity: "Activity", idea: "Idea" };

  const $ = (id) => document.getElementById(id);
  const el = {
    net: $("net-status"),
    form: $("entry-form"),
    note: $("note"),
    customToggle: $("custom-toggle"),
    customWrap: $("custom-wrap"),
    customTime: $("custom-time"),
    saveBtn: $("save-btn"),
    formMsg: $("form-message"),
    timeline: $("timeline"),
    count: $("count"),
    moreBtn: $("more-btn"),
    exportBtn: $("export-btn"),
    importBtn: $("import-btn"),
    importFile: $("import-file"),
    backupMsg: $("backup-message")
  };

  const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", second: "2-digit" });
  const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric" });
  const fullFmt = new Intl.DateTimeFormat(undefined, { dateStyle: "full", timeStyle: "long" });

  let entries = [];
  let shown = PAGE_SIZE;

  /* ---------- Helpers ---------- */

  function setMsg(node, text, kind) {
    node.textContent = text || "";
    node.dataset.kind = kind || "";
    node.hidden = !text;
  }

  function newId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID();
    return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
  }

  function toLocalInputValue(d) {
    const p = (n) => String(n).padStart(2, "0");
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) +
      "T" + p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds());
  }

  function sortEntries() {
    entries.sort((a, b) => (b.t - a.t) || (b.createdAt - a.createdAt) || (a.id < b.id ? 1 : -1));
  }

  /* ---------- Storage ---------- */

  function loadEntries() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      entries = Array.isArray(parsed) ? parsed.filter(isValidEntry) : [];
    } catch (_) {
      entries = [];
    }
    sortEntries();
  }

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
      return true;
    } catch (_) {
      return false;
    }
  }

  function isValidEntry(e) {
    return e && typeof e === "object" &&
      typeof e.id === "string" && e.id.length > 0 && e.id.length <= 100 &&
      Object.prototype.hasOwnProperty.call(KINDS, e.kind) &&
      typeof e.note === "string" && e.note.trim().length > 0 && e.note.length <= MAX_NOTE &&
      Number.isFinite(e.t) && e.t > 0 && e.t < 4102444800000 &&
      Number.isFinite(e.createdAt);
  }

  // Ask the browser to keep this data instead of clearing it when space is low.
  if (navigator.storage && typeof navigator.storage.persist === "function") {
    navigator.storage.persist().catch(() => {});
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

    const entry = {
      id: newId(),
      kind: el.form.elements.kind.value,
      note,
      t: when,
      createdAt: now
    };

    entries.push(entry);
    sortEntries();

    if (!persist()) {
      entries = entries.filter((e) => e.id !== entry.id);
      setMsg(el.formMsg, "Couldn't save on this device. Your browser may be blocking storage or is out of space. Your text is still here.", "error");
      return;
    }

    el.note.value = "";
    el.customToggle.checked = false;
    el.customWrap.hidden = true;
    el.customTime.value = "";
    shown = Math.max(shown, PAGE_SIZE);
    setMsg(el.formMsg, "Entry saved.", "ok");
    render();
  });

  /* ---------- Timeline ---------- */

  function render() {
    el.timeline.replaceChildren();

    if (!entries.length) {
      const p = document.createElement("p");
      p.className = "empty";
      p.textContent = "No entries yet. Write your first one above and press Save entry.";
      el.timeline.append(p);
    }

    const visible = entries.slice(0, shown);
    let lastDay = null;
    let list = null;

    for (const e of visible) {
      const when = new Date(e.t);
      const dayKey = when.getFullYear() + "-" + when.getMonth() + "-" + when.getDate();
      if (dayKey !== lastDay) {
        const section = document.createElement("section");
        section.className = "day";
        const h = document.createElement("h3");
        h.textContent = dayFmt.format(when);
        list = document.createElement("ul");
        list.className = "entries";
        section.append(h, list);
        el.timeline.append(section);
        lastDay = dayKey;
      }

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
      kind.textContent = KINDS[e.kind];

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
      list.append(li);
    }

    el.moreBtn.hidden = entries.length <= shown;
    el.count.textContent = entries.length
      ? entries.length + (entries.length === 1 ? " entry" : " entries")
      : "";
  }

  function deleteEntry(id) {
    if (!window.confirm("Delete this entry? This can't be undone.")) return;
    const before = entries;
    entries = entries.filter((e) => e.id !== id);
    if (!persist()) {
      entries = before;
      setMsg(el.formMsg, "Couldn't delete the entry. Try again.", "error");
      return;
    }
    render();
  }

  el.moreBtn.addEventListener("click", () => {
    shown += PAGE_SIZE;
    render();
  });

  // If the app is open in two tabs, keep them in step.
  window.addEventListener("storage", (ev) => {
    if (ev.key === STORAGE_KEY) {
      loadEntries();
      render();
    }
  });

  /* ---------- Backup and restore ---------- */

  function backupFileName() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return "everyday-log-backup-" + d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + ".json";
  }

  el.exportBtn.addEventListener("click", async () => {
    if (!entries.length) {
      setMsg(el.backupMsg, "There's nothing to back up yet.", "error");
      return;
    }
    const payload = JSON.stringify(
      { app: "everyday-log", version: 1, exportedAt: new Date().toISOString(), entries },
      null,
      2
    );
    const name = backupFileName();
    const file = new File([payload], name, { type: "application/json" });

    const isPhone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (isPhone && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: "Everyday Log backup" });
        setMsg(el.backupMsg, "Backup ready. Keep the file somewhere safe, such as Drive or email.", "ok");
        return;
      } catch (err) {
        if (err && err.name === "AbortError") return; // You closed the share sheet.
      }
    }

    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    setMsg(el.backupMsg, "Backup saved as " + name + ". Keep it somewhere safe.", "ok");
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
        merged.push({ id: raw.id, kind: raw.kind, note: raw.note, t: raw.t, createdAt: raw.createdAt });
        added += 1;
      }

      const previous = entries;
      entries = merged;
      sortEntries();
      if (!persist()) {
        entries = previous;
        setMsg(el.backupMsg, "Couldn't store the restored entries on this device.", "error");
        return;
      }
      render();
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

  loadEntries();
  render();
})();
