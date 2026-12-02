<script setup lang="ts">
/**
 * 面板外壳：标题 + 导航栏 + 内容区。
 *
 * 为什么是"导航栏"不是一长条：之前所有东西堆在一页里，越用越长。
 * 分成四个页签，每页只管一件事，翻起来才知道自己在哪。
 *
 * 数据只在这里拉一次，子组件全是纯展示——这样切页签不会重新请求。
 */
import { computed, onMounted, ref } from 'vue'
import { fetchArchive, groupByDomain, splitArchive, type ArchivePayload, type Item } from './api'
import Overview from './Overview.vue'
import ConceptGroups from './ConceptGroups.vue'
import Settings from './Settings.vue'

type TabId = 'overview' | 'queue' | 'known' | 'settings'

const tab = ref<TabId>('overview')
const loading = ref(true)
const error = ref<string | null>(null)
const payload = ref<ArchivePayload | null>(null)

/** 拉一次档案。刷新按钮也走它。 */
async function load(): Promise<void> {
  loading.value = true
  error.value = null
  try {
    payload.value = await fetchArchive()
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err)
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  void load()
})

/** 拆好、分好组的数据。分组只算一次，切页签不重算。 */
const split = computed(() => {
  const archive = payload.value?.archive ?? { version: 1, concepts: {}, queue: [] }
  return splitArchive(archive)
})

const queueGroups = computed<Array<[string, Item[]]>>(() =>
  groupByDomain([...split.value.unknown, ...split.value.queue]),
)

const knownGroups = computed<Array<[string, Item[]]>>(() => groupByDomain(split.value.known))

const archivePath = computed(() => payload.value?.path ?? '')

/** 导航栏。数字跟着数据走，切页签时不用改任何东西。 */
const tabs = computed<Array<{ id: TabId; label: string; count: number | null }>>(() => [
  { id: 'overview', label: '概览', count: null },
  { id: 'queue', label: '还没学会', count: split.value.unknown.length + split.value.queue.length },
  { id: 'known', label: '已掌握', count: split.value.known.length },
  { id: 'settings', label: '设置', count: null },
])
</script>

<template>
  <div class="tutor">
    <header class="head">
      <div>
        <h2 class="title">学习导师</h2>
        <p class="sub">你的待学清单、进度和设置</p>
      </div>
      <button class="refresh" :disabled="loading" @click="load">
        {{ loading ? '读取中…' : '刷新' }}
      </button>
    </header>

    <nav class="nav" role="tablist">
      <button
        v-for="item in tabs"
        :key="item.id"
        role="tab"
        class="tab"
        :class="{ active: tab === item.id }"
        :aria-selected="tab === item.id"
        @click="tab = item.id"
      >
        {{ item.label }}
        <span v-if="item.count !== null" class="badge">{{ item.count }}</span>
      </button>
    </nav>

    <main class="body">
      <p v-if="loading && payload === null" class="state">读取学习档案…</p>

      <div v-else-if="error !== null" class="state error">
        <p>档案没读出来：{{ error }}</p>
        <button class="retry" @click="load">重试</button>
      </div>

      <template v-else>
        <Overview
          v-if="tab === 'overview'"
          :known="split.known"
          :unknown="split.unknown"
          :queue="split.queue"
          :total="split.total"
        />
        <ConceptGroups
          v-else-if="tab === 'queue'"
          :groups="queueGroups"
          empty="都学完了。去学习模式里问点新东西吧。"
        />
        <ConceptGroups v-else-if="tab === 'known'" :groups="knownGroups" empty="还没有掌握的概念。" />
        <Settings v-else :path="archivePath" />
      </template>
    </main>
  </div>
</template>

<style scoped>
.tutor {
  max-width: 780px;
  margin: 0 auto;
  padding: 28px 24px 48px;
  font-size: 13px;
  color: var(--dsw-alias-label-primary, #1a1d23);
}

.head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 20px;
}

.title {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  letter-spacing: -0.01em;
}

.sub {
  margin: 5px 0 0;
  font-size: 12px;
  color: var(--dsw-alias-label-tertiary, #8b93a1);
}

.refresh,
.retry {
  height: 30px;
  padding: 0 14px;
  border-radius: 9px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  background: var(--dsw-alias-bg-module-platform, #fff);
  color: var(--dsw-alias-label-primary, #1a1d23);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  transition: background 0.15s ease;
}

.refresh:hover:not(:disabled),
.retry:hover {
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.08));
}

.refresh:disabled {
  opacity: 0.55;
  cursor: default;
}

.nav {
  display: flex;
  gap: 4px;
  margin-bottom: 22px;
  border-bottom: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.08));
}

.tab {
  position: relative;
  padding: 0 14px 11px;
  border: 0;
  background: none;
  font: inherit;
  font-size: 13px;
  color: var(--dsw-alias-label-tertiary, #8b93a1);
  cursor: pointer;
  transition: color 0.15s ease;
}

.tab:hover {
  color: var(--dsw-alias-label-primary, #1a1d23);
}

.tab.active {
  color: var(--dsw-alias-label-primary, #1a1d23);
  font-weight: 600;
}

/* 下划线指示器：只改 transform，不触发重排 */
.tab::after {
  content: '';
  position: absolute;
  left: 10px;
  right: 10px;
  bottom: -1px;
  height: 2px;
  border-radius: 2px;
  background: var(--dsw-alias-state-business-primary, #4b7bec);
  transform: scaleX(0);
  transform-origin: center;
  transition: transform 0.18s ease;
}

.tab.active::after {
  transform: scaleX(1);
}

.badge {
  margin-left: 5px;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 500;
  background: rgba(127, 127, 127, 0.13);
  color: var(--dsw-alias-label-tertiary, #8b93a1);
}

.body {
  min-height: 180px;
}

.state {
  margin: 0;
  padding: 56px 20px;
  text-align: center;
  font-size: 13px;
  color: var(--dsw-alias-label-tertiary, #8b93a1);
}

.state.error {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  color: var(--dsw-alias-label-secondary, #5b6472);
}
</style>
