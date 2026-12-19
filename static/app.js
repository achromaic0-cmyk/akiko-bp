const DEFAULT_MEMBERS = [];
const STORAGE_MEMBERS_KEY = "bp_members_v1";
const STORAGE_ACTIVE_KEY = "bp_active_member_v1";
const STORAGE_THEME_KEY = "bp_theme_v1";
const STORAGE_CLEANED_DEFAULTS_KEY = "bp_cleaned_defaults_v1";

let members = loadLocalMembers();
let activeMember = loadActiveMember();
let currentRecords = [];
let todaySummaryData = null;

// DOM Elements
const memberPillsEl = document.getElementById("member-pills");
const addMemberBtn = document.getElementById("add-member-btn");
const themeToggleBtn = document.getElementById("theme-toggle");
const storageBadgeEl = document.getElementById("storage-badge");

const formEl = document.getElementById("bp-form");
const inputSys = document.getElementById("input-sys");
const inputDia = document.getElementById("input-dia");
const inputPulse = document.getElementById("input-pulse");
const backfillToggleBtn = document.getElementById("backfill-toggle-btn");
const backfillPanel = document.getElementById("backfill-panel");
const inputRecordedAt = document.getElementById("input-recorded-at");
const timeModeHint = document.getElementById("time-mode-hint");
const submitBtn = document.getElementById("submit-btn");
const shareLatestBtn = document.getElementById("share-latest-btn");
const feedbackBanner = document.getElementById("feedback-banner");
const shareFallbackBox = document.getElementById("share-fallback-box");

const ringSys = document.getElementById("ring-sys");
const ringDia = document.getElementById("ring-dia");
const ringPulse = document.getElementById("ring-pulse");
const ringsEmoji = document.getElementById("rings-emoji");
const latestSysEl = document.getElementById("latest-sys");
const latestDiaEl = document.getElementById("latest-dia");
const latestPulseEl = document.getElementById("latest-pulse");
const latestPulseStatusEl = document.getElementById("latest-pulse-status");
const latestMetaEl = document.getElementById("latest-meta");
const latestStatusBadge = document.getElementById("latest-status-badge");
const ringsCardTitle = document.getElementById("rings-card-title");
const ringsCarousel = document.getElementById("rings-carousel");
const slidePrevBtn = document.getElementById("slide-prev-btn");
const slideNextBtn = document.getElementById("slide-next-btn");
const slideDots = document.querySelectorAll(".slide-dot");

const dailyCountBadge = document.getElementById("daily-count-badge");
const dailySummaryContent = document.getElementById("daily-summary-content");
const shareDailyBtn = document.getElementById("share-daily-btn");

const avgSysBadge = document.getElementById("avg-sys-badge");
const avgDiaBadge = document.getElementById("avg-dia-badge");
const avgPulseBadge = document.getElementById("avg-pulse-badge");
const chartSysWrap = document.getElementById("chart-sys-wrap");
const chartDiaWrap = document.getElementById("chart-dia-wrap");
const chartPulseWrap = document.getElementById("chart-pulse-wrap");

const historyListEl = document.getElementById("history-list");
const historyCountBadge = document.getElementById("history-count-badge");
const exportCsvBtn = document.getElementById("export-csv-btn");

let isBackfillMode = false;

