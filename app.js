(() => {
  "use strict";

  const PAGE_SIZE = 50;
  const REFRESH_MS = 30000;
  const RESEND_COOLDOWN_S = 60;
  const MAX_NOTE = 5000;
  const KIND_LABEL = { activity: "Activity", idea: "Idea" };

  const $ = (id) => document.getElementById(id);
  const el = {
    boot: $("boot"),
    configError: $("config-error"),
    configErrorText: $("config-error-text"),
    authView: $("auth-view"),
    appView: $("app-view"),
    sessionBar: $("session-bar"),
    userEmail: $("user-email"),
    signout: $("signout-btn"),
    signinForm: $("signin-form"),
    email: $("email"),
    signinBtn: $("signin-btn"),
    authMsg: $("auth-message"),
    entryForm: $("entry-form"),
    note: $("note"),
    customToggle: $("custom-toggle"),
    customWrap: $("custom-wrap"),
    customTime: $("custom-time"),
    saveBtn: $("save-btn"),
    formMsg: $("form-message"),
    refreshBtn: $("refresh-btn"),
    moreBtn: $("more-btn"),
    status: $("timeline-status"),
    olderNote: $("older-note"),
    timeline: $("timeline")
  };

  const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", second: "2-digit" });
  const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric" });
  const fullFmt = new Intl.DateTimeFormat(undefined, { dateStyle: "full", timeStyle: "long" });

  function setMsg(node, text, kind) {
    node.textContent = text || "";
    node.dataset.kind = kind || "";
    node.hidden = !text;
  }

  function showOnly(view) {
    el.boot.hidden = true;
    el.configError.hidden = view !== "config";
    el.authView.hidden = view !== "auth";
    el.appView.hidden = view !== "app";
    el.sessionBar.hidden = view !== "app";
  }

  /* ---------- Config checks ---------- */

  function configProblem(cfg) {
    if (!cfg || typeof cfg.supabaseUrl !== "string" || typeof cfg.supabasePublishableKey !== "string") {
      return "config.js is missing or incomplete. Add your Supabase project URL and publishable key.";
    }
    const url = cfg.supabaseUrl.trim();
    const key = cfg.supabasePublishableKey.trim();
    if (!/^https:\/\//.test(url) || url.includes("YOUR-PROJECT-REF")) {
      return "Add your Supabase project URL to config.js.";
    }
    if (!key || key.includes("YOUR_KEY")) {
      return "Add your Supabase publishable key (starts with sb_publishable_) to config.js.";
    }
    if (key.startsWith("sb_secret_")) {
      return "config.js contains a secret key. Remove it right away and use the publishable key instead.";
    }
    const parts = key.split(".");
    if (parts.length === 3) {
      try {
        const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
        if (payload && payload.role === "service_role") {
          return "config.js contains a service_role key. Remove it right away and use the publishable key instead.";
        }
      } catch (_) { /* not a readable JWT; ignore */ }
    }
    return "";
  }

  const cfg = window.EVERYDAY_LOG_CONFIG;
  const problem = configProblem(cfg);
  if (problem || !window.supabase || !window.supabase.createClient) {
    el.configErrorText.textContent = problem || "The Supabase library didn't load. Check your connection and reload.";
    showOnly("config");
    return;
  }

  // Read a sign-in link error (for example an expired link) before the client clears the URL.
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const linkError = hashParams.get("error_description");

  const client = window.supabase.createClient(cfg.supabaseUrl.trim(), cfg.supabasePublishableKey.trim(), {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });

  /* ---------- State ---------- */

  let currentUserId = null;
  let entries = [];
  let hasMore = false;
  let olderLoaded = false;
  let loadSeq = 0;
  let loadingMore = false;
  let saving = false;
  let cooldownTimer = null;

  /* ---------- Sign in and out ---------- */

  function startCooldown() {
    let left = RESEND_COOLDOWN_S;
    clearInterval(cooldownTimer);
    el.signinBtn.disabled = true;
    el.signinBtn.textContent = "Resend in " + left + "s";
    cooldownTimer = setInterval(() => {
      left -= 1;
      if (left <= 0) {
        clearInterval(cooldownTimer);
        el.signinBtn.disabled = false;
        el.signinBtn.textContent = "Send sign-in link";
      } else {
        el.signinBtn.textContent = "Resend in " + left + "s";
      }
    }, 1000);
  }

  el.signinForm.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const email = el.email.value.trim().toLowerCase();
    if (!email || !el.email.checkValidity()) {
      setMsg(el.authMsg, "Enter a valid email address.", "error");
      return;
    }
    el.signinBtn.disabled = true;
    setMsg(el.authMsg, "Sending…", "");
    const { error } = await client.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: window.location.origin + window.location.pathname }
    });
    if (error) {
      el.signinBtn.disabled = false;
      const msg = /signups? not allowed/i.test(error.message)
        ? "This email isn't authorized for this log. Use the email you created your account with."
        : "Couldn't send the link: " + error.message;
      setMsg(el.authMsg, msg, "error");
      return;
    }
    setMsg(el.authMsg, "Check your inbox for the sign-in link. Open it in the browser where you want to use the log.", "ok");
    startCooldown();
  });

  el.signout.addEventListener("click", async () => {
    await client.auth.signOut();
  });

  function applySession(session) {
    if (session && session.user) {
      if (currentUserId !== session.user.id) {
        currentUserId = session.user.id;
        entries = [];
        hasMore = false;
        olderLoaded = false;
        el.userEmail.textContent = session.user.email || "";
        setMsg(el.formMsg, "");
        showOnly("app");
        render();
        loadLatest();
        if (/access_token|refresh_token|error/.test(window.location.hash)) {
          history.replaceState(null, "", window.location.pathname + window.location.search);
        }
      }
      return;
    }
    currentUserId = null;
    loadSeq += 1;
    entries = [];
    hasMore = false;
    olderLoaded = false;
    el.timeline.replaceChildren();
    showOnly("auth");
    if (linkError && !applySession.shownLinkError) {
      applySession.shownLinkError = true;
      setMsg(el.authMsg, "That sign-in link didn't work: " + linkError.replace(/\+/g, " ") + " Request a new one.", "error");
      history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  }

  // Don't call Supabase from inside this callback directly; defer to avoid auth deadlocks.
  client.auth.onAuthStateChange((_event, session) => {
    setTimeout(() => applySession(session), 0);
  });

  /* ---------- Saving entries ---------- */

  function toLocalInputValue(d) {
    const p = (n) => String(n).padStart(2, "0");
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) +
      "T" + p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds());
  }

  el.customToggle.addEventListener("change", () => {
    el.customWrap.hidden = !el.customToggle.checked;
    if (el.customToggle.checked && !el.customTime.value) {
      el.customTime.value = toLocalInputValue(new Date());
    }
  });

  el.note.addEventListener("keydown", (ev) => {
    if ((ev.ctrlKey || ev.metaKey) && ev.key === "Enter") {
      ev.preventDefault();
      el.entryForm.requestSubmit();
    }
  });

  el.entryForm.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if (saving || !currentUserId) return;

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

    const row = { kind: el.entryForm.elements.kind.value, note };

    if (el.customToggle.checked) {
      const when = new Date(el.customTime.value);
      if (!el.customTime.value || Number.isNaN(when.getTime())) {
        setMsg(el.formMsg, "Enter a valid date and time, or turn off the custom time.", "error");
        return;
      }
      if (when.getTime() > Date.now() + 60000) {
        setMsg(el.formMsg, "That time is in the future. Pick a time that has already happened.", "error");
        return;
      }
      row.occurred_at = when.toISOString();
    }
    // With no custom time, occurred_at is left out and the database stamps the moment of saving.

    saving = true;
    el.saveBtn.disabled = true;
    el.saveBtn.textContent = "Saving…";
    setMsg(el.formMsg, "");

    const { error } = await client.from("timeline_entries").insert(row);

    saving = false;
    el.saveBtn.disabled = false;
    el.saveBtn.textContent = "Save entry";

    if (error) {
      setMsg(el.formMsg, "Couldn't save the entry: " + error.message + " Your text is still here, so try again.", "error");
      return;
    }

    el.note.value = "";
    el.customToggle.checked = false;
    el.customWrap.hidden = true;
    el.customTime.value = "";
    setMsg(el.formMsg, "Entry saved.", "ok");
    loadLatest({ quiet: true });
  });

  /* ---------- Timeline ---------- */

  async function fetchPage(cursor) {
    let query = client
      .from("timeline_entries")
      .select("id,kind,note,occurred_at")
      .order("occurred_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(PAGE_SIZE + 1);
    if (cursor) {
      query = query.or(
        "occurred_at.lt." + cursor.at + ",and(occurred_at.eq." + cursor.at + ",id.lt." + cursor.id + ")"
      );
    }
    const { data, error } = await query;
    if (error) throw error;
    const more = data.length > PAGE_SIZE;
    return { rows: more ? data.slice(0, PAGE_SIZE) : data, more };
  }

  function setStatus(text, kind) {
    el.status.textContent = text;
    el.status.dataset.kind = kind || "";
  }

  async function loadLatest(opts) {
    if (!currentUserId) return;
    const quiet = opts && opts.quiet;
    const seq = ++loadSeq;
    if (!quiet) setStatus("Loading…");
    el.refreshBtn.disabled = true;
    try {
      const page = await fetchPage(null);
      if (seq !== loadSeq) return;
      entries = page.rows;
      hasMore = page.more;
      olderLoaded = false;
      render();
      setStatus("Updated " + timeFmt.format(new Date()) + ". Refreshes every 30 seconds while this page is open.");
    } catch (err) {
      if (seq !== loadSeq) return;
      setStatus("Couldn't load entries (" + (err.message || "network error") + "). Check your connection and tap Refresh.", "error");
    } finally {
      if (seq === loadSeq) el.refreshBtn.disabled = false;
    }
  }

  async function loadMore() {
    if (!currentUserId || loadingMore || !entries.length) return;
    loadingMore = true;
    el.moreBtn.disabled = true;
    const seq = loadSeq;
    const last = entries[entries.length - 1];
    const cursor = { at: new Date(last.occurred_at).toISOString(), id: last.id };
    try {
      const page = await fetchPage(cursor);
      if (seq !== loadSeq) return;
      entries = entries.concat(page.rows);
      hasMore = page.more;
      olderLoaded = true;
      render();
    } catch (err) {
      if (seq !== loadSeq) return;
      setStatus("Couldn't load older entries (" + (err.message || "network error") + ").", "error");
    } finally {
      loadingMore = false;
      el.moreBtn.disabled = false;
    }
  }

  function render() {
    el.timeline.replaceChildren();

    if (!entries.length) {
      const p = document.createElement("p");
      p.className = "empty";
      p.textContent = "No entries yet. Write your first one above and press Save entry.";
      el.timeline.append(p);
    }

    let lastDay = null;
    let list = null;
    for (const e of entries) {
      const when = new Date(e.occurred_at);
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
      kind.textContent = KIND_LABEL[e.kind] || e.kind;
      const note = document.createElement("p");
      note.className = "entry-note";
      note.textContent = e.note; // textContent keeps notes from being treated as HTML
      body.append(kind, note);

      li.append(time, body);
      list.append(li);
    }

    el.moreBtn.hidden = !hasMore;
    el.olderNote.hidden = !olderLoaded;
  }

  el.refreshBtn.addEventListener("click", () => loadLatest());
  el.moreBtn.addEventListener("click", loadMore);

  function autoRefresh() {
    if (document.visibilityState !== "visible") return;
    if (!currentUserId || olderLoaded || saving || loadingMore) return;
    loadLatest({ quiet: true });
  }

  setInterval(autoRefresh, REFRESH_MS);
  document.addEventListener("visibilitychange", autoRefresh);
})();
