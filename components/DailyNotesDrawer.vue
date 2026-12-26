<script setup>
/**
 * @description 每日便签抽屉：支持按日期记录待办事项与自由笔记、一键顺延未完成待办、
 * 历史便签检索与本地 Markdown 导出。所有内容严格保存在当前浏览器 localStorage，不上云。
 */
import { computed, nextTick, ref, useId, watch } from "vue";
import { Drawer, Button, Tooltip, Popconfirm } from "antdv-next";
import {
  NotebookPen,
  HardDrive,
  ChevronLeft,
  ChevronRight,
  Calendar,
  Plus,
  Check,
  Pencil,
  Trash2,
  Copy,
  Download,
  History,
  FileText,
  Search,
  X,
  CornerDownRight,
  ListTodo
} from "lucide-vue-next";
import {
  useDailyNotes,
  formatDateHeading,
  getRelativeDateLabel
} from "../composables/useDailyNotes.js";

const props = defineProps({
  /** @type {boolean} 抽屉是否可见 */
  open: { type: Boolean, default: false }
});
const emit = defineEmits(["update:open"]);

const {
  todayKey,
  selectedDate,
  activeNote,
  activeStats,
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
} = useDailyNotes();

const uid = useId();
const newTodoInputId = `daily-todo-input-${uid}`;
const datePickerId = `daily-date-picker-${uid}`;
const noteTextareaId = `daily-note-editor-${uid}`;
const historySearchId = `daily-history-search-${uid}`;

/** 抽屉内部视图：当日便签 / 历史记录 */
const activeTab = ref("editor");
const newTodoText = ref("");
const historyQuery = ref("");
const dismissedCarryOverFor = ref("");

/** 待办内联编辑状态 */
const editingTodoId = ref(null);
const editingTodoText = ref("");
const editInputRef = ref(null);
const newTodoInputRef = ref(null);
const dateInputRef = ref(null);

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      refreshToday();
    } else {
      cancelEditTodo();
    }
  }
);

watch(selectedDate, () => {
  cancelEditTodo();
});

const dateHeading = computed(() => formatDateHeading(selectedDate.value, todayKey.value));
const relativeLabel = computed(() => getRelativeDateLabel(selectedDate.value, todayKey.value));
const isToday = computed(() => selectedDate.value === todayKey.value);

const showCarryOver = computed(() =>
  isToday.value
  && Boolean(carryOverCandidate.value)
  && dismissedCarryOverFor.value !== carryOverCandidate.value?.dateKey
);

const noteCharCount = computed(() => activeNote.value.content.length);

const lastSavedLabel = computed(() => {
  if (!activeNote.value.updatedAt) return "尚未输入";
  const time = new Date(activeNote.value.updatedAt);
  if (Number.isNaN(time.getTime())) return "已保存在本地";
  return `已保存在本地 ${time.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false })}`;
});

/** 历史列表按关键词过滤（匹配日期、待办文案与笔记正文） */
const filteredHistory = computed(() => {
  const query = historyQuery.value.trim().toLocaleLowerCase("zh-CN");
  if (!query) return recordedDays.value;
  return recordedDays.value.filter((day) => {
    const haystack = [
      day.dateKey,
      day.heading,
      day.content,
      ...day.todos.map((item) => item.text)
    ].join(" ").toLocaleLowerCase("zh-CN");
    return haystack.includes(query);
  });
});

/**
 * @description 判断当前按键是否为中文等输入法组合确认键，避免误触发提交。
 * @param {KeyboardEvent} event - 键盘事件
 * @returns {boolean} 是否处于输入法组合态
 */
function isImeComposing(event) {
  return Boolean(event.isComposing || event.keyCode === 229);
}

/**
 * @description 提交新待办。
 * @returns {void}
 */
function handleAddTodo() {
  if (addTodo(newTodoText.value)) {
    newTodoText.value = "";
    newTodoInputRef.value?.focus();
  }
}

/**
 * @description 待办输入框回车事件（兼容中文输入法与 Safari 事件时序）。
 * @param {KeyboardEvent} event - 键盘事件
 * @returns {void}
 */