function formatLocalDatetimeInput(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function getTodayDateKeyTaipei() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

if (backfillToggleBtn) {
  backfillToggleBtn.addEventListener("click", () => {
    isBackfillMode = !isBackfillMode;
    backfillPanel.classList.toggle("hidden", !isBackfillMode);
    backfillToggleBtn.setAttribute("aria-expanded", String(isBackfillMode));
    if (isBackfillMode) {
      if (!inputRecordedAt.value) {
        inputRecordedAt.value = formatLocalDatetimeInput(new Date());
      }
      backfillToggleBtn.textContent = "✕ 取消補登";
      timeModeHint.textContent = "📅 補登過去時間模式";
      submitBtn.textContent = "補登並同步至雲端";
    } else {
      backfillToggleBtn.textContent = "📅 補登過去資料";
      timeModeHint.textContent = "⏱️ 送出時自動記錄時間";
      submitBtn.textContent = "記錄並同步至雲端";
    }
  });
}

function initCarousel() {
  if (!ringsCarousel) return;

  const slideTitles = ["最新健康環", "收縮壓 SYS 趨勢", "舒張壓 DIA 趨勢", "脈搏 PULSE 趨勢"];
  let currentSlide = 0;

  const updateSlideUI = (idx) => {
    currentSlide = Math.max(0, Math.min(slideTitles.length - 1, idx));
    slideDots.forEach((dot, i) => dot.classList.toggle("active", i === currentSlide));
    if (ringsCardTitle) {
      ringsCardTitle.textContent = slideTitles[currentSlide];
    }
  };

  const goToSlide = (idx) => {
    const target = Math.max(0, Math.min(slideTitles.length - 1, idx));
    const width = ringsCarousel.clientWidth || 1;
    ringsCarousel.scrollTo({ left: target * width, behavior: "smooth" });
    updateSlideUI(target);
  };

  ringsCarousel.addEventListener("scroll", () => {
    const width = ringsCarousel.clientWidth || 1;
    const idx = Math.round(ringsCarousel.scrollLeft / width);
    updateSlideUI(idx);
  });

  slideDots.forEach((dot) => {
    dot.addEventListener("click", () => {
      const idx = parseInt(dot.getAttribute("data-slide") || "0", 10);
      goToSlide(idx);
    });
  });

  if (slidePrevBtn) slidePrevBtn.addEventListener("click", () => goToSlide(currentSlide - 1));
  if (slideNextBtn) slideNextBtn.addEventListener("click", () => goToSlide(currentSlide + 1));
}

function initCollapsibles() {
  document.querySelectorAll(".collapse-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetId = btn.getAttribute("data-target");
      const bodyEl = document.getElementById(targetId);
      const headerEl = btn.closest(".card-header");
      if (!bodyEl) return;

      const isCollapsed = bodyEl.classList.toggle("collapsed");
      if (headerEl) headerEl.classList.toggle("is-collapsed", isCollapsed);
      btn.setAttribute("aria-expanded", String(!isCollapsed));
      btn.textContent = isCollapsed ? "展開 ▼" : "收合 ▲";
    });
  });
}

function loadLocalMembers() {
  try {
    const raw = localStorage.getItem(STORAGE_MEMBERS_KEY);
    if (raw) {
      let parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        if (!localStorage.getItem(STORAGE_CLEANED_DEFAULTS_KEY)) {
          parsed = parsed.filter((m) => m !== "爸爸" && m !== "媽媽");
          localStorage.setItem(STORAGE_MEMBERS_KEY, JSON.stringify(parsed));
          localStorage.setItem(STORAGE_CLEANED_DEFAULTS_KEY, "1");
        }
        return parsed;
      }
    }
  } catch (_) {}
  localStorage.setItem(STORAGE_CLEANED_DEFAULTS_KEY, "1");
  return [...DEFAULT_MEMBERS];
}

async function syncMembersFromCloud() {
  try {
    const resp = await fetch("/api/members", { cache: "no-store" });
    if (!resp.ok) throw new Error("無法取得對象清單");
    const data = await resp.json();
    members = Array.isArray(data.members) ? data.members : [];
    saveMembers();
    if (!activeMember || !members.includes(activeMember)) {
      activeMember = members.length > 0 ? members[0] : "";
      localStorage.setItem(STORAGE_ACTIVE_KEY, activeMember);
    }
    renderMembers();
  } catch (err) {
    console.error("同步對象清單失敗:", err);
  }
}

function saveMembers() {
  localStorage.setItem(STORAGE_MEMBERS_KEY, JSON.stringify(members));
}

function loadActiveMember() {
  const saved = localStorage.getItem(STORAGE_ACTIVE_KEY);
  if (saved && members.includes(saved)) return saved;
  return members.length > 0 ? members[0] : "";
}

function initTheme() {
  const saved = localStorage.getItem(STORAGE_THEME_KEY) || "dark";
  document.documentElement.setAttribute("data-theme", saved);
  themeToggleBtn.textContent = saved === "dark" ? "☀️" : "🌙";
}

themeToggleBtn.addEventListener("click", () => {
  const current = document.documentElement.getAttribute("data-theme") || "dark";
  const next = current === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  localStorage.setItem(STORAGE_THEME_KEY, next);
  themeToggleBtn.textContent = next === "dark" ? "☀️" : "🌙";
});

