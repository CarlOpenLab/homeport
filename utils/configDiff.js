/**
 * @description 比较本地与云端 Homeport 配置的语义差异，供同步更新前的确认弹窗使用。
 *
 * 只比较需要用户决策的跨设备数据（站点、空间、集合、显示偏好）；
 * `lastUsed`（最近使用时间）、派生的 `favicon`、设备级的 `theme` 与 `lastExport`
 * 不参与比较，避免仅因设备差异或刚点开过站点就反复提示“云端有更新”。
 */

/** @type {Array<{key: string, label: string}>} 站点上参与比较的字段 */
const SITE_FIELDS = [
  { key: "name", label: "名称" },
  { key: "url", label: "网址" },
  { key: "description", label: "描述" },
  { key: "category", label: "集合" },
  { key: "space", label: "空间" },
  { key: "tags", label: "标签" },
  { key: "favorite", label: "收藏" }
];

/** @type {Array<{key: string, label: string}>} 空间上参与比较的字段 */
const SPACE_FIELDS = [
  { key: "label", label: "名称" },
  { key: "color", label: "颜色" },
  { key: "icon", label: "图标" }
];

/** @type {Array<{key: string, label: string}>} 集合上参与比较的字段（名称是身份） */
const CATEGORY_FIELDS = [{ key: "color", label: "颜色" }];

/** @type {Record<string, string>} 显示偏好的字段名 */
const PREFERENCE_FIELDS = { view: "视图", sort: "排序" };

/** @type {Record<string, string>} 显示偏好值的可读文案 */
const PREFERENCE_VALUES = {
  view: { grid: "网格视图", list: "列表视图" },
  sort: { manual: "手动排序", name: "按名称排序", recent: "按最近使用排序" }
};

/**
 * @description 读取数组，非数组时回退为空数组。
 * @param {*} value - 待检查的值
 * @returns {Array} 数组或空数组
 */
function asArray(value) {
  return Array.isArray(value) ? value : [];
}

/**
 * @description 归一化字段值，便于跨类型稳定比较。
 * @param {string} field - 字段名
 * @param {*} value - 原始字段值
 * @returns {*} 归一化后的值
 */
function normalizeField(field, value) {
  if (field === "tags") return asArray(value).map((tag) => String(tag));
  if (field === "favorite") return Boolean(value);
  return value == null ? "" : value;
}

/**
 * @description 判断两个归一化字段值是否一致（数组按元素顺序严格比较）。
 * @param {*} left - 本地值
 * @param {*} right - 云端值
 * @returns {boolean} 是否一致
 */
function sameValue(left, right) {
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((item, index) => item === right[index]);
  }
  return left === right;
}

/**
 * @description 把字段值格式化为弹窗中展示的可读文案。
 * @param {string} field - 字段名
 * @param {*} value - 归一化后的字段值
 * @param {{ spaceLabels?: Map<string, string> }} [context] - 字段展示上下文
 * @returns {string} 可读文案
 */
function formatValue(field, value, context = {}) {
  if (field === "space") return context.spaceLabels?.get(value) || value || "未分组";
  if (field === "category") return value || "未分类";
  if (field === "tags") return value.length ? value.join("、") : "（空）";
  if (field === "favorite") return value ? "是" : "否";
  if (field === "description" || field === "name") return value || "（空）";
  if (field === "color") return value || "（空）";
  if (field === "icon") return value || "（空）";
  if (field === "view" || field === "sort") return PREFERENCE_VALUES[field][value] || value || "（空）";
  return value || "（空）";
}

/**
 * @description 构建用于展示的字段差异列表。
 * @param {Array<{key: string, label: string}>} definitions - 字段定义
 * @param {object} localItem - 本地对象
 * @param {object} cloudItem - 云端对象
 * @param {object} localContext - 本地字段展示上下文
 * @param {object} cloudContext - 云端字段展示上下文
 * @returns {Array<{key: string, label: string, local: *, cloud: *, localText: string, cloudText: string}>} 差异字段
 */