function onNewTodoKeydown(event) {
  if (event.key === "Enter") {
    event.preventDefault();
    if (isImeComposing(event)) return;
    handleAddTodo();
  }
}

/**
 * @description 进入单条待办的内联编辑态。
 * @param {object} todo - 待办对象
 * @returns {Promise<void>}
 */
async function startEditTodo(todo) {
  editingTodoId.value = todo.id;
  editingTodoText.value = todo.text;
  await nextTick();
  const inputEl = Array.isArray(editInputRef.value) ? editInputRef.value[0] : editInputRef.value;
  inputEl?.focus();
  inputEl?.select();
}

/**
 * @description 保存单条待办编辑结果；若内容被清空则保留原内容并退出编辑。
 * @param {string} id - 待办 ID
 * @returns {void}
 */
function commitEditTodo(id) {
  if (editingTodoId.value !== id) return;
  const trimmed = editingTodoText.value.trim();
  if (trimmed) {
    updateTodoText(id, trimmed);
  }
  cancelEditTodo();
}

/**
 * @description 取消待办编辑态。
 * @returns {void}
 */
function cancelEditTodo() {
  editingTodoId.value = null;
  editingTodoText.value = "";
}

/**
 * @description 编辑框键盘事件：输入法安全回车保存，Esc 取消。
 * @param {KeyboardEvent} event - 键盘事件
 * @param {string} id - 待办 ID
 * @returns {void}
 */
function onEditTodoKeydown(event, id) {
  if (event.key === "Escape") {
    event.preventDefault();
    cancelEditTodo();
    return;
  }
  if (event.key === "Enter") {
    event.preventDefault();
    if (isImeComposing(event)) return;
    commitEditTodo(id);
  }
}

/**
 * @description 尝试拉起浏览器原生日期选择面板（不支持 showPicker 时回退为聚焦）。
 * @returns {void}
 */
function openDatePicker() {
  const input = dateInputRef.value;
  if (!input) return;
  try {
    if (typeof input.showPicker === "function") {
      input.showPicker();
      return;
    }
  } catch (error) {
    // 忽略部分浏览器对 showPicker 的限制，回退聚焦
  }
  input.focus();
}

/**
 * @description 响应原生日期选择器变更。
 * @param {Event} event - input change 事件
 * @returns {void}
 */
function onDatePickerChange(event) {
  const value = event.target?.value;
  if (value) goToDate(value);
}

/**
 * @description 实时更新当日自由笔记正文。
 * @param {Event} event - textarea input 事件
 * @returns {void}
 */
function onContentInput(event) {
  updateContent(event.target?.value ?? "");
}

/**
 * @description 从历史记录跳转到指定日期的便签视图。
 * @param {string} dateKey - 日期键
 * @returns {void}
 */
function openHistoryDay(dateKey) {
  goToDate(dateKey);
  activeTab.value = "editor";
}
</script>