function renderMembers() {
  memberPillsEl.innerHTML = "";
  members.forEach((name) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `pill-btn ${name === activeMember ? "active" : ""}`;

    const labelSpan = document.createElement("span");
    labelSpan.textContent = name;
    btn.appendChild(labelSpan);

    const removeSpan = document.createElement("span");
    removeSpan.className = "pill-remove";
    removeSpan.textContent = "×";
    removeSpan.title = `移除 ${name}`;
    removeSpan.setAttribute("aria-label", `移除 ${name}`);
    removeSpan.addEventListener("click", async (e) => {
      e.stopPropagation();
      if (!confirm(`確定要從所有裝置的選單移除「${name}」嗎？（不會刪除雲端歷史紀錄）`)) return;
      try {
        const resp = await fetch(`/api/members/${encodeURIComponent(name)}`, {
          method: "DELETE",
        });
        if (resp.ok) {
          const data = await resp.json();
          members = data.members || members.filter((m) => m !== name);
        } else {
          members = members.filter((m) => m !== name);
        }
      } catch (_) {
        members = members.filter((m) => m !== name);
      }
      saveMembers();
      if (activeMember === name) {
        activeMember = members.length > 0 ? members[0] : "";
        localStorage.setItem(STORAGE_ACTIVE_KEY, activeMember);
      }
      renderMembers();
      fetchRecords();
    });
    btn.appendChild(removeSpan);

    btn.addEventListener("click", () => {
      activeMember = name;
      localStorage.setItem(STORAGE_ACTIVE_KEY, activeMember);
      renderMembers();
      fetchRecords();
    });
    memberPillsEl.appendChild(btn);
  });
}

addMemberBtn.addEventListener("click", async () => {
  const name = prompt("請輸入要新增的對象稱呼：");
  if (!name) return;
  const cleaned = name.trim();
  if (!cleaned) return;
  try {
    const resp = await fetch("/api/members", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: cleaned }),
    });
    if (resp.ok) {
      const data = await resp.json();
      members = data.members || members;
    } else if (!members.includes(cleaned)) {
      members.push(cleaned);
    }
  } catch (_) {
    if (!members.includes(cleaned)) members.push(cleaned);
  }
  saveMembers();
  activeMember = cleaned;
  localStorage.setItem(STORAGE_ACTIVE_KEY, activeMember);
  renderMembers();
  fetchRecords();
});

// 高齡友善數字輸入：收縮壓滿 3 碼、舒張壓與脈搏滿 2 碼自動跳下一格
function setupNumericAutoAdvance(inputEl, nextEl, advanceLength) {
  inputEl.addEventListener("input", () => {
    const digits = inputEl.value.replace(/\D/g, "").slice(0, 3);
    if (inputEl.value !== digits) {
      inputEl.value = digits;
    }
    if (digits.length === advanceLength && nextEl) {
      nextEl.focus();
      if (typeof nextEl.select === "function") {
        nextEl.select();
      }
    }
  });
}

setupNumericAutoAdvance(inputSys, inputDia, 3);
setupNumericAutoAdvance(inputDia, inputPulse, 2);
setupNumericAutoAdvance(inputPulse, submitBtn, 2);

function showFeedback(message, type) {
  feedbackBanner.textContent = message;
  feedbackBanner.className = `feedback-banner ${type}`;
}

function hideFeedback() {
  feedbackBanner.className = "feedback-banner hidden";
}

function showShareFallback(lineShareUrl) {
  if (!shareFallbackBox) return;
  shareFallbackBox.innerHTML = "";
  const msgSpan = document.createElement("span");
  msgSpan.textContent = "瀏覽器阻擋了自動跳轉，請點擊右側連結開啟 LINE 分享（文字已同步複製）：";
  const link = document.createElement("a");
  link.href = lineShareUrl;
  link.target = "_blank";
  link.rel = "noopener";
  link.textContent = "開啟 LINE 分享 →";
  shareFallbackBox.appendChild(msgSpan);
  shareFallbackBox.appendChild(link);
  shareFallbackBox.classList.remove("hidden");
}

function hideShareFallback() {
  if (shareFallbackBox) {
    shareFallbackBox.classList.add("hidden");
    shareFallbackBox.innerHTML = "";
  }
}

// B 方案：LINE 分享選擇器（LIFF shareTargetPicker 優先；一般瀏覽器同步呼叫 window.open 避免 iOS Safari 阻擋）
function shareToFamilyGroup(shareText, flexMessage) {
  hideShareFallback();

  if (
    window.liff &&
    typeof window.liff.isInClient === "function" &&
    window.liff.isInClient() &&
    typeof window.liff.isApiAvailable === "function" &&
    window.liff.isApiAvailable("shareTargetPicker") &&
    flexMessage
  ) {
    window.liff
      .shareTargetPicker([flexMessage])
      .then((res) => {
        if (res) {
          showFeedback("✅ 已成功發佈至家庭群組！", "success");
        }
      })
      .catch((err) => {
        console.warn("LIFF shareTargetPicker 失敗，改用網址分享:", err);
        const fallbackUrl = `https://line.me/R/share?text=${encodeURIComponent(shareText)}`;
        showShareFallback(fallbackUrl);
      });
    return;
  }

  const lineShareUrl = `https://line.me/R/share?text=${encodeURIComponent(shareText)}`;

  // 必須在點擊事件中同步呼叫 window.open，絕對不可放在 await 之後（否則 iOS Safari 會阻擋彈窗）
  const win = window.open(lineShareUrl, "_blank", "noopener");

  // 剪貼簿複製改為背景非同步執行
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    navigator.clipboard.writeText(shareText).catch(() => {});
  }

  if (!win || win.closed) {
    showShareFallback(lineShareUrl);
  }
}

