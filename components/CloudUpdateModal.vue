<script setup>
/**
 * @description 云端配置差异确认弹窗：页面打开并拉取云端配置后，若云端与本地不同，
 * 展示差异摘要并让用户选择「保留本地」或「用云端配置更新本地」，不再静默覆盖。
 */
import { computed } from "vue";
import { Modal, Button } from "antdv-next";
import { Cloud, HardDrive, ArrowRight, CloudDownload } from "lucide-vue-next";
import { useHomeport } from "../composables/useHomeport.js";

const { config, syncState, cloudDiff, applyPendingCloud, dismissCloudUpdate } = useHomeport();

/** @description 待确认的云端配置；未拉取到或已处理时为 null */
const cloudConfig = computed(() => syncState.pendingCloud);

/** @description 云端配置保存时间的本地化文案 */
const cloudSavedAt = computed(() => {
  if (!syncState.pendingUpdatedAt) return "";
  const date = new Date(syncState.pendingUpdatedAt);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString("zh-CN", { hour12: false });
});

/**
 * @description 追加一个差异分组（无条目时跳过）。
 * @param {Array<object>} groups - 目标分组列表
 * @param {{ title: string, tone: "add"|"remove"|"change", tag: string, items: Array<object>, hint?: string }} group - 分组信息
 * @returns {void}
 */
function addGroup(groups, { title, tone, tag, items, hint = "" }) {
  if (!items.length) return;
  groups.push({ title, tone, tag, items, hint });
}

/** @description 把差异摘要转换为弹窗中按类别展示的分组与条目 */
const diffGroups = computed(() => {
  const diff = cloudDiff.value;
  if (!diff) return [];
  const groups = [];

  addGroup(groups, {
    title: "云端新增的站点",
    tone: "add",
    tag: "新增",
    items: diff.sites.added.map((site) => ({ title: site.name, detail: site.url }))
  });
  addGroup(groups, {
    title: "云端缺少的本地站点",
    tone: "remove",
    tag: "移除",
    items: diff.sites.removed.map((site) => ({ title: site.name, detail: site.url })),
    hint: "使用云端配置后，这些只存在于本地的站点会被移除。"
  });
  addGroup(groups, {
    title: "内容与云端不同的站点",
    tone: "change",
    tag: "修改",
    items: diff.sites.changed.map((site) => ({
      title: site.name,
      detail: site.fields.map((field) => `${field.label}：本地「${field.localText}」→ 云端「${field.cloudText}」`).join("；")
    }))
  });
  if (diff.sites.orderChanged) {
    addGroup(groups, {
      title: "站点排序不同",
      tone: "change",
      tag: "排序",
      items: [{ title: "共同站点的排列顺序不一致", detail: "更新后会采用云端的站点顺序。" }]
    });
  }

  addGroup(groups, {
    title: "云端新增的空间",
    tone: "add",
    tag: "新增",
    items: diff.spaces.added.map((space) => ({ title: space.label, detail: `空间标识：${space.key}` }))
  });
  addGroup(groups, {
    title: "云端缺少的本地空间",
    tone: "remove",
    tag: "移除",
    items: diff.spaces.removed.map((space) => ({ title: space.label, detail: `空间标识：${space.key}` })),
    hint: "使用云端配置后，这些只存在于本地的空间会被移除。"
  });
  addGroup(groups, {
    title: "属性与云端不同的空间",
    tone: "change",
    tag: "修改",
    items: diff.spaces.changed.map((space) => ({
      title: space.label,
      detail: space.fields.map((field) => `${field.label}：本地「${field.localText}」→ 云端「${field.cloudText}」`).join("；")
    }))
  });
  if (diff.spaces.orderChanged) {
    addGroup(groups, {
      title: "空间排序不同",
      tone: "change",
      tag: "排序",
      items: [{ title: "共同空间的排列顺序不一致", detail: "更新后会采用云端的空间顺序。" }]
    });
  }

  addGroup(groups, {
    title: "云端新增的集合",
    tone: "add",
    tag: "新增",
    items: diff.categories.added.map((category) => ({ title: category.name }))
  });
  addGroup(groups, {
    title: "云端缺少的本地集合",
    tone: "remove",
    tag: "移除",
    items: diff.categories.removed.map((category) => ({ title: category.name })),
    hint: "使用云端配置后，这些只存在于本地的集合会被移除。"
  });
  addGroup(groups, {
    title: "属性与云端不同的集合",
    tone: "change",
    tag: "修改",
    items: diff.categories.changed.map((category) => ({
      title: category.name,
      detail: category.fields.map((field) => `${field.label}：本地「${field.localText}」→ 云端「${field.cloudText}」`).join("；")
    }))
  });
  if (diff.categories.orderChanged) {
    addGroup(groups, {
      title: "集合排序不同",
      tone: "change",
      tag: "排序",
      items: [{ title: "共同集合的排列顺序不一致", detail: "更新后会采用云端的集合顺序。" }]
    });
  }

  addGroup(groups, {
    title: "显示偏好不同",
    tone: "change",
    tag: "偏好",
    items: diff.preferences.map((preference) => ({
      title: preference.label,
      detail: `本地「${preference.localText}」→ 云端「${preference.cloudText}」`
    }))
  });

  return groups;
});
</script>

