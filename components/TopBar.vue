<script setup>
/**
 * @description 顶栏：移动端菜单按钮、带快捷键与联想的高级搜索框、视图切换、
 * 主题切换与「添加站点」主按钮。已支持 ⌘K / Ctrl+K 全局快捷激活。
 */
import { computed, ref, onMounted, onUnmounted } from "vue";
import { Button, Segmented, Tooltip } from "antdv-next";
import { PanelLeft, Search, X, Grid2x2, Rows3, Moon, Sun, Plus, ArrowUpRight, CornerDownLeft, NotebookPen } from "lucide-vue-next";
import { useHomeport, getDomain, matchesQuery } from "../composables/useHomeport.js";
import { useDailyNotes } from "../composables/useDailyNotes.js";

const emit = defineEmits(["open-sidebar", "open-notes", "add-site"]);

const { state, config, markSiteUsed } = useHomeport();
const { todaySummary } = useDailyNotes();

const searchInputRef = ref(null);
const searchFocused = ref(false);
const activeIndex = ref(-1);
const isMac = ref(true);

onMounted(() => {
  if (typeof navigator !== "undefined") {
    isMac.value = /(Mac|iPhone|iPod|iPad)/i.test(navigator.platform || navigator.userAgent);
  }

  // 注册全局 ⌘K / Ctrl+K 及 '/' 快速搜索快捷键
  function handleGlobalKeyDown(e) {
    const isCtrlOrMeta = isMac.value ? e.metaKey : e.ctrlKey;
    if ((isCtrlOrMeta && (e.key === "k" || e.key === "K")) || (e.key === "/" && !["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName))) {
      e.preventDefault();
      searchInputRef.value?.focus();
    }
  }

  window.addEventListener("keydown", handleGlobalKeyDown);
  onUnmounted(() => {
    window.removeEventListener("keydown", handleGlobalKeyDown);
  });
});

/** 搜索联想：与主列表共用 matchesQuery 语义，命中前 5 条 */
const suggestions = computed(() => {
  const query = state.query.trim().toLocaleLowerCase("zh-CN");
  if (!query) return [];
  return config.sites.filter((site) => matchesQuery(site, query)).slice(0, 5);
});

const showSuggestions = computed(() => searchFocused.value && state.query.trim().length > 0);

/** Segmented 视图选项（图标由 label 插槽渲染） */
const viewOptions = [
  { value: "grid", title: "网格视图" },
  { value: "list", title: "列表视图" }
];

/**
 * @description 打开联想结果对应的站点并记录使用时间。
 * @param {object} site - 命中的站点
 * @returns {void}
 */
function openSuggestion(site) {
  markSiteUsed(site.id);
  window.open(site.url, "_blank", "noopener,noreferrer");
  searchFocused.value = false;
  activeIndex.value = -1;
}

/**
 * @description 搜索框键盘操作：上下移动高亮、回车打开、Esc 收起。
 * @param {KeyboardEvent} event - 键盘事件
 * @returns {void}
 */
function onSearchKeydown(event) {
  if (event.key === "Escape") {
    searchFocused.value = false;
    searchInputRef.value?.blur();
    return;
  }
  if (!showSuggestions.value) return;
  const count = suggestions.value.length;
  if (event.key === "ArrowDown" && count) {
    event.preventDefault();
    activeIndex.value = Math.min(count - 1, activeIndex.value + 1);
  } else if (event.key === "ArrowUp" && count) {
    event.preventDefault();
    activeIndex.value = Math.max(0, activeIndex.value - 1);
  } else if (event.key === "Enter" && activeIndex.value >= 0 && suggestions.value[activeIndex.value]) {
    event.preventDefault();
    openSuggestion(suggestions.value[activeIndex.value]);
  }
}

/**
 * @description 清空搜索词并重置联想高亮。
 * @returns {void}
 */
function clearQuery() {
  state.query = "";
  activeIndex.value = -1;
  searchInputRef.value?.focus();
}

/**
 * @description 输入框失焦时收起联想面板。
 * 面板内的点击用 mousedown.prevent 保持焦点，因此可以同步收起。
 * @returns {void}
 */
function onSearchBlur() {
  searchFocused.value = false;
  activeIndex.value = -1;
}
</script>

<template>
  <header class="topbar">
    <button class="icon-ghost mobile-menu" type="button" aria-label="打开导航" @click="emit('open-sidebar')">
      <PanelLeft :size="19" />
    </button>

    <div class="search-wrap" :class="{ 'is-focused': searchFocused }">
      <Search :size="16" class="search-icon" aria-hidden="true" />
      <label class="sr-only" for="search-input">搜索站点、标签或域名</label>
      <input
        id="search-input"
        ref="searchInputRef"
        v-model="state.query"
        type="search"
        autocomplete="off"
        placeholder="搜索站点、分类、标签或域名..."
        role="combobox"
        :aria-expanded="showSuggestions"
        @focus="searchFocused = true"
        @blur="onSearchBlur"
        @keydown="onSearchKeydown"
      >
      <div class="search-suffix">
        <button
          v-if="state.query"
          class="search-clear"
          type="button"
          aria-label="清除搜索"
          @mousedown.prevent="clearQuery"
        >
          <X :size="14" />
        </button>
        <kbd v-else class="search-kbd" title="按快捷键快速搜索">{{ isMac ? "⌘ K" : "Ctrl K" }}</kbd>
      </div>

      <Transition name="pop">
        <div v-if="showSuggestions" class="search-suggestions" role="listbox">
          <div class="suggestions-header">
            <span>快速直达</span>
            <span class="suggestions-hint"><CornerDownLeft :size="12" /> 回车访问</span>
          </div>
          <template v-if="suggestions.length">
            <button
              v-for="(site, index) in suggestions"
              :key="site.id"
              class="suggestion-item"
              :class="{ 'is-active': index === activeIndex }"
              type="button"
              role="option"
              :aria-selected="index === activeIndex"
              @mousedown.prevent="openSuggestion(site)"
              @mousemove="activeIndex = index"
            >
              <div class="suggestion-icon-wrap">
                <img :src="site.favicon" width="22" height="22" alt="">
              </div>
              <span class="suggestion-copy">
                <strong>{{ site.name }}</strong>
                <small>{{ getDomain(site.url) }} · {{ site.category }}</small>
              </span>
              <ArrowUpRight :size="14" class="suggestion-arrow" />
            </button>
          </template>
          <div v-else class="suggestion-item is-empty" role="option" aria-disabled="true">
            <span class="suggestion-copy">
              <strong>没有找到对应入口</strong>
              <small>主列表会根据关键词继续模糊匹配</small>
            </span>
          </div>
        </div>
      </Transition>
    </div>

    <div class="topbar-actions">
      <!-- 偏好与外观工具组 -->
      <div class="topbar-group">
        <Segmented v-model:value="state.view" :options="viewOptions" class="view-segmented">
          <template #labelRender="option">
            <Tooltip :title="option.title">
              <span class="segment-icon" :aria-label="option.title">
                <Grid2x2 v-if="option.value === 'grid'" :size="16" />
                <Rows3 v-else :size="16" />
              </span>
            </Tooltip>
          </template>
        </Segmented>

        <Tooltip :title="todaySummary.pending > 0 ? `每日便签（今日还有 ${todaySummary.pending} 项待办，仅本地保存）` : '每日便签（仅本地保存）'">
          <button
            class="icon-ghost notes-trigger"
            type="button"
            aria-label="打开每日便签"
            @click="emit('open-notes')"
          >
            <NotebookPen :size="17" />
            <span v-if="todaySummary.pending > 0" class="notes-badge" aria-hidden="true">
              {{ todaySummary.pending > 99 ? "99+" : todaySummary.pending }}
            </span>
            <span v-else-if="todaySummary.hasAny" class="notes-dot" aria-hidden="true"></span>
          </button>
        </Tooltip>

        <Tooltip :title="state.theme === 'dark' ? '切换到浅色' : '切换到深色'">
          <button
            class="icon-ghost theme-toggle"
            type="button"
            :aria-label="state.theme === 'dark' ? '切换到浅色主题' : '切换到深色主题'"
            @click="state.theme = state.theme === 'dark' ? 'light' : 'dark'"
          >
            <Sun v-if="state.theme === 'dark'" :size="17" />
            <Moon v-else :size="17" />
          </button>
        </Tooltip>
      </div>

      <div class="topbar-divider" aria-hidden="true"></div>

      <!-- 核心操作：添加站点 -->
      <Button type="primary" class="add-site-button" @click="emit('add-site')">
        <template #icon>
          <Plus :size="16" />
        </template>
        <span class="add-site-label">添加站点</span>
      </Button>

      <div class="topbar-divider" aria-hidden="true"></div>

      <!-- 用户信息与多端同步独立空间：绝对靠右 -->
      <div class="topbar-user">
        <UserMenu />
      </div>
    </div>
  </header>
</template>

<style>
.view-segmented .ant-segmented-item-label {
  display: flex;
}

.view-segmented .ant-segmented-item-label>span {
  display: flex;
  align-items: center;
  justify-content: center;
}
</style>