function getAppPublicUrl() {
  return window.location.origin;
}

function buildSingleShareText(r) {
  const lines = [
    `【阿秋血壓觀測站】`,
    `👤 對象：${r.member}`,
    `🕒 時間：${r.display_time}（${r.period}）`,
    `━━━━━━━━━━━━━━`,
    `❤️ 收縮壓：${r.sys} mmHg`,
    `💙 舒張壓：${r.dia} mmHg`,
    `💓 脈　搏：${r.pulse} 次/分`,
    `━━━━━━━━━━━━━━`,
    `📌 血壓評估：${r.emoji} ${r.status}`,
  ];
  if (r.pulse_status) {
    lines.push(`📌 脈搏評估：${r.pulse_emoji} ${r.pulse_status}`);
  }
  lines.push(``);
  lines.push(`🔗 查看完整趨勢與歷史紀錄：`);
  lines.push(getAppPublicUrl());
  return lines.join("\n");
}

function buildSingleFlexMessage(r) {
  const appUrl = getAppPublicUrl();
  return {
    type: "flex",
    altText: `${r.emoji} ${r.member} 血壓紀錄：${r.sys}/${r.dia} mmHg，脈搏 ${r.pulse} (${r.status})`,
    contents: {
      type: "bubble",
      size: "kilo",
      header: {
        type: "box",
        layout: "vertical",
        backgroundColor: "#06C755",
        paddingAll: "14px",
        contents: [
          { type: "text", text: `${r.emoji} ${r.member} 血壓紀錄`, color: "#FFFFFF", weight: "bold", size: "lg" },
          { type: "text", text: `${r.display_time}（${r.period}）`, color: "#FFFFFFCC", size: "xs", margin: "xs" },
        ],
      },
      body: {
        type: "box",
        layout: "vertical",
        spacing: "sm",
        contents: [
          { type: "text", text: `收縮壓：${r.sys} mmHg`, size: "md", weight: "bold" },
          { type: "text", text: `舒張壓：${r.dia} mmHg`, size: "md", weight: "bold" },
          { type: "text", text: `脈　搏：${r.pulse} 次/分`, size: "md", weight: "bold" },
          { type: "separator", margin: "md" },
          { type: "text", text: `血壓評估：${r.emoji} ${r.status}`, size: "sm", margin: "sm" },
          ...(r.pulse_status ? [{ type: "text", text: `脈搏評估：${r.pulse_emoji} ${r.pulse_status}`, size: "sm" }] : []),
        ],
      },
      footer: {
        type: "box",
        layout: "vertical",
        contents: [
          {
            type: "button",
            style: "link",
            height: "sm",
            action: { type: "uri", label: "查看完整趨勢與紀錄 →", uri: appUrl },
          },
        ],
      },
    },
  };
}

function buildDailyShareText(summary) {
  return [
    `【阿秋血壓觀測站｜今日彙整】`,
    `👤 對象：${summary.member}`,
    `📅 日期：${summary.dateKey}（共 ${summary.count} 次）`,
    `━━━━━━━━━━━━━━`,
    `📊 平均血壓：${summary.avgSys} / ${summary.avgDia} mmHg`,
    `💓 平均脈搏：${summary.avgPulse} 次/分`,
    `🔺 今日最高：${summary.maxSys} / ${summary.maxDia} mmHg`,
    `━━━━━━━━━━━━━━`,
    ``,
    `🔗 查看完整趨勢與歷史紀錄：`,
    getAppPublicUrl(),
  ].join("\n");
}

