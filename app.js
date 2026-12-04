"use strict";

/* ============================================================================
 * CONSTANTS & STORAGE KEYS
 * ========================================================================== */
const STORAGE_ENTRIES_KEY = "recovery_calendar_entries_v1";
const STORAGE_SETTINGS_KEY = "recovery_calendar_settings_v1";

const VALID_STATUSES = ["clear", "half", "full"];
const STATUS_LABELS = { clear: "Clear", half: "Half", full: "Full" };
const SINGLE_CYCLE = [null, "clear", "half", "full"];
const MAX_MULTI_ENTRIES = 3;

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];
const SHORT_MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"
];
const SHORT_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/* ============================================================================
 * STATE
 * Data model: entries = { "YYYY-MM-DD": ["clear", "half", ...] } (1 to 3 items)
 * Empty days are omitted from storage to keep the object minimal.
 * ========================================================================== */
let entries = sanitizeEntriesMap(loadJSON(STORAGE_ENTRIES_KEY, {}));
let settings = {
  multiEntry: Boolean(loadJSON(STORAGE_SETTINGS_KEY, { multiEntry: false }).multiEntry)
};

const initialNow = new Date();
let viewYear = initialNow.getFullYear();
let viewMonth = initialNow.getMonth();
let lastRenderedTodayKey = dateToKey(initialNow);
let activeSheetDateKey = null;

/* ============================================================================
 * DOM REFERENCES
 * ========================================================================== */
const els = {
  calendarTitle: document.getElementById("calendar-title"),
  calendarGrid: document.getElementById("calendar-grid"),
  prevMonth: document.getElementById("prev-month"),
  nextMonth: document.getElementById("next-month"),
  todayBtn: document.getElementById("today-btn"),
  modeHint: document.getElementById("mode-hint"),

  weekRange: document.getElementById("week-range"),
  monthRange: document.getElementById("month-range"),
  yearRange: document.getElementById("year-range"),

  weekClear: document.getElementById("week-clear"),
  weekHalf: document.getElementById("week-half"),
  weekFull: document.getElementById("week-full"),
  monthClear: document.getElementById("month-clear"),
  monthHalf: document.getElementById("month-half"),
  monthFull: document.getElementById("month-full"),
  yearClear: document.getElementById("year-clear"),
  yearHalf: document.getElementById("year-half"),
  yearFull: document.getElementById("year-full"),

  // Day picker sheet
  daySheet: document.getElementById("day-sheet"),
  daySheetTitle: document.getElementById("day-sheet-title"),
  daySheetSubtitle: document.getElementById("day-sheet-subtitle"),
  daySlots: document.getElementById("day-slots"),
  pickButtons: document.querySelectorAll(".pick-btn"),
  clearDayBtn: document.getElementById("clear-day-btn"),
  doneDayBtn: document.getElementById("done-day-btn"),
  closeDaySheet: document.getElementById("close-day-sheet"),

  // Settings & backup sheet
  settingsBtn: document.getElementById("settings-btn"),
  settingsSheet: document.getElementById("settings-sheet"),
  closeSettings: document.getElementById("close-settings"),
  multiToggle: document.getElementById("multi-toggle"),
  exportBtn: document.getElementById("export-btn"),
  importBtn: document.getElementById("import-btn"),
  importFile: document.getElementById("import-file"),
  backupFeedback: document.getElementById("backup-feedback")
};

/* ============================================================================
 * TIMEZONE-SAFE LOCAL DATE HELPERS
 * ========================================================================== */
function pad2(n) {
  return String(n).padStart(2, "0");
}

function formatDateKey(year, monthIndex, day) {
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
}

function dateToKey(date) {
  return formatDateKey(date.getFullYear(), date.getMonth(), date.getDate());
}

function parseDateKey(key) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  // Reject impossible dates like 2026-02-31
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