function diffFields(definitions, localItem, cloudItem, localContext = {}, cloudContext = {}) {
  const fields = [];
  for (const { key, label } of definitions) {
    const local = normalizeField(key, localItem?.[key]);
    const cloud = normalizeField(key, cloudItem?.[key]);
    if (sameValue(local, cloud)) continue;
    fields.push({
      key,
      label,
      local,
      cloud,
      localText: formatValue(key, local, localContext),
      cloudText: formatValue(key, cloud, cloudContext)
    });
  }
  return fields;
}

/**
 * @description 比较两份列表中“共同项”的相对顺序是否不同（忽略新增/删除项的干扰）。
 * @param {string[]} localKeys - 本地列表的标识序列
 * @param {string[]} cloudKeys - 云端列表的标识序列
 * @returns {boolean} 共同项的相对顺序是否不同
 */
function relativeOrderChanged(localKeys, cloudKeys) {
  const cloudKeySet = new Set(cloudKeys);
  const localKeySet = new Set(localKeys);
  const localCommon = localKeys.filter((key) => cloudKeySet.has(key));
  const cloudCommon = cloudKeys.filter((key) => localKeySet.has(key));
  if (localCommon.length !== cloudCommon.length) return false;
  return localCommon.some((key, index) => key !== cloudCommon[index]);
}

/**
 * @description 比较站点：按 id 识别同一站点，比较内容字段和共同项的相对顺序。
 * @param {Array<object>} localSites - 本地站点
 * @param {Array<object>} cloudSites - 云端站点
 * @param {object} localConfig - 本地配置（用于把空间 key 展示为名称）
 * @param {object} cloudConfig - 云端配置
 * @returns {object} 站点差异
 */
function diffSites(localSites, cloudSites, localConfig, cloudConfig) {
  const localMap = new Map(localSites.map((site) => [site.id, site]));
  const cloudMap = new Map(cloudSites.map((site) => [site.id, site]));
  const added = cloudSites
    .filter((site) => !localMap.has(site.id))
    .map((site) => ({ id: site.id, name: site.name || site.url || "未命名站点", url: site.url || "" }));
  const removed = localSites
    .filter((site) => !cloudMap.has(site.id))
    .map((site) => ({ id: site.id, name: site.name || site.url || "未命名站点", url: site.url || "" }));
  const localContext = { spaceLabels: new Map(asArray(localConfig.spaces).map((space) => [space.key, space.label])) };
  const cloudContext = { spaceLabels: new Map(asArray(cloudConfig.spaces).map((space) => [space.key, space.label])) };
  const changed = [];
  for (const localSite of localSites) {
    const cloudSite = cloudMap.get(localSite.id);
    if (!cloudSite) continue;
    const fields = diffFields(SITE_FIELDS, localSite, cloudSite, localContext, cloudContext);
    if (fields.length) {
      changed.push({
        id: localSite.id,
        name: cloudSite.name || localSite.name || "未命名站点",
        fields
      });
    }
  }
  return {
    localCount: localSites.length,
    cloudCount: cloudSites.length,
    added,
    removed,
    changed,
    orderChanged: relativeOrderChanged(localSites.map((site) => site.id), cloudSites.map((site) => site.id))
  };
}

/**
 * @description 比较空间：按 key 识别，比较名称、颜色、图标与相对顺序。
 * @param {Array<object>} localSpaces - 本地空间
 * @param {Array<object>} cloudSpaces - 云端空间
 * @returns {object} 空间差异
 */
function diffSpaces(localSpaces, cloudSpaces) {
  const localMap = new Map(localSpaces.map((space) => [space.key, space]));
  const cloudMap = new Map(cloudSpaces.map((space) => [space.key, space]));
  const added = cloudSpaces
    .filter((space) => !localMap.has(space.key))
    .map((space) => ({ key: space.key, label: space.label }));
  const removed = localSpaces
    .filter((space) => !cloudMap.has(space.key))
    .map((space) => ({ key: space.key, label: space.label }));
  const changed = [];
  for (const localSpace of localSpaces) {
    const cloudSpace = cloudMap.get(localSpace.key);
    if (!cloudSpace) continue;
    const fields = diffFields(SPACE_FIELDS, localSpace, cloudSpace);
    if (fields.length) {
      changed.push({
        key: localSpace.key,
        label: cloudSpace.label || localSpace.label || localSpace.key,
        fields
      });
    }
  }
  return {
    localCount: localSpaces.length,
    cloudCount: cloudSpaces.length,
    added,
    removed,
    changed,
    orderChanged: relativeOrderChanged(localSpaces.map((space) => space.key), cloudSpaces.map((space) => space.key))
  };
}

