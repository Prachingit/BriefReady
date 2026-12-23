(() => {
  "use strict";

  const NAME_STORAGE_KEY = "briefready_client_name_v1";
  const token = (window.location.pathname.split("/r/")[1] || "").split("/")[0].trim();

  const $ = (id) => document.getElementById(id);
  const els = {
    autosave: $("cr-autosave"),
    loading: $("cr-loading"),
    error: $("cr-error"),
    errorPill: $("cr-error-pill"),
    errorTitle: $("cr-error-title"),
    errorBody: $("cr-error-body"),
    content: $("cr-content"),
    versionPill: $("cr-version-pill"),
    statusPill: $("cr-status-pill"),
    expiryLabel: $("cr-expiry-label"),
    title: $("cr-title"),
    progressBox: $("cr-progress-box"),
    progressText: $("cr-progress-text"),
    progressPct: $("cr-progress-pct"),
    progressFill: $("cr-progress-fill"),
    changesBox: $("cr-changes-box"),
    changesList: $("cr-changes-list"),
    confirmation: $("cr-confirmation"),
    confirmPill: $("cr-confirm-pill"),
    confirmTitle: $("cr-confirm-title"),
    confirmBody: $("cr-confirm-body"),
    questionsSection: $("cr-questions-section"),
    questionsList: $("cr-questions-list"),
    overviewText: $("cr-overview-text"),
    btnCommentOverview: $("btn-comment-overview"),
    overviewCommentSlot: $("cr-overview-comment-slot"),
    confirmedList: $("cr-confirmed-list"),
    openSubsection: $("cr-open-subsection"),
    openList: $("cr-open-list"),
    depsSubsection: $("cr-deps-subsection"),
    depsList: $("cr-deps-list"),
    clientName: $("cr-client-name"),
    nameErr: $("cr-name-err"),
    overallNote: $("cr-overall-note"),
    submitErr: $("cr-submit-err"),
    btnApprove: $("btn-cr-approve"),
    btnChanges: $("btn-cr-changes")
  };

  let reviewState = null;
  const answerDrafts = new Map();
  const commentDrafts = new Map();
  const debounceTimers = new Map();

  function setSaveStatus(text, tone = "") {
    els.autosave.textContent = text;
    els.autosave.className = `cr-autosave${tone ? ` is-${tone}` : ""}`;
  }

  function getSavedClientName() {
    try {
      return localStorage.getItem(NAME_STORAGE_KEY) || "";
    } catch (_e) {
      return "";
    }
  }

  function rememberClientName(val) {
    try {
      if (val) localStorage.setItem(NAME_STORAGE_KEY, val);
    } catch (_e) {
      // Ignore storage failures in strict incognito modes
    }
  }

  function showErrorState(code, message) {
    els.loading.hidden = true;
    els.content.hidden = true;
    els.error.hidden = false;

    if (code === "link_expired") {
      els.errorPill.textContent = "Expired link";
      els.errorTitle.textContent = "This review link has expired";
      els.errorBody.textContent = "For privacy, shared brief links expire automatically. Ask your builder to send a fresh link.";
    } else if (code === "link_revoked") {
      els.errorPill.textContent = "Link revoked";
      els.errorTitle.textContent = "This review link was turned off";
      els.errorBody.textContent = "The project builder revoked this link or replaced it with a newer one.";
    } else {
      els.errorPill.textContent = "Invalid link";
      els.errorTitle.textContent = "We could not find this brief";
      els.errorBody.textContent = message || "Check that you copied the full review link.";
    }
  }

  function updateStatusBadges(status, version, approvedBy) {
    els.versionPill.textContent = `Version ${version || 1}`;
    if (status === "Approved") {
      els.statusPill.className = "pill pill-green";
      els.statusPill.textContent = approvedBy ? `Approved by ${approvedBy}` : "Approved";
    } else if (status === "Changes requested") {
      els.statusPill.className = "pill pill-amber";
      els.statusPill.textContent = "Changes requested";
    } else {
      els.statusPill.className = "pill pill-neutral";
      els.statusPill.textContent = "Awaiting your review";
    }
  }

  function updateProgressUI() {
    if (!reviewState || !reviewState.brief) return;
    const qs = reviewState.brief.questions || [];
    const total = qs.length;
    if (total === 0) {
      els.progressBox.hidden = true;
      return;
    }
    els.progressBox.hidden = false;
    let answered = 0;
    qs.forEach((q) => {
      const val = (answerDrafts.get(q.id) || "").trim();
      if (val) answered += 1;
    });
    const pct = Math.round((answered / total) * 100);
    els.progressText.textContent = `${answered} of ${total} ${total === 1 ? "question" : "questions"} answered`;
    els.progressPct.textContent = `${pct}%`;
    els.progressFill.style.width = `${pct}%`;
  }

  async function autosaveItem(replyType, targetId, targetLabel, body) {
    setSaveStatus("Saving...", "saving");
    const clientName = els.clientName.value.trim() || "Client";
    try {
      const res = await fetch(`/api/public/review/${encodeURIComponent(token)}/replies`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_name: clientName,
          reply_type: replyType,
          target_id: targetId,
          target_label: targetLabel,
          body
        })
      });
      if (res.ok) {
        setSaveStatus("All replies saved", "saved");
      } else {
        setSaveStatus("Could not autosave", "error");
      }
    } catch (_err) {
      setSaveStatus("Offline — check connection", "error");
    }
  }

  function scheduleItemAutosave(key, replyType, targetId, targetLabel, body) {
    if (debounceTimers.has(key)) clearTimeout(debounceTimers.get(key));
    setSaveStatus("Saving...", "saving");
    const timer = setTimeout(() => {
      debounceTimers.delete(key);
      autosaveItem(replyType, targetId, targetLabel, body);
    }, 550);
    debounceTimers.set(key, timer);
  }

  function attachCommentBox(container, targetId, targetLabel, toggleBtn) {
    const existingText = commentDrafts.get(targetId) || "";

    function renderOpen(focusInput) {
      container.innerHTML = "";
      const wrap = document.createElement("div");
      wrap.className = "cr-comment-box";

      const lbl = document.createElement("label");
      lbl.className = "mini-label";
      lbl.setAttribute("for", `cmt-${targetId}`);
      lbl.textContent = "Your comment on this item";

      const input = document.createElement("textarea");
      input.id = `cmt-${targetId}`;
      input.className = "input cr-textarea";
      input.rows = 2;
      input.maxLength = 1200;
      input.placeholder = "Write your note or adjustment...";
      input.value = commentDrafts.get(targetId) || "";

      input.addEventListener("input", () => {
        const val = input.value;
        commentDrafts.set(targetId, val);
        scheduleItemAutosave(`comment:${targetId}`, "comment", targetId, targetLabel, val);
      });

      wrap.append(lbl, input);
      container.appendChild(wrap);
      toggleBtn.textContent = "Hide comment";
      if (focusInput) input.focus();
    }

    if (existingText) {
      renderOpen(false);
    }

    toggleBtn.addEventListener("click", () => {
      if (container.childElementCount > 0) {
        container.innerHTML = "";
        toggleBtn.textContent = (commentDrafts.get(targetId) || "").trim() ? "Edit comment" : "Comment";
      } else {
        renderOpen(true);
      }
    });
  }

  function renderReview(review) {
    reviewState = review;
    const brief = review.brief || {};

    // Hydrate saved replies into answerDrafts & commentDrafts
    (brief.questions || []).forEach((q) => {
      if (q.existing_answer) answerDrafts.set(q.id, q.existing_answer);
    });
    let latestClientName = getSavedClientName();
    (review.replies || []).forEach((r) => {
      if (r.client_name && r.client_name !== "Client") latestClientName = r.client_name;
      if (r.reply_type === "answer" && r.target_id) {
        answerDrafts.set(r.target_id, r.body || "");
      } else if (r.reply_type === "comment" && r.target_id) {
        commentDrafts.set(r.target_id, r.body || "");
      }
    });
    if (latestClientName && !els.clientName.value) {
      els.clientName.value = latestClientName;
    }

    els.title.textContent = review.title || brief.title || "Project Brief";
    document.title = `${els.title.textContent} — Client Review`;
    updateStatusBadges(review.status, review.version, review.approved_by);

    if (review.expires_at) {
      const expDate = new Date(review.expires_at);
      els.expiryLabel.textContent = `Link valid until ${expDate.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`;
    }

    // Version changes notice
    const changes = Array.isArray(brief.changes_since_last) ? brief.changes_since_last : [];
    if ((review.version || 1) > 1 && changes.length > 0) {
      els.changesList.innerHTML = "";
      changes.forEach((c) => {
        const li = document.createElement("li");
        li.textContent = c;
        els.changesList.appendChild(li);
      });
      els.changesBox.hidden = false;
    } else {
      els.changesBox.hidden = true;
    }

    // Existing decision confirmation
    if (review.status === "Approved") {
      els.confirmPill.className = "pill pill-green";
      els.confirmPill.textContent = "Approved";
      els.confirmTitle.textContent = `Version ${review.version} is approved`;
      els.confirmBody.textContent = review.approved_by
        ? `Approved by ${review.approved_by}. This version is now locked.`
        : "This version is approved and locked.";
      els.confirmation.hidden = false;
    } else if (review.status === "Changes requested") {
      els.confirmPill.className = "pill pill-amber";
      els.confirmPill.textContent = "Changes requested";
      els.confirmTitle.textContent = "Your feedback was sent to the builder";
      els.confirmBody.textContent = "You can still add or update any answers below.";
      els.confirmation.hidden = false;
    } else {
      els.confirmation.hidden = true;
    }

    // 1. Questions
    const questions = brief.questions || [];
    els.questionsList.innerHTML = "";
    if (questions.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty";
      const st = document.createElement("strong");
      st.textContent = "No open questions";
      const sp = document.createElement("span");
      sp.textContent = "Review the scope below and approve when ready.";
      empty.append(st, sp);
      els.questionsList.appendChild(empty);
    } else {
      questions.forEach((q, idx) => {
        const card = document.createElement("article");
        card.className = "cr-q-card";

        const top = document.createElement("div");
        top.className = "cr-item-top";
        const num = document.createElement("span");
        num.className = "q-num";
        num.textContent = `Question ${idx + 1} of ${questions.length}`;

        const statePill = document.createElement("span");
        const curVal = (answerDrafts.get(q.id) || "").trim();
        statePill.className = curVal ? "pill pill-green" : "pill pill-amber";
        statePill.textContent = curVal ? "Answered" : "Open";
        top.append(num, statePill);

        const qLabel = document.createElement("label");
        qLabel.className = "cr-q-text";
        qLabel.setAttribute("for", `ans-${q.id}`);
        qLabel.textContent = q.text;

        const ta = document.createElement("textarea");
        ta.id = `ans-${q.id}`;
        ta.className = "input cr-textarea";
        ta.rows = 2;
        ta.maxLength = 2000;
        ta.placeholder = "Type your answer here...";
        ta.value = answerDrafts.get(q.id) || "";

        ta.addEventListener("input", () => {
          const val = ta.value;
          answerDrafts.set(q.id, val);
          const hasText = Boolean(val.trim());
          statePill.className = hasText ? "pill pill-green" : "pill pill-amber";
          statePill.textContent = hasText ? "Answered" : "Open";
          updateProgressUI();
          scheduleItemAutosave(`answer:${q.id}`, "answer", q.id, q.text, val);
        });

        card.append(top, qLabel, ta);
        els.questionsList.appendChild(card);
      });
    }
    updateProgressUI();

    // 2. Overview
    els.overviewText.textContent = brief.overview || "No summary text provided.";
    els.overviewCommentSlot.innerHTML = "";
    els.btnCommentOverview.textContent = "Comment";
    const freshOverviewBtn = els.btnCommentOverview.cloneNode(true);
    els.btnCommentOverview.replaceWith(freshOverviewBtn);
    els.btnCommentOverview = freshOverviewBtn;
    attachCommentBox(els.overviewCommentSlot, "overview", "Project overview", els.btnCommentOverview);

    // Confirmed items
    els.confirmedList.innerHTML = "";
    const confirmed = brief.confirmed || [];
    if (confirmed.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty";
      empty.textContent = "No items confirmed yet.";
      els.confirmedList.appendChild(empty);
    } else {
      confirmed.forEach((c) => {
        const card = document.createElement("article");
        card.className = "cr-item-card is-green";

        const top = document.createElement("div");
        top.className = "cr-item-top";
        const pill = document.createElement("span");
        pill.className = "pill pill-green";
        pill.textContent = "Included";
        const btnCmt = document.createElement("button");
        btnCmt.type = "button";
        btnCmt.className = "act-btn";
        btnCmt.textContent = "Comment";
        top.append(pill, btnCmt);

        const req = document.createElement("p");
        req.className = "cr-item-title";
        req.textContent = c.requirement;
        card.append(top, req);

        if (c.quote) {
          const qt = document.createElement("p");
          qt.className = "cr-quote";
          qt.textContent = `From your message: "${c.quote}"`;
          card.appendChild(qt);
        }

        const slot = document.createElement("div");
        card.appendChild(slot);
        attachCommentBox(slot, c.id, c.requirement, btnCmt);
        els.confirmedList.appendChild(card);
      });
    }

    // Open points
    const openPoints = brief.open_points || [];
    els.openSubsection.hidden = openPoints.length === 0;
    els.openList.innerHTML = "";
    openPoints.forEach((op) => {
      const card = document.createElement("article");
      card.className = "cr-item-card is-amber";

      const top = document.createElement("div");
      top.className = "cr-item-top";
      const pill = document.createElement("span");
      pill.className = "pill pill-amber";
      pill.textContent = op.kind || "To confirm";
      const btnCmt = document.createElement("button");
      btnCmt.type = "button";
      btnCmt.className = "act-btn";
      btnCmt.textContent = "Comment";
      top.append(pill, btnCmt);

      const title = document.createElement("p");
      title.className = "cr-item-title";
      title.textContent = op.title;
      card.append(top, title);

      if (op.detail) {
        const det = document.createElement("p");
        det.className = "muted small";
        det.textContent = op.detail;
        card.appendChild(det);
      }

      const slot = document.createElement("div");
      card.appendChild(slot);
      attachCommentBox(slot, op.id, op.title, btnCmt);
      els.openList.appendChild(card);
    });

    // Supporting dependencies
    const deps = brief.dependencies || [];
    els.depsSubsection.hidden = deps.length === 0;
    els.depsList.innerHTML = "";
    deps.forEach((d) => {
      const card = document.createElement("article");
      card.className = "cr-item-card";

      const top = document.createElement("div");
      top.className = "cr-item-top";
      const pill = document.createElement("span");
      pill.className = "pill pill-neutral";
      pill.textContent = d.status === "accepted" ? "Planned" : "To confirm";
      const btnCmt = document.createElement("button");
      btnCmt.type = "button";
      btnCmt.className = "act-btn";
      btnCmt.textContent = "Comment";
      top.append(pill, btnCmt);

      const title = document.createElement("p");
      title.className = "cr-item-title";
      title.textContent = `${d.supporting_feature} (for ${d.feature})`;

      const slot = document.createElement("div");
      card.append(top, title, slot);
      attachCommentBox(slot, d.id, d.supporting_feature, btnCmt);
      els.depsList.appendChild(card);
    });

    els.loading.hidden = true;
    els.error.hidden = true;
    els.content.hidden = false;
  }

  async function submitDecision(decision) {
    els.nameErr.hidden = true;
    els.submitErr.hidden = true;
    const name = els.clientName.value.trim();
    if (!name) {
      els.nameErr.textContent = "Please enter your name so the builder knows who reviewed this brief.";
      els.nameErr.hidden = false;
      els.clientName.focus();
      return;
    }
    rememberClientName(name);

    // Flush any pending debounced autosaves into the batch payload
    debounceTimers.forEach((t) => clearTimeout(t));
    debounceTimers.clear();

    const answers = [];
    const qs = (reviewState && reviewState.brief && reviewState.brief.questions) || [];
    qs.forEach((q) => {
      const val = (answerDrafts.get(q.id) || "").trim();
      if (val) answers.push({ target_id: q.id, target_label: q.text, body: val });
    });

    const comments = [];
    commentDrafts.forEach((body, targetId) => {
      if ((body || "").trim()) {
        comments.push({ target_id: targetId, target_label: targetId, body: body.trim() });
      }
    });

    els.btnApprove.disabled = true;
    els.btnChanges.disabled = true;
    setSaveStatus("Submitting...", "saving");

    try {
      const res = await fetch(`/api/public/review/${encodeURIComponent(token)}/replies`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_name: name,
          answers,
          comments,
          decision,
          note: els.overallNote.value.trim()
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        els.submitErr.textContent = data.error || "Could not save your decision. Please try again.";
        els.submitErr.hidden = false;
        setSaveStatus("Submission failed", "error");
        return;
      }

      els.overallNote.value = "";
      renderReview(data.review);
      setSaveStatus(decision === "approved" ? "Approved & saved" : "Feedback sent", "saved");
      els.confirmation.scrollIntoView({ behavior: "smooth", block: "center" });
    } catch (_err) {
      els.submitErr.textContent = "Network error while sending your response. Please check your connection.";
      els.submitErr.hidden = false;
      setSaveStatus("Network error", "error");
    } finally {
      els.btnApprove.disabled = false;
      els.btnChanges.disabled = false;
    }
  }

  els.clientName.addEventListener("input", () => {
    els.nameErr.hidden = true;
    rememberClientName(els.clientName.value.trim());
  });
  els.btnApprove.addEventListener("click", () => submitDecision("approved"));
  els.btnChanges.addEventListener("click", () => submitDecision("changes_requested"));

  async function init() {
    if (!token) {
      showErrorState("not_found", "No review token was provided in the URL.");
      return;
    }
    try {
      const res = await fetch(`/api/public/review/${encodeURIComponent(token)}`, {
        headers: { "Accept": "application/json" }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.review) {
        showErrorState(data.code || "not_found", data.error);
        return;
      }
      renderReview(data.review);
    } catch (_err) {
      showErrorState("network_error", "Could not connect to BriefReady. Please refresh the page.");
    }
  }

  init();
})();