function formatReadableDate(key) {
  const date = parseDateKey(key);
  if (!date) return key;
  return `${SHORT_WEEKDAYS[date.getDay()]}, ${SHORT_MONTHS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
}

function getCurrentSundayWeek() {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay());
  const keys = new Set();

  for (let i = 0; i < 7; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    keys.add(dateToKey(d));
  }

  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
  const label = start.getMonth() === end.getMonth()
    ? `${SHORT_MONTHS[start.getMonth()]} ${start.getDate()}–${end.getDate()}`
    : `${SHORT_MONTHS[start.getMonth()]} ${start.getDate()}–${SHORT_MONTHS[end.getMonth()]} ${end.getDate()}`;

  return { keys, label };
}

/* ============================================================================
 * STORAGE & VALIDATION
 * ========================================================================== */
function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveEntries() {
  try {
    localStorage.setItem(STORAGE_ENTRIES_KEY, JSON.stringify(entries));
  } catch (err) {
    console.error("Could not save entries:", err);
  }
}

function saveSettings() {
  try {
    localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(settings));
  } catch (err) {
    console.error("Could not save settings:", err);
  }
}

function sanitizeEntriesMap(raw) {
  const clean = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return clean;

  for (const [key, value] of Object.entries(raw)) {
    if (!parseDateKey(key) || !Array.isArray(value)) continue;
    const validItems = value
      .filter((item) => VALID_STATUSES.includes(item))
      .slice(0, MAX_MULTI_ENTRIES);
    if (validItems.length > 0) {
      clean[key] = validItems;
    }
  }
  return clean;
}

function setDayEntries(dateKey, list) {
  if (!list || list.length === 0) {
    delete entries[dateKey];
  } else {
    entries[dateKey] = list.slice(0, MAX_MULTI_ENTRIES);
  }
  saveEntries();
}

function vibrateTap() {
  if (typeof navigator.vibrate === "function") {
    navigator.vibrate(8);
  }
}

/* ============================================================================
 * RENDERING: CALENDAR CELLS & REAL-TIME COUNTERS
 * ========================================================================== */
function renderDayCellContent(btn, dateKey, dayNumber) {
  const list = entries[dateKey] || [];
  btn.innerHTML = "";
  btn.classList.remove("multi");
  delete btn.dataset.single;

  if (list.length === 1) {
    btn.dataset.single = list[0];
  } else if (list.length > 1) {
    btn.classList.add("multi");
    const segWrap = document.createElement("span");
    segWrap.className = "cell-segments";
    segWrap.setAttribute("aria-hidden", "true");

    for (const status of list) {
      const seg = document.createElement("span");
      seg.className = `cell-seg ${status}`;
      segWrap.appendChild(seg);
    }
    btn.appendChild(segWrap);
  }

  const numEl = document.createElement("span");
  numEl.className = "cell-num";
  numEl.textContent = String(dayNumber);
  btn.appendChild(numEl);

  const statusSummary = list.length
    ? list.map((s) => STATUS_LABELS[s]).join(", ")
    : "Unmarked";
  btn.setAttribute("aria-label", `${formatReadableDate(dateKey)}: ${statusSummary}`);
}

function renderCalendar() {
  els.calendarTitle.textContent = `${MONTH_NAMES[viewMonth]} ${viewYear}`;
  els.calendarGrid.innerHTML = "";

  const firstWeekday = new Date(viewYear, viewMonth, 1).getDay(); // 0 = Sunday
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const daysInPrevMonth = new Date(viewYear, viewMonth, 0).getDate();
  const todayKey = dateToKey(new Date());
  lastRenderedTodayKey = todayKey;

  const fragment = document.createDocumentFragment();

  // Leading days from previous month
  for (let i = firstWeekday - 1; i >= 0; i--) {
    const cell = document.createElement("div");
    cell.className = "day-cell outside";
    cell.textContent = String(daysInPrevMonth - i);
    fragment.appendChild(cell);
  }

  // Current month days
  for (let day = 1; day <= daysInMonth; day++) {
    const key = formatDateKey(viewYear, viewMonth, day);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "day-cell";
    btn.dataset.date = key;
    btn.dataset.day = String(day);
    if (key === todayKey) btn.classList.add("today");

    renderDayCellContent(btn, key, day);
    fragment.appendChild(btn);
  }

  // Trailing days to complete the final Saturday
  const totalCells = firstWeekday + daysInMonth;
  const trailingCount = (7 - (totalCells % 7)) % 7;
  for (let i = 1; i <= trailingCount; i++) {
    const cell = document.createElement("div");
    cell.className = "day-cell outside";
    cell.textContent = String(i);
    fragment.appendChild(cell);
  }

  els.calendarGrid.appendChild(fragment);
}

function refreshVisibleCell(dateKey) {
  const cell = els.calendarGrid.querySelector(`.day-cell[data-date="${dateKey}"]`);
  if (cell) {
    renderDayCellContent(cell, dateKey, Number(cell.dataset.day));
  }
}

function updateCounters() {
  const now = new Date();
  const yearPrefix = `${now.getFullYear()}-`;
  const monthPrefix = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-`;
  const { keys: weekKeys, label: weekLabel } = getCurrentSundayWeek();

  els.weekRange.textContent = weekLabel;
  els.monthRange.textContent = `${SHORT_MONTHS[now.getMonth()]} ${now.getFullYear()}`;
  els.yearRange.textContent = String(now.getFullYear());

  const totals = {
    week: { clear: 0, half: 0, full: 0 },
    month: { clear: 0, half: 0, full: 0 },
    year: { clear: 0, half: 0, full: 0 }
  };

  for (const [dateKey, list] of Object.entries(entries)) {
    if (!Array.isArray(list) || list.length === 0) continue;

    const inYear = dateKey.startsWith(yearPrefix);
    const inMonth = dateKey.startsWith(monthPrefix);
    const inWeek = weekKeys.has(dateKey);

    if (!inYear && !inMonth && !inWeek) continue;

    for (const status of list) {
      if (!VALID_STATUSES.includes(status)) continue;
      if (inYear) totals.year[status]++;
      if (inMonth) totals.month[status]++;
      if (inWeek) totals.week[status]++;
    }
  }

  els.weekClear.textContent = totals.week.clear;
  els.weekHalf.textContent = totals.week.half;
  els.weekFull.textContent = totals.week.full;

  els.monthClear.textContent = totals.month.clear;
  els.monthHalf.textContent = totals.month.half;
  els.monthFull.textContent = totals.month.full;

  els.yearClear.textContent = totals.year.clear;
  els.yearHalf.textContent = totals.year.half;
  els.yearFull.textContent = totals.year.full;
}

