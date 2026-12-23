(() => {
  "use strict";

  const STORAGE_KEY = "briefready_draft_v1";
  const DICT_STORAGE_KEY = "briefready_user_dict_v1";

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

  const LANDING_DEMOS = [
    {
      quote: "\"We need a modern, simple website for our bakery ASAP with online ordering.\"",
      rows: [
        { kind: "confirmed", label: "Confirmed", text: "Online ordering workflow requested" },
        { kind: "unclear", label: "Unclear", text: "\"modern, simple\", \"ASAP\" — subjective style & no launch date" },
        { kind: "missing", label: "Missing", text: "Budget, payment method, and who provides menu photos" }
      ]
    },
    {
      quote: "\"Need a home page, event schedule, QR pass booking, budget is ₹40,000.\"",
      rows: [
        { kind: "confirmed", label: "Confirmed", text: "Pages: home page, event schedule; QR pass booking" },
        { kind: "unclear", label: "Unclear", text: "\"₹40,000\" — confirm if payment gateway fees are separate" },
        { kind: "missing", label: "Missing", text: "Event launch date, hosting account, and final approver" }
      ]
    },
    {
      quote: "\"Members can book workout slots and trainers need an admin dashboard.\"",
      rows: [
        { kind: "confirmed", label: "Confirmed", text: "Member slot booking & trainer admin dashboard" },
        { kind: "unclear", label: "Dependency (Possible)", text: "May need capacity limits, cancellation cutoff & auth roles" },
        { kind: "missing", label: "Missing", text: "Platform (iOS/Android vs. responsive web)" }
      ]
    }
  ];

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

  let appState = {
    user: null,
    csrfToken: "",
    screen: "landing", // landing | auth | onboarding | dashboard | input | workspace
    authMode: "login", // login | signup
    projects: [],
    currentProjectId: null,
    projectTitle: "Untitled Project",
    originalText: "",
    rawOriginalText: "",
    textViewMode: "original", // original | corrected
    activeTab: "all",
    brief: null,
    checkedIds: [],
    checkIssues: [],
    ignoredIssueKeys: [],
    userDictionary: [],
    selectedIssueIdx: -1,
    checkUndoStack: [],
    queuedClientQuestions: [],
    analysedSnapshotText: ""
  };

  let undoStack = null;
  let toastTimer = null;
  let autosaveTimer = null;
  let checkDebounceTimer = null;
  let pendingDeleteProjectId = null;

  const $ = (id) => document.getElementById(id);

  const els = {
    topbarActions: $("topbar-actions"),
    btnBrandHome: $("btn-brand-home"),
    journeyBar: $("journey-bar"),
    screenLanding: $("screen-landing"),
    screenAuth: $("screen-auth"),
    screenOnboarding: $("screen-onboarding"),
    screenDashboard: $("screen-dashboard"),
    screenInput: $("screen-input"),
    screenWorkspace: $("screen-workspace"),
    // Landing
    btnTryGuest: $("btn-try-guest"),
    btnLandingSignup: $("btn-landing-signup"),
    btnLandingLogin: $("btn-landing-login"),
    demoQuote: $("demo-quote"),
    demoOutput: $("demo-output"),
    // Auth
    tabAuthLogin: $("tab-auth-login"),
    tabAuthSignup: $("tab-auth-signup"),
    authHeading: $("auth-heading"),
    authSubtitle: $("auth-subtitle"),
    authForm: $("auth-form"),
    authEmail: $("auth-email"),
    authPassword: $("auth-password"),
    guestImportBox: $("guest-import-box"),
    chkImportGuest: $("chk-import-guest"),
    authError: $("auth-error"),
    btnAuthSubmit: $("btn-auth-submit"),
    btnAuthGuest: $("btn-auth-guest"),
    // Onboarding
    onboardingForm: $("onboarding-form"),
    onbName: $("onb-name"),
    onbRole: $("onb-role"),
    onbSkills: $("onb-skills"),
    onbLevel: $("onb-level"),
    onbError: $("onb-error"),
    btnOnbSkip: $("btn-onb-skip"),
    // Dashboard
    btnNewProject: $("btn-new-project"),
    dashboardSearch: $("dashboard-search"),
    dashboardError: $("dashboard-error"),
    dashboardList: $("dashboard-list"),
    // Input
    projectTitleInputWrap: $("project-title-input-wrap"),
    inputProjectTitle: $("input-project-title"),
    editorBackdrop: $("editor-backdrop"),
    textarea: $("request-textarea"),
    suggestionCard: $("suggestion-card"),
    sugTypeBadge: $("sug-type-badge"),
    sugOriginal: $("sug-original"),
    sugReason: $("sug-reason"),
    sugOptions: $("sug-options"),
    btnSugClose: $("btn-sug-close"),
    btnSugApply: $("btn-sug-apply"),
    btnSugIgnore: $("btn-sug-ignore"),
    btnSugDict: $("btn-sug-dict"),
    btnSugAskClient: $("btn-sug-ask-client"),
    checkIssueCount: $("check-issue-count"),
    externalAiNotice: $("external-ai-notice"),
    btnCheckPrev: $("btn-check-prev"),
    btnCheckNext: $("btn-check-next"),
    btnCheckUndo: $("btn-check-undo"),
    btnApplySafe: $("btn-apply-safe"),
    checkIssueList: $("check-issue-list"),
    wordCount: $("word-count"),
    charCount: $("char-count"),
    liveVagueChips: $("live-vague-chips"),
    inputError: $("input-error"),
    processingBox: $("processing-box"),
    processingSteps: $("processing-steps"),
    btnAnalyse: $("btn-analyse"),
    btnClearInput: $("btn-clear-input"),
    // Workspace
    saveStatus: $("save-status"),
    engineBadge: $("engine-badge"),
    workspaceProjectTitle: $("workspace-project-title"),
    btnViewOriginal: $("btn-view-original"),
    btnViewCorrected: $("btn-view-corrected"),
    originalHighlighted: $("original-highlighted"),
    summaryInput: $("summary-input"),
    listConfirmed: $("list-confirmed"),
    listUnclear: $("list-unclear"),
    listMissing: $("list-missing"),
    listDependencies: $("list-dependencies"),
    readinessCountsBar: $("readiness-counts-bar"),
    listReadiness: $("list-readiness"),
    listChecklist: $("list-checklist"),
    listQuestions: $("list-questions"),
    structuredBriefDoc: $("structured-brief-doc"),
    countReview: $("count-review"),
    countDependencies: $("count-dependencies"),
    countReadiness: $("count-readiness"),
    countChecklist: $("count-checklist"),
    countConfirmed: $("count-confirmed"),
    countUnclear: $("count-unclear"),
    countMissing: $("count-missing"),
    countQuestions: $("count-questions"),
    btnCopyBrief: $("btn-copy-brief"),
    btnDownloadMd: $("btn-download-md"),
    btnPrintPdf: $("btn-print-pdf"),
    btnCopyQuestions: $("btn-copy-questions"),
    btnAddConfirmed: $("btn-add-confirmed"),
    btnAddUnclear: $("btn-add-unclear"),
    btnAddMissing: $("btn-add-missing"),
    btnAddChecklist: $("btn-add-checklist"),
    btnAddQuestion: $("btn-add-question"),
    // Modal & Toast
    confirmModal: $("confirm-modal"),
    confirmModalBody: $("confirm-modal-body"),
    btnConfirmDelete: $("btn-confirm-delete"),
    btnCancelDelete: $("btn-cancel-delete"),
    toast: $("toast"),
    toastMessage: $("toast-message"),
    toastUndo: $("toast-undo")
  };

  function prefersReducedMotion() {
    return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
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

  async function apiFetch(url, options = {}) {
    const headers = Object.assign({ "Content-Type": "application/json" }, options.headers || {});
    if (appState.csrfToken && options.method && options.method !== "GET") {
      headers["X-CSRF-Token"] = appState.csrfToken;
    }
    const res = await fetch(url, Object.assign({}, options, { headers, credentials: "same-origin" }));
    const data = await res.json().catch(() => ({}));
    if (data && data.csrf_token) {
      appState.csrfToken = data.csrf_token;
    }
    return { res, data };
  }

  function loadUserDictionary() {
    try {
      const raw = localStorage.getItem(DICT_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      appState.userDictionary = Array.isArray(parsed) ? parsed : [];
    } catch (_err) {
      appState.userDictionary = [];
    }
  }

  function saveUserDictionary() {
    try {
      localStorage.setItem(DICT_STORAGE_KEY, JSON.stringify(appState.userDictionary));
    } catch (_err) {
      // Ignore
    }
  }

  function getGuestDraft() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_err) {
      return null;
    }
  }

  function saveGuestDraft() {
    if (appState.user) return;
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          view: appState.screen === "workspace" && appState.brief ? "workspace" : "input",
          title: appState.projectTitle,
          originalText: appState.originalText,
          activeTab: appState.activeTab,
          brief: appState.brief,
          checkedIds: appState.checkedIds
        })
      );
      els.saveStatus.textContent = "Saved locally";
    } catch (_err) {
      // Ignore storage quota errors
    }
  }

  function clearGuestDraft() {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (_err) {
      // Ignore
    }
  }

  function scheduleAutosave() {
    if (!appState.user) {
      saveGuestDraft();
      return;
    }
    if (!appState.currentProjectId) return;

    els.saveStatus.textContent = "Saving...";
    if (autosaveTimer) clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(async () => {
      const briefPayload = Object.assign({}, appState.brief || {}, {
        checkedIds: appState.checkedIds
      });
      const { res } = await apiFetch(`/api/projects/${appState.currentProjectId}`, {
        method: "PATCH",
        body: JSON.stringify({
          title: appState.projectTitle,
          original_text: appState.originalText,
          brief: briefPayload
        })
      });
      els.saveStatus.textContent = res.ok ? "Saved" : "Save failed";
    }, 450);
  }

  // --- Client-side live readiness calculation (mirrors server logic) ---
  function recomputeReadinessLocal() {
    const b = appState.brief;
    if (!b) return;
    const items = [];
    const counts = { ready: 0, needs_clarification: 0, blocked: 0 };
    const deps = b.dependencies || [];

    (b.confirmed || []).forEach((c) => {
      const askDeps = deps.filter((d) => d.linked_item_id === c.id && d.status === "ask_client");
      const status = askDeps.length ? "needs_clarification" : "ready";
      const blocker = askDeps.length
        ? `Waiting on client answer for: ${askDeps.map((d) => d.supporting_feature).slice(0, 2).join(", ")}.`
        : "";
      counts[status] += 1;
      items.push({
        id: `rd-${c.id}`,
        source_id: c.id,
        category: "confirmed",
        title: c.requirement || "Confirmed requirement",
        status,
        blocker,
        priority: askDeps.length ? "medium" : "low"
      });
    });

    (b.unclear || []).forEach((u) => {
      const resolved = Boolean(u.resolved) || Boolean((u.answer || "").trim());
      const status = resolved ? "ready" : "needs_clarification";
      counts[status] += 1;
      items.push({
        id: `rd-${u.id}`,
        source_id: u.id,
        category: "unclear",
        title: u.requirement || "Unclear item",
        status,
        blocker: resolved ? "" : u.reason || "Needs client clarification.",
        priority: resolved ? "low" : "high"
      });
    });

    (b.missing || []).forEach((m) => {
      const prio = (m.priority || "medium").toLowerCase();
      const resolved = Boolean(m.resolved) || Boolean((m.answer || "").trim());
      let status = "needs_clarification";
      let blocker = m.why_it_matters || "Needs confirmation.";
      if (resolved) {
        status = "ready";
        blocker = "";
      } else if (prio === "high") {
        status = "blocked";
      }
      counts[status] += 1;
      items.push({
        id: `rd-${m.id}`,
        source_id: m.id,
        category: "missing",
        title: m.topic || "Missing detail",
        status,
        blocker,
        priority: prio
      });
    });

    const statusRank = { blocked: 0, needs_clarification: 1, ready: 2 };
    const prioRank = { high: 0, medium: 1, low: 2 };
    items.sort((a, z) => (statusRank[a.status] - statusRank[z.status]) || (prioRank[a.priority] - prioRank[z.priority]));

    b.readiness = items;
    b.readiness_counts = counts;
  }

  // --- Navigation & Topbar ---
  function renderTopbar() {
    const bar = els.topbarActions;
    bar.innerHTML = "";

    if (appState.user) {
      const who = document.createElement("span");
      who.className = "meta-badge";
      who.textContent = appState.user.name || appState.user.email;
      bar.appendChild(who);

      if (appState.screen !== "dashboard") {
        const btnDash = document.createElement("button");
        btnDash.type = "button";
        btnDash.className = "btn btn-secondary btn-sm";
        btnDash.textContent = "Dashboard";
        btnDash.addEventListener("click", openDashboard);
        bar.appendChild(btnDash);
      }

      if (appState.screen === "workspace") {
        const btnEditReq = document.createElement("button");
        btnEditReq.type = "button";
        btnEditReq.className = "btn btn-ghost btn-sm";
        btnEditReq.textContent = "Edit request";
        btnEditReq.addEventListener("click", () => showScreen("input"));
        bar.appendChild(btnEditReq);
      }

      const btnOut = document.createElement("button");
      btnOut.type = "button";
      btnOut.className = "btn btn-ghost btn-sm";
      btnOut.textContent = "Log out";
      btnOut.addEventListener("click", handleLogout);
      bar.appendChild(btnOut);
      return;
    }

    // Guest mode topbar
    if (appState.screen === "input" || appState.screen === "workspace") {
      const guestTag = document.createElement("span");
      guestTag.className = "meta-badge";
      guestTag.textContent = "Guest mode";
      bar.appendChild(guestTag);

      if (appState.screen === "workspace") {
        const btnEdit = document.createElement("button");
        btnEdit.type = "button";
        btnEdit.className = "btn btn-secondary btn-sm";
        btnEdit.textContent = "Edit request";
        btnEdit.addEventListener("click", () => showScreen("input"));
        bar.appendChild(btnEdit);

        const btnNew = document.createElement("button");
        btnNew.type = "button";
        btnNew.className = "btn btn-ghost btn-sm";
        btnNew.textContent = "New request";
        btnNew.addEventListener("click", startNewGuestDraft);
        bar.appendChild(btnNew);
      }

      const btnSaveAcct = document.createElement("button");
      btnSaveAcct.type = "button";
      btnSaveAcct.className = "btn btn-primary btn-sm";
      btnSaveAcct.textContent = "Save to account";
      btnSaveAcct.addEventListener("click", () => openAuth("signup"));
      bar.appendChild(btnSaveAcct);
    } else if (appState.screen === "landing") {
      const btnLogin = document.createElement("button");
      btnLogin.type = "button";
      btnLogin.className = "btn btn-ghost btn-sm";
      btnLogin.textContent = "Log in";
      btnLogin.addEventListener("click", () => openAuth("login"));

      const btnSignup = document.createElement("button");
      btnSignup.type = "button";
      btnSignup.className = "btn btn-secondary btn-sm";
      btnSignup.textContent = "Sign up";
      btnSignup.addEventListener("click", () => openAuth("signup"));

      bar.append(btnLogin, btnSignup);
    }
  }

  function updateJourneyBar() {
    const show = appState.screen === "input" || appState.screen === "workspace";
    els.journeyBar.hidden = !show;
    if (!show) return;

    let activeStep = "input";
    if (appState.screen === "workspace") {
      if (appState.activeTab === "dependencies" || appState.activeTab === "readiness") {
        activeStep = "dependencies";
      } else if (appState.activeTab === "brief") {
        activeStep = "brief";
      } else {
        activeStep = "review";
      }
    }

    const order = ["input", "review", "dependencies", "brief"];
    const activeIdx = order.indexOf(activeStep);

    document.querySelectorAll(".journey-step").forEach((li) => {
      const step = li.dataset.step;
      const idx = order.indexOf(step);
      li.classList.toggle("is-active", step === activeStep);
      li.classList.toggle("is-done", idx < activeIdx);
    });
  }

  function showScreen(name) {
    appState.screen = name;
    els.screenLanding.hidden = name !== "landing";
    els.screenAuth.hidden = name !== "auth";
    els.screenOnboarding.hidden = name !== "onboarding";
    els.screenDashboard.hidden = name !== "dashboard";
    els.screenInput.hidden = name !== "input";
    els.screenWorkspace.hidden = name !== "workspace";

    if (name === "input") {
      els.projectTitleInputWrap.hidden = !appState.user;
      els.inputProjectTitle.value = appState.projectTitle || "";
      els.textarea.value = appState.originalText || "";
      updateAnalyseButtonLabel();
      updateLiveTelemetry();
      renderEditorBackdrop();
      scheduleMessageCheck();
    } else if (name === "workspace" && appState.brief) {
      renderWorkspace(false);
    }

    renderTopbar();
    updateJourneyBar();
  }

  // --- Landing Demo ---
  function renderLandingDemo(idx) {
    const demo = LANDING_DEMOS[idx] || LANDING_DEMOS[0];
    els.demoQuote.textContent = demo.quote;
    els.demoOutput.innerHTML = "";
    demo.rows.forEach((r) => {
      const row = document.createElement("div");
      row.className = "demo-row";
      const badge = document.createElement("span");
      badge.className = `status-badge badge-${r.kind}`;
      badge.textContent = r.label;
      const txt = document.createElement("span");
      txt.textContent = r.text;
      row.append(badge, txt);
      els.demoOutput.appendChild(row);
    });
    document.querySelectorAll("[data-demo]").forEach((btn) => {
      btn.classList.toggle("active", Number(btn.dataset.demo) === idx);
    });
  }

  // --- Auth & Onboarding ---
  function openAuth(mode = "login") {
    appState.authMode = mode;
    const isSignup = mode === "signup";
    els.tabAuthLogin.classList.toggle("active", !isSignup);
    els.tabAuthSignup.classList.toggle("active", isSignup);
    els.tabAuthLogin.setAttribute("aria-selected", !isSignup ? "true" : "false");
    els.tabAuthSignup.setAttribute("aria-selected", isSignup ? "true" : "false");
    els.authHeading.textContent = isSignup ? "Create your BriefReady account" : "Log in to BriefReady";
    els.authSubtitle.textContent = isSignup
      ? "Save projects across devices and keep your briefs after every deploy."
      : "Access your saved projects and workspace.";
    els.btnAuthSubmit.textContent = isSignup ? "Create account" : "Log in";
    els.authError.hidden = true;

    const draft = getGuestDraft();
    const hasDraft = Boolean(draft && (draft.originalText || draft.brief));
    els.guestImportBox.hidden = !hasDraft;

    showScreen("auth");
    els.authEmail.focus();
  }

  async function handleAuthSubmit(e) {
    e.preventDefault();
    els.authError.hidden = true;
    const email = els.authEmail.value.trim();
    const password = els.authPassword.value;
    const isSignup = appState.authMode === "signup";

    let guestDraft = null;
    if (!els.guestImportBox.hidden && els.chkImportGuest.checked) {
      guestDraft = getGuestDraft();
    }

    els.btnAuthSubmit.disabled = true;
    try {
      const endpoint = isSignup ? "/api/auth/signup" : "/api/auth/login";
      const { res, data } = await apiFetch(endpoint, {
        method: "POST",
        body: JSON.stringify({ email, password, guest_draft: guestDraft })
      });

      if (!res.ok) {
        els.authError.textContent = data.error || "Authentication failed.";
        els.authError.hidden = false;
        return;
      }

      appState.user = data.user;
      if (data.imported_project) {
        clearGuestDraft();
        showToast(`Imported guest draft "${data.imported_project.title}" into your account.`);
      }
      els.authPassword.value = "";

      if (!appState.user.onboarding_completed) {
        showScreen("onboarding");
      } else if (data.imported_project) {
        await openProject(data.imported_project.id);
      } else {
        await openDashboard();
      }
    } catch (_err) {
      els.authError.textContent = "Network error while contacting server.";
      els.authError.hidden = false;
    } finally {
      els.btnAuthSubmit.disabled = false;
    }
  }

  async function handleLogout() {
    await apiFetch("/api/auth/logout", { method: "POST" });
    appState.user = null;
    appState.currentProjectId = null;
    appState.brief = null;
    appState.originalText = "";
    showToast("Logged out.");
    showScreen("landing");
  }

  async function submitOnboarding(skipped) {
    els.onbError.hidden = true;
    const payload = skipped
      ? { skipped: true }
      : {
          name: els.onbName.value.trim(),
          role: els.onbRole.value.trim(),
          skills: els.onbSkills.value.trim(),
          explanation_level: els.onbLevel.value
        };

    const { res, data } = await apiFetch("/api/onboarding", {
      method: "POST",
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      els.onbError.textContent = data.error || "Could not save profile.";
      els.onbError.hidden = false;
      return;
    }
    appState.user = data.user;
    await openDashboard();
  }

  // --- Dashboard ---
  async function openDashboard() {
    showScreen("dashboard");
    await loadProjects(els.dashboardSearch.value.trim());
  }

  async function loadProjects(query = "") {
    els.dashboardError.hidden = true;
    const qs = query ? `?q=${encodeURIComponent(query)}` : "";
    const { res, data } = await apiFetch(`/api/projects${qs}`);
    if (!res.ok) {
      els.dashboardError.textContent = data.error || "Failed to load projects.";
      els.dashboardError.hidden = false;
      return;
    }
    appState.projects = data.projects || [];
    renderDashboardList();
  }

  function renderDashboardList() {
    const list = els.dashboardList;
    list.innerHTML = "";
    if (appState.projects.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = els.dashboardSearch.value.trim()
        ? "No matching projects found."
        : "No saved projects yet. Click '+ New project' to analyse your first client request.";
      list.appendChild(empty);
      return;
    }

    appState.projects.forEach((p) => {
      const card = document.createElement("article");
      card.className = "project-card";

      const top = document.createElement("div");
      const title = document.createElement("h3");
      title.className = "project-card-title";
      title.textContent = p.title;

      const meta = document.createElement("div");
      meta.className = "project-card-meta";
      const updated = p.updated_at ? new Date(p.updated_at).toLocaleString() : "";
      meta.textContent = updated ? `Updated ${updated}` : "Saved";
      top.append(title, meta);

      const counts = document.createElement("div");
      counts.className = "project-card-counts";
      const rc = p.readiness_counts || {};
      [
        { cls: "badge-confirmed", label: `Ready: ${rc.ready || 0}` },
        { cls: "badge-unclear", label: `Clarify: ${rc.needs_clarification || 0}` },
        { cls: "badge-missing", label: `Blocked: ${rc.blocked || 0}` }
      ].forEach((b) => {
        const span = document.createElement("span");
        span.className = `status-badge ${b.cls}`;
        span.textContent = b.label;
        counts.appendChild(span);
      });

      const actions = document.createElement("div");
      actions.className = "project-card-actions";

      const btnOpen = document.createElement("button");
      btnOpen.type = "button";
      btnOpen.className = "btn btn-primary btn-xs";
      btnOpen.textContent = "Open";
      btnOpen.addEventListener("click", () => openProject(p.id));

      const btnRename = document.createElement("button");
      btnRename.type = "button";
      btnRename.className = "btn btn-secondary btn-xs";
      btnRename.textContent = "Rename";
      btnRename.addEventListener("click", async () => {
        const next = window.prompt("Rename project:", p.title);
        if (!next || !next.trim()) return;
        const { res } = await apiFetch(`/api/projects/${p.id}`, {
          method: "PATCH",
          body: JSON.stringify({ title: next.trim() })
        });
        if (res.ok) {
          showToast("Project renamed.");
          await loadProjects(els.dashboardSearch.value.trim());
        }
      });

      const btnDel = document.createElement("button");
      btnDel.type = "button";
      btnDel.className = "btn btn-ghost btn-xs";
      btnDel.textContent = "Delete";
      btnDel.addEventListener("click", () => {
        pendingDeleteProjectId = p.id;
        els.confirmModalBody.textContent = `Delete "${p.title}"? This cannot be undone.`;
        els.confirmModal.hidden = false;
      });

      actions.append(btnOpen, btnRename, btnDel);
      card.append(top, counts, actions);
      list.appendChild(card);
    });
  }

  async function openProject(projectId) {
    const { res, data } = await apiFetch(`/api/projects/${projectId}`);
    if (!res.ok) {
      showToast(data.error || "Could not open project.");
      return;
    }
    const proj = data.project;
    appState.currentProjectId = proj.id;
    appState.projectTitle = proj.title || "Untitled Project";
    appState.originalText = proj.original_text || "";
    const b = proj.brief || {};
    appState.checkedIds = Array.isArray(b.checkedIds) ? b.checkedIds : [];
    appState.brief = Object.keys(b).length > 0 && b.summary ? b : null;

    if (appState.brief) {
      recomputeReadinessLocal();
      showScreen("workspace");
    } else {
      showScreen("input");
    }
  }

  async function createNewSignedInProject() {
    appState.currentProjectId = null;
    appState.projectTitle = "Untitled Project";
    appState.originalText = "";
    appState.brief = null;
    appState.checkedIds = [];
    showScreen("input");
  }

  function startNewGuestDraft() {
    appState.currentProjectId = null;
    appState.projectTitle = "Untitled Project";
    appState.originalText = "";
    appState.brief = null;
    appState.checkedIds = [];
    clearGuestDraft();
    showScreen("input");
    els.textarea.focus();
  }

  // --- Input & Analysis ---
  function updateLiveTelemetry() {
    const text = els.textarea.value;
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    els.wordCount.textContent = `${words} ${words === 1 ? "word" : "words"}`;
    els.charCount.textContent = `${text.length.toLocaleString()} / 15,000 chars`;

    els.liveVagueChips.innerHTML = "";
    if (!text.trim()) return;

    const found = [];
    for (const item of LIVE_VAGUE_REGEXES) {
      if (item.re.test(text) && !found.includes(item.label)) {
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
    els.inputError.hidden = !msg;
    els.inputError.textContent = msg || "";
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

  function updateAnalyseButtonLabel() {
    const isReanalyse = Boolean(appState.brief && appState.analysedSnapshotText && appState.analysedSnapshotText !== els.textarea.value);
    els.btnAnalyse.textContent = isReanalyse ? "Re-analyse" : "Analyse request";
  }

  // --- Phase 3: Message Check (live underlines, suggestion card, side panel, undo) ---
  function issueKey(iss) {
    return `${iss.start}:${iss.end}:${iss.original}`;
  }

  function activeCheckIssues() {
    return (appState.checkIssues || []).filter((iss) => !appState.ignoredIssueKeys.includes(issueKey(iss)));
  }

  function renderEditorBackdrop() {
    const text = els.textarea.value || "";
    const backdrop = els.editorBackdrop;
    backdrop.innerHTML = "";
    const issues = activeCheckIssues().slice().sort((a, b) => a.start - b.start);

    if (issues.length === 0) {
      backdrop.textContent = text;
      return;
    }

    const frag = document.createDocumentFragment();
    let cursor = 0;
    issues.forEach((iss, idx) => {
      if (iss.start < cursor || iss.end > text.length) return;
      if (iss.start > cursor) {
        frag.appendChild(document.createTextNode(text.slice(cursor, iss.start)));
      }
      const mark = document.createElement("mark");
      const kindCls = iss.affects_meaning
        ? "chk-meaning"
        : iss.type === "grammar"
          ? "chk-grammar"
          : "chk-spelling";
      const activeCls = idx === appState.selectedIssueIdx ? " chk-active" : "";
      mark.className = `chk-mark ${kindCls}${activeCls}`;
      mark.textContent = text.slice(iss.start, iss.end);
      frag.appendChild(mark);
      cursor = iss.end;
    });
    if (cursor < text.length) {
      frag.appendChild(document.createTextNode(text.slice(cursor)));
    }
    backdrop.appendChild(frag);
    backdrop.scrollTop = els.textarea.scrollTop;
  }

  function renderCheckSidePanel() {
    const issues = activeCheckIssues();
    els.checkIssueCount.textContent = `${issues.length} ${issues.length === 1 ? "issue" : "issues"}`;
    els.btnCheckUndo.disabled = appState.checkUndoStack.length === 0;
    const safeCount = issues.filter((i) => i.confidence === "high" && !i.affects_meaning).length;
    els.btnApplySafe.disabled = safeCount === 0;

    const list = els.checkIssueList;
    list.innerHTML = "";
    if (issues.length === 0) {
      list.innerHTML = `<div class="empty-state">${els.textarea.value.trim() ? "No spelling or grammar issues found." : "Paste or type a message to check."}</div>`;
      return;
    }

    issues.forEach((iss, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `check-issue-item${idx === appState.selectedIssueIdx ? " is-selected" : ""}`;

      const badge = document.createElement("span");
      if (iss.affects_meaning) {
        badge.className = "status-badge badge-unclear";
        badge.textContent = "Check with client";
      } else {
        badge.className = `status-badge ${iss.type === "grammar" ? "priority-badge" : "badge-missing"}`;
        badge.textContent = iss.type === "grammar" ? "Grammar" : "Spelling";
      }

      const title = document.createElement("div");
      const topSugs = (iss.suggestions || []).filter(Boolean).slice(0, 2).join(", ");
      title.innerHTML = "";
      const strong = document.createElement("strong");
      strong.textContent = `"${iss.original}"`;
      const arrow = document.createElement("span");
      arrow.textContent = topSugs ? ` -> ${topSugs}` : " (duplicate)";
      title.append(strong, arrow);

      const reason = document.createElement("div");
      reason.className = "helper-text";
      reason.textContent = iss.reason;

      btn.append(badge, title, reason);
      btn.addEventListener("click", () => openSuggestionCard(idx));
      list.appendChild(btn);
    });
  }

  function closeSuggestionCard() {
    appState.selectedIssueIdx = -1;
    els.suggestionCard.hidden = true;
    renderEditorBackdrop();
    renderCheckSidePanel();
  }

  function openSuggestionCard(idx) {
    const issues = activeCheckIssues();
    if (idx < 0 || idx >= issues.length) {
      closeSuggestionCard();
      return;
    }
    appState.selectedIssueIdx = idx;
    const iss = issues[idx];

    if (iss.affects_meaning) {
      els.sugTypeBadge.className = "status-badge badge-unclear";
      els.sugTypeBadge.textContent = "Check with client";
    } else {
      els.sugTypeBadge.className = `status-badge ${iss.type === "grammar" ? "priority-badge" : "badge-missing"}`;
      els.sugTypeBadge.textContent = iss.type === "grammar" ? "Grammar" : "Spelling";
    }

    els.sugOriginal.textContent = `"${iss.original}"`;
    els.sugReason.textContent = iss.reason;
    els.btnSugAskClient.hidden = !iss.affects_meaning;

    els.sugOptions.innerHTML = "";
    const sugs = (iss.suggestions || []).slice(0, 3);
    sugs.forEach((s) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip-btn";
      b.textContent = s === "" ? "(Remove duplicate)" : s;
      b.addEventListener("click", () => applySuggestionAt(idx, s));
      els.sugOptions.appendChild(b);
    });

    els.btnSugApply.disabled = sugs.length === 0;
    els.suggestionCard.hidden = false;
    renderEditorBackdrop();
    renderCheckSidePanel();
  }

  function applySuggestionAt(idx, replacement) {
    const issues = activeCheckIssues();
    const iss = issues[idx];
    if (!iss) return;

    const currentText = els.textarea.value;
    if (!appState.rawOriginalText) {
      appState.rawOriginalText = currentText;
    }

    appState.checkUndoStack.push(currentText);
    const before = currentText.slice(0, iss.start);
    const after = currentText.slice(iss.end);
    // If removing duplicate word, trim extra space cleanly
    const nextText = replacement === "" && before.endsWith(" ") && after.startsWith(" ")
      ? before + after.slice(1)
      : before + replacement + after;

    els.textarea.value = nextText;
    appState.originalText = nextText;
    closeSuggestionCard();
    updateAnalyseButtonLabel();
    updateLiveTelemetry();
    saveGuestDraft();
    runMessageCheck();
    showToast(`Applied "${replacement || "(removed)"}"`);
  }

  function applyAllSafeFixes() {
    const issues = activeCheckIssues()
      .filter((i) => i.confidence === "high" && !i.affects_meaning && (i.suggestions || []).length > 0)
      .sort((a, b) => b.start - a.start);
    if (issues.length === 0) return;

    let text = els.textarea.value;
    if (!appState.rawOriginalText) {
      appState.rawOriginalText = text;
    }
    appState.checkUndoStack.push(text);

    issues.forEach((iss) => {
      const rep = iss.suggestions[0];
      const before = text.slice(0, iss.start);
      const after = text.slice(iss.end);
      text = rep === "" && before.endsWith(" ") && after.startsWith(" ")
        ? before + after.slice(1)
        : before + rep + after;
    });

    els.textarea.value = text;
    appState.originalText = text;
    closeSuggestionCard();
    updateAnalyseButtonLabel();
    updateLiveTelemetry();
    saveGuestDraft();
    runMessageCheck();
    showToast(`Applied ${issues.length} safe fix(es).`);
  }

  function undoMessageFix() {
    if (appState.checkUndoStack.length === 0) return;
    const prev = appState.checkUndoStack.pop();
    els.textarea.value = prev;
    appState.originalText = prev;
    closeSuggestionCard();
    updateAnalyseButtonLabel();
    updateLiveTelemetry();
    saveGuestDraft();
    runMessageCheck();
    showToast("Reverted last fix.");
  }

  async function runMessageCheck() {
    const text = els.textarea.value;
    if (!text.trim()) {
      appState.checkIssues = [];
      els.externalAiNotice.hidden = true;
      renderEditorBackdrop();
      renderCheckSidePanel();
      return;
    }
    try {
      const { res, data } = await apiFetch("/api/check", {
        method: "POST",
        body: JSON.stringify({ text, user_dictionary: appState.userDictionary })
      });
      if (!res.ok) return;
      appState.checkIssues = Array.isArray(data.issues) ? data.issues : [];
      if (data.used_llm && data.external_ai_notice) {
        els.externalAiNotice.textContent = data.external_ai_notice;
        els.externalAiNotice.hidden = false;
      } else {
        els.externalAiNotice.hidden = true;
      }
      renderEditorBackdrop();
      renderCheckSidePanel();
    } catch (_err) {
      // Non-fatal; editor still works
    }
  }

  function scheduleMessageCheck() {
    renderEditorBackdrop();
    if (checkDebounceTimer) clearTimeout(checkDebounceTimer);
    checkDebounceTimer = setTimeout(runMessageCheck, 480);
  }

  async function handleAnalyse() {
    showInputError("");
    const text = els.textarea.value;
    if (!appState.rawOriginalText) {
      appState.rawOriginalText = text;
    }
    appState.originalText = text;
    if (appState.user && els.inputProjectTitle.value.trim()) {
      appState.projectTitle = els.inputProjectTitle.value.trim();
    } else if (!appState.projectTitle || appState.projectTitle === "Untitled Project") {
      const firstLine = text.trim().split(/\r?\n/)[0] || "";
      if (firstLine) appState.projectTitle = firstLine.length > 52 ? `${firstLine.slice(0, 49)}...` : firstLine;
    }

    els.btnAnalyse.disabled = true;
    renderProcessingSteps(["Sending request to analysis engine..."]);

    try {
      const { res, data } = await apiFetch("/api/analyse", {
        method: "POST",
        body: JSON.stringify({ text, original_text: appState.rawOriginalText })
      });

      if (!res.ok) {
        els.processingBox.hidden = true;
        showInputError(data.error || "Could not analyse this request.");
        return;
      }

      if (data.meta && Array.isArray(data.meta.steps)) {
        renderProcessingSteps(data.meta.steps);
      }

      // Preserve user's manual edits on Re-analyse
      if (appState.brief && appState.analysedSnapshotText) {
        const prev = appState.brief;
        if (prev.summary && prev.summary !== data.summary) {
          // Keep user's edited summary if they customized it
          data.summary = prev.summary;
        }
        // Append any queued client questions from Message Check without duplicating
        const existingQ = new Set((data.questions || []).map((q) => q.text.toLowerCase()));
        (prev.questions || []).forEach((q) => {
          if (String(q.id).startsWith("q-chk-") || String(q.id).startsWith("q-dep-")) {
            if (!existingQ.has(q.text.toLowerCase())) {
              data.questions.push(q);
              existingQ.add(q.text.toLowerCase());
            }
          }
        });
      }

      // Add any meaning-safety client questions queued during Message Check
      if (appState.queuedClientQuestions.length > 0) {
        const existingQ = new Set((data.questions || []).map((q) => q.text.toLowerCase()));
        appState.queuedClientQuestions.forEach((qText, idx) => {
          if (!existingQ.has(qText.toLowerCase())) {
            data.questions.unshift({
              id: `q-chk-${Date.now().toString(36)}-${idx}`,
              text: qText,
              priority: "high",
              linked_item_id: ""
            });
          }
        });
      }

      appState.brief = data;
      appState.analysedSnapshotText = text;
      recomputeReadinessLocal();

      // Persist to DB if signed in
      if (appState.user) {
        if (!appState.currentProjectId) {
          const created = await apiFetch("/api/projects", {
            method: "POST",
            body: JSON.stringify({
              title: appState.projectTitle,
              original_text: appState.rawOriginalText || appState.originalText,
              brief: appState.brief
            })
          });
          if (created.res.ok && created.data.project) {
            appState.currentProjectId = created.data.project.id;
          }
        } else {
          await apiFetch(`/api/projects/${appState.currentProjectId}`, {
            method: "PATCH",
            body: JSON.stringify({
              title: appState.projectTitle,
              original_text: appState.rawOriginalText || appState.originalText,
              brief: appState.brief
            })
          });
        }
      }

      els.processingBox.hidden = true;
      appState.activeTab = "all";
      updateAnalyseButtonLabel();
      saveGuestDraft();
      showScreen("workspace");
      renderWorkspace(true);
    } catch (_err) {
      els.processingBox.hidden = true;
      showInputError("Network error while reaching /api/analyse.");
    } finally {
      els.btnAnalyse.disabled = false;
    }
  }

  // --- Workspace Rendering ---
  function animateCounter(el, target) {
    if (!el) return;
    if (prefersReducedMotion()) {
      el.textContent = String(target);
      return;
    }
    const start = Number(el.textContent) || 0;
    if (start === target) {
      el.textContent = String(target);
      return;
    }
    const t0 = performance.now();
    function tick(now) {
      const p = Math.min(1, (now - t0) / 200);
      el.textContent = String(Math.round(start + (target - start) * p));
      if (p < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  function setHighlight(itemId, scrollSource = null) {
    document.querySelectorAll(".quote-mark.active-highlight, .item-card.active-highlight").forEach((el) => {
      el.classList.remove("active-highlight");
    });
    if (!itemId) return;
    const marks = document.querySelectorAll(`.quote-mark[data-item-id="${CSS.escape(itemId)}"]`);
    marks.forEach((m) => m.classList.add("active-highlight"));
    const card = document.querySelector(`.item-card[data-item-id="${CSS.escape(itemId)}"]`);
    if (card) card.classList.add("active-highlight");

    if (scrollSource === "from-quote" && card) {
      card.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "nearest" });
    } else if (scrollSource === "from-card" && marks[0]) {
      marks[0].scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "center" });
    }
  }

  function renderOriginalWithHighlights() {
    const container = els.originalHighlighted;
    container.innerHTML = "";
    const showingCorrected = appState.textViewMode === "corrected";
    els.btnViewOriginal.classList.toggle("is-active", !showingCorrected);
    els.btnViewCorrected.classList.toggle("is-active", showingCorrected);

    if (showingCorrected) {
      container.textContent = appState.originalText || "";
      return;
    }

    const text = appState.rawOriginalText || appState.originalText || "";
    if (!text || !appState.brief) {
      container.textContent = text;
      return;
    }

    const candidates = [];
    (appState.brief.confirmed || []).forEach((item) => {
      if (item.quote) candidates.push({ id: item.id, quote: item.quote, kind: "confirmed" });
    });
    (appState.brief.unclear || []).forEach((item) => {
      if (item.quote) candidates.push({ id: item.id, quote: item.quote, kind: "unclear" });
    });

    const spans = [];
    candidates.forEach((c) => {
      const idx = text.indexOf(c.quote);
      if (idx === -1) return;
      const start = idx;
      const end = idx + c.quote.length;
      if (!spans.some((s) => !(end <= s.start || start >= s.end))) {
        spans.push({ start, end, id: c.id, kind: c.kind });
      }
    });
    spans.sort((a, b) => a.start - b.start);

    const frag = document.createDocumentFragment();
    let cursor = 0;
    spans.forEach((span) => {
      if (span.start > cursor) frag.appendChild(document.createTextNode(text.slice(cursor, span.start)));
      const mark = document.createElement("mark");
      mark.className = `quote-mark quote-${span.kind}`;
      mark.dataset.itemId = span.id;
      mark.tabIndex = 0;
      mark.textContent = text.slice(span.start, span.end);
      mark.addEventListener("mouseenter", () => setHighlight(span.id));
      mark.addEventListener("mouseleave", () => setHighlight(null));
      mark.addEventListener("click", () => {
        if (appState.activeTab !== "all" && appState.activeTab !== "review") switchTab("all");
        setHighlight(span.id, "from-quote");
      });
      frag.appendChild(mark);
      cursor = span.end;
    });
    if (cursor < text.length) frag.appendChild(document.createTextNode(text.slice(cursor)));
    container.appendChild(frag);
  }

  function makeInlineField(labelText, value, multiline, onChange, placeholder = "") {
    const wrap = document.createElement("div");
    const label = document.createElement("label");
    label.className = "field-label";
    label.textContent = labelText;

    const field = document.createElement(multiline ? "textarea" : "input");
    if (!multiline) field.type = "text";
    else field.rows = 2;
    field.className = multiline ? "inline-textarea" : "inline-input";
    field.value = value || "";
    if (placeholder) field.placeholder = placeholder;
    field.addEventListener("input", (e) => {
      onChange(e.target.value);
      scheduleAutosave();
    });

    wrap.append(label, field);
    return wrap;
  }

  function deleteItemWithUndo(category, index) {
    const list = appState.brief[category];
    const [removed] = list.splice(index, 1);
    recomputeReadinessLocal();
    scheduleAutosave();
    renderWorkspace(false);

    showToast("Item deleted.", () => {
      appState.brief[category].splice(index, 0, removed);
      recomputeReadinessLocal();
      scheduleAutosave();
      renderWorkspace(false);
      showToast("Item restored.");
    });
  }

  function moveItem(fromCategory, index, toCategory) {
    const [item] = appState.brief[fromCategory].splice(index, 1);
    const idPrefix = toCategory === "confirmed" ? "conf" : toCategory === "unclear" ? "unc" : "miss";
    const newId = `${idPrefix}-${Date.now().toString(36)}`;

    let converted;
    if (toCategory === "confirmed") {
      converted = { id: newId, requirement: item.requirement || item.topic || "Confirmed item", quote: item.quote || "" };
    } else if (toCategory === "unclear") {
      converted = {
        id: newId,
        requirement: item.requirement || item.topic || "Needs clarification",
        quote: item.quote || "",
        reason: item.reason || item.why_it_matters || "Moved here for clarification.",
        question: item.question || "Can you clarify the exact scope?"
      };
    } else {
      converted = {
        id: newId,
        topic: item.topic || item.requirement || "Missing detail",
        why_it_matters: item.why_it_matters || item.reason || "Needed before finalizing scope.",
        question: item.question || "Can you share more details?",
        priority: item.priority || "medium"
      };
    }

    appState.brief[toCategory].push(converted);
    recomputeReadinessLocal();
    scheduleAutosave();
    renderWorkspace(false);
    showToast(`Moved to ${toCategory}.`);
  }

  function renderConfirmed(animate) {
    const list = els.listConfirmed;
    list.innerHTML = "";
    const items = appState.brief.confirmed || [];
    if (items.length === 0) {
      list.innerHTML = `<div class="empty-state">No confirmed requirements yet.</div>`;
      return;
    }
    items.forEach((item, idx) => {
      const card = document.createElement("article");
      card.className = `item-card card-confirmed${animate ? " slide-in" : ""}`;
      card.dataset.itemId = item.id;

      const top = document.createElement("div");
      top.className = "card-top";
      const badge = document.createElement("span");
      badge.className = "status-badge badge-confirmed";
      badge.textContent = "Confirmed";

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
      top.append(badge, controls);
      card.appendChild(top);

      card.appendChild(makeInlineField("Requirement", item.requirement, false, (val) => {
        item.requirement = val;
        refreshLiveReadinessAndDoc();
      }));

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
    const items = appState.brief.unclear || [];
    if (items.length === 0) {
      list.innerHTML = `<div class="empty-state">No unclear items flagged.</div>`;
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

      card.appendChild(makeInlineField("Requirement", item.requirement, false, (val) => {
        item.requirement = val;
        refreshLiveReadinessAndDoc();
      }));
      card.appendChild(makeInlineField("Why it's unclear", item.reason, true, (val) => {
        item.reason = val;
        refreshLiveReadinessAndDoc();
      }));
      card.appendChild(makeInlineField("Question to ask", item.question, true, (val) => {
        item.question = val;
      }));
      card.appendChild(makeInlineField("Client answer / resolution (updates readiness)", item.answer || "", false, (val) => {
        item.answer = val;
        refreshLiveReadinessAndDoc();
      }, "Type client's answer to mark Ready to plan..."));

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
    const items = appState.brief.missing || [];
    if (items.length === 0) {
      list.innerHTML = `<div class="empty-state">All 12 essential project topics are covered.</div>`;
      return;
    }
    items.forEach((item, idx) => {
      const card = document.createElement("article");
      card.className = `item-card card-missing${animate ? " slide-in" : ""}`;
      card.dataset.itemId = item.id;

      const top = document.createElement("div");
      top.className = "card-top";
      const bg = document.createElement("div");
      bg.className = "badge-group";
      const badge = document.createElement("span");
      badge.className = "status-badge badge-missing";
      badge.textContent = "Missing";
      const prio = document.createElement("span");
      prio.className = "priority-badge";
      prio.textContent = item.priority || "medium";
      bg.append(badge, prio);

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
      top.append(bg, controls);
      card.appendChild(top);

      card.appendChild(makeInlineField("Topic", item.topic, false, (val) => {
        item.topic = val;
        refreshLiveReadinessAndDoc();
      }));
      card.appendChild(makeInlineField("Why it matters", item.why_it_matters, true, (val) => {
        item.why_it_matters = val;
        refreshLiveReadinessAndDoc();
      }));
      card.appendChild(makeInlineField("Question to ask", item.question, true, (val) => {
        item.question = val;
      }));
      card.appendChild(makeInlineField("Client answer / resolution (updates readiness)", item.answer || "", false, (val) => {
        item.answer = val;
        refreshLiveReadinessAndDoc();
      }, "Type client's answer to mark Ready to plan..."));

      list.appendChild(card);
    });
  }

  function renderDependencies(animate) {
    const list = els.listDependencies;
    list.innerHTML = "";
    const deps = (appState.brief.dependencies || []).filter((d) => d.status !== "dismissed");
    if (deps.length === 0) {
      list.innerHTML = `<div class="empty-state">No pending supporting dependencies.</div>`;
      return;
    }

    deps.forEach((dep) => {
      const card = document.createElement("article");
      card.className = `item-card${animate ? " slide-in" : ""}`;

      const top = document.createElement("div");
      top.className = "card-top";
      const bg = document.createElement("div");
      bg.className = "badge-group";

      const possibleBadge = document.createElement("span");
      possibleBadge.className = "priority-badge";
      possibleBadge.textContent = dep.label || "possible";

      const fromBadge = document.createElement("span");
      fromBadge.className = "helper-text";
      fromBadge.textContent = `From: ${dep.feature}`;
      bg.append(possibleBadge, fromBadge);

      if (dep.status === "accepted") {
        const st = document.createElement("span");
        st.className = "status-badge badge-confirmed";
        st.textContent = "Accepted";
        bg.appendChild(st);
      } else if (dep.status === "ask_client") {
        const st = document.createElement("span");
        st.className = "status-badge badge-unclear";
        st.textContent = "Ask client";
        bg.appendChild(st);
      }

      const controls = document.createElement("div");
      controls.className = "card-controls";

      const btnAccept = document.createElement("button");
      btnAccept.type = "button";
      btnAccept.className = `ctrl-btn${dep.status === "accepted" ? " is-active" : ""}`;
      btnAccept.textContent = "Accept";
      btnAccept.addEventListener("click", () => {
        dep.status = "accepted";
        recomputeReadinessLocal();
        scheduleAutosave();
        renderWorkspace(false);
        showToast(`Accepted dependency: ${dep.supporting_feature}`);
      });

      const btnAsk = document.createElement("button");
      btnAsk.type = "button";
      btnAsk.className = `ctrl-btn${dep.status === "ask_client" ? " is-active" : ""}`;
      btnAsk.textContent = "Ask client";
      btnAsk.addEventListener("click", () => {
        dep.status = "ask_client";
        if (dep.question && !(appState.brief.questions || []).some((q) => q.text === dep.question)) {
          appState.brief.questions.push({
            id: `q-dep-${Date.now().toString(36)}`,
            text: dep.question,
            priority: "medium",
            linked_item_id: dep.id
          });
        }
        recomputeReadinessLocal();
        scheduleAutosave();
        renderWorkspace(false);
        showToast("Added dependency question to Client Questions.");
      });

      const btnDismiss = document.createElement("button");
      btnDismiss.type = "button";
      btnDismiss.className = "ctrl-btn";
      btnDismiss.textContent = "Dismiss";
      btnDismiss.addEventListener("click", () => {
        dep.status = "dismissed";
        recomputeReadinessLocal();
        scheduleAutosave();
        renderWorkspace(false);
        showToast("Dependency dismissed.", () => {
          dep.status = "pending";
          recomputeReadinessLocal();
          scheduleAutosave();
          renderWorkspace(false);
        });
      });

      controls.append(btnAccept, btnAsk, btnDismiss);
      top.append(bg, controls);
      card.appendChild(top);

      const title = document.createElement("strong");
      title.textContent = dep.supporting_feature;
      const reason = document.createElement("p");
      reason.className = "helper-text";
      reason.textContent = dep.reason;
      card.append(title, reason);
      list.appendChild(card);
    });
  }

  function renderReadiness(animate) {
    recomputeReadinessLocal();
    const counts = appState.brief.readiness_counts || { ready: 0, needs_clarification: 0, blocked: 0 };
    els.readinessCountsBar.innerHTML = "";
    [
      { cls: "badge-confirmed", text: `Ready to plan: ${counts.ready}` },
      { cls: "badge-unclear", text: `Needs clarification: ${counts.needs_clarification}` },
      { cls: "badge-missing", text: `Blocked: ${counts.blocked}` }
    ].forEach((c) => {
      const span = document.createElement("span");
      span.className = `status-badge ${c.cls}`;
      span.textContent = c.text;
      els.readinessCountsBar.appendChild(span);
    });

    const list = els.listReadiness;
    list.innerHTML = "";
    const items = appState.brief.readiness || [];
    if (items.length === 0) {
      list.innerHTML = `<div class="empty-state">No readiness items yet.</div>`;
      return;
    }

    const labelMap = {
      ready: { cls: "badge-confirmed", text: "Ready to plan" },
      needs_clarification: { cls: "badge-unclear", text: "Needs clarification" },
      blocked: { cls: "badge-missing", text: "Blocked" }
    };

    items.forEach((item) => {
      const card = document.createElement("article");
      card.className = `item-card${animate ? " slide-in" : ""}`;
      const info = labelMap[item.status] || labelMap.needs_clarification;

      const top = document.createElement("div");
      top.className = "card-top";
      const bg = document.createElement("div");
      bg.className = "badge-group";

      const st = document.createElement("span");
      st.className = `status-badge ${info.cls}`;
      st.textContent = info.text;

      const prio = document.createElement("span");
      prio.className = "priority-badge";
      prio.textContent = `${item.priority} priority`;
      bg.append(st, prio);
      top.appendChild(bg);

      const title = document.createElement("strong");
      title.textContent = item.title;

      card.append(top, title);
      if (item.blocker) {
        const blocker = document.createElement("p");
        blocker.className = "helper-text";
        blocker.textContent = `Blocker: ${item.blocker}`;
        card.appendChild(blocker);
      }
      list.appendChild(card);
    });
  }

  function renderChecklist(animate) {
    const list = els.listChecklist;
    list.innerHTML = "";
    const items = appState.brief.checklist || [];
    if (items.length === 0) {
      list.innerHTML = `<div class="empty-state">No checklist tasks yet.</div>`;
      return;
    }
    items.forEach((item, idx) => {
      const isChecked = appState.checkedIds.includes(item.id);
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
          if (!appState.checkedIds.includes(item.id)) appState.checkedIds.push(item.id);
        } else {
          appState.checkedIds = appState.checkedIds.filter((id) => id !== item.id);
        }
        row.classList.toggle("is-done", cb.checked);
        scheduleAutosave();
        renderStructuredBriefDoc();
      });

      const input = document.createElement("input");
      input.type = "text";
      input.className = "inline-input";
      input.value = item.task || "";
      input.addEventListener("input", (e) => {
        item.task = e.target.value;
        scheduleAutosave();
        renderStructuredBriefDoc();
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
    const items = appState.brief.questions || [];
    if (items.length === 0) {
      list.innerHTML = `<div class="empty-state">No client questions yet.</div>`;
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
      card.appendChild(makeInlineField(`Question ${idx + 1}`, item.text, true, (val) => {
        item.text = val;
        renderStructuredBriefDoc();
      }));
      list.appendChild(card);
    });
  }

  function renderStructuredBriefDoc() {
    const doc = els.structuredBriefDoc;
    const b = appState.brief;
    if (!b) return;
    doc.innerHTML = "";

    const addSection = (heading, items, ordered = false, emptyText = "None.") => {
      const h = document.createElement("h4");
      h.textContent = heading;
      doc.appendChild(h);
      if (!items || items.length === 0) {
        const p = document.createElement("p");
        p.className = "helper-text";
        p.textContent = emptyText;
        doc.appendChild(p);
        return;
      }
      const list = document.createElement(ordered ? "ol" : "ul");
      items.forEach((txt) => {
        const li = document.createElement("li");
        li.textContent = txt;
        list.appendChild(li);
      });
      doc.appendChild(list);
    };

    const hOver = document.createElement("h4");
    hOver.textContent = `${appState.projectTitle || "Project Brief"} — Overview`;
    const pOver = document.createElement("p");
    pOver.textContent = b.summary || "";
    doc.append(hOver, pOver);

    addSection(
      "Confirmed Scope",
      (b.confirmed || []).map((c) => (c.quote ? `${c.requirement} ("${c.quote}")` : c.requirement))
    );

    const openPoints = [
      ...(b.unclear || []).map((u) => `[Unclear] ${u.requirement}${u.answer ? ` -> Answer: ${u.answer}` : ` — ${u.reason}`}`),
      ...(b.missing || []).map((m) => `[Missing - ${(m.priority || "medium").toUpperCase()}] ${m.topic}${m.answer ? ` -> Answer: ${m.answer}` : `: ${m.question}`}`)
    ];
    addSection("Open Points", openPoints);

    const acceptedDeps = (b.dependencies || [])
      .filter((d) => d.status === "accepted")
      .map((d) => `${d.supporting_feature} (for ${d.feature})`);
    addSection("Accepted Dependencies", acceptedDeps, false, "No dependencies accepted yet.");

    addSection(
      "Checklist",
      (b.checklist || []).map((c) => `${appState.checkedIds.includes(c.id) ? "[x]" : "[ ]"} ${c.task}`)
    );

    addSection("Client Questions", (b.questions || []).map((q) => q.text), true);
  }

  function refreshLiveReadinessAndDoc() {
    renderReadiness(false);
    renderStructuredBriefDoc();
    updateWorkspaceCounters();
  }

  function updateWorkspaceCounters() {
    const b = appState.brief;
    if (!b) return;
    const cLen = (b.confirmed || []).length;
    const uLen = (b.unclear || []).length;
    const mLen = (b.missing || []).length;
    const dLen = (b.dependencies || []).filter((d) => d.status !== "dismissed").length;
    const rLen = (b.readiness || []).length;
    const chkLen = (b.checklist || []).length;
    const qLen = (b.questions || []).length;

    animateCounter(els.countConfirmed, cLen);
    animateCounter(els.countUnclear, uLen);
    animateCounter(els.countMissing, mLen);
    animateCounter(els.countQuestions, qLen);
    animateCounter(els.countReview, cLen + uLen + mLen);
    animateCounter(els.countDependencies, dLen);
    animateCounter(els.countReadiness, rLen);
    animateCounter(els.countChecklist, chkLen + qLen);
  }

  function switchTab(tabName) {
    appState.activeTab = tabName;
    saveGuestDraft();

    document.querySelectorAll(".tab-btn").forEach((btn) => {
      const active = btn.dataset.tab === tabName;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });

    document.querySelectorAll(".brief-section").forEach((sec) => {
      sec.hidden = tabName !== "all" && sec.dataset.group !== tabName;
    });
    updateJourneyBar();
  }

  function renderWorkspace(animate = false) {
    if (!appState.brief) return;
    els.workspaceProjectTitle.value = appState.projectTitle || "Untitled Project";
    els.summaryInput.value = appState.brief.summary || "";
    const engine = (appState.brief.meta && appState.brief.meta.engine) || "rules";
    els.engineBadge.textContent = engine === "llm" ? "LLM + Verified" : "Rule Engine";
    els.saveStatus.textContent = appState.user ? "Saved" : "Saved locally";

    renderOriginalWithHighlights();
    renderConfirmed(animate);
    renderUnclear(animate);
    renderMissing(animate);
    renderDependencies(animate);
    renderReadiness(animate);
    renderChecklist(animate);
    renderQuestions(animate);
    renderStructuredBriefDoc();
    updateWorkspaceCounters();
    switchTab(appState.activeTab || "all");
  }

  // --- Exports ---
  function buildMarkdownBrief() {
    const b = appState.brief;
    if (!b) return "";
    const lines = [`# ${appState.projectTitle || "Project Brief"}`, "", "## Overview", b.summary || "", ""];

    lines.push("## Confirmed Scope");
    if ((b.confirmed || []).length === 0) lines.push("- _None confirmed yet._");
    else b.confirmed.forEach((c) => lines.push(`- ${c.requirement}${c.quote ? ` — _"${c.quote}"_` : ""}`));
    lines.push("");

    lines.push("## Open Points");
    if ((b.unclear || []).length === 0 && (b.missing || []).length === 0) {
      lines.push("- _None._");
    } else {
      (b.unclear || []).forEach((u) => {
        lines.push(`- **[Unclear] ${u.requirement}**${u.answer ? ` — Answer: ${u.answer}` : ""}`);
        if (u.reason) lines.push(`  - Reason: ${u.reason}`);
      });
      (b.missing || []).forEach((m) => {
        lines.push(`- **[Missing - ${(m.priority || "medium").toUpperCase()}] ${m.topic}**: ${m.question}${m.answer ? ` — Answer: ${m.answer}` : ""}`);
      });
    }
    lines.push("");

    const acceptedDeps = (b.dependencies || []).filter((d) => d.status === "accepted");
    lines.push("## Accepted Dependencies");
    if (acceptedDeps.length === 0) lines.push("- _None._");
    else acceptedDeps.forEach((d) => lines.push(`- ${d.supporting_feature} (for ${d.feature})`));
    lines.push("");

    lines.push("## Checklist");
    if ((b.checklist || []).length === 0) lines.push("- _None._");
    else b.checklist.forEach((item) => lines.push(`- [${appState.checkedIds.includes(item.id) ? "x" : " "}] ${item.task}`));
    lines.push("");

    lines.push("## Client Questions");
    if ((b.questions || []).length === 0) lines.push("- _None._");
    else b.questions.forEach((q, i) => lines.push(`${i + 1}. ${q.text}`));
    return lines.join("\n");
  }

  function buildClientQuestionsText() {
    const qs = (appState.brief && appState.brief.questions) || [];
    if (qs.length === 0) return "Hi! Thanks for sharing the project details. Everything looks clear to proceed.";
    const lines = [
      "Hi! Thanks for sending over the project details. Before I put together an accurate scope and timeline, could you clarify a few quick questions?",
      ""
    ];
    qs.forEach((q, idx) => lines.push(`${idx + 1}. ${q.text}`));
    lines.push("", "Once you confirm these, I can share a concrete plan and estimate.");
    return lines.join("\n");
  }

  async function copyText(text, successMsg) {
    try {
      await navigator.clipboard.writeText(text);
    } catch (_err) {
      const tmp = document.createElement("textarea");
      tmp.value = text;
      document.body.appendChild(tmp);
      tmp.select();
      document.execCommand("copy");
      document.body.removeChild(tmp);
    }
    showToast(successMsg);
  }

  function downloadMarkdown() {
    const md = buildMarkdownBrief();
    const slug = (appState.projectTitle || "brief").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "brief";
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${slug}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(`Downloaded ${slug}.md`);
  }

  // --- Event Bindings ---
  els.btnBrandHome.addEventListener("click", () => {
    if (appState.user) openDashboard();
    else showScreen("landing");
  });

  document.querySelectorAll("[data-demo]").forEach((btn) => {
    btn.addEventListener("click", () => renderLandingDemo(Number(btn.dataset.demo)));
  });

  els.btnTryGuest.addEventListener("click", () => {
    const draft = getGuestDraft();
    if (draft && draft.brief) {
      appState.projectTitle = draft.title || "Untitled Project";
      appState.originalText = draft.originalText || "";
      appState.brief = draft.brief;
      appState.checkedIds = Array.isArray(draft.checkedIds) ? draft.checkedIds : [];
      recomputeReadinessLocal();
      showScreen("workspace");
    } else {
      showScreen("input");
    }
  });

  els.btnLandingSignup.addEventListener("click", () => openAuth("signup"));
  els.btnLandingLogin.addEventListener("click", () => openAuth("login"));
  els.tabAuthLogin.addEventListener("click", () => openAuth("login"));
  els.tabAuthSignup.addEventListener("click", () => openAuth("signup"));
  els.btnAuthGuest.addEventListener("click", () => showScreen("input"));
  els.authForm.addEventListener("submit", handleAuthSubmit);

  els.onboardingForm.addEventListener("submit", (e) => {
    e.preventDefault();
    submitOnboarding(false);
  });
  els.btnOnbSkip.addEventListener("click", () => submitOnboarding(true));

  els.btnNewProject.addEventListener("click", createNewSignedInProject);
  els.dashboardSearch.addEventListener("input", (e) => loadProjects(e.target.value.trim()));

  els.btnConfirmDelete.addEventListener("click", async () => {
    if (!pendingDeleteProjectId) return;
    const id = pendingDeleteProjectId;
    pendingDeleteProjectId = null;
    els.confirmModal.hidden = true;
    const { res } = await apiFetch(`/api/projects/${id}`, { method: "DELETE" });
    if (res.ok) {
      showToast("Project deleted.");
      await loadProjects(els.dashboardSearch.value.trim());
    }
  });
  els.btnCancelDelete.addEventListener("click", () => {
    pendingDeleteProjectId = null;
    els.confirmModal.hidden = true;
  });

  document.querySelectorAll("[data-sample]").forEach((btn) => {
    btn.addEventListener("click", () => {
      els.textarea.value = SAMPLES[btn.dataset.sample] || "";
      appState.originalText = els.textarea.value;
      appState.rawOriginalText = els.textarea.value;
      appState.ignoredIssueKeys = [];
      appState.checkUndoStack = [];
      closeSuggestionCard();
      saveGuestDraft();
      updateAnalyseButtonLabel();
      updateLiveTelemetry();
      scheduleMessageCheck();
      showInputError("");
      els.textarea.focus();
    });
  });

  els.textarea.addEventListener("input", () => {
    appState.originalText = els.textarea.value;
    // Update rawOriginalText when user edits directly
    appState.rawOriginalText = els.textarea.value;
    closeSuggestionCard();
    saveGuestDraft();
    updateAnalyseButtonLabel();
    updateLiveTelemetry();
    scheduleMessageCheck();
    showInputError("");
  });

  els.textarea.addEventListener("scroll", () => {
    els.editorBackdrop.scrollTop = els.textarea.scrollTop;
  });

  els.textarea.addEventListener("click", () => {
    const pos = els.textarea.selectionStart;
    const issues = activeCheckIssues();
    const idx = issues.findIndex((iss) => pos >= iss.start && pos <= iss.end);
    if (idx !== -1) openSuggestionCard(idx);
    else closeSuggestionCard();
  });

  els.btnSugClose.addEventListener("click", closeSuggestionCard);
  els.btnSugApply.addEventListener("click", () => {
    const issues = activeCheckIssues();
    const iss = issues[appState.selectedIssueIdx];
    if (iss && (iss.suggestions || []).length > 0) {
      applySuggestionAt(appState.selectedIssueIdx, iss.suggestions[0]);
    }
  });
  els.btnSugIgnore.addEventListener("click", () => {
    const issues = activeCheckIssues();
    const iss = issues[appState.selectedIssueIdx];
    if (!iss) return;
    appState.ignoredIssueKeys.push(issueKey(iss));
    closeSuggestionCard();
    showToast("Ignored this issue.");
  });
  els.btnSugDict.addEventListener("click", () => {
    const issues = activeCheckIssues();
    const iss = issues[appState.selectedIssueIdx];
    if (!iss) return;
    const w = iss.original.toLowerCase();
    if (!appState.userDictionary.includes(w)) {
      appState.userDictionary.push(w);
      saveUserDictionary();
    }
    closeSuggestionCard();
    runMessageCheck();
    showToast(`Added "${iss.original}" to your dictionary.`);
  });
  els.btnSugAskClient.addEventListener("click", () => {
    const issues = activeCheckIssues();
    const iss = issues[appState.selectedIssueIdx];
    if (!iss) return;
    const qText = `In your message "${iss.original}" — did you mean ${(iss.suggestions || []).map((s) => `"${s}"`).join(" or ")}?`;
    if (!appState.queuedClientQuestions.includes(qText)) {
      appState.queuedClientQuestions.push(qText);
    }
    closeSuggestionCard();
    showToast("Added to client questions for analysis.");
  });

  els.btnCheckPrev.addEventListener("click", () => {
    const issues = activeCheckIssues();
    if (issues.length === 0) return;
    const nextIdx = appState.selectedIssueIdx <= 0 ? issues.length - 1 : appState.selectedIssueIdx - 1;
    openSuggestionCard(nextIdx);
  });
  els.btnCheckNext.addEventListener("click", () => {
    const issues = activeCheckIssues();
    if (issues.length === 0) return;
    const nextIdx = (appState.selectedIssueIdx + 1) % issues.length;
    openSuggestionCard(nextIdx);
  });
  els.btnCheckUndo.addEventListener("click", undoMessageFix);
  els.btnApplySafe.addEventListener("click", applyAllSafeFixes);

  els.btnViewOriginal.addEventListener("click", () => {
    appState.textViewMode = "original";
    renderOriginalWithHighlights();
  });
  els.btnViewCorrected.addEventListener("click", () => {
    appState.textViewMode = "corrected";
    renderOriginalWithHighlights();
  });

  els.inputProjectTitle.addEventListener("input", (e) => {
    appState.projectTitle = e.target.value;
  });

  els.workspaceProjectTitle.addEventListener("input", (e) => {
    appState.projectTitle = e.target.value || "Untitled Project";
    scheduleAutosave();
    renderStructuredBriefDoc();
  });

  els.btnAnalyse.addEventListener("click", handleAnalyse);
  els.btnClearInput.addEventListener("click", () => {
    els.textarea.value = "";
    appState.originalText = "";
    saveGuestDraft();
    updateLiveTelemetry();
    showInputError("");
    els.processingBox.hidden = true;
  });

  document.querySelectorAll(".tab-btn[data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  document.querySelectorAll("[data-jump]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.jump;
      if (target === "input") {
        showScreen("input");
      } else if (appState.brief) {
        if (appState.screen !== "workspace") showScreen("workspace");
        switchTab(target === "review" ? "review" : target === "dependencies" ? "dependencies" : "brief");
      }
    });
  });

  els.summaryInput.addEventListener("input", (e) => {
    if (!appState.brief) return;
    appState.brief.summary = e.target.value;
    scheduleAutosave();
    renderStructuredBriefDoc();
  });

  els.btnAddConfirmed.addEventListener("click", () => {
    appState.brief.confirmed.push({ id: `conf-${Date.now().toString(36)}`, requirement: "New confirmed requirement", quote: "" });
    recomputeReadinessLocal();
    scheduleAutosave();
    renderWorkspace(false);
  });

  els.btnAddUnclear.addEventListener("click", () => {
    appState.brief.unclear.push({
      id: `unc-${Date.now().toString(36)}`,
      requirement: "New unclear item",
      quote: "",
      reason: "Needs client clarification.",
      question: "Could you clarify this requirement?"
    });
    recomputeReadinessLocal();
    scheduleAutosave();
    renderWorkspace(false);
  });

  els.btnAddMissing.addEventListener("click", () => {
    appState.brief.missing.push({
      id: `miss-${Date.now().toString(36)}`,
      topic: "New missing topic",
      why_it_matters: "Required before estimating.",
      question: "Could you confirm this detail?",
      priority: "medium"
    });
    recomputeReadinessLocal();
    scheduleAutosave();
    renderWorkspace(false);
  });

  els.btnAddChecklist.addEventListener("click", () => {
    appState.brief.checklist.push({ id: `chk-${Date.now().toString(36)}`, task: "New pre-build task", linked_item_id: "" });
    scheduleAutosave();
    renderWorkspace(false);
  });

  els.btnAddQuestion.addEventListener("click", () => {
    appState.brief.questions.push({ id: `q-${Date.now().toString(36)}`, text: "New client question", priority: "medium", linked_item_id: "" });
    scheduleAutosave();
    renderWorkspace(false);
  });

  els.btnCopyBrief.addEventListener("click", () => copyText(buildMarkdownBrief(), "Copied Markdown brief."));
  els.btnDownloadMd.addEventListener("click", downloadMarkdown);
  els.btnPrintPdf.addEventListener("click", () => window.print());
  els.btnCopyQuestions.addEventListener("click", () => copyText(buildClientQuestionsText(), "Copied client questions."));

  els.toastUndo.addEventListener("click", () => {
    if (typeof undoStack === "function") {
      const fn = undoStack;
      undoStack = null;
      fn();
    }
  });

  // --- Boot ---
  async function init() {
    loadUserDictionary();
    renderLandingDemo(0);
    const { data } = await apiFetch("/api/me");
    appState.user = data.user || null;

    if (appState.user) {
      if (!appState.user.onboarding_completed) {
        showScreen("onboarding");
      } else {
        await openDashboard();
      }
      return;
    }

    const draft = getGuestDraft();
    if (draft && draft.view === "workspace" && draft.brief) {
      appState.projectTitle = draft.title || "Untitled Project";
      appState.originalText = draft.originalText || "";
      appState.activeTab = draft.activeTab || "all";
      appState.brief = draft.brief;
      appState.checkedIds = Array.isArray(draft.checkedIds) ? draft.checkedIds : [];
      recomputeReadinessLocal();
      showScreen("workspace");
    } else {
      showScreen("landing");
    }
  }

  init();
})();