function buildDailyFlexMessage(summary) {
  const appUrl = getAppPublicUrl();
  return {
    type: "flex",
    altText: `📋 ${summary.member} 今日血壓彙整：平均 ${summary.avgSys}/${summary.avgDia} mmHg`,
    contents: {
      type: "bubble",
      size: "kilo",
      header: {
        type: "box",
        layout: "vertical",
        backgroundColor: "#0A84FF",
        paddingAll: "14px",
        contents: [
          { type: "text", text: `📋 ${summary.member} 今日血壓彙整`, color: "#FFFFFF", weight: "bold", size: "lg" },
          { type: "text", text: `${summary.dateKey} ・ 共 ${summary.count} 次量測`, color: "#FFFFFFCC", size: "xs", margin: "xs" },
        ],
      },
      body: {
        type: "box",
        layout: "vertical",
        spacing: "sm",
        contents: [
          { type: "text", text: `平均血壓：${summary.avgSys} / ${summary.avgDia} mmHg`, size: "md", weight: "bold" },
          { type: "text", text: `平均脈搏：${summary.avgPulse} 次/分`, size: "md", weight: "bold" },
          { type: "text", text: `今日最高：${summary.maxSys} / ${summary.maxDia} mmHg`, size: "sm", color: "#636366" },
        ],
      },
      footer: {
        type: "box",
        layout: "vertical",
        contents: [
          {
            type: "button",
            style: "link",
            height: "sm",
            action: { type: "uri", label: "查看完整趨勢與紀錄 →", uri: appUrl },
          },
        ],
      },
    },
  };
}

function setRingProgress(circleEl, radius, value, maxVal) {
  const circumference = 2 * Math.PI * radius;
  circleEl.style.strokeDasharray = `${circumference}`;
  if (value === null || value === undefined) {
    circleEl.style.strokeDashoffset = `${circumference}`;
    return;
  }
  const ratio = Math.max(0.06, Math.min(1, value / maxVal));
  const offset = circumference * (1 - ratio);
  circleEl.style.strokeDashoffset = `${offset}`;
}

function updateRings(latest) {
  if (!latest) {
    setRingProgress(ringSys, 92, null, 200);
    setRingProgress(ringDia, 68, null, 130);
    setRingProgress(ringPulse, 44, null, 140);
    latestSysEl.textContent = "--";
    latestDiaEl.textContent = "--";
    latestPulseEl.textContent = "--";
    if (latestPulseStatusEl) latestPulseStatusEl.innerHTML = "";
    latestMetaEl.textContent = `${activeMember || "尚無對象"} 尚未有量測紀錄`;
    latestStatusBadge.textContent = "尚無紀錄";
    latestStatusBadge.className = "status-pill status-neutral";
    ringsEmoji.textContent = "❤️";
    return;
  }

  requestAnimationFrame(() => {
    setRingProgress(ringSys, 92, latest.sys, 180);
    setRingProgress(ringDia, 68, latest.dia, 120);
    setRingProgress(ringPulse, 44, latest.pulse, 130);
  });

  latestSysEl.textContent = latest.sys;
  latestDiaEl.textContent = latest.dia;
  latestPulseEl.textContent = latest.pulse;
  if (latestPulseStatusEl && latest.pulse_status) {
    latestPulseStatusEl.innerHTML = `<span class="status-pill status-${latest.pulse_level}" style="font-size:0.8rem;padding:3px 10px;">${latest.pulse_emoji} ${latest.pulse_status}</span>`;
  }
  latestMetaEl.textContent = `${latest.period} ・ ${latest.display_time}`;
  latestStatusBadge.textContent = `${latest.emoji} ${latest.status}`;
  latestStatusBadge.className = `status-pill status-${latest.status_level}`;
  ringsEmoji.textContent = latest.emoji;
}

function renderDailySummary(records) {
  const todayKey = getTodayDateKeyTaipei();
  const todayRecs = (records || []).filter((r) => (r.date_key || "") === todayKey);

  if (dailyCountBadge) {
    dailyCountBadge.textContent = `今日 ${todayRecs.length} 筆`;
  }

  if (todayRecs.length === 0) {
    todaySummaryData = null;
    dailySummaryContent.innerHTML = `<div class="empty-state">今日（${todayKey}）尚未有量測紀錄</div>`;
    return;
  }

  const count = todayRecs.length;
  const avgSys = Math.round(todayRecs.reduce((s, r) => s + r.sys, 0) / count);
  const avgDia = Math.round(todayRecs.reduce((s, r) => s + r.dia, 0) / count);
  const avgPulse = Math.round(todayRecs.reduce((s, r) => s + r.pulse, 0) / count);
  const maxItem = todayRecs.reduce((a, b) => (b.sys > a.sys ? b : a), todayRecs[0]);

  todaySummaryData = {
    member: activeMember,
    dateKey: todayKey,
    count,
    avgSys,
    avgDia,
    avgPulse,
    maxSys: maxItem.sys,
    maxDia: maxItem.dia,
  };

  dailySummaryContent.innerHTML = `
    <div class="summary-stat">
      <span class="summary-stat-label">平均收縮壓 / 舒張壓</span>
      <span class="summary-stat-value">${avgSys} / ${avgDia} <small style="font-size:0.75rem;color:var(--text-muted)">mmHg</small></span>
    </div>
    <div class="summary-stat">
      <span class="summary-stat-label">平均脈搏</span>
      <span class="summary-stat-value">${avgPulse} <small style="font-size:0.75rem;color:var(--text-muted)">次/分</small></span>
    </div>
    <div class="summary-stat">
      <span class="summary-stat-label">今日最高紀錄</span>
      <span class="summary-stat-value">${maxItem.sys} / ${maxItem.dia} <small style="font-size:0.75rem;color:var(--text-muted)">mmHg</small></span>
    </div>
  `;
}