function updateModeHint() {
  els.modeHint.textContent = settings.multiEntry ? "Tap day (up to 3)" : "Tap to cycle";
  els.multiToggle.checked = settings.multiEntry;
}

/* ============================================================================
 * DAY INTERACTION: 1-PER-DAY CYCLING & MULTI-ENTRY SHEET
 * ========================================================================== */
function handleDayTap(dateKey, cellEl) {
  const current = entries[dateKey] || [];

  // Default 1-per-day mode: instant cycle on unmarked or single-entry days.
  // If a day previously has 2-3 entries, open the sheet instead of erasing them.
  if (!settings.multiEntry && current.length <= 1) {
    const currentStatus = current[0] || null;
    const nextStatus = SINGLE_CYCLE[(SINGLE_CYCLE.indexOf(currentStatus) + 1) % SINGLE_CYCLE.length];
    setDayEntries(dateKey, nextStatus ? [nextStatus] : []);
    renderDayCellContent(cellEl, dateKey, Number(cellEl.dataset.day));
    updateCounters();
    vibrateTap();
    return;
  }

  openDaySheet(dateKey);
}

function openDaySheet(dateKey) {
  activeSheetDateKey = dateKey;
  renderDaySheet();
  els.daySheet.classList.remove("hidden");
}

function closeDaySheet() {
  activeSheetDateKey = null;
  els.daySheet.classList.add("hidden");
}

function renderDaySheet() {
  if (!activeSheetDateKey) return;

  const list = entries[activeSheetDateKey] || [];
  const limit = settings.multiEntry ? MAX_MULTI_ENTRIES : 1;

  els.daySheetTitle.textContent = formatReadableDate(activeSheetDateKey);
  if (!settings.multiEntry && list.length > 1) {
    els.daySheetSubtitle.textContent = `${list.length} entries saved · Tap an entry to remove`;
  } else {
    els.daySheetSubtitle.textContent = `${list.length} of ${limit} logged · Tap an entry to remove`;
  }

  els.daySlots.innerHTML = "";
  const slotsToShow = Math.max(limit, list.length);

  for (let i = 0; i < slotsToShow; i++) {
    const status = list[i];
    if (status) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `slot-pill filled ${status}`;
      btn.dataset.removeIndex = String(i);
      btn.setAttribute("aria-label", `Remove ${STATUS_LABELS[status]}`);
      btn.innerHTML = `<span>${STATUS_LABELS[status]}</span><span class="slot-remove" aria-hidden="true">&times;</span>`;
      els.daySlots.appendChild(btn);
    } else {
      const empty = document.createElement("div");
      empty.className = "slot-pill";
      empty.textContent = `Slot ${i + 1}`;
      els.daySlots.appendChild(empty);
    }
  }

  const canAddMore = list.length < limit;
  els.pickButtons.forEach((btn) => {
    btn.disabled = !canAddMore;
  });
  els.clearDayBtn.disabled = list.length === 0;
}