<template>
  <Drawer
    :open="open"
    placement="right"
    :width="520"
    root-class-name="daily-notes-drawer"
    @close="emit('update:open', false)"
  >
    <template #title>
      <div class="notes-drawer-title">
        <span class="notes-title-main">
          <NotebookPen :size="18" class="notes-title-icon" />
          <span>每日便签</span>
        </span>
        <Tooltip title="便签与待办仅保存在当前浏览器本地，不会同步到云端，也不包含在站点配置导出中">
          <span class="notes-local-badge">
            <HardDrive :size="12" />
            <span>仅本地保存 · 不上云</span>
          </span>
        </Tooltip>
      </div>
    </template>

    <div class="notes-drawer-body">
      <!-- 顶部视图切换：当日便签 / 历史记录 -->
      <div class="notes-tabs" role="tablist" aria-label="便签视图切换">
        <button
          type="button"
          role="tab"
          class="notes-tab-btn"
          :class="{ 'is-active': activeTab === 'editor' }"
          :aria-selected="activeTab === 'editor'"
          @click="activeTab = 'editor'"
        >
          <FileText :size="14" />
          <span>当日便签</span>
        </button>
        <button
          type="button"
          role="tab"
          class="notes-tab-btn"
          :class="{ 'is-active': activeTab === 'history' }"
          :aria-selected="activeTab === 'history'"
          @click="activeTab = 'history'"
        >
          <History :size="14" />
          <span>历史记录</span>
          <span v-if="recordedDays.length" class="notes-tab-count">{{ recordedDays.length }}</span>
        </button>
      </div>

      <!-- 当日便签视图 -->
      <template v-if="activeTab === 'editor'">
        <!-- 日期导航栏 -->
        <section class="notes-date-bar" aria-label="便签日期导航">
          <button
            type="button"
            class="notes-date-step"
            aria-label="前一天"
            @click="goPrevDay"
          >
            <ChevronLeft :size="16" />
          </button>

          <div class="notes-date-center">
            <div class="notes-date-primary">
              <strong>{{ dateHeading }}</strong>
              <span v-if="relativeLabel" class="notes-relative-pill" :class="{ 'is-today': isToday }">
                {{ relativeLabel }}
              </span>
            </div>
            <label :for="datePickerId" class="notes-date-picker-trigger" @click="openDatePicker">
              <Calendar :size="12" aria-hidden="true" />
              <span>{{ selectedDate }}</span>
              <input
                :id="datePickerId"
                ref="dateInputRef"
                type="date"
                class="notes-date-native-input"
                :value="selectedDate"
                aria-label="选择日期"
                @change="onDatePickerChange"
              >
            </label>
          </div>

          <button
            type="button"
            class="notes-date-step"
            aria-label="后一天"
            @click="goNextDay"
          >
            <ChevronRight :size="16" />
          </button>

          <button
            v-if="!isToday"
            type="button"
            class="notes-today-btn"
            @click="goToday"
          >
            回到今天
          </button>
        </section>

        <!-- 昨日 / 最近未完成待办顺延提示 -->
        <div v-if="showCarryOver" class="notes-carryover">
          <div class="notes-carryover-copy">
            <CornerDownRight :size="15" class="notes-carryover-icon" />
            <span>
              <strong>{{ carryOverCandidate.label }}</strong>
              还有 {{ carryOverCandidate.todos.length }} 项未完成待办
            </span>
          </div>
          <div class="notes-carryover-actions">
            <button type="button" class="notes-carryover-btn" @click="carryOverUnfinished">
              顺延到今天
            </button>
            <button
              type="button"
              class="notes-carryover-dismiss"
              aria-label="忽略顺延提示"
              @click="dismissedCarryOverFor = carryOverCandidate.dateKey"
            >
              <X :size="14" />
            </button>
          </div>
        </div>

        <!-- 待办事项区 -->
        <section class="notes-card" aria-labelledby="daily-todos-heading">
          <div class="notes-section-header">
            <div class="notes-section-title">
              <ListTodo :size="15" class="notes-section-icon" />
              <h3 id="daily-todos-heading">要做的事情</h3>
              <span v-if="activeStats.total" class="notes-count-pill">
                {{ activeStats.done }}/{{ activeStats.total }}
              </span>
            </div>
            <button
              v-if="activeStats.done > 0"
              type="button"
              class="notes-text-action"
              @click="clearCompletedTodos()"
            >
              清理已完成
            </button>
          </div>

          <div
            v-if="activeStats.total > 0"
            class="notes-progress-track"
            role="progressbar"
            :aria-valuenow="activeStats.progress"
            aria-valuemin="0"
            aria-valuemax="100"
            aria-label="待办完成进度"
          >
            <div class="notes-progress-fill" :style="{ width: `${activeStats.progress}%` }"></div>
          </div>

          <form class="todo-add-form" @submit.prevent="handleAddTodo">
            <label class="sr-only" :for="newTodoInputId">添加待办事项</label>
            <input
              :id="newTodoInputId"
              ref="newTodoInputRef"
              v-model="newTodoText"
              type="text"
              class="todo-add-input"
              maxlength="200"
              autocomplete="off"
              placeholder="写下今天要做的事，按回车添加..."
              @keydown="onNewTodoKeydown"
            >
            <button
              type="submit"
              class="todo-add-submit"
              :disabled="!newTodoText.trim()"
              aria-label="添加待办"
            >
              <Plus :size="16" />
              <span>添加</span>
            </button>
          </form>

          <ul v-if="activeNote.todos.length" class="todo-list">
            <li
              v-for="todo in activeNote.todos"
              :key="todo.id"
              class="todo-item"
              :class="{ 'is-done': todo.done, 'is-editing': editingTodoId === todo.id }"
            >
              <label class="todo-check-label">
                <input
                  type="checkbox"
                  class="todo-checkbox"
                  :checked="todo.done"
                  :aria-label="`标记「${todo.text}」为${todo.done ? '未完成' : '已完成'}`"
                  @change="toggleTodo(todo.id)"
                >
              </label>

              <div class="todo-content">
                <input
                  v-if="editingTodoId === todo.id"
                  ref="editInputRef"
                  v-model="editingTodoText"
                  type="text"
                  class="todo-edit-input"
                  maxlength="200"
                  aria-label="编辑待办内容"
                  @keydown="onEditTodoKeydown($event, todo.id)"
                  @blur="commitEditTodo(todo.id)"
                >
                <span
                  v-else
                  class="todo-text"
                  title="双击编辑"
                  @dblclick="startEditTodo(todo)"
                >
                  {{ todo.text }}
                </span>
              </div>

              <div class="todo-item-actions">
                <button
                  v-if="editingTodoId !== todo.id"
                  type="button"
                  class="todo-action-btn"
                  aria-label="编辑待办"
                  @click="startEditTodo(todo)"
                >
                  <Pencil :size="13" />
                </button>
                <button
                  v-else
                  type="button"
                  class="todo-action-btn is-confirm"
                  aria-label="保存修改"
                  @mousedown.prevent="commitEditTodo(todo.id)"
                >
                  <Check :size="14" />
                </button>
                <button
                  type="button"
                  class="todo-action-btn is-danger"
                  aria-label="删除待办"
                  @click="removeTodo(todo.id)"
                >
                  <Trash2 :size="13" />
                </button>
              </div>
            </li>
          </ul>
          <p v-else class="todo-empty-hint">
            暂无待办事项，先记下今天最想完成的 1～3 件事吧。
          </p>
        </section>

        <!-- 自由笔记区 -->
        <section class="notes-card notes-editor-card" aria-labelledby="daily-content-heading">
          <div class="notes-section-header">
            <label id="daily-content-heading" class="notes-section-title" :for="noteTextareaId">
              <FileText :size="15" class="notes-section-icon" />
              <span>记录内容</span>
            </label>
            <span class="notes-meta-text">
              <span>{{ noteCharCount }} 字</span>
              <span aria-hidden="true">·</span>
              <span>{{ lastSavedLabel }}</span>
            </span>
          </div>

          <textarea
            :id="noteTextareaId"
            class="daily-note-textarea"
            :value="activeNote.content"
            maxlength="50000"
            placeholder="记录今天的想法、会议纪要、灵感片段或复盘总结……&#10;输入即自动保存在本机，不会上传到云端。"
            @input="onContentInput"
          ></textarea>
        </section>
      </template>

      <!-- 历史记录视图 -->
      <template v-else>
        <div class="notes-history-search">
          <Search :size="15" class="notes-history-search-icon" aria-hidden="true" />
          <label class="sr-only" :for="historySearchId">搜索历史便签</label>
          <input
            :id="historySearchId"
            v-model="historyQuery"
            type="search"
            autocomplete="off"
            placeholder="搜索历史日期、待办或笔记内容..."
          >
          <button
            v-if="historyQuery"
            type="button"
            class="notes-history-clear"
            aria-label="清除搜索"
            @click="historyQuery = ''"
          >
            <X :size="13" />
          </button>
        </div>

        <div v-if="filteredHistory.length" class="notes-history-list">
          <button
            v-for="day in filteredHistory"
            :key="day.dateKey"
            type="button"
            class="notes-history-card"
            :class="{ 'is-selected': day.dateKey === selectedDate }"
            @click="openHistoryDay(day.dateKey)"
          >
            <div class="notes-history-top">
              <div class="notes-history-date">
                <strong>{{ day.heading }}</strong>
                <span v-if="day.relativeLabel" class="notes-relative-pill" :class="{ 'is-today': day.dateKey === todayKey }">
                  {{ day.relativeLabel }}
                </span>
              </div>
              <span class="notes-history-key">{{ day.dateKey }}</span>
            </div>

            <p v-if="day.preview" class="notes-history-preview">{{ day.preview }}</p>

            <div class="notes-history-badges">
              <span v-if="day.total > 0" class="notes-history-badge" :class="{ 'is-complete': day.pending === 0 }">
                <ListTodo :size="12" />
                <span>{{ day.pending === 0 ? `待办全部完成 (${day.total})` : `待办 ${day.done}/${day.total}` }}</span>
              </span>
              <span v-if="day.hasContent" class="notes-history-badge">
                <FileText :size="12" />
                <span>含笔记内容</span>
              </span>
            </div>
          </button>
        </div>

        <div v-else class="notes-history-empty">
          <History :size="24" />
          <strong>{{ historyQuery ? '没有找到匹配的便签' : '还没有历史便签' }}</strong>
          <p>{{ historyQuery ? '换一个关键词试试。' : '写下第一条待办或笔记后，每天的记录会自动沉淀在这里。' }}</p>
        </div>
      </template>
    </div>

    <template v-if="activeTab === 'editor'" #footer>
      <div class="notes-drawer-footer">
        <div class="notes-footer-left">
          <Button size="small" :disabled="!activeStats.hasAny" @click="copyDayMarkdown()">
            <template #icon><Copy :size="13" /></template>
            复制 Markdown
          </Button>
          <Button size="small" :disabled="!activeStats.hasAny" @click="exportDayMarkdown()">
            <template #icon><Download :size="13" /></template>
            导出 .md
          </Button>
        </div>

        <Popconfirm
          title="清空当日便签？"
          description="将删除该日期的全部待办与记录内容，且无法恢复。"
          ok-text="确认清空"
          cancel-text="取消"
          @confirm="clearDay()"
        >
          <Button size="small" danger type="text" :disabled="!activeStats.hasAny">
            <template #icon><Trash2 :size="13" /></template>
            清空当日
          </Button>
        </Popconfirm>
      </div>
    </template>
  </Drawer>