// 單一指標獨立折線圖渲染共用函式
function renderSingleMetricChart(wrapEl, badgeEl, records, config) {
  const { key, label, unit, color, refValue, gradId } = config;

  if (!records || records.length === 0) {
    badgeEl.textContent = `平均 -- ${unit}`;
    wrapEl.innerHTML = `<div class="empty-state">累積紀錄後將顯示${label}趨勢圖</div>`;
    return;
  }

  // 取最新 20 筆並反轉為由舊到新（左至右）
  const ordered = records.slice(0, 20).reverse();
  const count = ordered.length;
  const values = ordered.map((r) => Number(r[key]));
  const avg = Math.round(values.reduce((sum, v) => sum + v, 0) / count);

  badgeEl.textContent = `平均 ${avg} ${unit}`;

  const width = 420;
  const height = 205;
  const padL = 40;
  const padR = 20;
  const padT = 26;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const minRaw = Math.min(...values, refValue);
  const maxRaw = Math.max(...values, refValue);
  const minY = Math.max(20, Math.floor((minRaw - 10) / 10) * 10);
  const maxY = Math.min(260, Math.ceil((maxRaw + 10) / 10) * 10);

  const yPos = (val) => padT + ((maxY - val) / (maxY - minY || 1)) * plotH;
  const xPos = (idx) =>
    count === 1 ? padL + plotW / 2 : padL + (idx / (count - 1)) * plotW;

  const yRef = yPos(refValue);
  const baselineY = padT + plotH;

  const points = ordered.map((r, i) => `${xPos(i)},${yPos(Number(r[key]))}`).join(" ");
  const areaPoints =
    count > 1
      ? `${xPos(0)},${baselineY} ${points} ${xPos(count - 1)},${baselineY}`
      : "";

  const dotsAndLabels = ordered
    .map((r, i) => {
      const x = xPos(i);
      const val = Number(r[key]);
      const y = yPos(val);
      const showLabel = count <= 10 || i === 0 || i === count - 1 || i % 2 === 0;
      return `
        <circle cx="${x}" cy="${y}" r="4.5" fill="${color}" stroke="var(--surface)" stroke-width="2" />
        ${showLabel ? `<text x="${x}" y="${y - 9}" text-anchor="middle" font-size="11" font-weight="700" fill="${color}">${val}</text>` : ""}
      `;
    })
    .join("");

  const firstDate = (ordered[0].display_time || "").slice(5, 16);
  const lastDate = (ordered[count - 1].display_time || "").slice(5, 16);

  wrapEl.innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" class="trend-svg" role="img" aria-label="${label}長期趨勢折線圖">
      <defs>
        <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${color}" stop-opacity="0.28" />
          <stop offset="100%" stop-color="${color}" stop-opacity="0.01" />
        </linearGradient>
      </defs>

      <!-- 虛線參考基準 -->
      <line x1="${padL}" y1="${yRef}" x2="${width - padR}" y2="${yRef}" stroke="${color}" stroke-width="1.3" stroke-dasharray="5 4" opacity="0.65" />
      <text x="${padL - 6}" y="${yRef + 4}" text-anchor="end" font-size="10.5" font-weight="700" fill="${color}">${refValue}</text>

      <!-- 柔和漸層填色 -->
      ${count > 1 ? `<polygon fill="url(#${gradId})" points="${areaPoints}" />` : ""}

      <!-- 折線 -->
      ${count > 1 ? `<polyline fill="none" stroke="${color}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" points="${points}" />` : ""}

      <!-- 數據點與數值標籤 -->
      ${dotsAndLabels}

      <!-- 起始與最新時間 -->
      <text x="${padL}" y="${height - 8}" text-anchor="start" font-size="10" fill="var(--text-muted)">${firstDate}</text>
      ${count > 1 ? `<text x="${width - padR}" y="${height - 8}" text-anchor="end" font-size="10" fill="var(--text-muted)">${lastDate}</text>` : ""}
    </svg>
  `;
}

function renderAllTrendCharts(records) {
  renderSingleMetricChart(chartSysWrap, avgSysBadge, records, {
    key: "sys",
    label: "收縮壓",
    unit: "mmHg",
    color: "#FF3B30",
    refValue: 120,
    gradId: "grad-sys",
  });
  renderSingleMetricChart(chartDiaWrap, avgDiaBadge, records, {
    key: "dia",
    label: "舒張壓",
    unit: "mmHg",
    color: "#FF9F0A",
    refValue: 80,
    gradId: "grad-dia",
  });
  renderSingleMetricChart(chartPulseWrap, avgPulseBadge, records, {
    key: "pulse",
    label: "脈搏",
    unit: "次/分",
    color: "#30D158",
    refValue: 75,
    gradId: "grad-pulse",
  });
}

function renderHistory(records) {
  if (historyCountBadge) {
    historyCountBadge.textContent = `${records ? records.length : 0} 筆`;
  }

  if (!records || records.length === 0) {
    historyListEl.innerHTML = `<div class="empty-state">${activeMember || "尚無對象"} 目前尚無量測紀錄</div>`;
    return;
  }

  historyListEl.innerHTML = records
    .map(
      (r) => `
      <div class="history-row">
        <div class="history-time tabular">
          ${r.display_time}
          <span class="history-period">${r.period}</span>
        </div>
        <div class="history-bp tabular">${r.sys} / ${r.dia} <small style="font-size:0.75rem;color:var(--text-muted);font-weight:500;">mmHg</small></div>
        <div class="history-pulse tabular">
          💓 ${r.pulse} bpm
          ${r.pulse_status ? `<span class="status-pill status-${r.pulse_level}" style="font-size:0.75rem;padding:2px 8px;margin-left:4px;">${r.pulse_emoji} ${r.pulse_status}</span>` : ""}
        </div>
        <div><span class="status-pill status-${r.status_level}">${r.emoji} ${r.status}</span></div>
        <div class="row-actions">
          <button class="share-row-btn" type="button" data-id="${r.id}" title="分享此筆至 LINE">分享</button>
          <button class="delete-row-btn" type="button" data-id="${r.id}" title="刪除此筆紀錄" aria-label="刪除此筆紀錄">🗑️</button>
        </div>
      </div>
    `
    )
    .join("");

  historyListEl.querySelectorAll(".share-row-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-id");
      const target = currentRecords.find((item) => item.id === id);
      if (!target) return;
      shareToFamilyGroup(buildSingleShareText(target), buildSingleFlexMessage(target));
    });
  });

  historyListEl.querySelectorAll(".delete-row-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-id");
      if (!id) return;
      if (!confirm("確定要刪除這筆血壓紀錄嗎？刪除後雲端資料也會同步移除。")) return;
      btn.disabled = true;
      try {
        const resp = await fetch(`/api/records/${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
        if (!resp.ok) throw new Error("刪除失敗");
        showFeedback("🗑️ 已刪除該筆紀錄並同步至雲端", "success");
        await fetchRecords();
      } catch (err) {
        showFeedback(`❌ 刪除失敗：${err.message}`, "error");
        btn.disabled = false;
      }
    });
  });
}