<template>
  <Modal
    :open="syncState.updatePromptOpen"
    title="发现云端配置差异"
    :footer="null"
    :width="640"
    :mask-closable="false"
    centered
    @cancel="dismissCloudUpdate"
  >
    <div v-if="cloudConfig" class="cloud-diff">
      <div class="cloud-diff-intro">
        <div class="cloud-diff-icon" aria-hidden="true">
          <Cloud :size="20" />
        </div>
        <div>
          <strong>云端配置和本地不一样</strong>
          <p>已为你对比出下面的差异。请选择是否用云端配置更新本地；确认前不会改动本地内容。</p>
        </div>
      </div>

      <div class="cloud-diff-columns">
        <div class="compare-card">
          <div class="compare-card-head">
            <HardDrive :size="15" aria-hidden="true" />
            <span>本地 · 当前设备</span>
          </div>
          <div class="compare-stats">
            <span><b>{{ config.sites.length }}</b> 站点</span>
            <span><b>{{ config.spaces.length }}</b> 空间</span>
            <span><b>{{ config.categories.length }}</b> 集合</span>
          </div>
        </div>
        <ArrowRight :size="18" class="compare-arrow" aria-hidden="true" />
        <div class="compare-card is-cloud">
          <div class="compare-card-head">
            <Cloud :size="15" aria-hidden="true" />
            <span>云端</span>
          </div>
          <div class="compare-stats">
            <span><b>{{ cloudConfig.sites.length }}</b> 站点</span>
            <span><b>{{ cloudConfig.spaces.length }}</b> 空间</span>
            <span><b>{{ cloudConfig.categories.length }}</b> 集合</span>
          </div>
          <small v-if="cloudSavedAt" class="compare-time">云端保存于 {{ cloudSavedAt }}</small>
        </div>
      </div>

      <div v-if="diffGroups.length" class="cloud-diff-groups">
        <section v-for="(group, index) in diffGroups" :key="`${group.title}-${index}`" class="cloud-diff-group">
          <div class="cloud-diff-group-head">
            <span class="diff-tag" :class="group.tone">{{ group.tag }}</span>
            <strong>{{ group.title }}</strong>
            <span class="diff-count">{{ group.items.length }}</span>
          </div>
          <ul class="cloud-diff-items">
            <li v-for="(item, itemIndex) in group.items" :key="itemIndex">
              <span class="diff-item-title">{{ item.title }}</span>
              <small v-if="item.detail" class="diff-item-detail">{{ item.detail }}</small>
            </li>
          </ul>
          <p v-if="group.hint" class="cloud-diff-hint">{{ group.hint }}</p>
        </section>
      </div>
      <div v-else class="cloud-diff-empty">当前本地配置已与云端一致，无需更新。</div>

      <div class="cloud-diff-actions">
        <Button size="large" @click="dismissCloudUpdate">保留本地</Button>
        <Button
          type="primary"
          size="large"
          :disabled="!diffGroups.length"
          @click="applyPendingCloud"
        >
          <template #icon><CloudDownload :size="16" /></template>
          用云端配置更新本地
        </Button>
      </div>
      <p class="cloud-diff-footnote">
        选择「保留本地」不会修改云端；需要时可在「我的独立空间」中手动推送本地配置。
      </p>
    </div>
  </Modal>