/* ============================================================================
 * SETTINGS & LOCAL JSON BACKUP (EXPORT / IMPORT)
 * ========================================================================== */
function openSettings() {
  hideFeedback();
  els.multiToggle.checked = settings.multiEntry;
  els.settingsSheet.classList.remove("hidden");
}

function closeSettings() {
  els.settingsSheet.classList.add("hidden");
}

function showFeedback(message, isError = false) {
  els.backupFeedback.textContent = message;
  els.backupFeedback.classList.toggle("error", isError);
  els.backupFeedback.classList.remove("hidden");
}

function hideFeedback() {
  els.backupFeedback.classList.add("hidden");
  els.backupFeedback.textContent = "";
}

function exportBackup() {
  const todayStr = dateToKey(new Date());
  const payload = {
    app: "recovery-calendar",
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: { multiEntry: settings.multiEntry },
    entries
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `recovery-calendar-backup-${todayStr}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  const dayCount = Object.keys(entries).length;
  showFeedback(`Exported ${dayCount} ${dayCount === 1 ? "day" : "days"} to JSON.`);
}

function validateBackupPayload(parsed) {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Invalid backup file format.");
  }

  // Support both structured backup objects and raw date-map objects
  const rawEntries = parsed.entries && typeof parsed.entries === "object" && !Array.isArray(parsed.entries)
    ? parsed.entries
    : parsed;

  const validatedEntries = {};
  let totalSelections = 0;

  for (const [key, value] of Object.entries(rawEntries)) {
    if (!parseDateKey(key)) {
      throw new Error(`Invalid date found in backup: "${key}".`);
    }
    if (!Array.isArray(value) || value.length > MAX_MULTI_ENTRIES) {
      throw new Error(`Invalid entry list for ${key}.`);
    }
    for (const item of value) {
      if (!VALID_STATUSES.includes(item)) {
        throw new Error(`Invalid selection "${String(item)}" on ${key}.`);
      }
    }
    if (value.length > 0) {
      validatedEntries[key] = [...value];
      totalSelections += value.length;
    }
  }

  const importedMulti = typeof parsed.settings?.multiEntry === "boolean"
    ? parsed.settings.multiEntry
    : null;

  return {
    validatedEntries,
    importedMulti,
    dayCount: Object.keys(validatedEntries).length,
    totalSelections
  };
}

function handleImportFile(file) {
  if (!file) return;
  const reader = new FileReader();

  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result));
      const { validatedEntries, importedMulti, dayCount, totalSelections } = validateBackupPayload(parsed);

      const confirmed = window.confirm(
        `Restore ${dayCount} ${dayCount === 1 ? "day" : "days"} (${totalSelections} total ${totalSelections === 1 ? "selection" : "selections"})?\n\nThis will replace your current calendar data on this device.`
      );
      if (!confirmed) return;

      entries = validatedEntries;
      saveEntries();

      if (importedMulti !== null) {
        settings.multiEntry = importedMulti;
        saveSettings();
        updateModeHint();
      }

      renderCalendar();
      updateCounters();
      showFeedback(`Restored ${dayCount} ${dayCount === 1 ? "day" : "days"} (${totalSelections} selections).`);
    } catch (err) {
      showFeedback(err.message || "Could not read backup file.", true);
    } finally {
      els.importFile.value = "";
    }
  };

  reader.onerror = () => {
    showFeedback("Failed to read the selected file.", true);
    els.importFile.value = "";
  };

  reader.readAsText(file);
}

/* ============================================================================
 * EVENT LISTENERS
 * ========================================================================== */
els.calendarGrid.addEventListener("click", (e) => {
  const cell = e.target.closest(".day-cell[data-date]");
  if (!cell) return;
  handleDayTap(cell.dataset.date, cell);
});

els.prevMonth.addEventListener("click", () => {
  viewMonth--;
  if (viewMonth < 0) {
    viewMonth = 11;
    viewYear--;
  }
  renderCalendar();
});

els.nextMonth.addEventListener("click", () => {
  viewMonth++;
  if (viewMonth > 11) {
    viewMonth = 0;
    viewYear++;
  }
  renderCalendar();
});

els.todayBtn.addEventListener("click", () => {
  const now = new Date();
  viewYear = now.getFullYear();
  viewMonth = now.getMonth();
  renderCalendar();
  updateCounters();
});

// Swipe left/right to navigate months
let touchStartX = 0;
let touchStartY = 0;

els.calendarGrid.addEventListener("touchstart", (e) => {
  touchStartX = e.changedTouches[0].screenX;
  touchStartY = e.changedTouches[0].screenY;
}, { passive: true });

els.calendarGrid.addEventListener("touchend", (e) => {
  const dx = e.changedTouches[0].screenX - touchStartX;
  const dy = e.changedTouches[0].screenY - touchStartY;
  if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
    if (dx < 0) els.nextMonth.click();
    else els.prevMonth.click();
  }
}, { passive: true });

// Day picker sheet events
els.daySlots.addEventListener("click", (e) => {
  const pill = e.target.closest("[data-remove-index]");
  if (!pill || !activeSheetDateKey) return;

  const idx = Number(pill.dataset.removeIndex);
  const updated = [...(entries[activeSheetDateKey] || [])];
  updated.splice(idx, 1);

  setDayEntries(activeSheetDateKey, updated);
  refreshVisibleCell(activeSheetDateKey);
  updateCounters();
  renderDaySheet();
  vibrateTap();
});

els.pickButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    if (!activeSheetDateKey) return;
    const status = btn.dataset.pick;
    const limit = settings.multiEntry ? MAX_MULTI_ENTRIES : 1;
    const updated = [...(entries[activeSheetDateKey] || [])];
    if (updated.length >= limit) return;

    updated.push(status);
    setDayEntries(activeSheetDateKey, updated);
    refreshVisibleCell(activeSheetDateKey);
    updateCounters();
    renderDaySheet();
    vibrateTap();
  });
});

els.clearDayBtn.addEventListener("click", () => {
  if (!activeSheetDateKey) return;
  setDayEntries(activeSheetDateKey, []);
  refreshVisibleCell(activeSheetDateKey);
  updateCounters();
  renderDaySheet();
  vibrateTap();
});

els.doneDayBtn.addEventListener("click", closeDaySheet);
els.closeDaySheet.addEventListener("click", closeDaySheet);
els.daySheet.addEventListener("click", (e) => {
  if (e.target === els.daySheet) closeDaySheet();
});

// Settings & backup events
els.settingsBtn.addEventListener("click", openSettings);
els.closeSettings.addEventListener("click", closeSettings);
els.settingsSheet.addEventListener("click", (e) => {
  if (e.target === els.settingsSheet) closeSettings();
});

els.multiToggle.addEventListener("change", () => {
  settings.multiEntry = els.multiToggle.checked;
  saveSettings();
  updateModeHint();
});

els.exportBtn.addEventListener("click", exportBackup);
els.importBtn.addEventListener("click", () => els.importFile.click());
els.importFile.addEventListener("change", (e) => {
  handleImportFile(e.target.files?.[0]);
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    closeDaySheet();
    closeSettings();
  }
});

// Refresh "Today" highlight and counters if the app stays open across midnight
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    const currentTodayKey = dateToKey(new Date());
    if (currentTodayKey !== lastRenderedTodayKey) {
      renderCalendar();
      updateCounters();
    }
  }
});

/* ============================================================================
 * STARTUP: PERSISTENT STORAGE & SERVICE WORKER
 * ========================================================================== */
if (navigator.storage && typeof navigator.storage.persist === "function") {
  navigator.storage.persist().catch(() => {});
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch((err) => {
      console.warn("Service worker registration failed:", err);
    });
  });
}

// Initial render
updateModeHint();
renderCalendar();
updateCounters();