</template>

<style scoped>
.notes-drawer-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.notes-title-main {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 16px;
  font-weight: 700;
}

.notes-title-icon {
  color: var(--color-primary);
}

.notes-local-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 9px;
  border-radius: 999px;
  background: color-mix(in srgb, #10b981 12%, transparent);
  border: 1px solid color-mix(in srgb, #10b981 26%, transparent);
  color: #059669;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.01em;
}

[data-theme="dark"] .notes-local-badge {
  color: #34d399;
}

.notes-drawer-body {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

/* ---------- 顶部视图切换 ---------- */

.notes-tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  padding: 4px;
  border-radius: var(--radius-sm);
  background: var(--bg-muted);
  border: 1px solid var(--border);
}

.notes-tab-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 34px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--ink-soft);
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: background var(--transition), color var(--transition), box-shadow var(--transition);
}

.notes-tab-btn:hover {
  color: var(--ink);
}

.notes-tab-btn.is-active {
  background: var(--surface);
  color: var(--ink);
  font-weight: 650;
  box-shadow: var(--shadow-sm);
}

.notes-tab-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--color-primary) 14%, transparent);
  color: var(--color-primary);
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

/* ---------- 日期导航 ---------- */

.notes-date-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-radius: var(--radius-md);
  background: var(--bg-muted);
  border: 1px solid var(--border);
}

