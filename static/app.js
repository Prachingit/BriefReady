(() => {
  "use strict";

  const STORAGE_KEY = "briefready_draft_v1";
  const DICT_STORAGE_KEY = "briefready_user_dict_v1";
  const TERM_PREFS_KEY = "briefready_term_prefs_v1";
  const SHARE_CACHE_KEY = "briefready_share_cache_v1";
  const STEPS = ["message", "check", "review", "readiness", "questions", "brief"];

  const SAMPLES = {
    bakery: {
      title: "Hearth & Crumb Bakery Website",
      text:
        "Hi! We run Hearth & Crumb Bakery and need a modern, simple website ASAP. " +
        "Customers should see our daily sourdough and pastry menu, place online orders for pickup, and pay online. " +
        "We also want a contact page with our store address and opening hours. " +
        "Something clean like Tartine Bakery would be nice, and we need it to be user friendly and affordable."
    },
    fest: {
      title: "Riviera 2027 College Fest Site",
      text:
        "Hey team, our college annual fest Riviera 2027 is coming up soon and we need a cool fest website. " +
        "It needs a home page, event schedule, registration form for 15 events, sponsor logos, and pass booking with QR codes. " +
        "Budget is around ₹40,000 and we want it fast and mobile-friendly. " +
        "Maybe also a gallery and live updates etc."
    },
    gym: {
      title: "IronPulse Fitness Booking App",
      text:
        "Looking to build a gym booking app for IronPulse Fitness. " +
        "Members must be able to create an account, log in, view the weekly class schedule, and book or cancel workout slots. " +
        "We also need an admin dashboard for trainers to manage class capacity and see attendance. " +
        "Make it sleek like Cult.fit and launch by November 15 if possible, not too expensive."
    }
  };

  const DEMO_MESSAGES = [
    SAMPLES.bakery.text,
    SAMPLES.fest.text,
    SAMPLES.gym.text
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

  const demoCache = new Map();

  let appState = {
    user: null,
    csrfToken: "",
    screen: "landing", // landing | auth | onboarding | dashboard | project
    step: "message",   // message | check | review | readiness | questions | brief
    authMode: "login",
    projects: [],
    currentProjectId: null,
    projectTitle: "Untitled project",
    titleTouched: false,
    originalText: "",     // current editor text (may be corrected)
    rawOriginalText: "",  // untouched pasted text
    textViewMode: "original",
    reviewFilter: "all",
    reviewMobilePane: "req",
    brief: null,
    checkedIds: [],
    checkIssues: [],
    ignoredIssueKeys: [],
    userDictionary: [],
    selectedIssueIdx: -1,
    checkUndoStack: [],
    queuedClientQuestions: [],
    analysedSnapshotText: "",
    lastMovedId: null,
    // Phase 4: Term Help & Client Review
    projectTerms: [],
    glossarySize: 87,
    termLevel: "beginner",
    knownTerms: [],
    showKnownTermsInDrawer: false,
    activeTermObj: null,
    activeTermAnchor: null,
    activeShare: null,
    shareUrlCache: {}
  };

  let undoCallback = null;
  let toastTimer = null;
  let autosaveTimer = null;
  let checkDebounceTimer = null;
  let termsDebounceTimer = null;
  let sharePollTimer = null;
  let pendingDeleteProjectId = null;
  let pendingRenameProjectId = null;
  let heroDeskController = null;
  let authReturnFocusEl = null;
  let drawerReturnFocusEl = null;

  const $ = (id) => document.getElementById(id);

  const els = {
    siteTopbar: $("site-topbar"),
    topbarActions: $("topbar-actions"),
    btnBrandHome: $("btn-brand-home"),
    srAnnouncer: $("sr-announcer"),
    // Screens
    screenLanding: $("screen-landing"),
    screenOnboarding: $("screen-onboarding"),
    screenDashboard: $("screen-dashboard"),
    screenProject: $("screen-project"),
    // Landing & Animated Hero Desk
    btnTryGuest: $("btn-try-guest"),
    btnLandingLogin: $("btn-landing-login"),
    heroStage: document.querySelector(".hero-stage"),
    heroDesk: $("hero-desk"),
    deskSvg: $("desk-svg"),
    btnHeroPlay: $("btn-hero-play"),
    btnClosingGuest: $("btn-closing-guest"),
    btnClosingLogin: $("btn-closing-login"),
    btnFooterGuest: $("btn-footer-guest"),
    btnFooterSignup: $("btn-footer-signup"),
    // Auth Slide-Over Side Panel
    authDrawer: $("auth-drawer"),
    authBackdrop: $("auth-backdrop"),
    authDrawerPanel: $("auth-drawer-panel"),
    btnAuthClose: $("btn-auth-close"),
    tabAuthLogin: $("tab-auth-login"),
    tabAuthSignup: $("tab-auth-signup"),
    authHeading: $("auth-heading"),
    authSubtitle: $("auth-subtitle"),
    authForm: $("auth-form"),
    authEmail: $("auth-email"),
    authEmailErr: $("auth-email-err"),
    authPassword: $("auth-password"),
    authPwErr: $("auth-pw-err"),
    btnTogglePw: $("btn-toggle-pw"),
    pwStrengthBox: $("pw-strength-box"),
    pwStrengthBars: $("pw-strength-bars"),
    pwStrengthLabel: $("pw-strength-label"),
    guestImportBox: $("guest-import-box"),
    chkImportGuest: $("chk-import-guest"),
    authError: $("auth-error"),
    btnAuthSubmit: $("btn-auth-submit"),
    authSpinner: $("auth-spinner"),
    authSubmitLabel: $("auth-submit-label"),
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
    dashboardGreeting: $("dashboard-greeting"),
    btnNewProject: $("btn-new-project"),
    dashboardSearch: $("dashboard-search"),
    dashboardCount: $("dashboard-count"),
    dashboardError: $("dashboard-error"),
    projTableHead: $("proj-table-head"),
    dashboardList: $("dashboard-list"),
    // Project Header & Stepper
    projectTitle: $("project-title"),
    saveStatus: $("save-status"),
    projectReviewPill: $("project-review-pill"),
    engineBadge: $("engine-badge"),
    btnOpenTerms: $("btn-open-terms"),
    termsCountBadge: $("terms-count-badge"),
    btnOpenShare: $("btn-open-share"),
    sharePendingBadge: $("share-pending-badge"),
    stepperBar: $("stepper-bar"),
    versionBanner: $("version-banner"),
    versionBannerPill: $("version-banner-pill"),
    versionBannerTitle: $("version-banner-title"),
    versionBannerSub: $("version-banner-sub"),
    versionDiffList: $("version-diff-list"),
    btnVersionShare: $("btn-version-share"),
    staleBanner: $("stale-banner"),
    btnStaleReanalyse: $("btn-stale-reanalyse"),
    // Panels
    panelCompose: $("panel-compose"),
    panelReview: $("panel-review"),
    panelReadiness: $("panel-readiness"),
    panelQuestions: $("panel-questions"),
    panelBrief: $("panel-brief"),
    // Compose + Check
    composeKicker: $("compose-kicker"),
    composeTitle: $("compose-title"),
    composeSub: $("compose-sub"),
    composeGrid: $("compose-grid"),
    editorStage: $("editor-stage"),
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
    wordCount: $("word-count"),
    charCount: $("char-count"),
    issueHint: $("issue-hint"),
    liveVagueChips: $("live-vague-chips"),
    btnClearInput: $("btn-clear-input"),
    inputError: $("input-error"),
    processing: $("processing"),
    processingSteps: $("processing-steps"),
    checkIssueCount: $("check-issue-count"),
    checkSummary: $("check-summary"),
    externalAiNotice: $("external-ai-notice"),
    btnCheckPrev: $("btn-check-prev"),
    btnCheckNext: $("btn-check-next"),
    btnCheckUndo: $("btn-check-undo"),
    btnApplySafe: $("btn-apply-safe"),
    checkIssueList: $("check-issue-list"),
    // Review
    reviewReceipt: $("review-receipt"),
    btnPaneMessage: $("btn-pane-message"),
    btnPaneReq: $("btn-pane-req"),
    fcountAllTab: $("fcount-all-tab"),
    reviewGrid: $("review-grid"),
    btnViewOriginal: $("btn-view-original"),
    btnViewCorrected: $("btn-view-corrected"),
    originalHighlighted: $("original-highlighted"),
    summaryInput: $("summary-input"),
    fcountAll: $("fcount-all"),
    countConfirmed: $("count-confirmed"),
    countUnclear: $("count-unclear"),
    countMissing: $("count-missing"),
    btnAddConfirmed: $("btn-add-confirmed"),
    btnAddUnclear: $("btn-add-unclear"),
    btnAddMissing: $("btn-add-missing"),
    listConfirmed: $("list-confirmed"),
    listUnclear: $("list-unclear"),
    listMissing: $("list-missing"),
    // Readiness & Dependencies
    readinessTiles: $("readiness-tiles"),
    listReadiness: $("list-readiness"),
    countDependencies: $("count-dependencies"),
    listDependencies: $("list-dependencies"),
    // Questions & Checklist
    questionsProgress: $("questions-progress"),
    countQuestions: $("count-questions"),
    btnShareFromQuestions: $("btn-share-from-questions"),
    btnCopyQuestionsInline: $("btn-copy-questions-inline"),
    btnAddQuestion: $("btn-add-question"),
    listQuestions: $("list-questions"),
    checklistProgress: $("checklist-progress"),
    btnAddChecklist: $("btn-add-checklist"),
    listChecklist: $("list-checklist"),
    // Brief & Export
    briefDoc: $("brief-doc"),
    briefSharePill: $("brief-share-pill"),
    briefShareDesc: $("brief-share-desc"),
    btnShareFromBrief: $("btn-share-from-brief"),
    btnDownloadMd: $("btn-download-md"),
    btnPrintPdf: $("btn-print-pdf"),
    btnCopyQuestions: $("btn-copy-questions"),
    // Term Help Card & Terms Drawer
    termCard: $("term-card"),
    termCardTitle: $("term-card-title"),
    termCardLevel: $("term-card-level"),
    termCardSkillTag: $("term-card-skill-tag"),
    btnTermClose: $("btn-term-close"),
    termCardPlain: $("term-card-plain"),
    termCardAiBadge: $("term-card-ai-badge"),
    termCardWhy: $("term-card-why"),
    termCardQuestion: $("term-card-question"),
    btnTermSimpler: $("btn-term-simpler"),
    btnTermKnow: $("btn-term-know"),
    btnTermAsk: $("btn-term-ask"),
    termsDrawer: $("terms-drawer"),
    termsBackdrop: $("terms-backdrop"),
    btnTermsClose: $("btn-terms-close"),
    glossaryTotalCount: $("glossary-total-count"),
    chkShowKnownTerms: $("chk-show-known-terms"),
    termsDrawerList: $("terms-drawer-list"),
    // Client Share Drawer
    shareDrawer: $("share-drawer"),
    shareBackdrop: $("share-backdrop"),
    btnShareClose: $("btn-share-close"),
    shareStatusPill: $("share-status-pill"),
    shareVersionTag: $("share-version-tag"),
    shareStatusRail: $("share-status-rail"),
    shareExpiryDays: $("share-expiry-days"),
    btnCreateShare: $("btn-create-share"),
    shareActiveBox: $("share-active-box"),
    shareUrlInput: $("share-url-input"),
    btnCopyShareUrl: $("btn-copy-share-url"),
    shareExpiryText: $("share-expiry-text"),
    linkOpenShare: $("link-open-share"),
    btnRevokeShare: $("btn-revoke-share"),
    shareError: $("share-error"),
    shareRepliesCount: $("share-replies-count"),
    btnRefreshShare: $("btn-refresh-share"),
    shareRepliesList: $("share-replies-list"),
    shareHistoryList: $("share-history-list"),
    // Footer
    stepFooter: $("step-footer"),
    btnStepBack: $("btn-step-back"),
    stepHint: $("step-hint"),
    btnStepPrimary: $("btn-step-primary"),
    // Modals & Toast
    confirmModal: $("confirm-modal"),
    confirmModalBody: $("confirm-modal-body"),
    btnCancelDelete: $("btn-cancel-delete"),
    btnConfirmDelete: $("btn-confirm-delete"),
    renameModal: $("rename-modal"),
    renameForm: $("rename-form"),
    renameInput: $("rename-input"),
    btnRenameCancel: $("btn-rename-cancel"),
    toast: $("toast"),
    toastMessage: $("toast-message"),
    toastUndo: $("toast-undo")
  };

  function prefersReducedMotion() {
    return Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  function announce(msg) {
    if (!els.srAnnouncer) return;
    els.srAnnouncer.textContent = "";
    setTimeout(() => {
      els.srAnnouncer.textContent = msg;
    }, 20);
  }

  function showToast(message, onUndo = null) {
    if (toastTimer) clearTimeout(toastTimer);
    els.toastMessage.textContent = message;
    if (typeof onUndo === "function") {
      undoCallback = onUndo;
      els.toastUndo.hidden = false;
    } else {
      undoCallback = null;
      els.toastUndo.hidden = true;
    }
    els.toast.hidden = false;
    toastTimer = setTimeout(() => {
      els.toast.hidden = true;
      undoCallback = null;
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

  function deriveCleanTitle(text) {
    const raw = (text || "").trim();
    if (!raw) return "Untitled project";
    // Extract business or project name after "run", "for", or "fest" (including "&")
    const brandMatch = raw.match(/\b(?:run|for|fest)\s+([A-Z][A-Za-z0-9&.'-]*(?:\s+(?:&|[A-Z0-9][A-Za-z0-9&.'-]*)){0,4})/);
    if (brandMatch && brandMatch[1]) {
      return brandMatch[1].replace(/\s+(?:and|with|is|in)$/i, "").trim();
    }
    const strippedGreeting = raw.replace(/^(?:hi|hello|hey|dear)(?:\s+(?:team|there|all|folks|[A-Za-z]+))?\s*[!,.:\-]*\s*/i, "").trim() || raw;
    const firstSentence = strippedGreeting.split(/[.!?\r\n]/)[0].trim() || strippedGreeting;
    const words = firstSentence.split(/\s+/).slice(0, 6);
    const candidate = words.join(" ");
    const titled = candidate ? candidate.charAt(0).toUpperCase() + candidate.slice(1) : "";
    return titled.length > 44 ? `${titled.slice(0, 41).trim()}...` : (titled || "Untitled project");
  }

  // --- Dictionary & Guest Draft Storage ---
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
      // Ignore quota issues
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

  function setSaveIndicator(text, stateClass = "") {
    els.saveStatus.textContent = text;
    els.saveStatus.className = `save-status${stateClass ? ` ${stateClass}` : ""}`;
  }

  function saveGuestDraft() {
    if (appState.user) return;
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          step: appState.step,
          title: appState.projectTitle,
          titleTouched: appState.titleTouched,
          originalText: appState.originalText,
          rawOriginalText: appState.rawOriginalText,
          analysedSnapshotText: appState.analysedSnapshotText,
          brief: appState.brief,
          checkedIds: appState.checkedIds
        })
      );
      setSaveIndicator("Saved in browser");
    } catch (_err) {
      // Ignore storage errors
    }
  }

  function clearGuestDraft() {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (_err) {
      // Ignore
    }
  }

  // --- Phase 4: Term Help Preferences & Share Link Browser Cache ---
  function normalizeTermLevel(lvl) {
    const v = String(lvl || "beginner").toLowerCase();
    if (v === "intermediate" || v === "detailed") return "intermediate";
    if (v === "confident" || v === "concise") return "confident";
    return "beginner";
  }

  function loadTermPrefs() {
    if (appState.user) {
      appState.termLevel = normalizeTermLevel(appState.user.explanation_level);
      appState.knownTerms = Array.isArray(appState.user.known_terms) ? appState.user.known_terms.slice() : [];
      return;
    }
    try {
      const raw = localStorage.getItem(TERM_PREFS_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      appState.termLevel = normalizeTermLevel(parsed.level);
      appState.knownTerms = Array.isArray(parsed.knownTerms) ? parsed.knownTerms : [];
    } catch (_err) {
      appState.termLevel = "beginner";
      appState.knownTerms = [];
    }
  }

  async function persistTermPrefs() {
    if (appState.user) {
      const { res, data } = await apiFetch("/api/terms/preferences", {
        method: "POST",
        body: JSON.stringify({
          explanation_level: appState.termLevel,
          known_terms: appState.knownTerms
        })
      });
      if (res.ok && data.user) {
        appState.user = data.user;
      }
      return;
    }
    try {
      localStorage.setItem(
        TERM_PREFS_KEY,
        JSON.stringify({
          level: appState.termLevel,
          knownTerms: appState.knownTerms
        })
      );
    } catch (_err) {
      // Ignore
    }
  }

  function loadShareCache() {
    try {
      const raw = localStorage.getItem(SHARE_CACHE_KEY);
      appState.shareUrlCache = raw ? JSON.parse(raw) : {};
    } catch (_err) {
      appState.shareUrlCache = {};
    }
  }

  function saveShareCache() {
    try {
      localStorage.setItem(SHARE_CACHE_KEY, JSON.stringify(appState.shareUrlCache || {}));
    } catch (_err) {
      // Ignore
    }
  }

  function getShareCacheKey() {
    return appState.user && appState.currentProjectId ? `proj:${appState.currentProjectId}` : "guest";
  }

  // --- Phase 4: Version Snapshot & Post-Approval Edit Detection ---
  function snapshotForDiffLocal(b) {
    if (!b) return {};
    return {
      summary: String(b.summary || "").trim(),
      confirmed: (b.confirmed || []).map((c) => ({
        id: String(c.id || ""),
        requirement: String(c.requirement || "").trim()
      })),
      unclear: (b.unclear || []).map((u) => ({
        id: String(u.id || ""),
        requirement: String(u.requirement || "").trim(),
        answer: String(u.answer || "").trim()
      })),
      missing: (b.missing || []).map((m) => ({
        id: String(m.id || ""),
        topic: String(m.topic || "").trim(),
        question: String(m.question || "").trim(),
        answer: String(m.answer || "").trim()
      })),
      dependencies: (b.dependencies || [])
        .filter((d) => d.status === "accepted")
        .map((d) => ({ id: String(d.id || ""), supporting_feature: String(d.supporting_feature || "").trim(), status: "accepted" })),
      questions: (b.questions || []).map((q) => ({
        id: String(q.id || ""),
        text: String(q.text || "").trim(),
        answer: String(q.answer || "").trim()
      }))
    };
  }

  function computeBriefDiffLocal(oldSnap, nextBrief) {
    if (!oldSnap || typeof oldSnap !== "object") return [];
    const cur = snapshotForDiffLocal(nextBrief);
    const changes = [];
    if ((oldSnap.summary || "") !== (cur.summary || "")) changes.push("Updated project overview");

    const oldConf = (oldSnap.confirmed || []).map((c) => c.requirement).filter(Boolean);
    const newConf = (cur.confirmed || []).map((c) => c.requirement).filter(Boolean);
    newConf.filter((r) => !oldConf.includes(r)).slice(0, 3).forEach((r) => changes.push(`Added confirmed scope: ${r.slice(0, 70)}`));
    oldConf.filter((r) => !newConf.includes(r)).slice(0, 2).forEach((r) => changes.push(`Removed confirmed scope: ${r.slice(0, 70)}`));

    if (JSON.stringify(oldSnap.unclear || []) !== JSON.stringify(cur.unclear || [])) changes.push("Updated unclear items or clarifications");
    if (JSON.stringify(oldSnap.missing || []) !== JSON.stringify(cur.missing || [])) changes.push("Updated missing project details");
    if (JSON.stringify(oldSnap.dependencies || []) !== JSON.stringify(cur.dependencies || [])) changes.push("Changed accepted supporting dependencies");
    if (JSON.stringify(oldSnap.questions || []) !== JSON.stringify(cur.questions || [])) changes.push("Updated client questions");
    return changes;
  }

  function getReviewState() {
    if (!appState.brief) {
      return { version: 1, status: "Draft", locked: false, history: [], changes_since_approved: [] };
    }
    if (!appState.brief.review_state || typeof appState.brief.review_state !== "object") {
      appState.brief.review_state = {
        version: 1,
        status: "Draft",
        locked: false,
        needs_reapproval: false,
        changes_since_approved: [],
        history: []
      };
    }
    return appState.brief.review_state;
  }

  function checkPostApprovalEdit() {
    if (!appState.brief) return;
    const rs = getReviewState();
    if (rs.status === "Approved" && rs.locked) {
      const snap = rs.approved_snapshot || snapshotForDiffLocal(appState.brief);
      const diffs = computeBriefDiffLocal(snap, appState.brief);
      if (diffs.length > 0) {
        const prevVer = Number(rs.version) || 1;
        const nextVer = prevVer + 1;
        const history = Array.isArray(rs.history) ? rs.history.slice() : [];
        history.push({
          status: "Draft",
          version: nextVer,
          actor: "Builder",
          note: `Edited after v${prevVer} approval — new client approval required.`,
          at: new Date().toISOString()
        });
        appState.brief.review_state = {
          version: nextVer,
          status: "Draft",
          locked: false,
          needs_reapproval: true,
          previous_approved_version: prevVer,
          approved_snapshot: snap,
          changes_since_approved: diffs,
          history,
          active_share_id: rs.active_share_id || (appState.activeShare && appState.activeShare.id) || null
        };
        renderReviewStatusHeader();
        showToast(`Version ${prevVer} was locked — created Version ${nextVer} for re-approval.`);
      }
    } else if (rs.needs_reapproval && rs.approved_snapshot) {
      rs.changes_since_approved = computeBriefDiffLocal(rs.approved_snapshot, appState.brief);
      renderReviewStatusHeader();
    }
  }

  function scheduleAutosave() {
    checkPostApprovalEdit();
    scheduleTermsRefresh();
    if (!appState.user) {
      saveGuestDraft();
      return;
    }
    if (!appState.currentProjectId) return;

    setSaveIndicator("Saving...", "is-saving");
    if (autosaveTimer) clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(async () => {
      const briefPayload = Object.assign({}, appState.brief || {}, {
        checkedIds: appState.checkedIds,
        correctedText: appState.originalText,
        analysedSnapshotText: appState.analysedSnapshotText
      });
      try {
        const { res } = await apiFetch(`/api/projects/${appState.currentProjectId}`, {
          method: "PATCH",
          body: JSON.stringify({
            title: appState.projectTitle,
            original_text: appState.rawOriginalText || appState.originalText,
            brief: briefPayload
          })
        });
        if (res.ok) setSaveIndicator("Saved");
        else setSaveIndicator("Save failed", "is-error");
      } catch (_err) {
        setSaveIndicator("Save failed", "is-error");
      }
    }, 420);
  }

  // --- Readiness Calculation (live, synced across answers & dependencies) ---
  function getQuestionAnswerForLinkedId(sourceId) {
    if (!sourceId || !appState.brief) return "";
    const linkedQ = (appState.brief.questions || []).find((q) => q.linked_item_id === sourceId && (q.answer || "").trim());
    return linkedQ ? linkedQ.answer.trim() : "";
  }

  function syncAnswerAcrossBrief(sourceId, answerText) {
    if (!appState.brief || !sourceId) return;
    (appState.brief.unclear || []).forEach((u) => {
      if (u.id === sourceId) u.answer = answerText;
    });
    (appState.brief.missing || []).forEach((m) => {
      if (m.id === sourceId) m.answer = answerText;
    });
    (appState.brief.questions || []).forEach((q) => {
      if (q.linked_item_id === sourceId) q.answer = answerText;
    });
  }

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
      const ans = (u.answer || "").trim() || getQuestionAnswerForLinkedId(u.id);
      if (ans && !u.answer) u.answer = ans;
      const resolved = Boolean(u.resolved) || Boolean(ans);
      const status = resolved ? "ready" : "needs_clarification";
      counts[status] += 1;
      items.push({
        id: `rd-${u.id}`,
        source_id: u.id,
        category: "unclear",
        title: u.requirement || "Unclear item",
        status,
        blocker: resolved ? "" : (u.reason || "Contains vague wording."),
        answer: ans,
        priority: resolved ? "low" : "high"
      });
    });

    (b.missing || []).forEach((m) => {
      const prio = (m.priority || "medium").toLowerCase();
      const ans = (m.answer || "").trim() || getQuestionAnswerForLinkedId(m.id);
      if (ans && !m.answer) m.answer = ans;
      const resolved = Boolean(m.resolved) || Boolean(ans);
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
        answer: ans,
        priority: prio
      });
    });

    const statusRank = { blocked: 0, needs_clarification: 1, ready: 2 };
    const prioRank = { high: 0, medium: 1, low: 2 };
    items.sort((a, z) => (statusRank[a.status] - statusRank[z.status]) || (prioRank[a.priority] - prioRank[z.priority]));

    b.readiness = items;
    b.readiness_counts = counts;
  }

  // --- Topbar (compact single-row, never adds a second .btn-primary) ---
  function renderTopbar() {
    const bar = els.topbarActions;
    bar.innerHTML = "";

    if (appState.user) {
      if (appState.screen !== "dashboard") {
        const btnDash = document.createElement("button");
        btnDash.type = "button";
        btnDash.className = "btn btn-secondary btn-sm";
        btnDash.textContent = "Projects";
        btnDash.addEventListener("click", openDashboard);
        bar.appendChild(btnDash);
      }

      const who = document.createElement("span");
      who.className = "user-chip hide-sm";
      who.textContent = appState.user.name || appState.user.email;
      bar.appendChild(who);

      const btnOut = document.createElement("button");
      btnOut.type = "button";
      btnOut.className = "btn btn-ghost btn-sm";
      btnOut.textContent = "Log out";
      btnOut.addEventListener("click", handleLogout);
      bar.appendChild(btnOut);
      return;
    }

    if (appState.screen === "project") {
      const tag = document.createElement("span");
      tag.className = "tag hide-sm";
      tag.textContent = "Guest";
      bar.appendChild(tag);

      if (appState.originalText || appState.brief) {
        const btnNew = document.createElement("button");
        btnNew.type = "button";
        btnNew.className = "btn btn-ghost btn-sm";
        btnNew.textContent = "New";
        btnNew.addEventListener("click", startNewGuestDraft);
        bar.appendChild(btnNew);
      }

      const btnSave = document.createElement("button");
      btnSave.type = "button";
      btnSave.className = "btn btn-secondary btn-sm";
      btnSave.textContent = "Save to account";
      btnSave.addEventListener("click", () => openAuth("signup"));
      bar.appendChild(btnSave);
    } else if (appState.screen === "landing") {
      const nav = document.createElement("nav");
      nav.className = "landing-nav";
      nav.setAttribute("aria-label", "Landing navigation");

      const linkHow = document.createElement("a");
      linkHow.href = "#how-it-works";
      linkHow.className = "landing-nav-link";
      linkHow.textContent = "How it works";

      const linkFeat = document.createElement("a");
      linkFeat.href = "#features";
      linkFeat.className = "landing-nav-link";
      linkFeat.textContent = "Features";

      const btnLogin = document.createElement("button");
      btnLogin.type = "button";
      btnLogin.className = "btn-nav-login";
      btnLogin.textContent = "Log in";
      btnLogin.addEventListener("click", (e) => openAuth("login", e.currentTarget));

      nav.append(linkHow, linkFeat, btnLogin);
      bar.appendChild(nav);
    }
  }

  function showScreen(name) {
    appState.screen = name;
    els.siteTopbar.classList.toggle("on-landing", name === "landing");
    els.screenLanding.hidden = name !== "landing";
    els.screenOnboarding.hidden = name !== "onboarding";
    els.screenDashboard.hidden = name !== "dashboard";
    els.screenProject.hidden = name !== "project";

    if (name !== "landing") {
      if (heroDeskController) heroDeskController.pause();
    }
    if (name !== "project") {
      stopSharePolling();
      closeTermCard();
    }

    renderTopbar();
    window.scrollTo({ top: 0, behavior: "auto" });

    if (name === "project") {
      renderProjectStep();
      scheduleTermsRefresh();
      loadActiveShare();
      startSharePolling();
    } else if (name === "landing") {
      initHeroDesk();
    }
  }

  // --- 6-Step Project Stepper ---
  function isMessageStale() {
    return Boolean(
      appState.brief &&
      appState.analysedSnapshotText &&
      appState.analysedSnapshotText.trim() !== (appState.originalText || "").trim()
    );
  }

  function goToStep(stepName, animateCards = false) {
    const hasBrief = Boolean(appState.brief);
    const stepIdx = STEPS.indexOf(stepName);
    if (stepIdx >= 2 && !hasBrief) {
      stepName = "check";
    }
    appState.step = stepName;
    if (!appState.user) saveGuestDraft();
    renderProjectStep(animateCards);
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  function renderStepperHeader() {
    const curIdx = STEPS.indexOf(appState.step);
    const hasBrief = Boolean(appState.brief);

    document.querySelectorAll(".step[data-step]").forEach((btn) => {
      const s = btn.dataset.step;
      const idx = STEPS.indexOf(s);
      const locked = idx >= 2 && !hasBrief;
      btn.disabled = locked;
      btn.classList.toggle("is-current", s === appState.step);
      btn.classList.toggle("is-done", idx < curIdx || (hasBrief && idx >= 2 && s !== appState.step && idx < curIdx));
      if (s === appState.step) btn.setAttribute("aria-current", "step");
      else btn.removeAttribute("aria-current");
    });

    const pct = ((curIdx + 1) / STEPS.length) * 100;
    els.stepperBar.style.width = `${pct}%`;

    els.projectTitle.value = appState.projectTitle || "Untitled project";
    if (hasBrief) {
      const engine = (appState.brief.meta && appState.brief.meta.engine) || "rules";
      els.engineBadge.textContent = engine === "llm" ? "LLM + verified" : "Rule engine";
      els.engineBadge.hidden = false;
      els.btnOpenShare.hidden = false;
    } else {
      els.engineBadge.hidden = true;
      els.btnOpenShare.hidden = true;
    }

    const hasAnyText = Boolean((appState.originalText || "").trim() || hasBrief);
    els.btnOpenTerms.hidden = !hasAnyText;

    renderReviewStatusHeader();
    els.staleBanner.hidden = !(isMessageStale() && curIdx >= 2);
  }

  function renderStepFooter() {
    const s = appState.step;
    const issues = activeCheckIssues();
    const stale = isMessageStale();

    if (s === "message") {
      els.btnStepBack.textContent = appState.user ? "Projects" : "Home";
      const words = (els.textarea.value || "").trim().split(/\s+/).filter(Boolean).length;
      els.stepHint.textContent = words > 0
        ? `${words} words ready to check.`
        : "Paste a client request or choose a sample above.";
      els.btnStepPrimary.textContent = "Check message";
    } else if (s === "check") {
      els.btnStepBack.textContent = "Back to message";
      els.stepHint.textContent = issues.length > 0
        ? `${issues.length} suggestion${issues.length === 1 ? "" : "s"} available — fix what helps, or analyse right away.`
        : "No writing issues detected. Ready to analyse.";
      els.btnStepPrimary.textContent = (appState.brief && stale) ? "Re-analyse request" : "Analyse request";
    } else if (s === "review") {
      els.btnStepBack.textContent = "Back to check";
      const c = (appState.brief.confirmed || []).length;
      const u = (appState.brief.unclear || []).length;
      const m = (appState.brief.missing || []).length;
      els.stepHint.textContent = `${c} confirmed · ${u} unclear · ${m} missing`;
      els.btnStepPrimary.textContent = "Continue to readiness";
    } else if (s === "readiness") {
      els.btnStepBack.textContent = "Back to review";
      const rc = appState.brief.readiness_counts || { ready: 0, needs_clarification: 0, blocked: 0 };
      els.stepHint.textContent = `${rc.ready} ready · ${rc.needs_clarification} need clarification · ${rc.blocked} blocked`;
      els.btnStepPrimary.textContent = "Continue to questions";
    } else if (s === "questions") {
      els.btnStepBack.textContent = "Back to readiness";
      const qCount = (appState.brief.questions || []).length;
      els.stepHint.textContent = `${qCount} question${qCount === 1 ? "" : "s"} ready for the client.`;
      els.btnStepPrimary.textContent = "Generate brief";
    } else if (s === "brief") {
      els.btnStepBack.textContent = "Back to questions";
      els.stepHint.textContent = "Copies clean Markdown including all your inline edits.";
      els.btnStepPrimary.textContent = "Copy brief";
    }
  }

  function renderProjectStep(animateCards = false) {
    const s = appState.step;
    renderStepperHeader();

    const inCompose = s === "message" || s === "check";
    els.panelCompose.hidden = !inCompose;
    els.panelReview.hidden = s !== "review";
    els.panelReadiness.hidden = s !== "readiness";
    els.panelQuestions.hidden = s !== "questions";
    els.panelBrief.hidden = s !== "brief";

    if (inCompose) {
      els.textarea.value = appState.originalText || "";
      const isCheck = s === "check";
      els.composeGrid.classList.toggle("is-check", isCheck);
      els.composeKicker.textContent = isCheck ? "Step 02 · Check" : "Step 01 · Message";
      els.composeTitle.textContent = isCheck
        ? "Review spelling and meaning-sensitive words"
        : "Paste the client's message";
      els.composeSub.textContent = isCheck
        ? "Fix clear typos or add ambiguous words to client questions before analysing."
        : "Paste it as you received it. Nothing is changed without your action.";
      closeSuggestionCard();
      updateLiveTelemetry();
      renderEditorBackdrop();
      renderCheckSidePanel();
    } else if (s === "review") {
      renderReviewStep(animateCards);
    } else if (s === "readiness") {
      renderReadinessStep(animateCards);
    } else if (s === "questions") {
      renderQuestionsStep(animateCards);
    } else if (s === "brief") {
      renderBriefStep();
    }

    renderStepFooter();
  }

  // --- Animated Hero Desk (10s Web Animations API loop, GPU transform/opacity/strokeDashoffset) ---
  function initHeroDesk() {
    if (heroDeskController) {
      heroDeskController.onShow();
      return;
    }

    const desk = els.heroDesk;
    const svg = els.deskSvg;
    if (!desk || !svg) return;

    const LOOP_MS = 10000;
    const STEP_STARTS = [0, 3000, 6000];
    const STEP_DURS = [3000, 3000, 2000];

    const stepBtns = Array.from(document.querySelectorAll(".hero-step-btn[data-hero-step]"));
    const stepFills = stepBtns.map((b) => b.querySelector(".hero-step-fill"));
    const playBtn = els.btnHeroPlay;

    const dcWa = $("dc-wa");
    const dcEmail = $("dc-email");
    const dcBrief = $("dc-brief");
    const dcCheap = $("dc-cheap");
    const dcPay = $("dc-pay");
    const dcYou = $("dc-you");
    const dcConflict = $("dc-conflict");
    const dcStamp = $("dc-stamp");
    const dcOny = $("dc-ony");
    const dcSquiggle = $("dc-squiggle");
    const dcStrike = $("dc-strike");
    const dcOnly = $("dc-only");
    const ulWebsite = $("ul-website");
    const ulModern = $("ul-modern");
    const ulAsap = $("ul-asap");
    const ulFest = $("ul-fest");
    const brow1 = $("brow-1");
    const brow2 = $("brow-2");
    const brow3 = $("brow-3");
    const lineWebsite = $("line-website");
    const lineModern = $("line-modern");
    const lineFest = $("line-fest");
    const lineConflict = $("line-conflict");
    const conflictNode = $("conflict-node");

    const allCards = [dcWa, dcEmail, dcBrief, dcCheap, dcPay, dcConflict];
    let anims = [];
    let pathLengths = {};
    let isVisible = true;
    let manualPlay = false;

    function relPoint(el, ax, ay, baseRect) {
      const r = el.getBoundingClientRect();
      return {
        x: (r.left - baseRect.left) + r.width * ax,
        y: (r.top - baseRect.top) + r.height * ay
      };
    }

    function computeDeskPaths() {
      if (window.innerWidth <= 820) return;
      const baseRect = desk.getBoundingClientRect();
      if (baseRect.width < 100 || baseRect.height < 100) return;

      svg.setAttribute("viewBox", `0 0 ${baseRect.width} ${baseRect.height}`);

      // Website phrase -> top-left of brief row 1
      const pWeb = relPoint($("ph-website"), 0.5, 1.0, baseRect);
      const tWeb = relPoint(brow1, 0.14, 0.0, baseRect);
      lineWebsite.setAttribute(
        "d",
        `M ${pWeb.x.toFixed(1)} ${pWeb.y.toFixed(1)} C ${pWeb.x.toFixed(1)} ${(pWeb.y + 42).toFixed(1)}, ${(tWeb.x - 10).toFixed(1)} ${(tWeb.y - 44).toFixed(1)}, ${tWeb.x.toFixed(1)} ${tWeb.y.toFixed(1)}`
      );

      // Modern phrase -> brief row 2
      const pMod = relPoint($("ph-modern"), 0.5, 1.0, baseRect);
      const tMod = relPoint(brow2, 0.04, 0.5, baseRect);
      lineModern.setAttribute(
        "d",
        `M ${pMod.x.toFixed(1)} ${pMod.y.toFixed(1)} C ${(pMod.x - 42).toFixed(1)} ${(pMod.y + 96).toFixed(1)}, ${(tMod.x - 64).toFixed(1)} ${tMod.y.toFixed(1)}, ${tMod.x.toFixed(1)} ${tMod.y.toFixed(1)}`
      );

      // Fest email phrase -> right edge of brief row 3
      const pFest = relPoint($("ph-fest"), 0.55, 1.0, baseRect);
      const tFest = relPoint(brow3, 0.98, 0.5, baseRect);
      lineFest.setAttribute(
        "d",
        `M ${pFest.x.toFixed(1)} ${pFest.y.toFixed(1)} C ${(pFest.x + 28).toFixed(1)} ${(pFest.y + 92).toFixed(1)}, ${(tFest.x + 68).toFixed(1)} ${tFest.y.toFixed(1)}, ${tFest.x.toFixed(1)} ${tFest.y.toFixed(1)}`
      );

      // Red conflict line: "keep it cheap" <-> "add online payments also"
      const pCheap = relPoint(dcCheap, 0.92, 0.52, baseRect);
      const pPay = relPoint(dcPay, 0.08, 0.52, baseRect);
      const midX = (pCheap.x + pPay.x) / 2;
      const midY = Math.min(pCheap.y, pPay.y) - 18;
      lineConflict.setAttribute(
        "d",
        `M ${pCheap.x.toFixed(1)} ${pCheap.y.toFixed(1)} Q ${midX.toFixed(1)} ${midY.toFixed(1)} ${pPay.x.toFixed(1)} ${pPay.y.toFixed(1)}`
      );

      // Position pulsing node at curve midpoint
      const midPt = lineConflict.getPointAtLength(lineConflict.getTotalLength() / 2);
      conflictNode.setAttribute("transform", `translate(${midPt.x.toFixed(1)}, ${midPt.y.toFixed(1)})`);

      [lineWebsite, lineModern, lineFest, lineConflict].forEach((path) => {
        const len = Math.max(1, Math.ceil(path.getTotalLength()));
        pathLengths[path.id] = len;
        path.style.strokeDasharray = `${len}`;
      });
    }

    function cancelAnims() {
      anims.forEach((a) => {
        try { a.cancel(); } catch (_e) { /* noop */ }
      });
      anims = [];
    }

    function addAnim(el, keyframes, opts) {
      if (!el || typeof el.animate !== "function") return null;
      const a = el.animate(keyframes, Object.assign({ fill: "both" }, opts));
      anims.push(a);
      return a;
    }

    // Offset helper: maps ms in [0..LOOP_MS] to [0..1]
    const at = (ms) => Math.max(0, Math.min(1, ms / LOOP_MS));

    function buildTimeline(iterations) {
      cancelAnims();
      const timing = { duration: LOOP_MS, iterations, easing: "linear" };

      // Gentle master fade-out at end of loop (9550..10000ms)
      addAnim(
        desk,
        [
          { offset: 0, opacity: 1 },
          { offset: at(9550), opacity: 1 },
          { offset: 0.992, opacity: 0 },
          { offset: 1, opacity: iterations === Infinity ? 0 : 1 }
        ],
        timing
      );

      // 1. Card drops with small bounce (inner card transform so outer float & parallax stay free)
      const dropSpecs = [
        [dcWa, 0, -3.5],
        [dcEmail, 220, 3],
        [dcCheap, 420, 2.6],
        [dcPay, 600, -2.8],
        [dcBrief, 740, -1],
        [dcYou, 920, -2]
      ];
      dropSpecs.forEach(([el, startMs, rot]) => {
        addAnim(
          el,
          [
            { offset: 0, opacity: 0, transform: `translate3d(0, -34px, 0) scale(0.92) rotate(${rot}deg)` },
            { offset: at(startMs), opacity: 0, transform: `translate3d(0, -34px, 0) scale(0.92) rotate(${rot}deg)` },
            { offset: at(startMs + 340), opacity: 1, transform: `translate3d(0, 6px, 0) scale(1.015) rotate(${rot}deg)` },
            { offset: at(startMs + 520), opacity: 1, transform: `translate3d(0, -2px, 0) scale(0.998) rotate(${rot}deg)` },
            { offset: at(startMs + 660), opacity: 1, transform: `translate3d(0, 0, 0) scale(1) rotate(${rot}deg)` },
            { offset: 1, opacity: 1, transform: `translate3d(0, 0, 0) scale(1) rotate(${rot}deg)` }
          ],
          timing
        );
      });

      // 2. "ony" gets squiggle, struck out, becomes "only"
      addAnim(
        dcSquiggle,
        [
          { offset: 0, transform: "scaleX(0)" },
          { offset: at(1320), transform: "scaleX(0)" },
          { offset: at(1680), transform: "scaleX(1)" },
          { offset: 1, transform: "scaleX(1)" }
        ],
        timing
      );
      addAnim(
        dcStrike,
        [
          { offset: 0, transform: "scaleX(0)" },
          { offset: at(1820), transform: "scaleX(0)" },
          { offset: at(2160), transform: "scaleX(1)" },
          { offset: 1, transform: "scaleX(1)" }
        ],
        timing
      );
      addAnim(
        dcOny,
        [
          { offset: 0, opacity: 1, transform: "translate3d(0, 0, 0)" },
          { offset: at(2240), opacity: 1, transform: "translate3d(0, 0, 0)" },
          { offset: at(2500), opacity: 0, transform: "translate3d(0, -10px, 0)" },
          { offset: 1, opacity: 0, transform: "translate3d(0, -10px, 0)" }
        ],
        timing
      );
      addAnim(
        dcOnly,
        [
          { offset: 0, opacity: 0, transform: "translate3d(0, 9px, 0) scale(0.9)" },
          { offset: at(2280), opacity: 0, transform: "translate3d(0, 9px, 0) scale(0.9)" },
          { offset: at(2620), opacity: 1, transform: "translate3d(0, 0, 0) scale(1.06)" },
          { offset: at(2820), opacity: 1, transform: "translate3d(0, 0, 0) scale(1)" },
          { offset: 1, opacity: 1, transform: "translate3d(0, 0, 0) scale(1)" }
        ],
        timing
      );

      // 3. Green and amber underlines sweep across important phrases
      [
        [ulWebsite, 3050],
        [ulModern, 3260],
        [ulAsap, 3440],
        [ulFest, 3600]
      ].forEach(([el, startMs]) => {
        addAnim(
          el,
          [
            { offset: 0, transform: "scaleX(0)" },
            { offset: at(startMs), transform: "scaleX(0)" },
            { offset: at(startMs + 420), transform: "scaleX(1)" },
            { offset: 1, transform: "scaleX(1)" }
          ],
          timing
        );
      });

      // 4. Curved SVG lines draw themselves from each phrase to the centre card
      [
        [lineWebsite, 3550],
        [lineModern, 3780],
        [lineFest, 3980]
      ].forEach(([path, startMs]) => {
        const len = pathLengths[path.id] || 220;
        addAnim(
          path,
          [
            { offset: 0, strokeDashoffset: len, opacity: 0 },
            { offset: at(startMs), strokeDashoffset: len, opacity: 0.92 },
            { offset: at(startMs + 600), strokeDashoffset: 0, opacity: 0.92 },
            { offset: 1, strokeDashoffset: 0, opacity: 0.92 }
          ],
          timing
        );
      });

      // 5. Draft brief fills line by line (Confirmed, then Unclear, with quotes)
      [
        [brow1, 4250],
        [brow2, 4760],
        [brow3, 5260]
      ].forEach(([el, startMs]) => {
        addAnim(
          el,
          [
            { offset: 0, opacity: 0, transform: "translate3d(0, 10px, 0)" },
            { offset: at(startMs), opacity: 0, transform: "translate3d(0, 10px, 0)" },
            { offset: at(startMs + 420), opacity: 1, transform: "translate3d(0, 0, 0)" },
            { offset: 1, opacity: 1, transform: "translate3d(0, 0, 0)" }
          ],
          timing
        );
      });

      // 6. Red conflict line links "keep it cheap" <-> "add online payments also", pulsing node & popup card
      const redLen = pathLengths[lineConflict.id] || 180;
      addAnim(
        lineConflict,
        [
          { offset: 0, strokeDashoffset: redLen, opacity: 0 },
          { offset: at(6000), strokeDashoffset: redLen, opacity: 1 },
          { offset: at(6560), strokeDashoffset: 0, opacity: 1 },
          { offset: 1, strokeDashoffset: 0, opacity: 1 }
        ],
        timing
      );
      addAnim(
        conflictNode,
        [
          { offset: 0, opacity: 0 },
          { offset: at(6480), opacity: 0 },
          { offset: at(6680), opacity: 1 },
          { offset: 1, opacity: 1 }
        ],
        timing
      );
      addAnim(
        dcConflict,
        [
          { offset: 0, opacity: 0, transform: "translate3d(0, 18px, 0) scale(0.84) rotate(1.6deg)" },
          { offset: at(6640), opacity: 0, transform: "translate3d(0, 18px, 0) scale(0.84) rotate(1.6deg)" },
          { offset: at(6940), opacity: 1, transform: "translate3d(0, -4px, 0) scale(1.04) rotate(1.6deg)" },
          { offset: at(7120), opacity: 1, transform: "translate3d(0, 0, 0) scale(1) rotate(1.6deg)" },
          { offset: 1, opacity: 1, transform: "translate3d(0, 0, 0) scale(1) rotate(1.6deg)" }
        ],
        timing
      );

      // 7. "READY TO SEND" stamp slams onto the brief (then holds ~2s from 7600..9550ms)
      addAnim(
        dcStamp,
        [
          { offset: 0, opacity: 0, transform: "scale(2.2) rotate(-14deg)" },
          { offset: at(7220), opacity: 0, transform: "scale(2.2) rotate(-14deg)" },
          { offset: at(7430), opacity: 1, transform: "scale(0.92) rotate(-7deg)" },
          { offset: at(7540), opacity: 1, transform: "scale(1.04) rotate(-8.5deg)" },
          { offset: at(7640), opacity: 1, transform: "scale(1) rotate(-8deg)" },
          { offset: 1, opacity: 1, transform: "scale(1) rotate(-8deg)" }
        ],
        timing
      );

      // Synced step progress fills (01 Check, 02 Sort, 03 Ask)
      stepFills.forEach((fill, idx) => {
        if (!fill) return;
        const s = STEP_STARTS[idx];
        const e = s + STEP_DURS[idx];
        addAnim(
          fill,
          [
            { offset: 0, transform: "scaleX(0)" },
            { offset: at(s), transform: "scaleX(0)" },
            { offset: at(e), transform: "scaleX(1)" },
            { offset: 1, transform: "scaleX(1)" }
          ],
          timing
        );
      });
    }

    function applyFinishedState() {
      cancelAnims();
      desk.style.opacity = "1";
      [
        [dcWa, -3.5], [dcEmail, 3], [dcCheap, 2.6], [dcPay, -2.8], [dcBrief, -1], [dcYou, -2], [dcConflict, 1.6]
      ].forEach(([el, rot]) => {
        el.style.opacity = "1";
        el.style.transform = `translate3d(0,0,0) scale(1) rotate(${rot}deg)`;
      });
      dcSquiggle.style.transform = "scaleX(1)";
      dcStrike.style.transform = "scaleX(1)";
      dcOny.style.opacity = "0";
      dcOnly.style.opacity = "1";
      dcOnly.style.transform = "none";
      [ulWebsite, ulModern, ulAsap, ulFest].forEach((el) => { el.style.transform = "scaleX(1)"; });
      [lineWebsite, lineModern, lineFest, lineConflict].forEach((p) => {
        p.style.strokeDashoffset = "0";
        p.style.opacity = "0.95";
      });
      conflictNode.style.opacity = "1";
      [brow1, brow2, brow3].forEach((el) => {
        el.style.opacity = "1";
        el.style.transform = "none";
      });
      dcStamp.style.opacity = "1";
      dcStamp.style.transform = "scale(1) rotate(-8deg)";
      stepBtns.forEach((b) => {
        b.classList.remove("is-active");
        b.classList.add("is-done");
      });
      stepFills.forEach((f) => { if (f) f.style.transform = "scaleX(1)"; });
    }

    function clearInlineFinishedStyles() {
      [dcWa, dcEmail, dcBrief, dcCheap, dcPay, dcYou, dcConflict, dcOny, dcOnly, dcStamp,
        dcSquiggle, dcStrike, ulWebsite, ulModern, ulAsap, ulFest, brow1, brow2, brow3].forEach((el) => {
        el.style.opacity = "";
        el.style.transform = "";
      });
      [lineWebsite, lineModern, lineFest, lineConflict].forEach((p) => {
        p.style.strokeDashoffset = "";
        p.style.opacity = "";
      });
      conflictNode.style.opacity = "";
      desk.style.opacity = "";
    }

    let rafId = null;
    function syncStepClasses() {
      if (anims.length === 0) return;
      const t = (Number(anims[0].currentTime) || 0) % LOOP_MS;
      const activeIdx = t < 3000 ? 0 : (t < 6000 ? 1 : 2);
      stepBtns.forEach((btn, i) => {
        btn.classList.toggle("is-active", i === activeIdx);
        btn.classList.toggle("is-done", i < activeIdx);
      });
      if (isVisible && !document.hidden && anims[0].playState === "running") {
        rafId = requestAnimationFrame(syncStepClasses);
      }
    }

    function startSyncLoop() {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(syncStepClasses);
    }

    function pause() {
      desk.classList.add("is-paused");
      anims.forEach((a) => a.pause());
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    function resume() {
      if (prefersReducedMotion() && !manualPlay) return;
      if (!isVisible || document.hidden || appState.screen !== "landing") return;
      desk.classList.remove("is-paused");
      anims.forEach((a) => a.play());
      startSyncLoop();
    }

    function jumpToStep(stepIdx) {
      const targetMs = STEP_STARTS[stepIdx] || 0;
      if (anims.length === 0) {
        clearInlineFinishedStyles();
        computeDeskPaths();
        buildTimeline(prefersReducedMotion() ? 1 : Infinity);
      }
      anims.forEach((a) => {
        a.currentTime = targetMs;
        a.play();
      });
      desk.classList.remove("is-paused");
      startSyncLoop();
    }

    function onShow() {
      computeDeskPaths();
      if (prefersReducedMotion() && !manualPlay) {
        playBtn.hidden = false;
        applyFinishedState();
        desk.classList.add("is-paused");
        return;
      }
      playBtn.hidden = !prefersReducedMotion();
      clearInlineFinishedStyles();
      if (anims.length === 0) {
        buildTimeline(prefersReducedMotion() ? 1 : Infinity);
      }
      resume();
    }

    // Step click jump
    stepBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        manualPlay = true;
        jumpToStep(Number(btn.dataset.heroStep));
      });
    });

    // Reduced-motion manual Play button
    playBtn.addEventListener("click", () => {
      manualPlay = true;
      clearInlineFinishedStyles();
      computeDeskPaths();
      buildTimeline(1);
      desk.classList.remove("is-paused");
      startSyncLoop();
    });

    // Hover lifts & straightens card + highlights connected SVG line
    allCards.forEach((card) => {
      const grp = card.dataset.card;
      if (!grp) return;
      const enter = () => desk.classList.add(`hover-${grp}`);
      const leave = () => desk.classList.remove(`hover-${grp}`);
      card.addEventListener("mouseenter", enter);
      card.addEventListener("mouseleave", leave);
      card.addEventListener("focus", enter);
      card.addEventListener("blur", leave);
    });

    // Subtle mouse parallax (desktop only, respects reduced motion)
    if (els.heroStage) {
      els.heroStage.addEventListener("pointermove", (e) => {
        if (window.innerWidth <= 820 || prefersReducedMotion()) return;
        const rect = els.heroStage.getBoundingClientRect();
        const nx = (e.clientX - rect.left) / rect.width - 0.5;
        const ny = (e.clientY - rect.top) / rect.height - 0.5;
        desk.style.setProperty("--px", `${(nx * 18).toFixed(1)}px`);
        desk.style.setProperty("--py", `${(ny * 14).toFixed(1)}px`);
      });
      els.heroStage.addEventListener("pointerleave", () => {
        desk.style.setProperty("--px", "0px");
        desk.style.setProperty("--py", "0px");
      });
    }

    // Pause when off screen
    if ("IntersectionObserver" in window && els.heroStage) {
      const io = new IntersectionObserver(
        (entries) => {
          isVisible = Boolean(entries[0] && entries[0].isIntersecting);
          if (isVisible) resume();
          else pause();
        },
        { threshold: 0.08 }
      );
      io.observe(els.heroStage);
    }

    // Pause when tab is hidden
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) pause();
      else resume();
    });

    // Recompute SVG connector anchors on resize
    let resizeRaf = null;
    window.addEventListener("resize", () => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        if (appState.screen !== "landing") return;
        const savedTime = anims[0] ? Number(anims[0].currentTime) || 0 : 0;
        computeDeskPaths();
        if (prefersReducedMotion() && !manualPlay) {
          applyFinishedState();
        } else if (anims.length > 0) {
          buildTimeline(prefersReducedMotion() ? 1 : Infinity);
          anims.forEach((a) => { a.currentTime = savedTime; });
          if (isVisible && !document.hidden) resume();
        }
      });
    });

    heroDeskController = { pause, resume, onShow, jumpToStep };
    // Run after layout paint so bounding rects are accurate
    requestAnimationFrame(() => onShow());
  }

  // --- Auth Slide-Over Side Panel (tabs, show/hide pw, strength, inline validation, Esc + focus trap) ---
  function computePasswordStrength(pw) {
    if (!pw) return { score: 0, label: "Use 8 or more characters" };
    let score = 0;
    if (pw.length >= 8) score += 1;
    if (pw.length >= 12) score += 1;
    if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
    if (/\d/.test(pw) || /[^A-Za-z0-9]/.test(pw)) score += 1;
    if (pw.length < 8) return { score: 1, label: "Too short (minimum 8 characters)" };
    const labels = ["", "Weak", "Fair", "Good", "Strong"];
    return { score: Math.min(4, score), label: labels[Math.min(4, score)] };
  }

  function updatePasswordStrengthUI() {
    const isSignup = appState.authMode === "signup";
    els.pwStrengthBox.hidden = !isSignup;
    if (!isSignup) return;
    const { score, label } = computePasswordStrength(els.authPassword.value);
    els.pwStrengthBars.setAttribute("data-score", String(score));
    els.pwStrengthLabel.textContent = label;
  }

  function clearAuthFieldErrors() {
    els.authEmailErr.hidden = true;
    els.authEmailErr.textContent = "";
    els.authEmail.removeAttribute("aria-invalid");
    els.authPwErr.hidden = true;
    els.authPwErr.textContent = "";
    els.authPassword.removeAttribute("aria-invalid");
    els.authError.hidden = true;
    els.authError.textContent = "";
  }

  function setAuthModeUI(mode) {
    appState.authMode = mode;
    const isSignup = mode === "signup";
    els.tabAuthLogin.setAttribute("aria-selected", !isSignup ? "true" : "false");
    els.tabAuthSignup.setAttribute("aria-selected", isSignup ? "true" : "false");
    els.authHeading.textContent = isSignup ? "Create your account" : "Welcome back";
    els.authSubtitle.textContent = isSignup
      ? "Save projects across devices and keep your briefs after every deploy."
      : "Sign in to open your saved project briefs.";
    els.authPassword.setAttribute("autocomplete", isSignup ? "new-password" : "current-password");
    els.authSubmitLabel.textContent = isSignup ? "Create account" : "Log in";
    clearAuthFieldErrors();
    updatePasswordStrengthUI();

    const draft = getGuestDraft();
    const hasDraft = Boolean(draft && (draft.originalText || draft.brief));
    els.guestImportBox.hidden = !hasDraft;
  }

  function openAuth(mode = "login", triggerEl = null) {
    authReturnFocusEl = triggerEl || document.activeElement;
    setAuthModeUI(mode);
    els.authDrawer.hidden = false;
    document.body.style.overflow = "hidden";
    setTimeout(() => els.authEmail.focus(), 40);
  }

  function closeAuth(restoreFocus = true) {
    if (els.authDrawer.hidden) return;
    els.authDrawer.hidden = true;
    document.body.style.overflow = "";
    // Reset password visibility on close for security
    els.authPassword.type = "password";
    els.btnTogglePw.textContent = "Show";
    els.btnTogglePw.setAttribute("aria-label", "Show password");
    els.btnTogglePw.setAttribute("aria-pressed", "false");
    clearAuthFieldErrors();
    if (restoreFocus && authReturnFocusEl && typeof authReturnFocusEl.focus === "function") {
      authReturnFocusEl.focus();
    }
    authReturnFocusEl = null;
  }

  function getAuthFocusable() {
    return Array.from(
      els.authDrawerPanel.querySelectorAll(
        'button:not([disabled]):not([hidden]), input:not([disabled]):not([hidden]), select:not([disabled]):not([hidden]), [tabindex]:not([tabindex="-1"])'
      )
    ).filter((el) => el.offsetParent !== null);
  }

  function validateAuthInputs() {
    clearAuthFieldErrors();
    const email = els.authEmail.value.trim();
    const password = els.authPassword.value;
    let valid = true;

    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      els.authEmailErr.textContent = "Enter a valid email address.";
      els.authEmailErr.hidden = false;
      els.authEmail.setAttribute("aria-invalid", "true");
      if (valid) els.authEmail.focus();
      valid = false;
    }

    if (!password) {
      els.authPwErr.textContent = "Enter your password.";
      els.authPwErr.hidden = false;
      els.authPassword.setAttribute("aria-invalid", "true");
      if (valid) els.authPassword.focus();
      valid = false;
    } else if (appState.authMode === "signup" && password.length < 8) {
      els.authPwErr.textContent = "Password must be at least 8 characters.";
      els.authPwErr.hidden = false;
      els.authPassword.setAttribute("aria-invalid", "true");
      if (valid) els.authPassword.focus();
      valid = false;
    }

    return valid;
  }

  async function handleAuthSubmit(e) {
    e.preventDefault();
    if (!validateAuthInputs()) return;

    const email = els.authEmail.value.trim();
    const password = els.authPassword.value;
    const isSignup = appState.authMode === "signup";

    let guestDraft = null;
    if (!els.guestImportBox.hidden && els.chkImportGuest.checked) {
      const d = getGuestDraft();
      if (d) {
        guestDraft = {
          title: d.title && d.title !== "Untitled project" ? d.title : deriveCleanTitle(d.originalText),
          originalText: d.rawOriginalText || d.originalText || "",
          brief: d.brief
        };
      }
    }

    els.btnAuthSubmit.disabled = true;
    els.authSpinner.hidden = false;
    els.authSubmitLabel.textContent = isSignup ? "Creating account..." : "Logging in...";
    els.btnAuthSubmit.setAttribute("aria-busy", "true");

    try {
      const endpoint = isSignup ? "/api/auth/signup" : "/api/auth/login";
      const { res, data } = await apiFetch(endpoint, {
        method: "POST",
        body: JSON.stringify({ email, password, guest_draft: guestDraft })
      });

      if (!res.ok) {
        els.authError.textContent = data.error || "Authentication failed. Please check your details.";
        els.authError.hidden = false;
        return;
      }

      appState.user = data.user;
      if (data.imported_project) {
        clearGuestDraft();
        showToast(`Moved "${data.imported_project.title}" into your account.`);
      }
      els.authPassword.value = "";
      closeAuth(false);

      if (!appState.user.onboarding_completed) {
        showScreen("onboarding");
      } else if (data.imported_project) {
        await openProject(data.imported_project.id);
      } else {
        await openDashboard();
      }
    } catch (_err) {
      els.authError.textContent = "Network error while contacting server. Please try again.";
      els.authError.hidden = false;
    } finally {
      els.btnAuthSubmit.disabled = false;
      els.authSpinner.hidden = true;
      els.btnAuthSubmit.removeAttribute("aria-busy");
      els.authSubmitLabel.textContent = appState.authMode === "signup" ? "Create account" : "Log in";
    }
  }

  async function handleLogout() {
    await apiFetch("/api/auth/logout", { method: "POST" });
    appState.user = null;
    appState.currentProjectId = null;
    appState.brief = null;
    appState.originalText = "";
    appState.rawOriginalText = "";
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
    loadTermPrefs();
    await openDashboard();
  }

  // --- Dashboard (Status, Open Questions, Next Action) ---
  async function openDashboard() {
    if (appState.user && appState.user.name) {
      els.dashboardGreeting.textContent = `${appState.user.name}'s workspace`;
    } else {
      els.dashboardGreeting.textContent = "Your workspace";
    }
    showScreen("dashboard");
    await loadProjects(els.dashboardSearch.value.trim());
  }

  async function loadProjects(query = "") {
    els.dashboardError.hidden = true;
    if (appState.projects.length === 0) {
      els.dashboardList.innerHTML = `<div class="empty"><strong>Loading projects&hellip;</strong><span>Fetching your saved briefs.</span></div>`;
    }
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
    const n = appState.projects.length;
    els.dashboardCount.textContent = `${n} ${n === 1 ? "project" : "projects"}`;
    els.projTableHead.hidden = n === 0;

    if (n === 0) {
      const empty = document.createElement("div");
      empty.className = "empty";
      const strong = document.createElement("strong");
      strong.textContent = els.dashboardSearch.value.trim() ? "No matching projects" : "No projects yet";
      const span = document.createElement("span");
      span.textContent = els.dashboardSearch.value.trim()
        ? "Try a shorter search term."
        : "Click 'New project' to paste your first client request.";
      empty.append(strong, span);
      list.appendChild(empty);
      return;
    }

    const toneClass = {
      green: "pill-green",
      amber: "pill-amber",
      red: "pill-red",
      neutral: "pill-neutral"
    };

    appState.projects.forEach((p) => {
      const row = document.createElement("article");
      row.className = "proj-row";

      // 1. Project title + updated time
      const titleCell = document.createElement("div");
      titleCell.className = "proj-title-cell";
      const titleBtn = document.createElement("button");
      titleBtn.type = "button";
      titleBtn.className = "proj-title-btn";
      titleBtn.textContent = p.title;
      titleBtn.addEventListener("click", () => openProject(p.id));
      const meta = document.createElement("div");
      meta.className = "proj-meta";
      meta.textContent = p.updated_at
        ? `Updated ${new Date(p.updated_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`
        : "Saved";
      titleCell.append(titleBtn, meta);

      // 2. Status pill (always with text label)
      const statusCell = document.createElement("div");
      const pill = document.createElement("span");
      pill.className = `pill ${toneClass[p.status_tone] || "pill-neutral"}`;
      pill.textContent = p.status || (p.has_brief ? "In review" : "Draft");
      statusCell.appendChild(pill);

      // 3. Open questions count
      const openCell = document.createElement("div");
      openCell.className = "proj-open";
      const openNum = typeof p.open_questions === "number" ? p.open_questions : 0;
      const numStrong = document.createElement("strong");
      numStrong.textContent = String(openNum);
      openCell.append(numStrong, document.createTextNode(openNum === 1 ? " open question" : " open questions"));

      // 4. Next action button (jumps straight to the target step)
      const nextCell = document.createElement("div");
      const nextBtn = document.createElement("button");
      nextBtn.type = "button";
      nextBtn.className = "proj-next";
      nextBtn.textContent = p.next_action || (p.has_brief ? "Open workspace" : "Paste & analyse");
      nextBtn.addEventListener("click", () => openProject(p.id, p.next_step || null));
      nextCell.appendChild(nextBtn);

      // 5. Rename / Delete actions
      const actionsCell = document.createElement("div");
      actionsCell.className = "proj-actions";

      const btnRename = document.createElement("button");
      btnRename.type = "button";
      btnRename.className = "btn btn-ghost btn-sm";
      btnRename.textContent = "Rename";
      btnRename.addEventListener("click", () => {
        pendingRenameProjectId = p.id;
        els.renameInput.value = p.title;
        els.renameModal.hidden = false;
        els.renameInput.focus();
        els.renameInput.select();
      });

      const btnDel = document.createElement("button");
      btnDel.type = "button";
      btnDel.className = "btn btn-ghost btn-sm";
      btnDel.textContent = "Delete";
      btnDel.addEventListener("click", () => {
        pendingDeleteProjectId = p.id;
        els.confirmModalBody.textContent = `"${p.title}" and its brief will be permanently deleted.`;
        els.confirmModal.hidden = false;
        els.btnCancelDelete.focus();
      });

      actionsCell.append(btnRename, btnDel);
      row.append(titleCell, statusCell, openCell, nextCell, actionsCell);
      list.appendChild(row);
    });
  }

  async function openProject(projectId, targetStep = null) {
    const { res, data } = await apiFetch(`/api/projects/${projectId}`);
    if (!res.ok) {
      showToast(data.error || "Could not open project.");
      return;
    }
    const proj = data.project;
    appState.currentProjectId = proj.id;
    appState.projectTitle = proj.title || "Untitled project";
    appState.titleTouched = true;
    const b = proj.brief || {};
    appState.rawOriginalText = proj.original_text || "";
    appState.originalText = b.correctedText || proj.original_text || "";
    appState.analysedSnapshotText = b.analysedSnapshotText || appState.originalText;
    appState.checkedIds = Array.isArray(b.checkedIds) ? b.checkedIds : [];
    appState.brief = Object.keys(b).length > 0 && b.summary ? b : null;
    appState.checkIssues = [];
    appState.ignoredIssueKeys = [];
    appState.checkUndoStack = [];
    appState.activeShare = null;
    loadTermPrefs();

    if (appState.brief) {
      recomputeReadinessLocal();
      appState.step = targetStep && STEPS.includes(targetStep) ? targetStep : "review";
    } else {
      appState.step = "message";
    }
    setSaveIndicator("Saved");
    showScreen("project");
    if (appState.step === "message" || appState.step === "check") {
      scheduleMessageCheck();
    }
  }

  function resetProjectState() {
    appState.currentProjectId = null;
    appState.projectTitle = "Untitled project";
    appState.titleTouched = false;
    appState.originalText = "";
    appState.rawOriginalText = "";
    appState.analysedSnapshotText = "";
    appState.brief = null;
    appState.checkedIds = [];
    appState.checkIssues = [];
    appState.ignoredIssueKeys = [];
    appState.checkUndoStack = [];
    appState.queuedClientQuestions = [];
    appState.selectedIssueIdx = -1;
    appState.reviewFilter = "all";
    appState.projectTerms = [];
    appState.activeShare = null;
    appState.step = "message";
  }

  function createNewSignedInProject() {
    resetProjectState();
    setSaveIndicator("Not saved yet");
    showScreen("project");
    els.textarea.focus();
  }

  function startNewGuestDraft() {
    resetProjectState();
    clearGuestDraft();
    setSaveIndicator("Saved in browser");
    showScreen("project");
    els.textarea.focus();
  }

  // --- Step 01 & Step 02: Editor, Telemetry & Message Check ---
  function updateLiveTelemetry() {
    const text = els.textarea.value || "";
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    els.wordCount.textContent = `${words} ${words === 1 ? "word" : "words"}`;
    els.charCount.textContent = `${text.length.toLocaleString()} / 15,000`;

    const issues = activeCheckIssues();
    if (appState.step === "message" && issues.length > 0) {
      els.issueHint.textContent = `${issues.length} writing ${issues.length === 1 ? "issue" : "issues"} — review`;
      els.issueHint.hidden = false;
    } else {
      els.issueHint.hidden = true;
    }

    els.liveVagueChips.innerHTML = "";
    if (!text.trim()) return;
    const found = [];
    LIVE_VAGUE_REGEXES.forEach((item) => {
      if (item.re.test(text) && !found.includes(item.label)) found.push(item.label);
    });
    found.slice(0, 5).forEach((label) => {
      const chip = document.createElement("span");
      chip.className = "vague-chip";
      chip.textContent = `Vague: ${label}`;
      els.liveVagueChips.appendChild(chip);
    });
  }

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
      if (iss.start > cursor) frag.appendChild(document.createTextNode(text.slice(cursor, iss.start)));
      const mark = document.createElement("mark");
      const kindCls = iss.affects_meaning ? "chk-meaning" : (iss.type === "grammar" ? "chk-grammar" : "chk-spelling");
      const activeCls = idx === appState.selectedIssueIdx ? " chk-active" : "";
      mark.className = `chk-mark ${kindCls}${activeCls}`;
      mark.dataset.issueIdx = String(idx);
      mark.textContent = text.slice(iss.start, iss.end);
      frag.appendChild(mark);
      cursor = iss.end;
    });
    if (cursor < text.length) frag.appendChild(document.createTextNode(text.slice(cursor)));
    backdrop.appendChild(frag);
    backdrop.scrollTop = els.textarea.scrollTop;
  }

  function renderCheckSidePanel() {
    const issues = activeCheckIssues();
    els.checkIssueCount.textContent = String(issues.length);
    els.btnCheckUndo.disabled = appState.checkUndoStack.length === 0;
    const safeCount = issues.filter((i) => i.confidence === "high" && !i.affects_meaning && (i.suggestions || []).length > 0).length;
    els.btnApplySafe.disabled = safeCount === 0;
    els.btnApplySafe.textContent = safeCount > 0 ? `Apply all safe fixes (${safeCount})` : "Apply all safe fixes";

    const list = els.checkIssueList;
    list.innerHTML = "";
    if (issues.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty";
      const strong = document.createElement("strong");
      strong.textContent = els.textarea.value.trim() ? "No issues flagged" : "Nothing to check yet";
      const span = document.createElement("span");
      span.textContent = els.textarea.value.trim()
        ? "Spelling and grammar look clear. Click Analyse request below."
        : "Paste a client request on the left.";
      empty.append(strong, span);
      list.appendChild(empty);
      return;
    }

    issues.forEach((iss, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "issue-item";
      if (idx === appState.selectedIssueIdx) btn.setAttribute("aria-current", "true");

      const badge = document.createElement("span");
      if (iss.affects_meaning) {
        badge.className = "pill pill-amber";
        badge.textContent = "Check with client";
      } else {
        badge.className = "pill pill-neutral";
        badge.textContent = iss.type === "grammar" ? "Grammar" : "Spelling";
      }

      const line = document.createElement("div");
      line.className = "issue-line";
      const del = document.createElement("del");
      del.textContent = iss.original;
      const topSugs = (iss.suggestions || []).filter((s) => s !== "").slice(0, 2).join(" / ");
      const ins = document.createElement("ins");
      ins.textContent = topSugs ? ` -> ${topSugs}` : " -> (remove duplicate)";
      line.append(del, ins);

      const reason = document.createElement("div");
      reason.className = "issue-reason";
      reason.textContent = iss.reason;

      btn.append(badge, line, reason);
      btn.addEventListener("click", () => openSuggestionCard(idx));
      list.appendChild(btn);
    });
  }

  function positionSuggestionCard() {
    const card = els.suggestionCard;
    if (window.innerWidth <= 640) {
      card.classList.add("as-sheet");
      card.style.top = "";
      card.style.left = "";
      return;
    }
    card.classList.remove("as-sheet");
    const activeMark = els.editorBackdrop.querySelector(".chk-mark.chk-active");
    if (!activeMark) {
      card.style.top = "16px";
      card.style.left = "16px";
      return;
    }
    const stageWidth = els.editorStage.clientWidth;
    const rawTop = activeMark.offsetTop - els.textarea.scrollTop + activeMark.offsetHeight + 8;
    const clampedTop = Math.max(12, Math.min(rawTop, els.editorStage.clientHeight - 24));
    const clampedLeft = Math.max(12, Math.min(activeMark.offsetLeft, Math.max(12, stageWidth - 352)));
    card.style.top = `${clampedTop}px`;
    card.style.left = `${clampedLeft}px`;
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
      els.sugTypeBadge.className = "pill pill-amber";
      els.sugTypeBadge.textContent = "Check with client";
    } else {
      els.sugTypeBadge.className = "pill pill-neutral";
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
      b.className = "sug-option";
      b.textContent = s === "" ? "Remove duplicate" : s;
      b.addEventListener("click", () => applySuggestionAt(idx, s));
      els.sugOptions.appendChild(b);
    });

    els.btnSugApply.disabled = sugs.length === 0;
    renderEditorBackdrop();
    renderCheckSidePanel();
    els.suggestionCard.hidden = false;
    positionSuggestionCard();
  }

  function applySuggestionAt(idx, replacement) {
    const issues = activeCheckIssues();
    const iss = issues[idx];
    if (!iss) return;

    const currentText = els.textarea.value;
    if (!appState.rawOriginalText) appState.rawOriginalText = currentText;
    appState.checkUndoStack.push(currentText);

    const before = currentText.slice(0, iss.start);
    const after = currentText.slice(iss.end);
    const nextText = replacement === "" && before.endsWith(" ") && after.startsWith(" ")
      ? before + after.slice(1)
      : before + replacement + after;

    els.textarea.value = nextText;
    appState.originalText = nextText;
    closeSuggestionCard();
    updateLiveTelemetry();
    renderStepperHeader();
    renderStepFooter();
    scheduleAutosave();
    runMessageCheck();
    showToast(`Applied "${replacement || "removed duplicate"}"`, undoMessageFix);
  }

  function applyAllSafeFixes() {
    const safeIssues = activeCheckIssues()
      .filter((i) => i.confidence === "high" && !i.affects_meaning && (i.suggestions || []).length > 0)
      .sort((a, b) => b.start - a.start);
    if (safeIssues.length === 0) return;

    let text = els.textarea.value;
    if (!appState.rawOriginalText) appState.rawOriginalText = text;
    appState.checkUndoStack.push(text);

    safeIssues.forEach((iss) => {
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
    updateLiveTelemetry();
    renderStepperHeader();
    renderStepFooter();
    scheduleAutosave();
    runMessageCheck();
    showToast(`Applied ${safeIssues.length} safe ${safeIssues.length === 1 ? "fix" : "fixes"}.`, undoMessageFix);
  }

  function undoMessageFix() {
    if (appState.checkUndoStack.length === 0) return;
    const prev = appState.checkUndoStack.pop();
    els.textarea.value = prev;
    appState.originalText = prev;
    closeSuggestionCard();
    updateLiveTelemetry();
    renderStepperHeader();
    renderStepFooter();
    scheduleAutosave();
    runMessageCheck();
    showToast("Reverted fix.");
  }

  async function runMessageCheck() {
    const text = els.textarea.value || "";
    if (!text.trim()) {
      appState.checkIssues = [];
      els.externalAiNotice.hidden = true;
      renderEditorBackdrop();
      renderCheckSidePanel();
      updateLiveTelemetry();
      renderStepFooter();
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
      updateLiveTelemetry();
      renderStepFooter();
    } catch (_err) {
      // Non-fatal
    }
  }

  function scheduleMessageCheck() {
    renderEditorBackdrop();
    if (checkDebounceTimer) clearTimeout(checkDebounceTimer);
    checkDebounceTimer = setTimeout(runMessageCheck, 480);
  }

  // --- Live Analysis ---
  function showInputError(msg) {
    els.inputError.hidden = !msg;
    els.inputError.textContent = msg || "";
  }

  function renderStageList(stages) {
    els.processingSteps.innerHTML = "";
    stages.forEach((st) => {
      const li = document.createElement("li");
      li.className = "stage";
      const name = document.createElement("span");
      name.textContent = st.label;
      const status = document.createElement("span");
      status.className = "stage-status";
      status.textContent = st.status;
      li.append(name, status);
      els.processingSteps.appendChild(li);
    });
    els.processing.hidden = false;
  }

  async function handleAnalyse() {
    showInputError("");
    const text = els.textarea.value;
    if (!appState.rawOriginalText) {
      appState.rawOriginalText = text;
    }
    appState.originalText = text;

    if (!appState.titleTouched || !appState.projectTitle || appState.projectTitle === "Untitled project") {
      appState.projectTitle = deriveCleanTitle(text);
      els.projectTitle.value = appState.projectTitle;
    }

    els.btnStepPrimary.disabled = true;
    els.btnStepPrimary.setAttribute("aria-busy", "true");
    renderStageList([
      { label: "Validating client request", status: "Running" },
      { label: "Splitting clauses & checking vague wording", status: "Queued" },
      { label: "Auditing 12 project essentials & exact quotes", status: "Queued" }
    ]);

    try {
      const { res, data } = await apiFetch("/api/analyse", {
        method: "POST",
        body: JSON.stringify({ text, original_text: appState.rawOriginalText })
      });

      if (!res.ok) {
        els.processing.hidden = true;
        showInputError(data.error || "Could not analyse this request.");
        return;
      }

      if (data.meta && Array.isArray(data.meta.steps)) {
        renderStageList(data.meta.steps.map((s) => ({ label: s, status: "Done" })));
      }

      // Preserve user's manual edits on Re-analyse
      if (appState.brief && appState.analysedSnapshotText) {
        const prev = appState.brief;
        if (prev.summary && prev._summaryEdited) {
          data.summary = prev.summary;
          data._summaryEdited = true;
        }
        const prevAnswers = new Map();
        (prev.unclear || []).forEach((u) => { if (u.answer) prevAnswers.set(u.quote || u.requirement, u.answer); });
        (prev.missing || []).forEach((m) => { if (m.answer) prevAnswers.set(m.topic, m.answer); });
        (data.unclear || []).forEach((u) => {
          const a = prevAnswers.get(u.quote || u.requirement);
          if (a) u.answer = a;
        });
        (data.missing || []).forEach((m) => {
          const a = prevAnswers.get(m.topic);
          if (a) m.answer = a;
        });

        const existingQ = new Set((data.questions || []).map((q) => q.text.toLowerCase()));
        (prev.questions || []).forEach((q) => {
          if (String(q.id).startsWith("q-chk-") || String(q.id).startsWith("q-dep-") || String(q.id).startsWith("q-custom-")) {
            if (!existingQ.has(q.text.toLowerCase())) {
              data.questions.push(q);
              existingQ.add(q.text.toLowerCase());
            }
          }
        });
      }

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

      if (appState.user) {
        const briefPayload = Object.assign({}, appState.brief, {
          checkedIds: appState.checkedIds,
          correctedText: appState.originalText,
          analysedSnapshotText: appState.analysedSnapshotText
        });
        if (!appState.currentProjectId) {
          const created = await apiFetch("/api/projects", {
            method: "POST",
            body: JSON.stringify({
              title: appState.projectTitle,
              original_text: appState.rawOriginalText || appState.originalText,
              brief: briefPayload
            })
          });
          if (created.res.ok && created.data.project) {
            appState.currentProjectId = created.data.project.id;
            setSaveIndicator("Saved");
          }
        } else {
          await apiFetch(`/api/projects/${appState.currentProjectId}`, {
            method: "PATCH",
            body: JSON.stringify({
              title: appState.projectTitle,
              original_text: appState.rawOriginalText || appState.originalText,
              brief: briefPayload
            })
          });
          setSaveIndicator("Saved");
        }
      } else {
        saveGuestDraft();
      }

      els.processing.hidden = true;
      await fetchProjectTerms();
      announce("Analysis complete. Showing Step 3 Review.");
      goToStep("review", true);
    } catch (_err) {
      els.processing.hidden = true;
      showInputError("Network error while reaching /api/analyse.");
    } finally {
      els.btnStepPrimary.disabled = false;
      els.btnStepPrimary.removeAttribute("aria-busy");
    }
  }

  // --- Step 03: Review ---
  function animateCounter(el, target) {
    if (!el) return;
    const prev = Number(el.textContent) || 0;
    if (prefersReducedMotion() || prev === target) {
      el.textContent = String(target);
      return;
    }
    const t0 = performance.now();
    function tick(now) {
      const p = Math.min(1, (now - t0) / 200);
      el.textContent = String(Math.round(prev + (target - prev) * p));
      if (p < 1) requestAnimationFrame(tick);
      else {
        el.classList.remove("bump");
        void el.offsetWidth;
        el.classList.add("bump");
      }
    }
    requestAnimationFrame(tick);
  }

  function setLinkedHighlight(itemId, scrollSource = null) {
    document.querySelectorAll(".qmark.is-linked, .req-card.is-linked").forEach((el) => {
      el.classList.remove("is-linked");
    });
    if (!itemId) return;

    const marks = document.querySelectorAll(`.qmark[data-item-id="${CSS.escape(itemId)}"]`);
    marks.forEach((m) => m.classList.add("is-linked"));
    const card = document.querySelector(`.req-card[data-item-id="${CSS.escape(itemId)}"]`);
    if (card) card.classList.add("is-linked");

    if (scrollSource === "from-quote") {
      if (window.innerWidth <= 960) switchReviewMobilePane("req");
      if (card) card.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "nearest" });
    } else if (scrollSource === "from-card") {
      if (window.innerWidth <= 960) switchReviewMobilePane("message");
      if (marks[0]) marks[0].scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "center" });
    }
  }

  function switchReviewMobilePane(pane) {
    appState.reviewMobilePane = pane;
    els.reviewGrid.dataset.pane = pane;
    els.btnPaneMessage.setAttribute("aria-selected", pane === "message" ? "true" : "false");
    els.btnPaneReq.setAttribute("aria-selected", pane === "req" ? "true" : "false");
  }

  function renderOriginalWithHighlights() {
    const container = els.originalHighlighted;
    container.innerHTML = "";
    const showingCorrected = appState.textViewMode === "corrected";
    els.btnViewOriginal.setAttribute("aria-pressed", !showingCorrected ? "true" : "false");
    els.btnViewCorrected.setAttribute("aria-pressed", showingCorrected ? "true" : "false");

    if (showingCorrected) {
      appendTextWithTermHighlights(container, appState.originalText || "");
      return;
    }

    const text = appState.rawOriginalText || appState.originalText || "";
    if (!text || !appState.brief) {
      appendTextWithTermHighlights(container, text);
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
      if (span.start > cursor) appendTextWithTermHighlights(frag, text.slice(cursor, span.start));
      const mark = document.createElement("mark");
      mark.className = `qmark qmark-${span.kind}`;
      mark.dataset.itemId = span.id;
      mark.tabIndex = 0;
      appendTextWithTermHighlights(mark, text.slice(span.start, span.end));
      mark.addEventListener("mouseenter", () => setLinkedHighlight(span.id));
      mark.addEventListener("mouseleave", () => setLinkedHighlight(null));
      mark.addEventListener("click", (ev) => {
        if (ev.target && ev.target.closest && ev.target.closest(".term-inline")) return;
        if (appState.reviewFilter !== "all" && appState.reviewFilter !== span.kind) setReviewFilter("all");
        setLinkedHighlight(span.id, "from-quote");
      });
      mark.addEventListener("keydown", (e) => {
        if (e.target && e.target.closest && e.target.closest(".term-inline")) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          if (appState.reviewFilter !== "all" && appState.reviewFilter !== span.kind) setReviewFilter("all");
          setLinkedHighlight(span.id, "from-quote");
        }
      });
      frag.appendChild(mark);
      cursor = span.end;
    });
    if (cursor < text.length) appendTextWithTermHighlights(frag, text.slice(cursor));
    container.appendChild(frag);
  }

  function autoFitTextarea(el) {
    if (!el || el.tagName !== "TEXTAREA") return;
    el.style.overflowY = "hidden";
    el.style.height = "auto";
    if (el.scrollHeight > 0) {
      el.style.height = `${el.scrollHeight + 2}px`;
    }
  }

  function makeEditableField(label, value, multiline, onChange, opts = {}) {
    const wrap = document.createElement("div");
    if (label) {
      const lbl = document.createElement("label");
      lbl.className = "mini-label";
      lbl.textContent = label;
      wrap.appendChild(lbl);
    }
    const field = document.createElement(multiline ? "textarea" : "input");
    if (!multiline) field.type = "text";
    else field.rows = opts.rows || 2;
    field.className = `field-inline${opts.isTitle ? " is-title" : ""}${opts.isAnswer ? " answer-field" : ""}`;
    field.value = value || "";
    if (opts.placeholder) field.placeholder = opts.placeholder;
    if (opts.ariaLabel) field.setAttribute("aria-label", opts.ariaLabel);
    field.addEventListener("input", (e) => {
      if (multiline) autoFitTextarea(field);
      onChange(e.target.value);
      scheduleAutosave();
    });
    if (multiline) requestAnimationFrame(() => autoFitTextarea(field));
    wrap.appendChild(field);
    return wrap;
  }

  function deleteBriefItem(category, index) {
    const list = appState.brief[category];
    const [removed] = list.splice(index, 1);
    recomputeReadinessLocal();
    scheduleAutosave();
    renderProjectStep(false);

    showToast("Item deleted.", () => {
      appState.brief[category].splice(index, 0, removed);
      recomputeReadinessLocal();
      scheduleAutosave();
      renderProjectStep(false);
      showToast("Item restored.");
    });
  }

  function moveBriefItem(fromCategory, index, toCategory) {
    const [item] = appState.brief[fromCategory].splice(index, 1);
    const idPrefix = toCategory === "confirmed" ? "conf" : (toCategory === "unclear" ? "unc" : "miss");
    const newId = `${idPrefix}-${Date.now().toString(36)}`;

    let converted;
    if (toCategory === "confirmed") {
      converted = {
        id: newId,
        requirement: item.requirement || item.topic || "Confirmed requirement",
        quote: item.quote || ""
      };
    } else if (toCategory === "unclear") {
      converted = {
        id: newId,
        requirement: item.requirement || item.topic || "Needs clarification",
        quote: item.quote || "",
        reason: item.reason || item.why_it_matters || "Moved for client clarification.",
        question: item.question || "Can you clarify the exact scope?"
      };
    } else {
      converted = {
        id: newId,
        topic: item.topic || item.requirement || "Missing detail",
        why_it_matters: item.why_it_matters || item.reason || "Needed before estimating.",
        question: item.question || "Can you share details on this?",
        priority: item.priority || "medium"
      };
    }

    appState.brief[toCategory].unshift(converted);
    appState.lastMovedId = newId;
    recomputeReadinessLocal();
    scheduleAutosave();
    renderReviewStep(false);
    renderStepFooter();
    showToast(`Moved to ${toCategory}.`);
  }

  function setReviewFilter(filter) {
    appState.reviewFilter = filter;
    document.querySelectorAll(".filter-btn[data-filter]").forEach((btn) => {
      btn.setAttribute("aria-pressed", btn.dataset.filter === filter ? "true" : "false");
    });
    document.querySelectorAll(".req-section[data-cat]").forEach((sec) => {
      sec.hidden = filter !== "all" && sec.dataset.cat !== filter;
    });
  }

  function renderReviewStep(animate) {
    const b = appState.brief;
    if (!b) return;

    // Analysis receipt
    els.reviewReceipt.innerHTML = "";
    const meta = b.meta || {};
    const sumEl = document.createElement("summary");
    sumEl.textContent = `How this was extracted (${meta.engine === "llm" ? "LLM + exact-quote check" : "Rule engine"}${meta.elapsed_ms ? ` · ${meta.elapsed_ms} ms` : ""})`;
    els.reviewReceipt.appendChild(sumEl);
    if (Array.isArray(meta.steps)) {
      const ol = document.createElement("ol");
      meta.steps.forEach((st) => {
        const li = document.createElement("li");
        li.textContent = st;
        ol.appendChild(li);
      });
      els.reviewReceipt.appendChild(ol);
    }

    els.summaryInput.value = b.summary || "";
    requestAnimationFrame(() => autoFitTextarea(els.summaryInput));
    renderOriginalWithHighlights();
    switchReviewMobilePane(appState.reviewMobilePane || "req");

    // Confirmed cards
    els.listConfirmed.innerHTML = "";
    if ((b.confirmed || []).length === 0) {
      els.listConfirmed.innerHTML = `<div class="empty"><strong>No confirmed requirements yet</strong>Move an item here once the client confirms it, or add one manually.</div>`;
    } else {
      b.confirmed.forEach((item, idx) => {
        const card = document.createElement("article");
        const moved = appState.lastMovedId === item.id ? " just-moved" : (animate ? " slide-in" : "");
        card.className = `req-card${moved}`;
        card.dataset.kind = "confirmed";
        card.dataset.itemId = item.id;

        const head = document.createElement("div");
        head.className = "card-head";
        const pill = document.createElement("span");
        pill.className = "pill pill-green";
        pill.textContent = "Confirmed";

        const acts = document.createElement("div");
        acts.className = "card-actions";
        const bUnc = document.createElement("button");
        bUnc.type = "button";
        bUnc.className = "act-btn";
        bUnc.textContent = "Move to Unclear";
        bUnc.addEventListener("click", () => moveBriefItem("confirmed", idx, "unclear"));
        const bDel = document.createElement("button");
        bDel.type = "button";
        bDel.className = "act-btn";
        bDel.textContent = "Delete";
        bDel.addEventListener("click", () => deleteBriefItem("confirmed", idx));
        acts.append(bUnc, bDel);
        head.append(pill, acts);
        card.appendChild(head);

        card.appendChild(makeEditableField("", item.requirement, true, (val) => {
          item.requirement = val;
          recomputeReadinessLocal();
        }, { isTitle: true, rows: 2, ariaLabel: "Confirmed requirement" }));

        if (item.quote) {
          const ql = document.createElement("button");
          ql.type = "button";
          ql.className = "quote-link";
          ql.textContent = `"${item.quote}"`;
          ql.addEventListener("click", () => setLinkedHighlight(item.id, "from-card"));
          card.appendChild(ql);
        }

        const termRow = buildCardTermChips([item.requirement, item.quote]);
        if (termRow) card.appendChild(termRow);

        card.addEventListener("mouseenter", () => setLinkedHighlight(item.id));
        card.addEventListener("mouseleave", () => setLinkedHighlight(null));
        els.listConfirmed.appendChild(card);
      });
    }

    // Unclear cards
    els.listUnclear.innerHTML = "";
    if ((b.unclear || []).length === 0) {
      els.listUnclear.innerHTML = `<div class="empty"><strong>No vague wording flagged</strong>All stated items look concrete.</div>`;
    } else {
      b.unclear.forEach((item, idx) => {
        const card = document.createElement("article");
        const moved = appState.lastMovedId === item.id ? " just-moved" : (animate ? " slide-in" : "");
        card.className = `req-card${moved}`;
        card.dataset.kind = "unclear";
        card.dataset.itemId = item.id;

        const head = document.createElement("div");
        head.className = "card-head";
        const badges = document.createElement("div");
        badges.className = "card-badges";
        const pill = document.createElement("span");
        pill.className = "pill pill-amber";
        pill.textContent = "Unclear";
        badges.appendChild(pill);
        if ((item.answer || "").trim()) {
          const resPill = document.createElement("span");
          resPill.className = "pill pill-green";
          resPill.textContent = "Answered";
          badges.appendChild(resPill);
        }

        const acts = document.createElement("div");
        acts.className = "card-actions";
        const bConf = document.createElement("button");
        bConf.type = "button";
        bConf.className = "act-btn";
        bConf.textContent = "Move to Confirmed";
        bConf.addEventListener("click", () => moveBriefItem("unclear", idx, "confirmed"));
        const bMiss = document.createElement("button");
        bMiss.type = "button";
        bMiss.className = "act-btn";
        bMiss.textContent = "Move to Missing";
        bMiss.addEventListener("click", () => moveBriefItem("unclear", idx, "missing"));
        const bDel = document.createElement("button");
        bDel.type = "button";
        bDel.className = "act-btn";
        bDel.textContent = "Delete";
        bDel.addEventListener("click", () => deleteBriefItem("unclear", idx));
        acts.append(bConf, bMiss, bDel);
        head.append(badges, acts);
        card.appendChild(head);

        card.appendChild(makeEditableField("", item.requirement, true, (val) => {
          item.requirement = val;
          recomputeReadinessLocal();
        }, { isTitle: true, rows: 2, ariaLabel: "Unclear requirement" }));

        if (item.quote) {
          const ql = document.createElement("button");
          ql.type = "button";
          ql.className = "quote-link";
          ql.textContent = `"${item.quote}"`;
          ql.addEventListener("click", () => setLinkedHighlight(item.id, "from-card"));
          card.appendChild(ql);
        }

        card.appendChild(makeEditableField("Why it is unclear", item.reason, true, (val) => {
          item.reason = val;
          recomputeReadinessLocal();
        }));
        card.appendChild(makeEditableField("Question for client", item.question, true, (val) => {
          item.question = val;
        }));
        card.appendChild(makeEditableField("Client answer (marks Ready to plan)", item.answer || "", false, (val) => {
          syncAnswerAcrossBrief(item.id, val);
          recomputeReadinessLocal();
          renderStepFooter();
        }, { isAnswer: true, placeholder: "Record client's clarification..." }));

        const termRow = buildCardTermChips([item.requirement, item.reason, item.quote]);
        if (termRow) card.appendChild(termRow);

        card.addEventListener("mouseenter", () => setLinkedHighlight(item.id));
        card.addEventListener("mouseleave", () => setLinkedHighlight(null));
        els.listUnclear.appendChild(card);
      });
    }

    // Missing cards
    els.listMissing.innerHTML = "";
    if ((b.missing || []).length === 0) {
      els.listMissing.innerHTML = `<div class="empty"><strong>All 12 essentials covered</strong>Nothing missing from the audit.</div>`;
    } else {
      b.missing.forEach((item, idx) => {
        const card = document.createElement("article");
        const moved = appState.lastMovedId === item.id ? " just-moved" : (animate ? " slide-in" : "");
        card.className = `req-card${moved}`;
        card.dataset.kind = "missing";
        card.dataset.itemId = item.id;

        const head = document.createElement("div");
        head.className = "card-head";
        const badges = document.createElement("div");
        badges.className = "card-badges";
        const pill = document.createElement("span");
        pill.className = "pill pill-red";
        pill.textContent = "Missing";
        const prio = document.createElement("span");
        prio.className = "prio";
        prio.textContent = `${item.priority || "medium"} priority`;
        badges.append(pill, prio);
        if ((item.answer || "").trim()) {
          const resPill = document.createElement("span");
          resPill.className = "pill pill-green";
          resPill.textContent = "Answered";
          badges.appendChild(resPill);
        }

        const acts = document.createElement("div");
        acts.className = "card-actions";
        const bConf = document.createElement("button");
        bConf.type = "button";
        bConf.className = "act-btn";
        bConf.textContent = "Move to Confirmed";
        bConf.addEventListener("click", () => moveBriefItem("missing", idx, "confirmed"));
        const bDel = document.createElement("button");
        bDel.type = "button";
        bDel.className = "act-btn";
        bDel.textContent = "Delete";
        bDel.addEventListener("click", () => deleteBriefItem("missing", idx));
        acts.append(bConf, bDel);
        head.append(badges, acts);
        card.appendChild(head);

        card.appendChild(makeEditableField("", item.topic, false, (val) => {
          item.topic = val;
          recomputeReadinessLocal();
        }, { isTitle: true, ariaLabel: "Missing topic" }));
        card.appendChild(makeEditableField("Why it matters", item.why_it_matters, true, (val) => {
          item.why_it_matters = val;
          recomputeReadinessLocal();
        }));
        card.appendChild(makeEditableField("Question for client", item.question, true, (val) => {
          item.question = val;
        }));
        card.appendChild(makeEditableField("Client answer (marks Ready to plan)", item.answer || "", false, (val) => {
          syncAnswerAcrossBrief(item.id, val);
          recomputeReadinessLocal();
          renderStepFooter();
        }, { isAnswer: true, placeholder: "Record client's decision..." }));

        const termRow = buildCardTermChips([item.topic, item.why_it_matters]);
        if (termRow) card.appendChild(termRow);

        els.listMissing.appendChild(card);
      });
    }

    appState.lastMovedId = null;

    const cLen = (b.confirmed || []).length;
    const uLen = (b.unclear || []).length;
    const mLen = (b.missing || []).length;
    animateCounter(els.countConfirmed, cLen);
    animateCounter(els.countUnclear, uLen);
    animateCounter(els.countMissing, mLen);
    animateCounter(els.fcountAll, cLen + uLen + mLen);
    animateCounter(els.fcountAllTab, cLen + uLen + mLen);
    setReviewFilter(appState.reviewFilter || "all");
  }

  // --- Step 04: Readiness & Possible Dependencies ---
  function renderReadinessTilesOnly() {
    const counts = (appState.brief && appState.brief.readiness_counts) || { ready: 0, needs_clarification: 0, blocked: 0 };
    els.readinessTiles.innerHTML = "";
    const defs = [
      { cls: "tile-green", pill: "pill-green", label: "Ready to plan", num: counts.ready, sub: "Clear enough to scope" },
      { cls: "tile-amber", pill: "pill-amber", label: "Needs clarification", num: counts.needs_clarification, sub: "Awaiting client detail" },
      { cls: "tile-red", pill: "pill-red", label: "Blocked", num: counts.blocked, sub: "High-priority missing scope" }
    ];
    defs.forEach((d) => {
      const tile = document.createElement("div");
      tile.className = `tile ${d.cls}`;
      const head = document.createElement("div");
      head.className = "tile-head";
      const p = document.createElement("span");
      p.className = `pill ${d.pill}`;
      p.textContent = d.label;
      head.appendChild(p);

      const numWrap = document.createElement("div");
      const num = document.createElement("span");
      num.className = "tile-num";
      num.textContent = String(d.num);
      const sub = document.createElement("span");
      sub.className = "tile-sub";
      sub.textContent = d.sub;
      numWrap.append(num, sub);

      tile.append(head, numWrap);
      els.readinessTiles.appendChild(tile);
    });
  }

  function renderReadinessStep(animate) {
    const b = appState.brief;
    if (!b) return;
    recomputeReadinessLocal();
    renderReadinessTilesOnly();

    // Priority-sorted readiness list with inline resolution
    els.listReadiness.innerHTML = "";
    const items = b.readiness || [];
    if (items.length === 0) {
      els.listReadiness.innerHTML = `<div class="empty"><strong>No items yet</strong>Add or analyse requirements first.</div>`;
    } else {
      const map = {
        blocked: { card: "is-blocked", pill: "pill-red", label: "Blocked" },
        needs_clarification: { card: "is-clarify", pill: "pill-amber", label: "Needs clarification" },
        ready: { card: "is-ready", pill: "pill-green", label: "Ready to plan" }
      };
      items.forEach((item) => {
        const info = map[item.status] || map.needs_clarification;
        const card = document.createElement("article");
        card.className = `ready-card ${info.card}${animate ? " slide-in" : ""}`;

        const head = document.createElement("div");
        head.className = "card-head";
        const badges = document.createElement("div");
        badges.className = "card-badges";
        const pill = document.createElement("span");
        pill.className = `pill ${info.pill}`;
        pill.textContent = info.label;
        const prio = document.createElement("span");
        prio.className = "prio";
        prio.textContent = `${item.priority} priority`;
        badges.append(pill, prio);
        head.appendChild(badges);

        const title = document.createElement("strong");
        title.className = "ready-title";
        title.textContent = item.title;

        card.append(head, title);

        if (item.blocker) {
          const blk = document.createElement("p");
          blk.className = "ready-blocker";
          blk.textContent = `Blocker: ${item.blocker}`;
          card.appendChild(blk);
        }

        if (item.category === "unclear" || item.category === "missing") {
          card.appendChild(makeEditableField(
            item.status === "ready" ? "Recorded answer" : "Resolve inline",
            item.answer || "",
            false,
            (val) => {
              syncAnswerAcrossBrief(item.source_id, val);
              recomputeReadinessLocal();
              renderReadinessTilesOnly();
              renderStepFooter();
            },
            { isAnswer: true, placeholder: "Type client's answer to unblock..." }
          ));
        }

        els.listReadiness.appendChild(card);
      });
    }

    // Possible Dependencies
    const deps = (b.dependencies || []).filter((d) => d.status !== "dismissed");
    animateCounter(els.countDependencies, deps.length);
    els.listDependencies.innerHTML = "";
    if (deps.length === 0) {
      els.listDependencies.innerHTML = `<div class="empty"><strong>No pending dependencies</strong>All suggested supporting features were handled.</div>`;
    } else {
      deps.forEach((dep) => {
        const card = document.createElement("article");
        const stCls = dep.status === "accepted" ? " is-accepted" : (dep.status === "ask_client" ? " is-ask" : "");
        card.className = `dep-card${stCls}${animate ? " slide-in" : ""}`;

        const head = document.createElement("div");
        head.className = "card-head";
        const badges = document.createElement("div");
        badges.className = "card-badges";
        const posTag = document.createElement("span");
        posTag.className = "pill pill-neutral";
        posTag.textContent = dep.label || "Possible";
        badges.appendChild(posTag);

        if (dep.status === "accepted") {
          const p = document.createElement("span");
          p.className = "pill pill-green";
          p.textContent = "Accepted";
          badges.appendChild(p);
        } else if (dep.status === "ask_client") {
          const p = document.createElement("span");
          p.className = "pill pill-amber";
          p.textContent = "Ask client";
          badges.appendChild(p);
        }

        const from = document.createElement("span");
        from.className = "dep-from";
        from.textContent = `For: ${dep.feature}`;
        head.append(badges, from);

        const title = document.createElement("strong");
        title.className = "dep-title";
        title.textContent = dep.supporting_feature;

        const reason = document.createElement("p");
        reason.className = "dep-reason";
        reason.textContent = dep.reason;

        const acts = document.createElement("div");
        acts.className = "card-actions";

        const btnAcc = document.createElement("button");
        btnAcc.type = "button";
        btnAcc.className = `act-btn${dep.status === "accepted" ? " is-on" : ""}`;
        btnAcc.textContent = "Accept";
        btnAcc.addEventListener("click", () => {
          dep.status = "accepted";
          recomputeReadinessLocal();
          scheduleAutosave();
          renderReadinessStep(false);
          renderStepFooter();
          showToast(`Accepted dependency: ${dep.supporting_feature}`);
        });

        const btnAsk = document.createElement("button");
        btnAsk.type = "button";
        btnAsk.className = `act-btn${dep.status === "ask_client" ? " is-on" : ""}`;
        btnAsk.textContent = "Ask client";
        btnAsk.addEventListener("click", () => {
          dep.status = "ask_client";
          if (dep.question && !(b.questions || []).some((q) => q.text === dep.question)) {
            b.questions.push({
              id: `q-dep-${Date.now().toString(36)}`,
              text: dep.question,
              priority: "medium",
              linked_item_id: dep.id
            });
          }
          recomputeReadinessLocal();
          scheduleAutosave();
          renderReadinessStep(false);
          renderStepFooter();
          showToast("Added to client questions.");
        });

        const btnDis = document.createElement("button");
        btnDis.type = "button";
        btnDis.className = "act-btn";
        btnDis.textContent = "Dismiss";
        btnDis.addEventListener("click", () => {
          dep.status = "dismissed";
          recomputeReadinessLocal();
          scheduleAutosave();
          renderReadinessStep(false);
          renderStepFooter();
          showToast("Dependency dismissed.", () => {
            dep.status = "pending";
            recomputeReadinessLocal();
            scheduleAutosave();
            renderReadinessStep(false);
            renderStepFooter();
          });
        });

        acts.append(btnAcc, btnAsk, btnDis);
        card.append(head, title, reason, acts);
        const depTerms = buildCardTermChips([dep.supporting_feature, dep.reason, dep.feature]);
        if (depTerms) card.appendChild(depTerms);
        els.listDependencies.appendChild(card);
      });
    }
  }

  // --- Step 05: Questions & Checklist ---
  function updateQuestionsHeaderCounts() {
    const b = appState.brief;
    if (!b) return;
    const qs = b.questions || [];
    const answered = qs.filter((q) => (q.answer || "").trim()).length;
    els.questionsProgress.textContent = `${answered} of ${qs.length} questions answered · Copy and send the unanswered ones to your client.`;
    animateCounter(els.countQuestions, qs.length);

    const chks = b.checklist || [];
    const done = chks.filter((c) => appState.checkedIds.includes(c.id)).length;
    els.checklistProgress.textContent = `${done} / ${chks.length} done`;
  }

  function renderQuestionsStep(animate) {
    const b = appState.brief;
    if (!b) return;

    // Sync any answers already entered in Review/Readiness into linked questions
    const answerBySource = new Map();
    (b.unclear || []).forEach((u) => { if ((u.answer || "").trim()) answerBySource.set(u.id, u.answer.trim()); });
    (b.missing || []).forEach((m) => { if ((m.answer || "").trim()) answerBySource.set(m.id, m.answer.trim()); });
    (b.questions || []).forEach((q) => {
      if (!q.answer && q.linked_item_id && answerBySource.has(q.linked_item_id)) {
        q.answer = answerBySource.get(q.linked_item_id);
      }
    });

    updateQuestionsHeaderCounts();

    els.listQuestions.innerHTML = "";
    if ((b.questions || []).length === 0) {
      els.listQuestions.innerHTML = `<div class="empty"><strong>No client questions</strong>Add a question manually if anything still needs sign-off.</div>`;
    } else {
      b.questions.forEach((item, idx) => {
        const hasAns = Boolean((item.answer || "").trim());
        const card = document.createElement("article");
        card.className = `q-card${hasAns ? " is-answered" : ""}${animate ? " slide-in" : ""}`;

        const head = document.createElement("div");
        head.className = "card-head";
        const badges = document.createElement("div");
        badges.className = "card-badges";
        const num = document.createElement("span");
        num.className = "q-num";
        num.textContent = `Q${String(idx + 1).padStart(2, "0")}`;
        const prio = document.createElement("span");
        prio.className = "prio";
        prio.textContent = `${item.priority || "medium"} priority`;
        badges.append(num, prio);
        if (hasAns) {
          const p = document.createElement("span");
          p.className = "pill pill-green";
          p.textContent = "Answered";
          badges.appendChild(p);
        }

        const btnDel = document.createElement("button");
        btnDel.type = "button";
        btnDel.className = "act-btn";
        btnDel.textContent = "Delete";
        btnDel.addEventListener("click", () => deleteBriefItem("questions", idx));

        head.append(badges, btnDel);
        card.appendChild(head);

        card.appendChild(makeEditableField("", item.text, true, (val) => {
          item.text = val;
        }, { ariaLabel: `Question ${idx + 1}` }));

        card.appendChild(makeEditableField("Client's reply (optional)", item.answer || "", false, (val) => {
          item.answer = val;
          if (item.linked_item_id) syncAnswerAcrossBrief(item.linked_item_id, val);
          recomputeReadinessLocal();
          card.classList.toggle("is-answered", Boolean(val.trim()));
          updateQuestionsHeaderCounts();
          renderStepFooter();
        }, { isAnswer: true, placeholder: "Paste answer here once client replies..." }));

        els.listQuestions.appendChild(card);
      });
    }

    // Checklist
    els.listChecklist.innerHTML = "";
    if ((b.checklist || []).length === 0) {
      els.listChecklist.innerHTML = `<div class="empty"><strong>No checklist tasks</strong>Add pre-build tasks here.</div>`;
    } else {
      b.checklist.forEach((item, idx) => {
        const isDone = appState.checkedIds.includes(item.id);
        const row = document.createElement("div");
        row.className = `check-item${isDone ? " is-done" : ""}`;

        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = isDone;
        cb.setAttribute("aria-label", `Mark task done: ${item.task}`);
        cb.addEventListener("change", () => {
          if (cb.checked) {
            if (!appState.checkedIds.includes(item.id)) appState.checkedIds.push(item.id);
          } else {
            appState.checkedIds = appState.checkedIds.filter((id) => id !== item.id);
          }
          row.classList.toggle("is-done", cb.checked);
          updateQuestionsHeaderCounts();
          scheduleAutosave();
        });

        const field = document.createElement("input");
        field.type = "text";
        field.className = "field-inline";
        field.value = item.task || "";
        field.setAttribute("aria-label", "Checklist task");
        field.addEventListener("input", (e) => {
          item.task = e.target.value;
          scheduleAutosave();
        });

        const btnDel = document.createElement("button");
        btnDel.type = "button";
        btnDel.className = "act-btn";
        btnDel.textContent = "Delete";
        btnDel.addEventListener("click", () => deleteBriefItem("checklist", idx));

        row.append(cb, field, btnDel);
        els.listChecklist.appendChild(row);
        const chkTerms = buildCardTermChips([item.task]);
        if (chkTerms) {
          chkTerms.style.gridColumn = "2 / -1";
          chkTerms.style.marginTop = "2px";
          row.appendChild(chkTerms);
        }
      });
    }
  }

  // --- Step 06: Structured Project Brief Document ---
  function renderBriefStep() {
    const doc = els.briefDoc;
    const b = appState.brief;
    if (!b) return;
    doc.innerHTML = "";
    recomputeReadinessLocal();
    const rc = b.readiness_counts || { ready: 0, needs_clarification: 0, blocked: 0 };

    const kicker = document.createElement("p");
    kicker.className = "doc-kicker";
    kicker.textContent = "BriefReady · Project Brief";

    const title = document.createElement("h2");
    title.className = "doc-title";
    title.textContent = appState.projectTitle || "Untitled project";

    const meta = document.createElement("div");
    meta.className = "doc-meta";
    meta.textContent = `${rc.ready} ready to plan · ${rc.needs_clarification} need clarification · ${rc.blocked} blocked`;

    doc.append(kicker, title, meta);

    // 01 Overview (editable inline)
    const secOver = document.createElement("section");
    secOver.className = "doc-section";
    const hOver = document.createElement("div");
    hOver.className = "doc-section-head";
    hOver.innerHTML = `<h3><span class="doc-num">01</span> Overview</h3>`;
    const overInput = document.createElement("textarea");
    overInput.className = "field-inline doc-overview";
    overInput.rows = 3;
    overInput.setAttribute("aria-label", "Brief overview");
    overInput.value = b.summary || "";
    overInput.addEventListener("input", (e) => {
      b.summary = e.target.value;
      b._summaryEdited = true;
      scheduleAutosave();
    });
    secOver.append(hOver, overInput);
    doc.appendChild(secOver);

    const makeDocSection = (num, heading, editStep, buildContent) => {
      const sec = document.createElement("section");
      sec.className = "doc-section";
      const head = document.createElement("div");
      head.className = "doc-section-head";
      const h3 = document.createElement("h3");
      const nSpan = document.createElement("span");
      nSpan.className = "doc-num";
      nSpan.textContent = num;
      h3.append(nSpan, document.createTextNode(` ${heading}`));
      head.appendChild(h3);

      if (editStep) {
        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn btn-link btn-sm no-print";
        editBtn.textContent = "Edit section";
        editBtn.addEventListener("click", () => goToStep(editStep));
        head.appendChild(editBtn);
      }
      sec.appendChild(head);
      buildContent(sec);
      doc.appendChild(sec);
    };

    // 02 Confirmed Scope
    makeDocSection("02", "Confirmed scope", "review", (sec) => {
      const items = b.confirmed || [];
      if (items.length === 0) {
        const p = document.createElement("p");
        p.className = "doc-empty";
        p.textContent = "No confirmed requirements yet.";
        sec.appendChild(p);
        return;
      }
      const ul = document.createElement("ul");
      items.forEach((c) => {
        const li = document.createElement("li");
        appendTextWithTermHighlights(li, c.requirement);
        if (c.quote) {
          const q = document.createElement("span");
          q.className = "doc-quote";
          q.textContent = ` — "${c.quote}"`;
          li.appendChild(q);
        }
        ul.appendChild(li);
      });
      sec.appendChild(ul);
    });

    // 03 Open Points & Clarifications
    makeDocSection("03", "Open points & clarifications", "review", (sec) => {
      const uList = b.unclear || [];
      const mList = b.missing || [];
      if (uList.length === 0 && mList.length === 0) {
        const p = document.createElement("p");
        p.className = "doc-empty";
        p.textContent = "No open points remaining.";
        sec.appendChild(p);
        return;
      }
      const ul = document.createElement("ul");
      uList.forEach((u) => {
        const li = document.createElement("li");
        li.appendChild(document.createTextNode(`[Unclear] ${u.requirement} — ${u.reason}`));
        if ((u.answer || "").trim()) {
          const ans = document.createElement("div");
          ans.className = "doc-answer";
          ans.textContent = `Client answer: ${u.answer.trim()}`;
          li.appendChild(ans);
        }
        ul.appendChild(li);
      });
      mList.forEach((m) => {
        const li = document.createElement("li");
        li.appendChild(document.createTextNode(`[Missing · ${(m.priority || "medium").toUpperCase()}] ${m.topic}: ${m.question}`));
        if ((m.answer || "").trim()) {
          const ans = document.createElement("div");
          ans.className = "doc-answer";
          ans.textContent = `Client answer: ${m.answer.trim()}`;
          li.appendChild(ans);
        }
        ul.appendChild(li);
      });
      sec.appendChild(ul);
    });

    // 04 Accepted Dependencies
    makeDocSection("04", "Dependencies", "readiness", (sec) => {
      const accepted = (b.dependencies || []).filter((d) => d.status === "accepted");
      if (accepted.length === 0) {
        const p = document.createElement("p");
        p.className = "doc-empty";
        p.textContent = "No supporting dependencies accepted into scope yet.";
        sec.appendChild(p);
        return;
      }
      const ul = document.createElement("ul");
      accepted.forEach((d) => {
        const li = document.createElement("li");
        appendTextWithTermHighlights(li, `${d.supporting_feature} (supports ${d.feature})`);
        ul.appendChild(li);
      });
      sec.appendChild(ul);
    });

    // 05 Checklist
    makeDocSection("05", "Pre-build checklist", "questions", (sec) => {
      const chks = b.checklist || [];
      if (chks.length === 0) {
        const p = document.createElement("p");
        p.className = "doc-empty";
        p.textContent = "No checklist tasks.";
        sec.appendChild(p);
        return;
      }
      const ul = document.createElement("ul");
      chks.forEach((c) => {
        const li = document.createElement("li");
        appendTextWithTermHighlights(li, `${appState.checkedIds.includes(c.id) ? "[x]" : "[ ]"} ${c.task}`);
        ul.appendChild(li);
      });
      sec.appendChild(ul);
    });

    // 06 Client Questions
    makeDocSection("06", "Client questions", "questions", (sec) => {
      const qs = b.questions || [];
      if (qs.length === 0) {
        const p = document.createElement("p");
        p.className = "doc-empty";
        p.textContent = "No open client questions.";
        sec.appendChild(p);
        return;
      }
      const ol = document.createElement("ol");
      qs.forEach((q) => {
        const li = document.createElement("li");
        appendTextWithTermHighlights(li, q.text);
        if ((q.answer || "").trim()) {
          const ans = document.createElement("div");
          ans.className = "doc-answer";
          ans.textContent = `Answered: ${q.answer.trim()}`;
          li.appendChild(ans);
        }
        ol.appendChild(li);
      });
      sec.appendChild(ol);
    });

    renderReviewStatusHeader();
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
    else b.questions.forEach((q, i) => lines.push(`${i + 1}. ${q.text}${q.answer ? ` (Answer: ${q.answer})` : ""}`));
    return lines.join("\n");
  }

  function buildClientQuestionsText() {
    const allQs = (appState.brief && appState.brief.questions) || [];
    const unanswered = allQs.filter((q) => !(q.answer || "").trim());
    const qs = unanswered.length > 0 ? unanswered : allQs;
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

  // =========================================================================
  // Phase 4 Part A: Personalised Technical Term Help (Local Glossary + Prefs)
  // =========================================================================
  function scheduleTermsRefresh() {
    if (termsDebounceTimer) clearTimeout(termsDebounceTimer);
    termsDebounceTimer = setTimeout(() => {
      fetchProjectTerms();
    }, 360);
  }

  async function fetchProjectTerms() {
    const text = appState.rawOriginalText || appState.originalText || (els.textarea && els.textarea.value) || "";
    if (!text.trim() && !appState.brief) {
      appState.projectTerms = [];
      updateTermsHeaderUI();
      return;
    }
    try {
      const { res, data } = await apiFetch("/api/terms", {
        method: "POST",
        body: JSON.stringify({
          text,
          brief: appState.brief,
          level: appState.termLevel,
          known_terms: appState.knownTerms
        })
      });
      if (!res.ok) return;
      appState.projectTerms = Array.isArray(data.terms) ? data.terms : [];
      if (data.level) appState.termLevel = data.level;
      if (data.glossary_size) appState.glossarySize = data.glossary_size;
      updateTermsHeaderUI();
      if (!els.termsDrawer.hidden) renderTermsDrawerList();
      if (appState.step === "review") renderOriginalWithHighlights();
    } catch (_err) {
      // Offline/non-fatal
    }
  }

  function updateTermsHeaderUI() {
    const terms = appState.projectTerms || [];
    const activeCount = terms.filter((t) => t.auto_mark).length;
    els.termsCountBadge.textContent = String(activeCount || terms.length);
    if (els.glossaryTotalCount) els.glossaryTotalCount.textContent = String(appState.glossarySize || 87);
    document.querySelectorAll("[data-term-level]").forEach((btn) => {
      btn.setAttribute("aria-pressed", btn.dataset.termLevel === appState.termLevel ? "true" : "false");
    });
  }

  function escapeRegExp(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function getAutoMarkedTermMatchers() {
    const autoTerms = (appState.projectTerms || []).filter((t) => t.auto_mark);
    if (autoTerms.length === 0) return { regex: null, map: new Map() };
    const formMap = new Map();
    const forms = [];
    autoTerms.forEach((t) => {
      const candidates = [t.term].concat(Array.isArray(t.matched_forms) ? t.matched_forms : [], Array.isArray(t.aliases) ? t.aliases : []);
      candidates.forEach((c) => {
        const key = String(c || "").trim().toLowerCase();
        if (key && !formMap.has(key)) {
          formMap.set(key, t);
          forms.push(c);
        }
      });
    });
    forms.sort((a, b) => b.length - a.length);
    if (forms.length === 0) return { regex: null, map: formMap };
    const pattern = `(?<![A-Za-z0-9])(${forms.map(escapeRegExp).join("|")})(?![A-Za-z0-9])`;
    try {
      return { regex: new RegExp(pattern, "gi"), map: formMap };
    } catch (_e) {
      return { regex: null, map: formMap };
    }
  }

  function appendTextWithTermHighlights(parent, rawText) {
    const text = String(rawText || "");
    if (!text) return;
    const { regex, map } = getAutoMarkedTermMatchers();
    if (!regex) {
      parent.appendChild(document.createTextNode(text));
      return;
    }
    let lastIndex = 0;
    let match;
    while ((match = regex.exec(text)) !== null) {
      const matchedStr = match[0];
      const start = match.index;
      const termObj = map.get(matchedStr.toLowerCase());
      if (!termObj) continue;
      if (start > lastIndex) {
        parent.appendChild(document.createTextNode(text.slice(lastIndex, start)));
      }
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "term-inline";
      btn.textContent = matchedStr;
      btn.setAttribute("aria-label", `Explain technical term: ${termObj.term}`);
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        openTermCard(termObj, btn);
      });
      parent.appendChild(btn);
      lastIndex = start + matchedStr.length;
    }
    if (lastIndex < text.length) {
      parent.appendChild(document.createTextNode(text.slice(lastIndex)));
    }
  }

  function buildCardTermChips(textList) {
    const blob = (textList || []).filter(Boolean).join(" \n ");
    if (!blob.trim()) return null;
    const autoTerms = (appState.projectTerms || []).filter((t) => t.auto_mark);
    if (autoTerms.length === 0) return null;

    const hits = [];
    autoTerms.forEach((t) => {
      const candidates = [t.term].concat(Array.isArray(t.matched_forms) ? t.matched_forms : [], Array.isArray(t.aliases) ? t.aliases : []);
      for (const c of candidates) {
        if (!c) continue;
        const re = new RegExp(`(?:^|[^A-Za-z0-9])${escapeRegExp(c)}(?![A-Za-z0-9])`, "i");
        if (re.test(blob)) {
          hits.push(t);
          break;
        }
      }
    });
    if (hits.length === 0) return null;

    const row = document.createElement("div");
    row.className = "term-chips-row no-print";
    const lbl = document.createElement("span");
    lbl.className = "term-chips-label";
    lbl.textContent = "Terms";
    row.appendChild(lbl);

    hits.slice(0, 4).forEach((t) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "term-chip-btn";
      chip.textContent = t.term;
      chip.addEventListener("click", (ev) => {
        ev.stopPropagation();
        openTermCard(t, chip);
      });
      row.appendChild(chip);
    });
    return row;
  }

  function positionTermCard(anchorEl) {
    const card = els.termCard;
    if (window.innerWidth <= 640 || !anchorEl) {
      card.style.top = "";
      card.style.left = "";
      return;
    }
    const rect = anchorEl.getBoundingClientRect();
    const cardW = 356;
    const cardH = card.offsetHeight || 270;
    let top = rect.bottom + 8;
    if (top + cardH > window.innerHeight - 16) {
      top = Math.max(12, rect.top - cardH - 8);
    }
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - cardW - 16));
    card.style.top = `${top}px`;
    card.style.left = `${left}px`;
  }

  function populateTermCard(termObj) {
    const lvl = appState.termLevel || "beginner";
    const levelLabels = { beginner: "Beginner", intermediate: "Intermediate", confident: "Confident" };
    els.termCardTitle.textContent = termObj.term;
    els.termCardLevel.textContent = levelLabels[lvl] || "Beginner";
    els.termCardSkillTag.hidden = !termObj.is_user_skill;
    els.termCardPlain.textContent = (termObj.plain && termObj.plain[lvl]) || termObj.active_explanation || "";

    if (termObj.ai_written && termObj.ai_context) {
      els.termCardWhy.textContent = termObj.ai_context;
      els.termCardAiBadge.hidden = false;
    } else {
      els.termCardWhy.textContent = termObj.why_it_matters || "";
      els.termCardAiBadge.hidden = true;
    }

    els.termCardQuestion.textContent = termObj.client_question || "";
    els.btnTermSimpler.disabled = lvl === "beginner";
    els.btnTermSimpler.textContent = lvl === "beginner" ? "Simplest level" : "Explain simpler";
    els.btnTermKnow.textContent = termObj.is_known ? "Known" : "I know this";
    els.btnTermKnow.disabled = Boolean(termObj.is_known);
  }

  function openTermCard(termObj, anchorEl = null) {
    appState.activeTermObj = termObj;
    appState.activeTermAnchor = anchorEl;
    populateTermCard(termObj);
    els.termCard.hidden = false;
    positionTermCard(anchorEl);
  }

  function closeTermCard() {
    els.termCard.hidden = true;
    appState.activeTermObj = null;
    appState.activeTermAnchor = null;
  }

  async function handleExplainSimpler() {
    const order = ["confident", "intermediate", "beginner"];
    const idx = order.indexOf(appState.termLevel);
    if (idx === -1 || idx >= order.length - 1) return;
    appState.termLevel = order[idx + 1];
    updateTermsHeaderUI();
    if (appState.activeTermObj) populateTermCard(appState.activeTermObj);
    if (!els.termsDrawer.hidden) renderTermsDrawerList();
    await persistTermPrefs();
    showToast(`Switched explanations to ${appState.termLevel}.`);
  }

  async function handleMarkTermKnown(termName) {
    const target = String(termName || (appState.activeTermObj && appState.activeTermObj.term) || "").trim();
    if (!target) return;
    if (!appState.knownTerms.some((k) => k.toLowerCase() === target.toLowerCase())) {
      appState.knownTerms.push(target);
    }
    (appState.projectTerms || []).forEach((t) => {
      if (t.term.toLowerCase() === target.toLowerCase()) {
        t.is_known = true;
        t.auto_mark = false;
      }
    });
    closeTermCard();
    updateTermsHeaderUI();
    renderProjectStep(false);
    if (!els.termsDrawer.hidden) renderTermsDrawerList();
    await persistTermPrefs();

    showToast(`Got it — won't highlight "${target}".`, async () => {
      appState.knownTerms = appState.knownTerms.filter((k) => k.toLowerCase() !== target.toLowerCase());
      await persistTermPrefs();
      await fetchProjectTerms();
      renderProjectStep(false);
      showToast(`Restored highlights for "${target}".`);
    });
  }

  function openTermsDrawer(triggerEl = null) {
    drawerReturnFocusEl = triggerEl || document.activeElement;
    closeTermCard();
    updateTermsHeaderUI();
    renderTermsDrawerList();
    els.termsDrawer.hidden = false;
    document.body.style.overflow = "hidden";
    setTimeout(() => els.btnTermsClose.focus(), 40);
  }

  function closeTermsDrawer() {
    if (els.termsDrawer.hidden) return;
    els.termsDrawer.hidden = true;
    document.body.style.overflow = "";
    if (drawerReturnFocusEl && typeof drawerReturnFocusEl.focus === "function") {
      drawerReturnFocusEl.focus();
    }
    drawerReturnFocusEl = null;
  }

  function renderTermsDrawerList() {
    const list = els.termsDrawerList;
    list.innerHTML = "";
    const showAll = Boolean(els.chkShowKnownTerms.checked);
    const terms = (appState.projectTerms || []).filter((t) => showAll || t.auto_mark);

    if (terms.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty";
      const st = document.createElement("strong");
      st.textContent = (appState.projectTerms || []).length > 0
        ? "All detected terms match your skills or known list"
        : "No technical terms detected yet";
      const sp = document.createElement("span");
      sp.textContent = (appState.projectTerms || []).length > 0
        ? "Tick the box above to view terms from your own skills on request."
        : "Paste or analyse a project request to see plain-language explanations.";
      empty.append(st, sp);
      list.appendChild(empty);
      return;
    }

    const lvl = appState.termLevel || "beginner";
    terms.forEach((t) => {
      const item = document.createElement("article");
      item.className = `drawer-term-item${!t.auto_mark ? " is-muted-term" : ""}`;

      const head = document.createElement("div");
      head.className = "card-head";
      const badges = document.createElement("div");
      badges.className = "card-badges";
      const title = document.createElement("strong");
      title.textContent = t.term;
      badges.appendChild(title);
      if (t.is_user_skill) {
        const sk = document.createElement("span");
        sk.className = "tag";
        sk.textContent = "In your skills";
        badges.appendChild(sk);
      } else if (t.is_known) {
        const kn = document.createElement("span");
        kn.className = "tag";
        kn.textContent = "Known";
        badges.appendChild(kn);
      }

      const acts = document.createElement("div");
      acts.className = "card-actions";
      if (t.is_known) {
        const bRestore = document.createElement("button");
        bRestore.type = "button";
        bRestore.className = "act-btn";
        bRestore.textContent = "Highlight again";
        bRestore.addEventListener("click", async () => {
          appState.knownTerms = appState.knownTerms.filter((k) => k.toLowerCase() !== t.term.toLowerCase());
          await persistTermPrefs();
          await fetchProjectTerms();
          renderProjectStep(false);
          renderTermsDrawerList();
        });
        acts.appendChild(bRestore);
      } else if (!t.is_user_skill) {
        const bKnow = document.createElement("button");
        bKnow.type = "button";
        bKnow.className = "act-btn";
        bKnow.textContent = "I know this";
        bKnow.addEventListener("click", () => handleMarkTermKnown(t.term));
        acts.appendChild(bKnow);
      }
      head.append(badges, acts);

      const plain = document.createElement("p");
      plain.className = "term-card-copy";
      plain.textContent = (t.plain && t.plain[lvl]) || t.active_explanation || "";

      const why = document.createElement("p");
      why.className = "muted small";
      why.textContent = `Why it matters: ${(t.ai_written && t.ai_context) ? `${t.ai_context} (AI-written)` : t.why_it_matters}`;

      const foot = document.createElement("div");
      foot.className = "card-actions";
      const bAsk = document.createElement("button");
      bAsk.type = "button";
      bAsk.className = "act-btn";
      bAsk.textContent = "+ Ask client";
      bAsk.addEventListener("click", () => addGlossaryQuestionToBrief(t));
      foot.appendChild(bAsk);

      item.append(head, plain, why, foot);
      list.appendChild(item);
    });
  }

  function addGlossaryQuestionToBrief(termObj) {
    if (!termObj || !termObj.client_question) return;
    const qText = termObj.client_question;
    if (appState.brief && Array.isArray(appState.brief.questions)) {
      if (appState.brief.questions.some((q) => q.text.toLowerCase() === qText.toLowerCase())) {
        showToast("Question is already in your client list.");
        return;
      }
      appState.brief.questions.push({
        id: `q-term-${Date.now().toString(36)}`,
        text: qText,
        priority: "medium",
        linked_item_id: ""
      });
      scheduleAutosave();
      if (appState.step === "questions" || appState.step === "brief") renderProjectStep(false);
      else renderStepFooter();
      showToast(`Added "${termObj.term}" question to client questions.`);
    } else {
      if (!appState.queuedClientQuestions.includes(qText)) {
        appState.queuedClientQuestions.push(qText);
      }
      showToast("Queued question for your brief.");
    }
  }

  // =========================================================================
  // Phase 4 Part B: Private Client Review Link, Replies Inbox & Versioning
  // =========================================================================
  function renderReviewStatusHeader() {
    if (!appState.brief) {
      els.projectReviewPill.textContent = "Draft · v1";
      els.projectReviewPill.className = "pill pill-neutral";
      els.versionBanner.hidden = true;
      els.sharePendingBadge.hidden = true;
      return;
    }

    const rs = getReviewState();
    const share = appState.activeShare;
    const ver = Number(rs.version || (share && share.version) || 1);
    const status = rs.status || (share && !share.revoked ? share.status : "Draft") || "Draft";

    const pillTone = status === "Approved"
      ? "pill-green"
      : (status === "Changes requested" || rs.needs_reapproval ? "pill-amber" : "pill-neutral");

    els.projectReviewPill.className = `pill ${pillTone}`;
    els.projectReviewPill.textContent = `${status} · v${ver}`;

    if (els.briefSharePill) {
      els.briefSharePill.className = `pill ${pillTone}`;
      els.briefSharePill.textContent = `${status} · v${ver}`;
    }

    const pendingCount = share && !share.revoked ? Number(share.pending_replies_count || 0) : 0;
    if (pendingCount > 0) {
      els.sharePendingBadge.textContent = String(pendingCount);
      els.sharePendingBadge.hidden = false;
    } else {
      els.sharePendingBadge.hidden = true;
    }

    // Approval lock or post-approval diff banner
    if (status === "Approved" && rs.locked) {
      els.versionBanner.className = "banner version-banner no-print";
      els.versionBannerPill.className = "pill pill-green";
      els.versionBannerPill.textContent = `Approved · v${ver} locked`;
      els.versionBannerTitle.textContent = rs.approved_by
        ? `Version ${ver} was approved by ${rs.approved_by}.`
        : `Version ${ver} is approved and locked.`;
      els.versionBannerSub.textContent = "Any edit to this brief automatically creates a new version and asks for client approval again.";
      els.versionDiffList.hidden = true;
      els.btnVersionShare.hidden = true;
      els.versionBanner.hidden = false;
    } else if (rs.needs_reapproval) {
      const prevV = rs.previous_approved_version || Math.max(1, ver - 1);
      els.versionBanner.className = "banner version-banner is-changed no-print";
      els.versionBannerPill.className = "pill pill-amber";
      els.versionBannerPill.textContent = `Version ${ver} · Needs approval`;
      els.versionBannerTitle.textContent = `Edited after Version ${prevV} approval — client approval needed for Version ${ver}.`;
      els.versionBannerSub.textContent = "Changes recorded since the approved version:";
      const diffs = Array.isArray(rs.changes_since_approved) ? rs.changes_since_approved : [];
      els.versionDiffList.innerHTML = "";
      diffs.forEach((d) => {
        const li = document.createElement("li");
        li.textContent = d;
        els.versionDiffList.appendChild(li);
      });
      els.versionDiffList.hidden = diffs.length === 0;
      els.btnVersionShare.textContent = `Send v${ver} for approval`;
      els.btnVersionShare.hidden = false;
      els.versionBanner.hidden = false;
    } else {
      els.versionBanner.hidden = true;
    }
  }

  function getShareAuthHeaders() {
    const cache = (appState.shareUrlCache || {})[getShareCacheKey()];
    if (!appState.user && cache && cache.manageKey) {
      return { "X-Share-Manage-Key": cache.manageKey };
    }
    return {};
  }

  async function loadActiveShare(silent = true) {
    if (!appState.brief) return;
    const prevPending = appState.activeShare ? Number(appState.activeShare.pending_replies_count || 0) : 0;
    const prevStatus = appState.activeShare ? appState.activeShare.status : "";

    try {
      let shareData = null;
      if (appState.user && appState.currentProjectId) {
        const { res, data } = await apiFetch(`/api/projects/${appState.currentProjectId}/share`);
        if (res.ok) shareData = data.share;
      } else {
        const cache = (appState.shareUrlCache || {})[getShareCacheKey()];
        if (cache && cache.shareId && cache.manageKey) {
          const { res, data } = await apiFetch(`/api/shares/${cache.shareId}`, {
            headers: getShareAuthHeaders()
          });
          if (res.ok) shareData = data.share;
        }
      }

      appState.activeShare = shareData;
      if (shareData && !shareData.revoked) {
        const rs = getReviewState();
        // Sync client decision (Approved / Changes requested) when share version matches current brief version
        if (Number(shareData.version) === Number(rs.version || 1) && !rs.needs_reapproval) {
          if (shareData.status === "Approved" && rs.status !== "Approved") {
            rs.status = "Approved";
            rs.locked = true;
            rs.approved_by = shareData.approved_by || "Client";
            rs.approved_at = shareData.approved_at;
            rs.approved_snapshot = snapshotForDiffLocal(appState.brief);
            rs.history = shareData.history || rs.history;
            if (!appState.user) saveGuestDraft();
          } else if (shareData.status === "Changes requested" && rs.status !== "Changes requested") {
            rs.status = "Changes requested";
            rs.locked = false;
            rs.history = shareData.history || rs.history;
            if (!appState.user) saveGuestDraft();
          } else if (shareData.status === "Sent" && rs.status === "Draft") {
            rs.status = "Sent";
            rs.history = shareData.history || rs.history;
          }
        }

        const nextPending = Number(shareData.pending_replies_count || 0);
        if (prevStatus && shareData.status !== prevStatus) {
          showToast(
            shareData.status === "Approved"
              ? `Brief approved by ${shareData.approved_by || "client"}!`
              : `Client updated status: ${shareData.status}`
          );
        } else if (nextPending > prevPending && prevPending >= 0 && !silent) {
          showToast(`Received ${nextPending - prevPending} new client ${nextPending - prevPending === 1 ? "reply" : "replies"}.`);
        }
      }

      renderReviewStatusHeader();
      if (!els.shareDrawer.hidden) renderShareDrawer();
    } catch (_err) {
      // Non-fatal polling error
    }
  }

  function startSharePolling() {
    stopSharePolling();
    sharePollTimer = setInterval(() => {
      if (document.hidden || appState.screen !== "project" || !appState.brief) return;
      const cache = (appState.shareUrlCache || {})[getShareCacheKey()];
      if ((appState.user && appState.currentProjectId) || (cache && cache.shareId)) {
        loadActiveShare(false);
      }
    }, 5500);
  }

  function stopSharePolling() {
    if (sharePollTimer) {
      clearInterval(sharePollTimer);
      sharePollTimer = null;
    }
  }

  function openShareDrawer(triggerEl = null) {
    drawerReturnFocusEl = triggerEl || document.activeElement;
    closeTermCard();
    els.shareError.hidden = true;
    renderShareDrawer();
    els.shareDrawer.hidden = false;
    document.body.style.overflow = "hidden";
    loadActiveShare(true);
    setTimeout(() => els.btnShareClose.focus(), 40);
  }

  function closeShareDrawer() {
    if (els.shareDrawer.hidden) return;
    els.shareDrawer.hidden = true;
    document.body.style.overflow = "";
    if (drawerReturnFocusEl && typeof drawerReturnFocusEl.focus === "function") {
      drawerReturnFocusEl.focus();
    }
    drawerReturnFocusEl = null;
  }

  function renderShareDrawer() {
    const rs = getReviewState();
    const share = appState.activeShare;
    const isActiveLink = Boolean(share && !share.revoked && !share.is_expired);
    const curVer = Number(rs.version || (share && share.version) || 1);
    const curStatus = rs.status || (isActiveLink ? share.status : "Draft") || "Draft";

    const pillTone = curStatus === "Approved"
      ? "pill-green"
      : (curStatus === "Changes requested" ? "pill-amber" : "pill-neutral");
    els.shareStatusPill.className = `pill ${pillTone}`;
    els.shareStatusPill.textContent = curStatus;
    els.shareVersionTag.textContent = `Version ${curVer}`;

    // Status rail: Draft > Sent > Changes requested > Approved
    const stageOrder = ["Draft", "Sent", "Changes requested", "Approved"];
    const curStageIdx = stageOrder.indexOf(curStatus);
    els.shareStatusRail.querySelectorAll("li[data-stage]").forEach((li) => {
      const st = li.dataset.stage;
      const idx = stageOrder.indexOf(st);
      li.classList.toggle("is-current", st === curStatus);
      li.classList.toggle("is-approved", st === "Approved");
      li.classList.toggle("is-done", idx >= 0 && idx < curStageIdx && !(st === "Changes requested" && curStatus === "Approved"));
    });

    const cache = (appState.shareUrlCache || {})[getShareCacheKey()] || {};
    const knownUrl = (isActiveLink && cache.shareId === share.id && cache.shareUrl) ? cache.shareUrl : "";

    if (isActiveLink && Number(share.version) < curVer) {
      els.btnCreateShare.textContent = knownUrl ? `Publish Version ${curVer} to link` : `Create Version ${curVer} link`;
    } else if (isActiveLink && knownUrl) {
      els.btnCreateShare.textContent = "Rotate new link";
    } else {
      els.btnCreateShare.textContent = curVer > 1 ? `Create Version ${curVer} link` : "Create private link";
    }

    if (isActiveLink) {
      els.shareActiveBox.hidden = false;
      els.shareUrlInput.value = knownUrl || "(Link active — click Rotate new link to reveal a fresh URL)";
      els.btnCopyShareUrl.disabled = !knownUrl;
      if (knownUrl) {
        els.linkOpenShare.href = knownUrl;
        els.linkOpenShare.hidden = false;
      } else {
        els.linkOpenShare.hidden = true;
      }
      els.shareExpiryText.textContent = share.expires_at
        ? `Expires ${new Date(share.expires_at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`
        : "Active";
    } else {
      els.shareActiveBox.hidden = true;
    }

    // Client Replies list
    const replies = (share && Array.isArray(share.replies))
      ? share.replies.filter((r) => r.reply_type !== "decision")
      : [];
    els.shareRepliesCount.textContent = String(replies.length);
    els.shareRepliesList.innerHTML = "";

    if (replies.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty";
      const st = document.createElement("strong");
      st.textContent = isActiveLink ? "Waiting for client replies" : "No client link active";
      const sp = document.createElement("span");
      sp.textContent = isActiveLink
        ? "Answers and comments appear here automatically without reloading."
        : "Create a private link above and send it to your client.";
      empty.append(st, sp);
      els.shareRepliesList.appendChild(empty);
    } else {
      replies.slice().reverse().forEach((rep) => {
        const card = document.createElement("article");
        const stCls = rep.builder_status === "accepted" ? " is-accepted" : (rep.builder_status === "rejected" ? " is-rejected" : "");
        card.className = `reply-card${stCls}`;

        const head = document.createElement("div");
        head.className = "card-head";
        const badges = document.createElement("div");
        badges.className = "card-badges";
        const typePill = document.createElement("span");
        typePill.className = rep.builder_status === "accepted"
          ? "pill pill-green"
          : (rep.builder_status === "pending" ? "pill pill-amber" : "pill pill-neutral");
        typePill.textContent = rep.builder_status === "accepted"
          ? "Accepted"
          : (rep.builder_status === "rejected" ? "Rejected" : (rep.reply_type === "answer" ? "Answer" : "Comment"));
        const who = document.createElement("span");
        who.className = "mono-label";
        who.textContent = `${rep.client_name || "Client"} · v${rep.version || 1}`;
        badges.append(typePill, who);
        head.appendChild(badges);

        const target = document.createElement("div");
        target.className = "reply-target";
        target.textContent = rep.target_label || (rep.reply_type === "answer" ? "Question reply" : "Brief comment");

        const body = document.createElement("p");
        body.className = "reply-body";
        body.textContent = rep.body;

        card.append(head, target, body);

        if (rep.builder_status === "pending") {
          const acts = document.createElement("div");
          acts.className = "card-actions";
          const bAcc = document.createElement("button");
          bAcc.type = "button";
          bAcc.className = "btn btn-ink btn-sm";
          bAcc.textContent = rep.reply_type === "answer" ? "Accept answer" : "Accept note";
          bAcc.addEventListener("click", () => handleReplyDecision(rep, "accept"));

          const bRej = document.createElement("button");
          bRej.type = "button";
          bRej.className = "btn btn-secondary btn-sm";
          bRej.textContent = "Reject";
          bRej.addEventListener("click", () => handleReplyDecision(rep, "reject"));

          acts.append(bAcc, bRej);
          card.appendChild(acts);
        }

        els.shareRepliesList.appendChild(card);
      });
    }

    // History timeline
    const history = (share && Array.isArray(share.history) && share.history.length > 0)
      ? share.history
      : (rs.history || []);
    els.shareHistoryList.innerHTML = "";
    if (history.length === 0) {
      const li = document.createElement("li");
      li.className = "history-item";
      li.textContent = "Draft · Not shared with client yet.";
      els.shareHistoryList.appendChild(li);
    } else {
      history.slice().reverse().forEach((h) => {
        const li = document.createElement("li");
        li.className = "history-item";
        const top = document.createElement("div");
        top.className = "history-top";
        const left = document.createElement("strong");
        left.textContent = `${h.status} · v${h.version || 1}`;
        const right = document.createElement("span");
        right.textContent = h.at
          ? new Date(h.at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
          : "";
        top.append(left, right);

        const note = document.createElement("div");
        note.textContent = `${h.actor ? `${h.actor}: ` : ""}${h.note || ""}`;
        li.append(top, note);
        els.shareHistoryList.appendChild(li);
      });
    }
  }

  async function handleCreateOrUpdateShare() {
    if (!appState.brief) return;
    els.shareError.hidden = true;
    els.btnCreateShare.disabled = true;

    const rs = getReviewState();
    const share = appState.activeShare;
    const cache = (appState.shareUrlCache || {})[getShareCacheKey()] || {};
    const isActiveLink = Boolean(share && !share.revoked && !share.is_expired);
    const curVer = Number(rs.version || 1);
    const shouldReuse = Boolean(isActiveLink && cache.shareId === share.id && cache.shareUrl && Number(share.version) < curVer);

    const payload = {
      project_id: appState.user ? appState.currentProjectId : null,
      title: appState.projectTitle,
      brief: appState.brief,
      version: curVer,
      expiry_days: Number(els.shareExpiryDays.value) || 7
    };
    if (shouldReuse) {
      payload.reuse_share_id = share.id;
    }

    try {
      const { res, data } = await apiFetch("/api/shares", {
        method: "POST",
        headers: getShareAuthHeaders(),
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        els.shareError.textContent = data.error || "Could not create client share link.";
        els.shareError.hidden = false;
        return;
      }

      appState.activeShare = data.share;
      if (data.share_url) {
        appState.shareUrlCache[getShareCacheKey()] = {
          shareId: data.share.id,
          shareUrl: data.share_url,
          manageKey: data.manage_key || cache.manageKey || ""
        };
        saveShareCache();
      }

      if (data.project && data.project.brief) {
        appState.brief.review_state = data.project.brief.review_state;
      } else {
        appState.brief.review_state = {
          version: data.share.version,
          status: "Sent",
          locked: false,
          needs_reapproval: false,
          approved_snapshot: rs.approved_snapshot,
          changes_since_approved: rs.changes_since_approved || [],
          history: data.share.history || [],
          active_share_id: data.share.id
        };
        if (!appState.user) saveGuestDraft();
      }

      renderReviewStatusHeader();
      renderShareDrawer();
      startSharePolling();
      showToast(shouldReuse ? `Published Version ${curVer} to client link.` : "Private client review link ready.");
    } catch (_err) {
      els.shareError.textContent = "Network error while creating share link.";
      els.shareError.hidden = false;
    } finally {
      els.btnCreateShare.disabled = false;
    }
  }

  async function handleRevokeShare() {
    if (!appState.activeShare) return;
    els.shareError.hidden = true;
    const { res, data } = await apiFetch(`/api/shares/${appState.activeShare.id}/revoke`, {
      method: "POST",
      headers: getShareAuthHeaders()
    });
    if (!res.ok) {
      els.shareError.textContent = data.error || "Could not revoke link.";
      els.shareError.hidden = false;
      return;
    }
    appState.activeShare = data.share;
    renderReviewStatusHeader();
    renderShareDrawer();
    showToast("Client review link revoked.");
  }

  async function handleReplyDecision(reply, action) {
    if (!appState.activeShare || !reply) return;
    const { res, data } = await apiFetch(`/api/shares/${appState.activeShare.id}/replies/${reply.id}/decision`, {
      method: "POST",
      headers: getShareAuthHeaders(),
      body: JSON.stringify({ action })
    });
    if (!res.ok) {
      showToast(data.error || "Could not update reply.");
      return;
    }

    appState.activeShare = data.share;
    if (data.project && data.project.brief) {
      appState.brief = data.project.brief;
      recomputeReadinessLocal();
    } else if (action === "accept" && appState.brief) {
      // Guest share local sync: update answer & readiness, never auto-promoting to Confirmed
      if (reply.reply_type === "answer" && reply.target_id) {
        let linkedId = "";
        (appState.brief.questions || []).forEach((q) => {
          if (q.id === reply.target_id) {
            q.answer = reply.body;
            linkedId = q.linked_item_id || "";
          }
        });
        syncAnswerAcrossBrief(linkedId || reply.target_id, reply.body);
        recomputeReadinessLocal();
      } else if (reply.reply_type === "comment") {
        appState.brief.accepted_client_comments = appState.brief.accepted_client_comments || [];
        appState.brief.accepted_client_comments.push({
          id: reply.id,
          client_name: reply.client_name,
          target_id: reply.target_id,
          target_label: reply.target_label,
          body: reply.body
        });
      }
      saveGuestDraft();
    }

    renderProjectStep(false);
    renderShareDrawer();
    showToast(action === "accept" ? "Accepted client reply and updated readiness." : "Rejected client reply.");
  }

  // --- Event Listeners ---
  function openGuestWorkspace(prefillText = "") {
    if (prefillText) {
      resetProjectState();
      appState.originalText = prefillText;
      appState.rawOriginalText = prefillText;
      appState.step = "check";
      setSaveIndicator("Saved in browser");
      showScreen("project");
      runMessageCheck();
      return;
    }
    const draft = getGuestDraft();
    if (draft && (draft.originalText || draft.brief)) {
      appState.projectTitle = draft.title || "Untitled project";
      appState.titleTouched = Boolean(draft.titleTouched);
      appState.originalText = draft.originalText || "";
      appState.rawOriginalText = draft.rawOriginalText || draft.originalText || "";
      appState.analysedSnapshotText = draft.analysedSnapshotText || "";
      appState.brief = draft.brief || null;
      appState.checkedIds = Array.isArray(draft.checkedIds) ? draft.checkedIds : [];
      if (appState.brief) {
        recomputeReadinessLocal();
        appState.step = STEPS.includes(draft.step) ? draft.step : "review";
      } else {
        appState.step = "message";
      }
    } else {
      resetProjectState();
    }
    setSaveIndicator("Saved in browser");
    showScreen("project");
  }

  els.btnBrandHome.addEventListener("click", () => {
    if (appState.user) openDashboard();
    else showScreen("landing");
  });

  // Landing CTAs
  els.btnTryGuest.addEventListener("click", () => openGuestWorkspace());
  els.btnClosingGuest.addEventListener("click", () => openGuestWorkspace());
  els.btnFooterGuest.addEventListener("click", () => openGuestWorkspace());
  els.btnLandingLogin.addEventListener("click", (e) => openAuth("login", e.currentTarget));
  els.btnClosingLogin.addEventListener("click", (e) => openAuth("login", e.currentTarget));
  els.btnFooterSignup.addEventListener("click", (e) => openAuth("signup", e.currentTarget));

  // Auth Drawer controls
  els.tabAuthLogin.addEventListener("click", () => setAuthModeUI("login"));
  els.tabAuthSignup.addEventListener("click", () => setAuthModeUI("signup"));
  els.btnAuthClose.addEventListener("click", () => closeAuth(true));
  els.authBackdrop.addEventListener("click", () => closeAuth(true));
  els.btnAuthGuest.addEventListener("click", () => {
    closeAuth(false);
    openGuestWorkspace();
  });
  els.authEmail.addEventListener("input", () => {
    els.authEmailErr.hidden = true;
    els.authEmail.removeAttribute("aria-invalid");
  });
  els.authPassword.addEventListener("input", () => {
    els.authPwErr.hidden = true;
    els.authPassword.removeAttribute("aria-invalid");
    updatePasswordStrengthUI();
  });
  els.btnTogglePw.addEventListener("click", () => {
    const showing = els.authPassword.type === "text";
    els.authPassword.type = showing ? "password" : "text";
    els.btnTogglePw.textContent = showing ? "Show" : "Hide";
    els.btnTogglePw.setAttribute("aria-label", showing ? "Show password" : "Hide password");
    els.btnTogglePw.setAttribute("aria-pressed", showing ? "false" : "true");
    els.authPassword.focus();
  });
  els.authForm.addEventListener("submit", handleAuthSubmit);

  els.onboardingForm.addEventListener("submit", (e) => {
    e.preventDefault();
    submitOnboarding(false);
  });
  els.btnOnbSkip.addEventListener("click", () => submitOnboarding(true));

  els.btnNewProject.addEventListener("click", createNewSignedInProject);
  els.dashboardSearch.addEventListener("input", (e) => loadProjects(e.target.value.trim()));

  // Modals (Delete & Rename)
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

  els.renameForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!pendingRenameProjectId) return;
    const nextTitle = els.renameInput.value.trim();
    if (!nextTitle) return;
    const id = pendingRenameProjectId;
    pendingRenameProjectId = null;
    els.renameModal.hidden = true;
    const { res } = await apiFetch(`/api/projects/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ title: nextTitle })
    });
    if (res.ok) {
      showToast("Project renamed.");
      await loadProjects(els.dashboardSearch.value.trim());
    }
  });
  els.btnRenameCancel.addEventListener("click", () => {
    pendingRenameProjectId = null;
    els.renameModal.hidden = true;
  });

  // Project Title & Stepper
  els.projectTitle.addEventListener("input", (e) => {
    appState.projectTitle = e.target.value || "Untitled project";
    appState.titleTouched = true;
    scheduleAutosave();
    if (appState.step === "brief") renderBriefStep();
  });

  document.querySelectorAll(".step[data-step]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.step;
      if (target === "check") runMessageCheck();
      goToStep(target);
    });
  });

  els.btnStaleReanalyse.addEventListener("click", () => {
    goToStep("check");
    handleAnalyse();
  });

  // Sticky Footer Primary & Back buttons
  els.btnStepBack.addEventListener("click", () => {
    const idx = STEPS.indexOf(appState.step);
    if (idx <= 0) {
      if (appState.user) openDashboard();
      else showScreen("landing");
    } else {
      goToStep(STEPS[idx - 1]);
    }
  });

  els.btnStepPrimary.addEventListener("click", async () => {
    const s = appState.step;
    if (s === "message") {
      showInputError("");
      if (!els.textarea.value.trim()) {
        showInputError("Please paste a project request before checking.");
        els.textarea.focus();
        return;
      }
      await runMessageCheck();
      goToStep("check");
    } else if (s === "check") {
      await handleAnalyse();
    } else if (s === "review") {
      goToStep("readiness");
    } else if (s === "readiness") {
      goToStep("questions");
    } else if (s === "questions") {
      goToStep("brief");
    } else if (s === "brief") {
      await copyText(buildMarkdownBrief(), "Copied Markdown brief.");
    }
  });

  // Compose & Check controls
  document.querySelectorAll("[data-sample]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const sample = SAMPLES[btn.dataset.sample];
      if (!sample) return;
      els.textarea.value = sample.text;
      appState.originalText = sample.text;
      appState.rawOriginalText = sample.text;
      if (!appState.titleTouched || appState.projectTitle === "Untitled project") {
        appState.projectTitle = sample.title;
        els.projectTitle.value = sample.title;
      }
      appState.ignoredIssueKeys = [];
      appState.checkUndoStack = [];
      closeSuggestionCard();
      showInputError("");
      updateLiveTelemetry();
      renderStepperHeader();
      renderStepFooter();
      scheduleAutosave();
      scheduleMessageCheck();
      els.textarea.focus();
    });
  });

  els.issueHint.addEventListener("click", () => {
    goToStep("check");
  });

  els.textarea.addEventListener("input", () => {
    appState.originalText = els.textarea.value;
    appState.rawOriginalText = els.textarea.value;
    closeSuggestionCard();
    showInputError("");
    updateLiveTelemetry();
    renderStepperHeader();
    renderStepFooter();
    scheduleAutosave();
    scheduleMessageCheck();
  });

  els.textarea.addEventListener("scroll", () => {
    els.editorBackdrop.scrollTop = els.textarea.scrollTop;
    if (!els.suggestionCard.hidden) positionSuggestionCard();
  });

  els.textarea.addEventListener("click", () => {
    const pos = els.textarea.selectionStart;
    const issues = activeCheckIssues();
    const idx = issues.findIndex((iss) => pos >= iss.start && pos <= iss.end);
    if (idx !== -1) openSuggestionCard(idx);
    else closeSuggestionCard();
  });

  els.btnClearInput.addEventListener("click", () => {
    els.textarea.value = "";
    appState.originalText = "";
    appState.rawOriginalText = "";
    appState.checkIssues = [];
    closeSuggestionCard();
    showInputError("");
    els.processing.hidden = true;
    updateLiveTelemetry();
    renderEditorBackdrop();
    renderCheckSidePanel();
    renderStepFooter();
    scheduleAutosave();
    els.textarea.focus();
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
    updateLiveTelemetry();
    renderStepFooter();
    showToast("Ignored issue.");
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
    if (appState.brief && Array.isArray(appState.brief.questions)) {
      if (!appState.brief.questions.some((q) => q.text === qText)) {
        appState.brief.questions.unshift({
          id: `q-chk-${Date.now().toString(36)}`,
          text: qText,
          priority: "high",
          linked_item_id: ""
        });
        scheduleAutosave();
      }
    }
    closeSuggestionCard();
    showToast("Added to client questions.");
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

  // Review controls
  els.btnPaneMessage.addEventListener("click", () => switchReviewMobilePane("message"));
  els.btnPaneReq.addEventListener("click", () => switchReviewMobilePane("req"));

  els.btnViewOriginal.addEventListener("click", () => {
    appState.textViewMode = "original";
    renderOriginalWithHighlights();
  });
  els.btnViewCorrected.addEventListener("click", () => {
    appState.textViewMode = "corrected";
    renderOriginalWithHighlights();
  });

  els.summaryInput.addEventListener("input", (e) => {
    if (!appState.brief) return;
    appState.brief.summary = e.target.value;
    appState.brief._summaryEdited = true;
    scheduleAutosave();
  });

  document.querySelectorAll(".filter-btn[data-filter]").forEach((btn) => {
    btn.addEventListener("click", () => setReviewFilter(btn.dataset.filter));
  });

  els.btnAddConfirmed.addEventListener("click", () => {
    const id = `conf-${Date.now().toString(36)}`;
    appState.brief.confirmed.unshift({ id, requirement: "New confirmed requirement", quote: "" });
    appState.lastMovedId = id;
    recomputeReadinessLocal();
    scheduleAutosave();
    renderReviewStep(false);
    renderStepFooter();
  });
  els.btnAddUnclear.addEventListener("click", () => {
    const id = `unc-${Date.now().toString(36)}`;
    appState.brief.unclear.unshift({
      id,
      requirement: "New unclear item",
      quote: "",
      reason: "Needs client clarification.",
      question: "Could you clarify this requirement?"
    });
    appState.lastMovedId = id;
    recomputeReadinessLocal();
    scheduleAutosave();
    renderReviewStep(false);
    renderStepFooter();
  });
  els.btnAddMissing.addEventListener("click", () => {
    const id = `miss-${Date.now().toString(36)}`;
    appState.brief.missing.unshift({
      id,
      topic: "New missing topic",
      why_it_matters: "Required before estimating.",
      question: "Could you confirm this detail?",
      priority: "medium"
    });
    appState.lastMovedId = id;
    recomputeReadinessLocal();
    scheduleAutosave();
    renderReviewStep(false);
    renderStepFooter();
  });

  // Questions & Brief controls
  els.btnAddQuestion.addEventListener("click", () => {
    appState.brief.questions.unshift({
      id: `q-custom-${Date.now().toString(36)}`,
      text: "New question for client",
      priority: "medium",
      linked_item_id: ""
    });
    scheduleAutosave();
    renderQuestionsStep(false);
    renderStepFooter();
  });
  els.btnAddChecklist.addEventListener("click", () => {
    appState.brief.checklist.push({
      id: `chk-${Date.now().toString(36)}`,
      task: "New pre-build task",
      linked_item_id: ""
    });
    scheduleAutosave();
    renderQuestionsStep(false);
  });

  els.btnCopyQuestionsInline.addEventListener("click", () => copyText(buildClientQuestionsText(), "Copied client questions."));
  els.btnCopyQuestions.addEventListener("click", () => copyText(buildClientQuestionsText(), "Copied client questions."));
  els.btnDownloadMd.addEventListener("click", downloadMarkdown);
  els.btnPrintPdf.addEventListener("click", () => window.print());

  // Phase 4: Term Help & Client Share Listeners
  els.btnOpenTerms.addEventListener("click", (e) => openTermsDrawer(e.currentTarget));
  els.btnTermsClose.addEventListener("click", closeTermsDrawer);
  els.termsBackdrop.addEventListener("click", closeTermsDrawer);
  els.chkShowKnownTerms.addEventListener("change", renderTermsDrawerList);
  document.querySelectorAll("[data-term-level]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      appState.termLevel = btn.dataset.termLevel;
      updateTermsHeaderUI();
      if (appState.activeTermObj) populateTermCard(appState.activeTermObj);
      renderTermsDrawerList();
      await persistTermPrefs();
    });
  });
  els.btnTermClose.addEventListener("click", closeTermCard);
  els.btnTermSimpler.addEventListener("click", handleExplainSimpler);
  els.btnTermKnow.addEventListener("click", () => handleMarkTermKnown());
  els.btnTermAsk.addEventListener("click", () => {
    if (appState.activeTermObj) {
      addGlossaryQuestionToBrief(appState.activeTermObj);
      closeTermCard();
    }
  });

  els.btnOpenShare.addEventListener("click", (e) => openShareDrawer(e.currentTarget));
  els.btnShareFromQuestions.addEventListener("click", (e) => openShareDrawer(e.currentTarget));
  els.btnShareFromBrief.addEventListener("click", (e) => openShareDrawer(e.currentTarget));
  els.btnVersionShare.addEventListener("click", (e) => openShareDrawer(e.currentTarget));
  els.btnShareClose.addEventListener("click", closeShareDrawer);
  els.shareBackdrop.addEventListener("click", closeShareDrawer);
  els.btnCreateShare.addEventListener("click", handleCreateOrUpdateShare);
  els.btnCopyShareUrl.addEventListener("click", () => {
    if (els.shareUrlInput.value && !els.shareUrlInput.value.startsWith("(")) {
      copyText(els.shareUrlInput.value, "Copied private client review link.");
    }
  });
  els.btnRevokeShare.addEventListener("click", handleRevokeShare);
  els.btnRefreshShare.addEventListener("click", () => loadActiveShare(false));

  document.addEventListener("click", (e) => {
    if (!els.termCard.hidden) {
      if (!els.termCard.contains(e.target) && !(e.target.closest && (e.target.closest(".term-inline") || e.target.closest(".term-chip-btn")))) {
        closeTermCard();
      }
    }
  });

  els.toastUndo.addEventListener("click", () => {
    if (typeof undoCallback === "function") {
      const fn = undoCallback;
      undoCallback = null;
      els.toast.hidden = true;
      fn();
    }
  });

  // Global keyboard shortcuts (Escape closes drawer/modals/card; Tab trap inside auth drawer)
  document.addEventListener("keydown", (e) => {
    if (e.key === "Tab" && !els.authDrawer.hidden) {
      const focusables = getAuthFocusable();
      if (focusables.length > 0) {
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
      return;
    }

    if (e.key === "Escape") {
      if (!els.authDrawer.hidden) {
        closeAuth(true);
      } else if (!els.termsDrawer.hidden) {
        closeTermsDrawer();
      } else if (!els.shareDrawer.hidden) {
        closeShareDrawer();
      } else if (!els.termCard.hidden) {
        closeTermCard();
      } else if (!els.confirmModal.hidden) {
        pendingDeleteProjectId = null;
        els.confirmModal.hidden = true;
      } else if (!els.renameModal.hidden) {
        pendingRenameProjectId = null;
        els.renameModal.hidden = true;
      } else if (!els.suggestionCard.hidden) {
        closeSuggestionCard();
      }
    }
  });

  window.addEventListener("resize", () => {
    if (!els.suggestionCard.hidden) positionSuggestionCard();
    if (!els.termCard.hidden && appState.activeTermAnchor) positionTermCard(appState.activeTermAnchor);
  });

  // --- Boot ---
  async function init() {
    loadUserDictionary();
    loadShareCache();
    const { data } = await apiFetch("/api/me");
    appState.user = data.user || null;
    loadTermPrefs();

    if (appState.user) {
      if (!appState.user.onboarding_completed) {
        showScreen("onboarding");
      } else {
        await openDashboard();
      }
      return;
    }

    const draft = getGuestDraft();
    if (draft && draft.brief) {
      appState.projectTitle = draft.title || "Untitled project";
      appState.titleTouched = Boolean(draft.titleTouched);
      appState.originalText = draft.originalText || "";
      appState.rawOriginalText = draft.rawOriginalText || draft.originalText || "";
      appState.analysedSnapshotText = draft.analysedSnapshotText || appState.originalText;
      appState.brief = draft.brief;
      appState.checkedIds = Array.isArray(draft.checkedIds) ? draft.checkedIds : [];
      recomputeReadinessLocal();
      appState.step = STEPS.includes(draft.step) ? draft.step : "review";
      setSaveIndicator("Saved in browser");
      showScreen("project");
    } else {
      showScreen("landing");
    }
  }

  init();
})();