async function fetchRecords() {
  if (!activeMember) {
    currentRecords = [];
    storageBadgeEl.textContent = "請先點擊「＋ 新增對象」設定測量對象";
    updateRings(null);
    renderDailySummary([]);
    renderAllTrendCharts([]);
    renderHistory([]);
    return;
  }

  try {
    const resp = await fetch(`/api/records?member=${encodeURIComponent(activeMember)}&limit=100`, {
      cache: "no-store",
    });
    if (!resp.ok) throw new Error("無法取得紀錄");
    const data = await resp.json();
    currentRecords = data.records || [];

    const modeLabel = data.storage_mode === "firestore" ? "Cloud Firestore 已連線" : "本機模擬模式 (JSON)";
    storageBadgeEl.textContent = `${activeMember} ・ ${modeLabel}`;

    updateRings(currentRecords[0] || null);
    renderDailySummary(currentRecords);
    renderAllTrendCharts(currentRecords);
    renderHistory(currentRecords);
  } catch (err) {
    storageBadgeEl.textContent = "連線異常，請確認伺服器狀態";
    console.error(err);
  }
}

// 分享入口 1：表單旁「發佈到家庭群組」（分享最新一筆）
if (shareLatestBtn) {
  shareLatestBtn.addEventListener("click", () => {
    if (!currentRecords || currentRecords.length === 0) {
      showFeedback("目前尚無紀錄可分享，請先量測並儲存一筆資料。", "error");
      return;
    }
    const latest = currentRecords[0];
    shareToFamilyGroup(buildSingleShareText(latest), buildSingleFlexMessage(latest));
  });
}