.notes-date-step {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--surface);
  color: var(--ink-soft);
  cursor: pointer;
  flex-shrink: 0;
  transition: border-color var(--transition), color var(--transition), background var(--transition);
}

.notes-date-step:hover {
  border-color: var(--color-primary);
  color: var(--color-primary);
}

.notes-date-center {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}

.notes-date-primary {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
}

.notes-date-primary strong {
  font-size: 14px;
  font-weight: 700;
  color: var(--ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.notes-relative-pill {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--ink) 8%, transparent);
  color: var(--ink-soft);
  font-size: 11px;
  font-weight: 600;
  flex-shrink: 0;
}

.notes-relative-pill.is-today {
  background: color-mix(in srgb, var(--color-primary) 15%, transparent);
  color: var(--color-primary);
}

.notes-date-picker-trigger {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 6px;
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
  color: var(--ink-faint);
  cursor: pointer;
  transition: background var(--transition), color var(--transition);
}

.notes-date-picker-trigger:hover {
  background: var(--surface);
  color: var(--ink);
}

.notes-date-native-input {
  position: absolute;
  inset: 0;
  opacity: 0;
  cursor: pointer;
  width: 100%;
  height: 100%;
}

.notes-today-btn {
  padding: 5px 10px;
  border: 1px solid color-mix(in srgb, var(--color-primary) 35%, transparent);
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--color-primary) 10%, transparent);
  color: var(--color-primary);
  font-family: inherit;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  flex-shrink: 0;
  transition: background var(--transition), border-color var(--transition);
}

