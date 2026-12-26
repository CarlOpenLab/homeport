import { computed, reactive, ref } from "vue";
import { message } from "antdv-next";

const DAILY_NOTES_STORAGE_KEY = "homeport-daily-notes-v1";
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_TODO_LENGTH = 200;
const MAX_CONTENT_LENGTH = 50000;
const MAX_TODOS_PER_DAY = 200;

/**
 * @description 将 Date 对象格式化为本地日期键（YYYY-MM-DD），避免 UTC 时区偏移。
 * @param {Date} [date=new Date()] - 目标日期对象
 * @returns {string} 形如 2026-12-26 的本地日期键
 */
export function formatDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * @description 将 YYYY-MM-DD 解析为本地午夜的 Date 对象；非法日期返回 null。
 * @param {string} dateKey - 日期键
 * @returns {Date|null} 本地日期对象
 */
export function parseDateKey(dateKey) {
  if (!DATE_KEY_RE.test(String(dateKey || ""))) return null;
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year
    || date.getMonth() !== month - 1
    || date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

/**
 * @description 基于指定日期键按天偏移，返回新的 YYYY-MM-DD。
 * @param {string} dateKey - 基准日期键
 * @param {number} deltaDays - 偏移天数（正数往后，负数往前）
 * @returns {string} 偏移后的日期键
 */
export function shiftDateKey(dateKey, deltaDays) {
  const base = parseDateKey(dateKey) || new Date();
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + deltaDays);
  return formatDateKey(next);
}

/**
 * @description 计算两个日期键相差的自然日天数（b - a）。
 * @param {string} keyA - 起始日期键
 * @param {string} keyB - 目标日期键
 * @returns {number|null} 相差天数
 */
function diffCalendarDays(keyA, keyB) {
  const dateA = parseDateKey(keyA);
  const dateB = parseDateKey(keyB);
  if (!dateA || !dateB) return null;
  const utcA = Date.UTC(dateA.getFullYear(), dateA.getMonth(), dateA.getDate());
  const utcB = Date.UTC(dateB.getFullYear(), dateB.getMonth(), dateB.getDate());
  return Math.round((utcB - utcA) / 86400000);
}

/**
 * @description 生成可读的中文日期标题，例如「12月26日 星期六」或跨年时「2025年12月26日 星期五」。
 * @param {string} dateKey - 日期键
 * @param {string} [referenceTodayKey] - 参考的今天日期键
 * @returns {string} 格式化后的日期标题
 */
export function formatDateHeading(dateKey, referenceTodayKey = formatDateKey()) {
  const date = parseDateKey(dateKey);
  if (!date) return dateKey;
  const refDate = parseDateKey(referenceTodayKey) || new Date();
  const includeYear = date.getFullYear() !== refDate.getFullYear();
  return new Intl.DateTimeFormat("zh-CN", {
    ...(includeYear ? { year: "numeric" } : {}),
    month: "long",
    day: "numeric",
    weekday: "long"
  }).format(date);
}

/**
 * @description 生成相对日期标签（今天 / 昨天 / 前天 / 明天），其余返回空字符串。
 * @param {string} dateKey - 日期键
 * @param {string} [referenceTodayKey] - 参考的今天日期键
 * @returns {string} 相对日期标签
 */
export function getRelativeDateLabel(dateKey, referenceTodayKey = formatDateKey()) {
  const diff = diffCalendarDays(referenceTodayKey, dateKey);
  if (diff === 0) return "今天";
  if (diff === -1) return "昨天";
  if (diff === -2) return "前天";
  if (diff === 1) return "明天";
  return "";
}

/**
 * @description 生成待办项唯一 ID。
 * @returns {string} 唯一 ID
 */