// 分享入口 3：每日彙整「分享今日彙整」
if (shareDailyBtn) {
  shareDailyBtn.addEventListener("click", () => {
    if (!todaySummaryData) {
      showFeedback("今日尚無量測紀錄可供彙整分享。", "error");
      return;
    }
    shareToFamilyGroup(buildDailyShareText(todaySummaryData), buildDailyFlexMessage(todaySummaryData));
  });
}

formEl.addEventListener("submit", async (e) => {
  e.preventDefault();
  hideFeedback();
  hideShareFallback();

  if (!activeMember) {
    showFeedback("請先點擊上方「＋ 新增對象」設定測量對象名稱", "error");
    return;
  }

  const sys = parseInt(inputSys.value, 10);
  const dia = parseInt(inputDia.value, 10);
  const pulse = parseInt(inputPulse.value, 10);

  if (!sys || sys < 40 || sys > 300) {
    showFeedback("請輸入正確的收縮壓 SYS（40–300）", "error");
    inputSys.focus();
    return;
  }
  if (!dia || dia < 20 || dia > 200) {
    showFeedback("請輸入正確的舒張壓 DIA（20–200）", "error");
    inputDia.focus();
    return;
  }
  if (!pulse || pulse < 20 || pulse > 250) {
    showFeedback("請輸入正確的脈搏 PULSE（20–250）", "error");
    inputPulse.focus();
    return;
  }

  if (isBackfillMode && !inputRecordedAt.value) {
    showFeedback("請選擇要補登的日期與時間", "error");
    inputRecordedAt.focus();
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = "傳送紀錄中...";

  try {
    const payload = {
      member: activeMember,
      sys,
      dia,
      pulse,
    };
    if (isBackfillMode && inputRecordedAt.value) {
      payload.recorded_at = inputRecordedAt.value;
    }

    const resp = await fetch("/api/records", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!resp.ok) {
      const errData = await resp.json().catch(() => ({}));
      throw new Error(errData.detail || "儲存失敗");
    }

    const result = await resp.json();
    const rec = result.record;

    showFeedback(
      `✅ ${rec.emoji} 已記錄 ${rec.member}（${rec.period} ${rec.display_time}）：${rec.sys}/${rec.dia}，脈搏 ${rec.pulse}｜可點擊綠色「發佈到家庭群組」分享`,
      "success"
    );

    inputSys.value = "";
    inputDia.value = "";
    inputPulse.value = "";
    inputSys.focus();

    await fetchRecords();
  } catch (err) {
    showFeedback(`❌ 發生錯誤：${err.message}`, "error");
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = isBackfillMode ? "補登並同步至雲端" : "記錄並同步至雲端";
  }
});

// 一鍵匯出 CSV（含 UTF-8 BOM \uFEFF，確保台灣 Excel 開啟中文不亂碼）
exportCsvBtn.addEventListener("click", () => {
  if (!currentRecords.length) {
    showFeedback("目前沒有可匯出的紀錄喔！", "error");
    return;
  }

  const header = ["對象", "量測時間", "時段", "收縮壓(SYS)", "舒張壓(DIA)", "脈搏(PULSE)", "血壓分級", "脈搏分級"];
  const rows = currentRecords.map((r) => [
    r.member,
    r.display_time,
    r.period,
    r.sys,
    r.dia,
    r.pulse,
    r.status,
    r.pulse_status || "",
  ]);

  const escapeCsv = (val) => {
    const str = String(val ?? "");
    return `"${str.replace(/"/g, '""')}"`;
  };

  const csvBody = [header, ...rows].map((row) => row.map(escapeCsv).join(",")).join("\r\n");
  const blob = new Blob(["\uFEFF" + csvBody], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);

  const today = new Date().toISOString().slice(0, 10);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${activeMember}_血壓紀錄_${today}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
});

// 初始化
async function initApp() {
  initTheme();
  initCarousel();
  initCollapsibles();
  renderMembers();
  await syncMembersFromCloud();
  await fetchRecords();
}

document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState === "visible") {
    await syncMembersFromCloud();
    await fetchRecords();
  }
});

initApp();