.notes-today-btn:hover {
  background: color-mix(in srgb, var(--color-primary) 18%, transparent);
  border-color: var(--color-primary);
}

/* ---------- 顺延提示条 ---------- */

.notes-carryover {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--color-primary) 8%, transparent);
  border: 1px solid color-mix(in srgb, var(--color-primary) 24%, transparent);
  font-size: 12.5px;
  color: var(--ink);
}

.notes-carryover-copy {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.notes-carryover-icon {
  color: var(--color-primary);
  flex-shrink: 0;
}

.notes-carryover-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.notes-carryover-btn {
  padding: 4px 10px;
  border: 0;
  border-radius: 6px;
  background: var(--color-primary);
  color: #ffffff;
  font-family: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: background var(--transition);
}

.notes-carryover-btn:hover {
  background: var(--color-primary-hover);
}

.notes-carryover-dismiss {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--ink-soft);
  cursor: pointer;
}

.notes-carryover-dismiss:hover {
  background: color-mix(in srgb, var(--ink) 8%, transparent);
  color: var(--ink);
}

/* ---------- 通用卡片区块 ---------- */

.notes-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px 16px;
  border-radius: var(--radius-md);
  background: var(--surface);
  border: 1px solid var(--border);
  box-shadow: var(--shadow-sm);
}

.notes-section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.notes-section-title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  margin: 0;
  font-size: 14px;
  font-weight: 700;
  color: var(--ink);
}

.notes-section-title h3 {
  margin: 0;
  font-size: 14px;
  font-weight: 700;
}

.notes-section-icon {
  color: var(--color-primary);
}

.notes-count-pill {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--bg-muted);
  border: 1px solid var(--border);
  color: var(--ink-soft);
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.notes-text-action {
  padding: 2px 6px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--ink-soft);
  font-family: inherit;
  font-size: 12px;
  cursor: pointer;
  transition: color var(--transition), background var(--transition);
}

.notes-text-action:hover {
  color: var(--color-primary);
  background: var(--bg-muted);
}

.notes-progress-track {
  height: 4px;
  border-radius: 999px;
  background: var(--bg-muted);
  overflow: hidden;
}

.notes-progress-fill {
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, var(--color-primary), var(--color-secondary));
  transition: width 260ms cubic-bezier(0.16, 1, 0.3, 1);
}

/* ---------- 待办输入与列表 ---------- */

.todo-add-form {
  display: flex;
  align-items: center;
  gap: 8px;
}