/**
 * @description 比较集合：按名称识别，比较颜色与相对顺序。
 * @param {Array<object>} localCategories - 本地集合
 * @param {Array<object>} cloudCategories - 云端集合
 * @returns {object} 集合差异
 */
function diffCategories(localCategories, cloudCategories) {
  const localMap = new Map(localCategories.map((category) => [category.name, category]));
  const cloudMap = new Map(cloudCategories.map((category) => [category.name, category]));
  const added = cloudCategories
    .filter((category) => !localMap.has(category.name))
    .map((category) => ({ name: category.name }));
  const removed = localCategories
    .filter((category) => !cloudMap.has(category.name))
    .map((category) => ({ name: category.name }));
  const changed = [];
  for (const localCategory of localCategories) {
    const cloudCategory = cloudMap.get(localCategory.name);
    if (!cloudCategory) continue;
    const fields = diffFields(CATEGORY_FIELDS, localCategory, cloudCategory);
    if (fields.length) {
      changed.push({
        name: cloudCategory.name || localCategory.name,
        fields
      });
    }
  }
  return {
    localCount: localCategories.length,
    cloudCount: cloudCategories.length,
    added,
    removed,
    changed,
    orderChanged: relativeOrderChanged(
      localCategories.map((category) => category.name),
      cloudCategories.map((category) => category.name)
    )
  };
}

/**
 * @description 比较会跨设备同步的显示偏好（视图、排序）。主题属于设备本地设置，不参与比较。
 * @param {object} localPreferences - 本地偏好
 * @param {object} cloudPreferences - 云端偏好
 * @returns {Array<{key: string, label: string, local: string, cloud: string, localText: string, cloudText: string}>} 偏好差异
 */
function diffPreferences(localPreferences, cloudPreferences) {
  const changes = [];
  for (const [key, label] of Object.entries(PREFERENCE_FIELDS)) {
    const local = localPreferences?.[key] ?? "";
    const cloud = cloudPreferences?.[key] ?? "";
    if (local === cloud) continue;
    changes.push({
      key,
      label,
      local,
      cloud,
      localText: formatValue(key, local),
      cloudText: formatValue(key, cloud)
    });
  }
  return changes;
}

/**
 * @description 计算本地配置与云端配置的完整差异摘要。
 * @param {object} localConfig - 本地（已清洗）配置
 * @param {object} cloudConfig - 云端（已清洗）配置
 * @returns {{
 *   hasChanges: boolean,
 *   sites: object,
 *   spaces: object,
 *   categories: object,
 *   preferences: Array<object>
 * }} 差异摘要；`hasChanges` 为 false 时可直接认为两份配置一致
 */
export function diffConfigs(localConfig, cloudConfig) {
  const local = {
    sites: asArray(localConfig?.sites),
    spaces: asArray(localConfig?.spaces),
    categories: asArray(localConfig?.categories),
    preferences: localConfig?.preferences || {}
  };
  const cloud = {
    sites: asArray(cloudConfig?.sites),
    spaces: asArray(cloudConfig?.spaces),
    categories: asArray(cloudConfig?.categories),
    preferences: cloudConfig?.preferences || {}
  };

  const sites = diffSites(local.sites, cloud.sites, local, cloud);
  const spaces = diffSpaces(local.spaces, cloud.spaces);
  const categories = diffCategories(local.categories, cloud.categories);
  const preferences = diffPreferences(local.preferences, cloud.preferences);

  const hasChanges = Boolean(
    sites.added.length
    || sites.removed.length
    || sites.changed.length
    || sites.orderChanged
    || sites.localCount !== sites.cloudCount
    || spaces.added.length
    || spaces.removed.length
    || spaces.changed.length
    || spaces.orderChanged
    || spaces.localCount !== spaces.cloudCount
    || categories.added.length
    || categories.removed.length
    || categories.changed.length
    || categories.orderChanged
    || categories.localCount !== categories.cloudCount
    || preferences.length
  );

  return { hasChanges, sites, spaces, categories, preferences };
}