function createTodoId() {
  if (typeof window !== "undefined" && window.crypto && typeof window.crypto.randomUUID === "function") {
    return window.crypto.randomUUID();
  }
  return `todo-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

/**
 * @description 清洗单条待办项，抵御损坏或异常的本地数据。
 * @param {*} item - 原始待办对象
 * @returns {object|null} 合法的待办对象；无效时返回 null
 */
function sanitizeTodo(item) {
  if (!item || typeof item.text !== "string") return null;
  const text = item.text.trim().slice(0, MAX_TODO_LENGTH);
  if (!text) return null;
  return {
    id: typeof item.id === "string" && item.id ? item.id : createTodoId(),
    text,
    done: Boolean(item.done),
    createdAt: Number(item.createdAt) || Date.now()
  };
}

/**
 * @description 清洗单日便签数据；完全空白的日期返回 null（不占用存储）。
 * @param {*} rawDay - 原始单日对象
 * @returns {object|null} 合法的单日便签对象
 */
function sanitizeDay(rawDay) {
  if (!rawDay || typeof rawDay !== "object") return null;
  const seenIds = new Set();
  const todos = (Array.isArray(rawDay.todos) ? rawDay.todos : [])
    .map(sanitizeTodo)
    .filter((item) => item && !seenIds.has(item.id) && seenIds.add(item.id))
    .slice(0, MAX_TODOS_PER_DAY);
  const content = typeof rawDay.content === "string"
    ? rawDay.content.slice(0, MAX_CONTENT_LENGTH)
    : "";
  if (!todos.length && !content.trim()) return null;
  return {
    todos,
    content,
    updatedAt: Number(rawDay.updatedAt) || Date.now()
  };
}

/**
 * @description 清洗整份本地每日便签存储结构。
 * @param {*} input - 从 localStorage 解析的对象
 * @returns {{ version: string, days: Record<string, object> }} 结构可信的便签数据
 */
function sanitizeStore(input) {
  const days = {};
  if (input && typeof input === "object" && input.days && typeof input.days === "object") {
    for (const [dateKey, rawDay] of Object.entries(input.days)) {
      if (!parseDateKey(dateKey)) continue;
      const cleaned = sanitizeDay(rawDay);
      if (cleaned) days[dateKey] = cleaned;
    }
  }
  return {
    version: "1.0",
    days
  };
}

/**
 * @description 仅从当前浏览器 localStorage 读取每日便签，永不请求或同步云端。
 * @returns {{ version: string, days: Record<string, object> }} 本地便签数据
 */
function loadNotes() {
  if (typeof window === "undefined") return { version: "1.0", days: {} };
  try {
    const raw = window.localStorage.getItem(DAILY_NOTES_STORAGE_KEY);
    if (!raw) return { version: "1.0", days: {} };
    return sanitizeStore(JSON.parse(raw));
  } catch (error) {
    return { version: "1.0", days: {} };
  }
}

const todayKey = ref(formatDateKey());
const selectedDate = ref(todayKey.value);
const notesData = reactive(loadNotes());

/**
 * @description 持久化到独立 localStorage 键（与云端站点配置完全隔离）。
 * @returns {void}
 */
function persistNotes() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DAILY_NOTES_STORAGE_KEY, JSON.stringify({
      version: "1.0",
      days: notesData.days
    }));
  } catch (error) {
    message.error("本地存储空间不足，便签保存失败");
  }
}

/**
 * @description 刷新「今天」的日期键（跨午夜或切回页面时保持准确）。
 * 如果用户之前停留在旧的「今天」，同步跟随到新的今天。
 * @returns {void}
 */
function refreshToday() {
  const current = formatDateKey();
  if (current !== todayKey.value) {
    const wasOnPreviousToday = selectedDate.value === todayKey.value;
    todayKey.value = current;
    if (wasOnPreviousToday) selectedDate.value = current;
  }
}

/**
 * @description 跨标签页同步：同一浏览器另一标签页修改便签时自动刷新本地状态。
 */
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== DAILY_NOTES_STORAGE_KEY) return;
    const latest = loadNotes();
    for (const key of Object.keys(notesData.days)) {
      if (!latest.days[key]) delete notesData.days[key];
    }
    for (const [key, day] of Object.entries(latest.days)) {
      notesData.days[key] = day;
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") refreshToday();
  });
}

/**
 * @description 获取或初始化指定日期的可变便签对象。
 * @param {string} dateKey - 目标日期键
 * @returns {object} 当日便签记录
 */
function ensureDay(dateKey) {
  if (!notesData.days[dateKey]) {
    notesData.days[dateKey] = {
      todos: [],
      content: "",
      updatedAt: Date.now()
    };
  }
  return notesData.days[dateKey];
}

/**
 * @description 若指定日期已完全空白则移除对应键，保持历史列表与本地存储整洁。
 * @param {string} dateKey - 目标日期键
 * @returns {void}
 */
function pruneIfEmpty(dateKey) {
  const day = notesData.days[dateKey];
  if (!day) return;
  if (!day.todos.length && !day.content) {
    delete notesData.days[dateKey];
  }
}

/**
 * @description 跳转到指定日期。
 * @param {string} dateKey - YYYY-MM-DD 日期键
 * @returns {void}
 */
function goToDate(dateKey) {
  if (!parseDateKey(dateKey)) return;
  selectedDate.value = dateKey;
}

/** @description 切换到前一天 */
function goPrevDay() {
  selectedDate.value = shiftDateKey(selectedDate.value, -1);
}

/** @description 切换到后一天 */
function goNextDay() {
  selectedDate.value = shiftDateKey(selectedDate.value, 1);
}

/** @description 回到今天 */
function goToday() {
  refreshToday();
  selectedDate.value = todayKey.value;
}

/** @description 当前选中日期的只读视图数据（空白日期返回空模板，不提前写库） */
const activeNote = computed(() => {
  const day = notesData.days[selectedDate.value];
  return day || { todos: [], content: "", updatedAt: null };
});

/** @description 当前选中日期的待办统计 */
const activeStats = computed(() => {
  const todos = activeNote.value.todos;
  const total = todos.length;
  const done = todos.filter((item) => item.done).length;
  const pending = total - done;
  const hasContent = activeNote.value.content.trim().length > 0;
  return {
    total,
    done,
    pending,
    hasContent,
    hasAny: total > 0 || hasContent,
    progress: total ? Math.round((done / total) * 100) : 0
  };
});

/** @description 今日便签摘要（供顶栏、侧栏、页头微指标展示） */
const todaySummary = computed(() => {
  const day = notesData.days[todayKey.value];
  const todos = day ? day.todos : [];
  const total = todos.length;
  const done = todos.filter((item) => item.done).length;
  const pending = total - done;
  const hasContent = Boolean(day && day.content.trim().length > 0);
  return {
    total,
    done,
    pending,
    hasContent,
    hasAny: total > 0 || hasContent
  };
});

/** @description 所有有记录的日期列表（按日期倒序），包含待办计数与摘要预览 */
const recordedDays = computed(() =>
  Object.entries(notesData.days)
    .filter(([, day]) => day && (day.todos.length > 0 || day.content.trim().length > 0))
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([dateKey, day]) => {
      const total = day.todos.length;
      const done = day.todos.filter((item) => item.done).length;
      const pending = total - done;
      const trimmedContent = day.content.trim();
      const firstLine = trimmedContent.split(/\r?\n/).find((line) => line.trim()) || "";
      const preview = firstLine
        || (day.todos.find((item) => !item.done)?.text)
        || (day.todos[0]?.text)
        || "";
      return {
        dateKey,
        heading: formatDateHeading(dateKey, todayKey.value),
        relativeLabel: getRelativeDateLabel(dateKey, todayKey.value),
        total,
        done,
        pending,
        hasContent: trimmedContent.length > 0,
        preview,
        updatedAt: day.updatedAt,
        todos: day.todos,
        content: day.content
      };
    })
);

/**
 * @description 最近一个过去日期中的未完成待办候选（仅在查看今天时提供「一键顺延到今天」）。
 */
const carryOverCandidate = computed(() => {
  const today = todayKey.value;
  const todayDay = notesData.days[today];
  const existingTexts = new Set(
    (todayDay?.todos || []).map((item) => item.text.trim().toLocaleLowerCase("zh-CN"))
  );

  const pastKeys = Object.keys(notesData.days)
    .filter((key) => key < today)
    .sort((a, b) => b.localeCompare(a));

  for (const key of pastKeys) {
    const day = notesData.days[key];
    if (!day || !day.todos.length) continue;
    const unfinished = day.todos.filter(
      (item) => !item.done && !existingTexts.has(item.text.trim().toLocaleLowerCase("zh-CN"))
    );
    if (unfinished.length > 0) {
      return {
        dateKey: key,
        label: getRelativeDateLabel(key, today) || formatDateHeading(key, today),
        todos: unfinished
      };
    }
  }
  return null;
});

/**
 * @description 向指定日期新增一条待办事项。
 * @param {string} rawText - 待办内容
 * @param {string} [dateKey=selectedDate.value] - 目标日期键
 * @returns {boolean} 是否成功添加
 */
function addTodo(rawText, dateKey = selectedDate.value) {
  const text = String(rawText || "").trim().slice(0, MAX_TODO_LENGTH);
  if (!text) return false;
  const day = ensureDay(dateKey);
  if (day.todos.length >= MAX_TODOS_PER_DAY) {
    message.warning(`单日最多记录 ${MAX_TODOS_PER_DAY} 条待办`);
    return false;
  }
  day.todos.push({
    id: createTodoId(),
    text,
    done: false,
    createdAt: Date.now()
  });
  day.updatedAt = Date.now();
  persistNotes();
  return true;
}

/**
 * @description 切换指定待办的完成状态。
 * @param {string} id - 待办 ID
 * @param {string} [dateKey=selectedDate.value] - 目标日期键
 * @returns {void}
 */
function toggleTodo(id, dateKey = selectedDate.value) {
  const day = notesData.days[dateKey];
  if (!day) return;
  const target = day.todos.find((item) => item.id === id);
  if (!target) return;
  target.done = !target.done;
  day.updatedAt = Date.now();
  persistNotes();
}

/**
 * @description 修改指定待办的文案。
 * @param {string} id - 待办 ID
 * @param {string} rawText - 新文案
 * @param {string} [dateKey=selectedDate.value] - 目标日期键
 * @returns {boolean} 是否更新成功
 */
function updateTodoText(id, rawText, dateKey = selectedDate.value) {
  const day = notesData.days[dateKey];
  if (!day) return false;
  const target = day.todos.find((item) => item.id === id);
  if (!target) return false;
  const text = String(rawText || "").trim().slice(0, MAX_TODO_LENGTH);
  if (!text) return false;
  if (target.text === text) return true;
  target.text = text;
  day.updatedAt = Date.now();
  persistNotes();
  return true;
}

/**
 * @description 删除单条待办事项。
 * @param {string} id - 待办 ID
 * @param {string} [dateKey=selectedDate.value] - 目标日期键
 * @returns {void}
 */
function removeTodo(id, dateKey = selectedDate.value) {
  const day = notesData.days[dateKey];
  if (!day) return;
  const index = day.todos.findIndex((item) => item.id === id);
  if (index < 0) return;
  day.todos.splice(index, 1);
  day.updatedAt = Date.now();
  pruneIfEmpty(dateKey);
  persistNotes();
}

/**
 * @description 清除指定日期所有已完成的待办。
 * @param {string} [dateKey=selectedDate.value] - 目标日期键
 * @returns {number} 清除的条数
 */
function clearCompletedTodos(dateKey = selectedDate.value) {
  const day = notesData.days[dateKey];
  if (!day) return 0;
  const before = day.todos.length;
  day.todos = day.todos.filter((item) => !item.done);
  const removed = before - day.todos.length;
  if (removed > 0) {
    day.updatedAt = Date.now();
    pruneIfEmpty(dateKey);
    persistNotes();
    message.success(`已清理 ${removed} 项已完成待办`);
  }
  return removed;
}

/**
 * @description 更新指定日期的自由笔记内容并自动本地持久化。
 * @param {string} text - 笔记正文
 * @param {string} [dateKey=selectedDate.value] - 目标日期键
 * @returns {void}
 */
function updateContent(text, dateKey = selectedDate.value) {
  const safeText = String(text || "").slice(0, MAX_CONTENT_LENGTH);
  const existing = notesData.days[dateKey];
  if (!existing && !safeText) return;
  const day = ensureDay(dateKey);
  day.content = safeText;
  day.updatedAt = Date.now();
  pruneIfEmpty(dateKey);
  persistNotes();
}

/**
 * @description 清空指定日期的全部待办与笔记内容。
 * @param {string} [dateKey=selectedDate.value] - 目标日期键
 * @returns {void}
 */
function clearDay(dateKey = selectedDate.value) {
  if (!notesData.days[dateKey]) return;
  delete notesData.days[dateKey];
  persistNotes();
  message.success("已清空当日便签");
}

/**
 * @description 将最近一个有未完成待办的过去日期中未完成的待办顺延到今天。
 * @returns {number} 顺延的待办条数
 */
function carryOverUnfinished() {
  const candidate = carryOverCandidate.value;
  if (!candidate || !candidate.todos.length) return 0;
  const day = ensureDay(todayKey.value);
  const availableSlots = Math.max(0, MAX_TODOS_PER_DAY - day.todos.length);
  const toImport = candidate.todos.slice(0, availableSlots);
  if (!toImport.length) {
    message.warning(`单日最多记录 ${MAX_TODOS_PER_DAY} 条待办`);
    return 0;
  }
  const now = Date.now();
  toImport.forEach((item, index) => {
    day.todos.push({
      id: createTodoId(),
      text: item.text,
      done: false,
      createdAt: now + index
    });
  });
  day.updatedAt = now;
  persistNotes();
  message.success(`已将 ${toImport.length} 项未完成待办顺延到今天`);
  return toImport.length;
}

/**
 * @description 将指定日期的待办与笔记拼装为 Markdown 文本（纯本地功能）。
 * @param {string} [dateKey=selectedDate.value] - 目标日期键
 * @returns {string} Markdown 文本
 */
function buildDayMarkdown(dateKey = selectedDate.value) {
  const day = notesData.days[dateKey];
  if (!day) return "";
  const lines = [`# ${dateKey} 每日便签 (${formatDateHeading(dateKey, todayKey.value)})`];
  if (day.todos.length) {
    lines.push("", "## 待办事项");
    for (const todo of day.todos) {
      lines.push(`- [${todo.done ? "x" : " "}] ${todo.text}`);
    }
  }
  if (day.content.trim()) {
    lines.push("", "## 记录内容", "", day.content.trim());
  }
  return `${lines.join("\n")}\n`;
}