.todo-add-input {
  flex: 1;
  min-width: 0;
  height: 38px;
  padding: 0 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg);
  color: var(--ink);
  font-family: inherit;
  font-size: 13.5px;
  transition: border-color var(--transition), box-shadow var(--transition), background var(--transition);
}

.todo-add-input::placeholder {
  color: var(--ink-faint);
}

.todo-add-input:focus {
  outline: none;
  background: var(--surface);
  border-color: var(--color-primary);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-primary) 16%, transparent);
}

.todo-add-submit {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 38px;
  padding: 0 13px;
  border: 0;
  border-radius: var(--radius-sm);
  background: var(--color-primary);
  color: #ffffff;
  font-family: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  flex-shrink: 0;
  transition: background var(--transition), opacity var(--transition);
}

.todo-add-submit:hover:not(:disabled) {
  background: var(--color-primary-hover);
}

.todo-add-submit:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.todo-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.todo-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 2px 6px 2px 2px;
  border-radius: var(--radius-sm);
  border: 1px solid transparent;
  transition: background var(--transition), border-color var(--transition);
}

.todo-item:hover {
  background: var(--bg-muted);
}

.todo-item.is-editing {
  background: var(--bg-muted);
  border-color: var(--color-primary);
}

/* 舒适点击区域（≥44×44px），遵循现代无障碍复选框规范 */
.todo-check-label {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-inline-size: 44px;
  min-block-size: 44px;
  cursor: pointer;
  flex-shrink: 0;
}

.todo-checkbox {
  --checkbox-size: 1.15em;
  --checkbox-icon-size: 0.72em;
  --icon-check: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='3.5' stroke-linecap='round' stroke-linejoin='round'><polyline points='20 6 9 17 4 12'></polyline></svg>");

  appearance: none;
  display: inline-grid;
  place-content: center;
  inline-size: var(--checkbox-size);
  aspect-ratio: 1;
  margin: 0;
  border: 1.75px solid var(--border-strong);
  border-radius: 5px;
  background: var(--surface);
  color: #ffffff;
  cursor: pointer;
  transition: background var(--transition), border-color var(--transition);
}

.todo-checkbox::before {
  content: "";
  inline-size: var(--checkbox-icon-size);
  aspect-ratio: 1;
  background-color: currentColor;
  -webkit-mask: var(--icon-check) no-repeat center / contain;
  mask: var(--icon-check) no-repeat center / contain;
  scale: 0;
}

@media (prefers-reduced-motion: no-preference) {
  .todo-checkbox::before {
    transition: scale 150ms ease;
  }
}

@media (forced-colors: active) {
  .todo-checkbox::before {
    background-color: CanvasText;
  }
}

.todo-checkbox:hover {
  border-color: var(--color-primary);
}

.todo-checkbox:checked {
  background: var(--color-primary);
  border-color: var(--color-primary);
}

.todo-checkbox:checked::before {
  scale: 1;
}

.todo-checkbox:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

.todo-content {
  flex: 1;
  min-width: 0;
}

.todo-text {
  display: block;
  font-size: 13.5px;
  line-height: 1.45;
  color: var(--ink);
  word-break: break-word;
  padding: 6px 2px;
  transition: color var(--transition);
}

.todo-item.is-done .todo-text {
  color: var(--ink-faint);
  text-decoration: line-through;
}

.todo-edit-input {
  width: 100%;
  height: 30px;
  padding: 0 8px;
  border: 0;
  border-radius: 5px;
  background: var(--surface);
  color: var(--ink);
  font-family: inherit;
  font-size: 13.5px;
}

.todo-edit-input:focus {
  outline: none;
}

.todo-item-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  opacity: 0.45;
  transition: opacity var(--transition);
}

.todo-item:hover .todo-item-actions,
.todo-item:focus-within .todo-item-actions,
.todo-item.is-editing .todo-item-actions {
  opacity: 1;
}

.todo-action-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--ink-soft);
  cursor: pointer;
  transition: background var(--transition), color var(--transition);
}

