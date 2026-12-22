(() => {
  "use strict";

  const STORAGE_KEY = "briefready_draft_v1";

  const SAMPLES = {
    bakery:
      "Hi! We run Hearth & Crumb Bakery and need a modern, simple website ASAP. " +
      "Customers should see our daily sourdough and pastry menu, place online orders for pickup, and pay online. " +
      "We also want a contact page with our store address and opening hours. " +
      "Something clean like Tartine Bakery would be nice, and we need it to be user friendly and affordable.",
    fest:
      "Hey team, our college annual fest Riviera 2027 is coming up soon and we need a cool fest website. " +
      "It needs a home page, event schedule, registration form for 15 events, sponsor logos, and pass booking with QR codes. " +
      "Budget is around ₹40,000 and we want it fast and mobile-friendly. " +
      "Maybe also a gallery and live updates etc.",
    gym:
      "Looking to build a gym booking app for IronPulse Fitness. " +
      "Members must be able to create an account, log in, view the weekly class schedule, and book or cancel workout slots. " +
      "We also need an admin dashboard for trainers to manage class capacity and see attendance. " +
      "Make it sleek like Cult.fit and launch by November 15 if possible, not too expensive."
  };

  const LIVE_VAGUE_REGEXES = [
    { re: /\b(asap|a\.s\.a\.p\.?)\b/i, label: "ASAP" },
    { re: /\b(soon|urgent|urgently|immediately|right away)\b/i, label: "soon / urgent" },
    { re: /\b(modern|sleek|cool|nice|clean|fresh|trendy)\b/i, label: "subjective style" },
    { re: /\b(simple|basic|minimal|minimalist|easy)\b/i, label: "simple / basic" },
    { re: /\b(user[\s-]?friendly|intuitive|seamless|smooth)\b/i, label: "user-friendly" },
    { re: /\b(fast|quick|quickly)\b/i, label: "fast" },
    { re: /\b(cheap|affordable|not too expensive|budget-friendly)\b/i, label: "affordable / cheap" },
    { re: /\b(like\s+[A-Z][A-Za-z0-9.&'-]+|similar to|something like)\b/, label: "like X" },
    { re: /\b(etc\.?|maybe|probably|around|roughly)\b/i, label: "open-ended" }
  ];

  // State
  let state = {
    view: "input", // "input" | "workspace"
    originalText: "",
    activeTab: "all",
    brief: null,
    checkedIds: []
  };

  let undoStack = null;
  let toastTimer = null;
  let activeHighlightId = null;

  // DOM refs
  const els = {
    screenInput: document.getElementById("screen-input"),
    screenWorkspace: document.getElementById("screen-workspace"),
    topbarActions: document.getElementById("topbar-actions"),
    btnBackInput: document.getElementById("btn-back-input"),
    btnNewDraft: document.getElementById("btn-new-draft"),
    textarea: document.getElementById("request-textarea"),
    wordCount: document.getElementById("word-count"),
    charCount: document.getElementById("char-count"),
    liveVagueChips: document.getElementById("live-vague-chips"),
    inputError: document.getElementById("input-error"),
    processingBox: document.getElementById("processing-box"),
    processingSteps: document.getElementById("processing-steps"),
    btnAnalyse: document.getElementById("btn-analyse"),
    btnClearInput: document.getElementById("btn-clear-input"),
    originalHighlighted: document.getElementById("original-highlighted"),
    engineBadge: document.getElementById("engine-badge"),
    summaryInput: document.getElementById("summary-input"),
    listConfirmed: document.getElementById("list-confirmed"),
    listUnclear: document.getElementById("list-unclear"),
    listMissing: document.getElementById("list-missing"),
    listChecklist: document.getElementById("list-checklist"),
    listQuestions: document.getElementById("list-questions"),
    countConfirmed: document.getElementById("count-confirmed"),
    countUnclear: document.getElementById("count-unclear"),
    countMissing: document.getElementById("count-missing"),
    countChecklist: document.getElementById("count-checklist"),
    countQuestions: document.getElementById("count-questions"),
    btnCopyBrief: document.getElementById("btn-copy-brief"),
    btnCopyQuestions: document.getElementById("btn-copy-questions"),
    btnAddConfirmed: document.getElementById("btn-add-confirmed"),
    btnAddUnclear: document.getElementById("btn-add-unclear"),
    btnAddMissing: document.getElementById("btn-add-missing"),
    btnAddChecklist: document.getElementById("btn-add-checklist"),
    btnAddQuestion: document.getElementById("btn-add-question"),
    toast: document.getElementById("toast"),
    toastMessage: document.getElementById("toast-message"),
    toastUndo: document.getElementById("toast-undo")
  };

  function prefersReducedMotion() {
    return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_err) {
      // Ignore storage quota errors in restricted modes
    }
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        state = {
          view: parsed.view === "workspace" && parsed.brief ? "workspace" : "input",
          originalText: typeof parsed.originalText === "string" ? parsed.originalText : "",
          activeTab: typeof parsed.activeTab === "string" ? parsed.activeTab : "all",
          brief: parsed.brief || null,
          checkedIds: Array.isArray(parsed.checkedIds) ? parsed.checkedIds : []
        };
      }
    } catch (_err) {
      // Ignore corrupted localStorage
    }
  }

  function showToast(message, onUndo = null) {
    if (toastTimer) clearTimeout(toastTimer);
    els.toastMessage.textContent = message;
    if (onUndo) {
      undoStack = onUndo;
      els.toastUndo.hidden = false;
    } else {
      undoStack = null;
      els.toastUndo.hidden = true;
    }
    els.toast.hidden = false;
    toastTimer = setTimeout(() => {
      els.toast.hidden = true;
      undoStack = null;
    }, onUndo ? 6000 : 2800);
  }

  function updateLiveTelemetry() {
    const text = els.textarea.value;
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    els.wordCount.textContent = `${words} ${words === 1 ? "word" : "words"}`;
    els.charCount.textContent = `${text.length.toLocaleString()} / 15,000 chars`;

    els.liveVagueChips.innerHTML = "";
    if (!text.trim()) return;

    const found = [];
    for (const item of LIVE_VAGUE_REGEXES) {
      const m = text.match(item.re);
      if (m && !found.includes(item.label)) {
        found.push(item.label);
      }
    }

    if (found.length > 0) {
      const prefix = document.createElement("span");
      prefix.className = "sample-label";
      prefix.textContent = "Vague:";
      els.liveVagueChips.appendChild(prefix);

      found.slice(0, 6).forEach((label) => {
        const chip = document.createElement("span");
        chip.className = "vague-chip";
        chip.textContent = label;
        els.liveVagueChips.appendChild(chip);
      });
    }
  }

  function showInputError(msg) {
    if (!msg) {
      els.inputError.hidden = true;
      els.inputError.textContent = "";
      return;
    }
    els.inputError.textContent = msg;
    els.inputError.hidden = false;
  }

  function renderProcessingSteps(steps) {
    els.processingSteps.innerHTML = "";
    steps.forEach((step) => {
      const li = document.createElement("li");
      li.textContent = step;
      els.processingSteps.appendChild(li);
    });
    els.processingBox.hidden = false;
  }

  async function handleAnalyse() {
    showInputError("");
    const text = els.textarea.value;
    state.originalText = text;
    saveState();

    els.btnAnalyse.disabled = true;
    renderProcessingSteps(["Sending request to analysis engine..."]);

    try {
      const res = await fetch("/api/analyse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text })
      });
      const data = await res.json();

      if (!res.ok) {
        els.processingBox.hidden = true;
        showInputError(data.error || "Could not analyse this request.");
        return;
      }

      if (data.meta && Array.isArray(data.meta.steps)) {
        renderProcessingSteps(data.meta.steps);
      }

      state.brief = data;
      state.checkedIds = [];
      state.view = "workspace";
      state.activeTab = "all";
      saveState();

      els.processingBox.hidden = true;
      renderApp(true);
    } catch (_err) {
      els.processingBox.hidden = true;
      showInputError("Network error while reaching /api/analyse. Make sure the Flask server is running.");
    } finally {
      els.btnAnalyse.disabled = false;
    }
  }

  function animateCounter(el, target) {
    if (prefersReducedMotion()) {
      el.textContent = String(target);
      return;
    }
    const start = Number(el.textContent) || 0;
    if (start === target) {
      el.textContent = String(target);
      return;
    }
    const duration = 220;
    const t0 = performance.now();
    function tick(now) {
      const progress = Math.min(1, (now - t0) / duration);
      const val = Math.round(start + (target - start) * progress);
      el.textContent = String(val);
      if (progress < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  function setHighlight(itemId, scrollIntoViewSource = null) {
    activeHighlightId = itemId;

    document.querySelectorAll(".quote-mark.active-highlight").forEach((el) => {
      el.classList.remove("active-highlight");
    });
    document.querySelectorAll(".item-card.active-highlight").forEach((el) => {
      el.classList.remove("active-highlight");
    });

    if (!itemId) return;

    const marks = document.querySelectorAll(`.quote-mark[data-item-id="${CSS.escape(itemId)}"]`);
    marks.forEach((m) => m.classList.add("active-highlight"));

    const card = document.querySelector(`.item-card[data-item-id="${CSS.escape(itemId)}"]`);
    if (card) card.classList.add("active-highlight");

    if (scrollIntoViewSource === "from-quote" && card) {
      card.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "nearest" });
    } else if (scrollIntoViewSource === "from-card" && marks[0]) {
      marks[0].scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "center" });
    }
  }

  function renderOriginalWithHighlights() {
    const container = els.originalHighlighted;
    container.innerHTML = "";
    const text = state.originalText || "";
    if (!text || !state.brief) {
      container.textContent = text;
      return;
    }

    // Collect non-overlapping spans for confirmed & unclear quotes
    const candidates = [];
    (state.brief.confirmed || []).forEach((item) => {
      if (item.quote) candidates.push({ id: item.id, quote: item.quote, kind: "confirmed" });
    });
    (state.brief.unclear || []).forEach((item) => {
      if (item.quote) candidates.push({ id: item.id, quote: item.quote, kind: "unclear" });
    });

    const spans = [];
    candidates.forEach((c) => {
      const idx = text.indexOf(c.quote);
      if (idx === -1) return;
      const start = idx;
      const end = idx + c.quote.length;
      const overlaps = spans.some((s) => !(end <= s.start || start >= s.end));
      if (!overlaps) {
        spans.push({ start, end, id: c.id, kind: c.kind });
      }
    });

    spans.sort((a, b) => a.start - b.start);

    const frag = document.createDocumentFragment();
    let cursor = 0;

    spans.forEach((span) => {
      if (span.start > cursor) {
        frag.appendChild(document.createTextNode(text.slice(cursor, span.start)));
      }
      const mark = document.createElement("mark");
      mark.className = `quote-mark quote-${span.kind}`;
      mark.dataset.itemId = span.id;
      mark.tabIndex = 0;
      mark.textContent = text.slice(span.start, span.end);

      mark.addEventListener("mouseenter", () => setHighlight(span.id));
      mark.addEventListener("mouseleave", () => setHighlight(null));
      mark.addEventListener("click", () => {
        if (state.activeTab !== "all" && state.activeTab !== span.kind) {
          switchTab("all");
        }
        setHighlight(span.id, "from-quote");
      });
      mark.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          if (state.activeTab !== "all" && state.activeTab !== span.kind) {
            switchTab("all");
          }
          setHighlight(span.id, "from-quote");
        }
      });

      frag.appendChild(mark);
      cursor = span.end;
    });

    if (cursor < text.length) {
      frag.appendChild(document.createTextNode(text.slice(cursor)));
    }

    container.appendChild(frag);
  }

  function makeInlineField(labelText, value, multiline, onChange) {
    const wrap = document.createElement("div");
    const label = document.createElement("label");
    label.className = "field-label";
    label.textContent = labelText;

    const field = document.createElement(multiline ? "textarea" : "input");
    if (!multiline) field.type = "text";
    else field.rows = 2;

    field.className = multiline ? "inline-textarea" : "inline-input";
    field.value = value || "";
    field.addEventListener("input", (e) => {
      onChange(e.target.value);
      saveState();
    });

    wrap.appendChild(label);
    wrap.appendChild(field);
    return wrap;
  }

  function deleteItemWithUndo(category, index) {
    const list = state.brief[category];
    const [removed] = list.splice(index, 1);
    saveState();
    renderBrief();

    showToast("Item deleted.", () => {
      state.brief[category].splice(index, 0, removed);
      saveState();
      renderBrief();
      showToast("Item restored.");
    });
  }

  function moveItem(fromCategory, index, toCategory) {
    const sourceList = state.brief[fromCategory];
    const [item] = sourceList.splice(index, 1);
    const idPrefix = toCategory === "confirmed" ? "conf" : toCategory === "unclear" ? "unc" : "miss";
    const newId = `${idPrefix}-${Date.now().toString(36)}`;

    let converted;
    if (toCategory === "confirmed") {
      converted = {
        id: newId,
        requirement: item.requirement || item.topic || "Confirmed item",
        quote: item.quote || ""
      };
    } else if (toCategory === "unclear") {
      converted = {
        id: newId,
        requirement: item.requirement || item.topic || "Needs clarification",
        quote: item.quote || "",
        reason: item.reason || item.why_it_matters || "Moved here for client clarification.",
        question: item.question || "Can you clarify the exact scope for this?"
      };
    } else {
      converted = {
        id: newId,
        topic: item.topic || item.requirement || "Missing detail",
        why_it_matters: item.why_it_matters || item.reason || "Needed before finalizing scope.",
        question: item.question || "Can you share more details on this?",
        priority: item.priority || "medium"
      };
    }

    state.brief[toCategory].push(converted);
    saveState();
    renderBrief();
    showToast(`Moved to ${toCategory}.`);
  }

  function renderConfirmed(animate) {
    const list = els.listConfirmed;
    list.innerHTML = "";
    const items = state.brief.confirmed || [];

    if (items.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = "No confirmed requirements yet. Move an item here or add one manually.";
      list.appendChild(empty);
      return;
    }

    items.forEach((item, idx) => {
      const card = document.createElement("article");
      card.className = `item-card card-confirmed${animate ? " slide-in" : ""}`;
      card.dataset.itemId = item.id;

      const top = document.createElement("div");
      top.className = "card-top";

      const badgeGroup = document.createElement("div");
      badgeGroup.className = "badge-group";
      const badge = document.createElement("span");
      badge.className = "status-badge badge-confirmed";
      badge.textContent = "Confirmed";
      badgeGroup.appendChild(badge);

      const controls = document.createElement("div");
      controls.className = "card-controls";

      const btnUnclear = document.createElement("button");
      btnUnclear.type = "button";
      btnUnclear.className = "ctrl-btn";
      btnUnclear.textContent = "Move to Unclear";
      btnUnclear.addEventListener("click", () => moveItem("confirmed", idx, "unclear"));

      const btnDel = document.createElement("button");
      btnDel.type = "button";
      btnDel.className = "ctrl-btn";
      btnDel.textContent = "Delete";
      btnDel.addEventListener("click", () => deleteItemWithUndo("confirmed", idx));

      controls.append(btnUnclear, btnDel);
      top.append(badgeGroup, controls);
      card.appendChild(top);

      card.appendChild(
        makeInlineField("Requirement", item.requirement, false, (val) => {
          item.requirement = val;
        })
      );

      if (item.quote) {
        const qChip = document.createElement("button");
        qChip.type = "button";
        qChip.className = "quote-chip";
        qChip.textContent = `"${item.quote}"`;
        qChip.addEventListener("click", () => setHighlight(item.id, "from-card"));
        card.appendChild(qChip);
      }

      card.addEventListener("mouseenter", () => setHighlight(item.id));
      card.addEventListener("mouseleave", () => setHighlight(null));
      list.appendChild(card);
    });
  }

  function renderUnclear(animate) {
    const list = els.listUnclear;
    list.innerHTML = "";
    const items = state.brief.unclear || [];

    if (items.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = "No unclear items flagged.";
      list.appendChild(empty);
      return;
    }

    items.forEach((item, idx) => {
      const card = document.createElement("article");
      card.className = `item-card card-unclear${animate ? " slide-in" : ""}`;
      card.dataset.itemId = item.id;

      const top = document.createElement("div");
      top.className = "card-top";

      const badge = document.createElement("span");
      badge.className = "status-badge badge-unclear";
      badge.textContent = "Unclear";

      const controls = document.createElement("div");
      controls.className = "card-controls";

      const btnConf = document.createElement("button");
      btnConf.type = "button";
      btnConf.className = "ctrl-btn";
      btnConf.textContent = "Move to Confirmed";
      btnConf.addEventListener("click", () => moveItem("unclear", idx, "confirmed"));

      const btnMiss = document.createElement("button");
      btnMiss.type = "button";
      btnMiss.className = "ctrl-btn";
      btnMiss.textContent = "Move to Missing";
      btnMiss.addEventListener("click", () => moveItem("unclear", idx, "missing"));

      const btnDel = document.createElement("button");
      btnDel.type = "button";
      btnDel.className = "ctrl-btn";
      btnDel.textContent = "Delete";
      btnDel.addEventListener("click", () => deleteItemWithUndo("unclear", idx));

      controls.append(btnConf, btnMiss, btnDel);
      top.append(badge, controls);
      card.appendChild(top);

      card.appendChild(
        makeInlineField("Requirement", item.requirement, false, (val) => {
          item.requirement = val;
        })
      );
      card.appendChild(
        makeInlineField("Why it's unclear", item.reason, true, (val) => {
          item.reason = val;
        })
      );
      card.appendChild(
        makeInlineField("Question to ask", item.question, true, (val) => {
          item.question = val;
        })
      );

      if (item.quote) {
        const qChip = document.createElement("button");
        qChip.type = "button";
        qChip.className = "quote-chip";
        qChip.textContent = `"${item.quote}"`;
        qChip.addEventListener("click", () => setHighlight(item.id, "from-card"));
        card.appendChild(qChip);
      }

      card.addEventListener("mouseenter", () => setHighlight(item.id));
      card.addEventListener("mouseleave", () => setHighlight(null));
      list.appendChild(card);
    });
  }

  function renderMissing(animate) {
    const list = els.listMissing;
    list.innerHTML = "";
    const items = state.brief.missing || [];

    if (items.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = "All 12 essential project topics are covered.";
      list.appendChild(empty);
      return;
    }

    items.forEach((item, idx) => {
      const card = document.createElement("article");
      card.className = `item-card card-missing${animate ? " slide-in" : ""}`;
      card.dataset.itemId = item.id;

      const top = document.createElement("div");
      top.className = "card-top";

      const badgeGroup = document.createElement("div");
      badgeGroup.className = "badge-group";

      const badge = document.createElement("span");
      badge.className = "status-badge badge-missing";
      badge.textContent = "Missing";

      const prio = document.createElement("span");
      prio.className = "priority-badge";
      prio.textContent = item.priority || "medium";

      badgeGroup.append(badge, prio);

      const controls = document.createElement("div");
      controls.className = "card-controls";

      const btnConf = document.createElement("button");
      btnConf.type = "button";
      btnConf.className = "ctrl-btn";
      btnConf.textContent = "Move to Confirmed";
      btnConf.addEventListener("click", () => moveItem("missing", idx, "confirmed"));

      const btnDel = document.createElement("button");
      btnDel.type = "button";
      btnDel.className = "ctrl-btn";
      btnDel.textContent = "Delete";
      btnDel.addEventListener("click", () => deleteItemWithUndo("missing", idx));

      controls.append(btnConf, btnDel);
      top.append(badgeGroup, controls);
      card.appendChild(top);

      card.appendChild(
        makeInlineField("Topic", item.topic, false, (val) => {
          item.topic = val;
        })
      );
      card.appendChild(
        makeInlineField("Why it matters", item.why_it_matters, true, (val) => {
          item.why_it_matters = val;
        })
      );
      card.appendChild(
        makeInlineField("Question to ask", item.question, true, (val) => {
          item.question = val;
        })
      );

      list.appendChild(card);
    });
  }

  function renderChecklist(animate) {
    const list = els.listChecklist;
    list.innerHTML = "";
    const items = state.brief.checklist || [];

    if (items.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = "No checklist tasks yet.";
      list.appendChild(empty);
      return;
    }

    items.forEach((item, idx) => {
      const isChecked = state.checkedIds.includes(item.id);
      const card = document.createElement("article");
      card.className = `item-card${animate ? " slide-in" : ""}`;

      const row = document.createElement("div");
      row.className = `checklist-row${isChecked ? " is-done" : ""}`;

      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.className = "checklist-checkbox";
      cb.checked = isChecked;
      cb.setAttribute("aria-label", `Mark task done: ${item.task}`);
      cb.addEventListener("change", () => {
        if (cb.checked) {
          if (!state.checkedIds.includes(item.id)) state.checkedIds.push(item.id);
        } else {
          state.checkedIds = state.checkedIds.filter((id) => id !== item.id);
        }
        row.classList.toggle("is-done", cb.checked);
        saveState();
      });

      const input = document.createElement("input");
      input.type = "text";
      input.className = "inline-input";
      input.value = item.task || "";
      input.addEventListener("input", (e) => {
        item.task = e.target.value;
        saveState();
      });

      const btnDel = document.createElement("button");
      btnDel.type = "button";
      btnDel.className = "ctrl-btn";
      btnDel.textContent = "Delete";
      btnDel.addEventListener("click", () => deleteItemWithUndo("checklist", idx));

      row.append(cb, input, btnDel);
      card.appendChild(row);
      list.appendChild(card);
    });
  }

  function renderQuestions(animate) {
    const list = els.listQuestions;
    list.innerHTML = "";
    const items = state.brief.questions || [];

    if (items.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = "No client questions yet.";
      list.appendChild(empty);
      return;
    }

    items.forEach((item, idx) => {
      const card = document.createElement("article");
      card.className = `item-card${animate ? " slide-in" : ""}`;

      const top = document.createElement("div");
      top.className = "card-top";

      const prio = document.createElement("span");
      prio.className = "priority-badge";
      prio.textContent = `${item.priority || "medium"} priority`;

      const btnDel = document.createElement("button");
      btnDel.type = "button";
      btnDel.className = "ctrl-btn";
      btnDel.textContent = "Delete";
      btnDel.addEventListener("click", () => deleteItemWithUndo("questions", idx));

      top.append(prio, btnDel);
      card.appendChild(top);

      card.appendChild(
        makeInlineField(`Question ${idx + 1}`, item.text, true, (val) => {
          item.text = val;
        })
      );

      list.appendChild(card);
    });
  }

  function switchTab(tabName) {
    state.activeTab = tabName;
    saveState();

    document.querySelectorAll(".tab-btn").forEach((btn) => {
      const active = btn.dataset.tab === tabName;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });

    document.querySelectorAll(".brief-section").forEach((sec) => {
      sec.hidden = tabName !== "all" && sec.dataset.section !== tabName;
    });
  }

  function renderBrief(animate = false) {
    if (!state.brief) return;

    els.summaryInput.value = state.brief.summary || "";
    const engine = (state.brief.meta && state.brief.meta.engine) || "rules";
    els.engineBadge.textContent = engine === "llm" ? "LLM + Verified" : "Rule Engine";

    renderOriginalWithHighlights();
    renderConfirmed(animate);
    renderUnclear(animate);
    renderMissing(animate);
    renderChecklist(animate);
    renderQuestions(animate);

    animateCounter(els.countConfirmed, (state.brief.confirmed || []).length);
    animateCounter(els.countUnclear, (state.brief.unclear || []).length);
    animateCounter(els.countMissing, (state.brief.missing || []).length);
    animateCounter(els.countChecklist, (state.brief.checklist || []).length);
    animateCounter(els.countQuestions, (state.brief.questions || []).length);

    switchTab(state.activeTab || "all");
  }

  function renderApp(animate = false) {
    els.textarea.value = state.originalText || "";
    updateLiveTelemetry();

    const inWorkspace = state.view === "workspace" && Boolean(state.brief);
    els.screenInput.hidden = inWorkspace;
    els.screenWorkspace.hidden = !inWorkspace;
    els.topbarActions.hidden = !inWorkspace;

    if (inWorkspace) {
      renderBrief(animate);
    }
  }

  function buildMarkdownBrief() {
    const b = state.brief;
    if (!b) return "";

    const lines = ["# Project Brief (Draft)", "", "## Summary", b.summary || "", ""];

    lines.push("## Confirmed Requirements");
    if ((b.confirmed || []).length === 0) {
      lines.push("- _None confirmed yet._");
    } else {
      b.confirmed.forEach((c) => {
        const quote = c.quote ? ` — _"${c.quote}"_` : "";
        lines.push(`- ${c.requirement}${quote}`);
      });
    }
    lines.push("");

    lines.push("## Unclear / Needs Clarification");
    if ((b.unclear || []).length === 0) {
      lines.push("- _None._");
    } else {
      b.unclear.forEach((u) => {
        lines.push(`- **${u.requirement}**`);
        if (u.quote) lines.push(`  - Quote: "${u.quote}"`);
        if (u.reason) lines.push(`  - Why unclear: ${u.reason}`);
        if (u.question) lines.push(`  - Question: ${u.question}`);
      });
    }
    lines.push("");

    lines.push("## Missing Information");
    if ((b.missing || []).length === 0) {
      lines.push("- _None._");
    } else {
      b.missing.forEach((m) => {
        lines.push(`- **[${(m.priority || "medium").toUpperCase()}] ${m.topic}**: ${m.question}`);
      });
    }
    lines.push("");

    lines.push("## Pre-build Checklist");
    if ((b.checklist || []).length === 0) {
      lines.push("- _None._");
    } else {
      b.checklist.forEach((item) => {
        const mark = state.checkedIds.includes(item.id) ? "x" : " ";
        lines.push(`- [${mark}] ${item.task}`);
      });
    }
    lines.push("");

    lines.push("## Client Questions");
    if ((b.questions || []).length === 0) {
      lines.push("- _None._");
    } else {
      b.questions.forEach((q, i) => {
        lines.push(`${i + 1}. ${q.text}`);
      });
    }

    return lines.join("\n");
  }

  function buildClientQuestionsText() {
    const b = state.brief;
    if (!b) return "";
    const qs = b.questions || [];
    if (qs.length === 0) {
      return "Hi! Thanks for sharing the project details. Everything looks clear to proceed.";
    }
    const lines = [
      "Hi! Thanks for sending over the project details. Before I put together an accurate scope and timeline, could you clarify a few quick questions?",
      ""
    ];
    qs.forEach((q, idx) => {
      lines.push(`${idx + 1}. ${q.text}`);
    });
    lines.push("", "Once you confirm these, I can share a concrete plan and estimate.");
    return lines.join("\n");
  }

  async function copyText(text, successMsg) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(successMsg);
    } catch (_err) {
      const tmp = document.createElement("textarea");
      tmp.value = text;
      document.body.appendChild(tmp);
      tmp.select();
      document.execCommand("copy");
      document.body.removeChild(tmp);
      showToast(successMsg);
    }
  }

  // Event bindings
  document.querySelectorAll("[data-sample]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.sample;
      els.textarea.value = SAMPLES[key] || "";
      state.originalText = els.textarea.value;
      saveState();
      updateLiveTelemetry();
      showInputError("");
      els.textarea.focus();
    });
  });

  els.textarea.addEventListener("input", () => {
    state.originalText = els.textarea.value;
    saveState();
    updateLiveTelemetry();
    showInputError("");
  });

  els.btnAnalyse.addEventListener("click", handleAnalyse);

  els.btnClearInput.addEventListener("click", () => {
    els.textarea.value = "";
    state.originalText = "";
    saveState();
    updateLiveTelemetry();
    showInputError("");
    els.processingBox.hidden = true;
  });

  els.btnBackInput.addEventListener("click", () => {
    state.view = "input";
    saveState();
    renderApp(false);
    els.textarea.focus();
  });

  els.btnNewDraft.addEventListener("click", () => {
    state = { view: "input", originalText: "", activeTab: "all", brief: null, checkedIds: [] };
    saveState();
    renderApp(false);
    els.textarea.focus();
  });

  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  els.summaryInput.addEventListener("input", (e) => {
    if (!state.brief) return;
    state.brief.summary = e.target.value;
    saveState();
  });

  els.btnAddConfirmed.addEventListener("click", () => {
    state.brief.confirmed.push({
      id: `conf-${Date.now().toString(36)}`,
      requirement: "New confirmed requirement",
      quote: ""
    });
    saveState();
    renderBrief();
  });

  els.btnAddUnclear.addEventListener("click", () => {
    state.brief.unclear.push({
      id: `unc-${Date.now().toString(36)}`,
      requirement: "New unclear item",
      quote: "",
      reason: "Needs client clarification.",
      question: "Could you clarify this requirement?"
    });
    saveState();
    renderBrief();
  });

  els.btnAddMissing.addEventListener("click", () => {
    state.brief.missing.push({
      id: `miss-${Date.now().toString(36)}`,
      topic: "New missing topic",
      why_it_matters: "Required before estimating.",
      question: "Could you confirm this detail?",
      priority: "medium"
    });
    saveState();
    renderBrief();
  });

  els.btnAddChecklist.addEventListener("click", () => {
    state.brief.checklist.push({
      id: `chk-${Date.now().toString(36)}`,
      task: "New pre-build task",
      linked_item_id: ""
    });
    saveState();
    renderBrief();
  });

  els.btnAddQuestion.addEventListener("click", () => {
    state.brief.questions.push({
      id: `q-${Date.now().toString(36)}`,
      text: "New client question",
      priority: "medium",
      linked_item_id: ""
    });
    saveState();
    renderBrief();
  });

  els.btnCopyBrief.addEventListener("click", () => {
    copyText(buildMarkdownBrief(), "Copied Markdown brief.");
  });

  els.btnCopyQuestions.addEventListener("click", () => {
    copyText(buildClientQuestionsText(), "Copied client questions.");
  });

  els.toastUndo.addEventListener("click", () => {
    if (typeof undoStack === "function") {
      const fn = undoStack;
      undoStack = null;
      fn();
    }
  });

  // Init
  loadState();
  renderApp(false);
})();