/**
 * @description 复制指定日期的便签内容为 Markdown。
 * @param {string} [dateKey=selectedDate.value] - 目标日期键
 * @returns {Promise<void>}
 */
async function copyDayMarkdown(dateKey = selectedDate.value) {
  const text = buildDayMarkdown(dateKey);
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
  } catch (error) {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand("copy");
    textarea.remove();
  }
  message.success("已复制当日便签 Markdown");
}

/**
 * @description 将指定日期的便签导出为本地 .md 文件。
 * @param {string} [dateKey=selectedDate.value] - 目标日期键
 * @returns {void}
 */
function exportDayMarkdown(dateKey = selectedDate.value) {
  const text = buildDayMarkdown(dateKey);
  if (!text) return;
  const blob = new Blob([text], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `homeport-note-${dateKey}.md`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  message.success("已导出当日便签文件");
}

const dailyNotesStore = {
  todayKey,
  selectedDate,
  activeNote,
  activeStats,
  todaySummary,
  recordedDays,
  carryOverCandidate,
  refreshToday,
  goToDate,
  goPrevDay,
  goNextDay,
  goToday,
  addTodo,
  toggleTodo,
  updateTodoText,
  removeTodo,
  clearCompletedTodos,
  updateContent,
  clearDay,
  carryOverUnfinished,
  copyDayMarkdown,
  exportDayMarkdown
};

/**
 * @description 本地每日便签 composable（模块级单例）。
 * 数据独立存储在浏览器 localStorage，不参与账号云端同步与站点配置导出。
 * @returns {object} 每日便签状态与操作方法
 */
export function useDailyNotes() {
  return dailyNotesStore;
}