.todo-action-btn:hover {
  background: var(--surface);
  color: var(--ink);
}

.todo-action-btn.is-confirm {
  color: #10b981;
}

.todo-action-btn.is-danger:hover {
  color: var(--color-destructive);
}

.todo-empty-hint {
  margin: 4px 0 2px;
  font-size: 12.5px;
  color: var(--ink-faint);
  text-align: center;
  padding: 10px 8px;
  border-radius: var(--radius-sm);
  background: var(--bg);
  border: 1px dashed var(--border);
}

/* ---------- 自由笔记编辑器 ---------- */

.notes-meta-text {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--ink-faint);
  font-variant-numeric: tabular-nums;
}

.daily-note-textarea {
  /* 渐进增强：随输入内容自动撑开高度，并保持宽度稳定 */
  field-sizing: content;
  width: 100%;
  height: auto;
  min-block-size: 9lh;
  max-block-size: 24lh;
  padding: 12px 14px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg);
  color: var(--ink);
  font-family: inherit;
  font-size: 13.5px;
  line-height: 1.68;
  resize: vertical;
  transition: border-color var(--transition), box-shadow var(--transition), background var(--transition);
}

.daily-note-textarea::placeholder {
  color: var(--ink-faint);
}

.daily-note-textarea:focus {
  outline: none;
  background: var(--surface);
  border-color: var(--color-primary);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-primary) 16%, transparent);
}

/* ---------- 历史记录 ---------- */

.notes-history-search {
  position: relative;
  display: flex;
  align-items: center;
}

.notes-history-search-icon {
  position: absolute;
  left: 12px;
  color: var(--ink-faint);
  pointer-events: none;
}

.notes-history-search input {
  width: 100%;
  height: 38px;
  padding: 0 36px 0 36px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg);
  color: var(--ink);
  font-family: inherit;
  font-size: 13px;
  transition: border-color var(--transition), box-shadow var(--transition), background var(--transition);
}

.notes-history-search input:focus {
  outline: none;
  background: var(--surface);
  border-color: var(--color-primary);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-primary) 16%, transparent);
}

.notes-history-search input::-webkit-search-cancel-button {
  display: none;
}

.notes-history-clear {
  position: absolute;
  right: 8px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border: 0;
  border-radius: 5px;
  background: var(--bg-muted);
  color: var(--ink-soft);
  cursor: pointer;
}

.notes-history-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.notes-history-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
  padding: 13px 15px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface);
  color: inherit;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color var(--transition), box-shadow var(--transition), background var(--transition);
}

.notes-history-card:hover {
  border-color: var(--color-primary);
  box-shadow: var(--shadow-sm);
}

.notes-history-card.is-selected {
  border-color: var(--color-primary);
  background: color-mix(in srgb, var(--color-primary) 6%, var(--surface));
}

.notes-history-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.notes-history-date {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.notes-history-date strong {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--ink);
}

.notes-history-key {
  font-size: 11.5px;
  color: var(--ink-faint);
  font-variant-numeric: tabular-nums;
}

.notes-history-preview {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--ink-soft);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.notes-history-badges {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.notes-history-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--bg-muted);
  color: var(--ink-soft);
  font-size: 11px;
  font-weight: 500;
}

.notes-history-badge.is-complete {
  background: color-mix(in srgb, #10b981 12%, transparent);
  color: #059669;
}

[data-theme="dark"] .notes-history-badge.is-complete {
  color: #34d399;
}

.notes-history-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 44px 16px;
  text-align: center;
  color: var(--ink-faint);
  border: 1px dashed var(--border-strong);
  border-radius: var(--radius-md);
}

.notes-history-empty strong {
  font-size: 14px;
  color: var(--ink);
}

.notes-history-empty p {
  margin: 0;
  font-size: 12.5px;
  color: var(--ink-soft);
}

/* ---------- 底部操作栏 ---------- */

.notes-drawer-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.notes-footer-left {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
</style>

<style>
.daily-notes-drawer .ant-drawer-content-wrapper {
  max-width: 100vw;
}
</style>