</template>

<style scoped>
.cloud-diff {
  color: var(--ink, #0f172a);
}

.cloud-diff-intro {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  margin-bottom: 16px;
}

.cloud-diff-icon {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  border-radius: 11px;
  color: var(--color-primary, #d97706);
  background: rgba(217, 119, 6, 0.12);
}

.cloud-diff-intro strong {
  display: block;
  font-size: 15px;
  line-height: 1.4;
}

.cloud-diff-intro p {
  margin: 4px 0 0;
  font-size: 13px;
  line-height: 1.6;
  color: var(--ink-soft, #475569);
}

.cloud-diff-columns {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: center;
  gap: 10px;
  margin-bottom: 14px;
}

.compare-card {
  min-width: 0;
  padding: 11px 13px;
  border: 1px solid var(--border, #e6e2da);
  border-radius: 12px;
  background: var(--bg-muted, #f0eee8);
}

.compare-card.is-cloud {
  border-color: rgba(217, 119, 6, 0.35);
  background: rgba(217, 119, 6, 0.06);
}

.compare-card-head {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-soft, #475569);
}

.compare-stats {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  margin-top: 8px;
  font-size: 12px;
  color: var(--ink-soft, #475569);
}

.compare-stats b {
  font-size: 17px;
  font-weight: 600;
  color: var(--ink, #0f172a);
  margin-right: 1px;
}

.compare-time {
  display: block;
  margin-top: 6px;
  font-size: 11px;
  color: var(--ink-faint, #94a3b8);
}

.compare-arrow {
  flex: none;
  color: var(--ink-faint, #94a3b8);
}

.cloud-diff-groups {
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: 280px;
  overflow-y: auto;
  padding-right: 2px;
  margin-bottom: 18px;
}

.cloud-diff-group {
  padding: 10px 12px;
  border: 1px solid var(--border, #e6e2da);
  border-radius: 10px;
  background: var(--bg, #f8f7f5);
}

.cloud-diff-group-head {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}

.cloud-diff-group-head strong {
  font-weight: 600;
}

.diff-tag {
  flex: none;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.6;
}

.diff-tag.add {
  color: #0b8a68;
  background: rgba(16, 185, 129, 0.14);
}

.diff-tag.remove {
  color: #dc2626;
  background: rgba(239, 68, 68, 0.12);
}

.diff-tag.change {
  color: #b45309;
  background: rgba(217, 119, 6, 0.14);
}

.diff-count {
  margin-left: auto;
  font-size: 12px;
  color: var(--ink-faint, #94a3b8);
}

.cloud-diff-items {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin: 8px 0 0;
  padding: 0;
  list-style: none;
}

.cloud-diff-items li {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.diff-item-title {
  font-size: 13px;
  font-weight: 500;
  line-height: 1.5;
  word-break: break-word;
}

.diff-item-detail {
  font-size: 12px;
  line-height: 1.55;
  color: var(--ink-soft, #475569);
  word-break: break-word;
}

.cloud-diff-hint {
  margin: 8px 0 0;
  font-size: 12px;
  line-height: 1.5;
  color: #b45309;
}

.cloud-diff-empty {
  padding: 16px;
  margin-bottom: 18px;
  border: 1px dashed var(--border, #e6e2da);
  border-radius: 10px;
  text-align: center;
  font-size: 13px;
  color: var(--ink-soft, #475569);
}

.cloud-diff-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

.cloud-diff-footnote {
  margin: 12px 0 0;
  text-align: center;
  font-size: 12px;
  line-height: 1.55;
  color: var(--ink-faint, #94a3b8);
}

@media (max-width: 520px) {
  .cloud-diff-actions {
    flex-direction: column-reverse;
  }

  .cloud-diff-actions :deep(.ant-btn) {
    width: 100%;
  }
}
</style>
