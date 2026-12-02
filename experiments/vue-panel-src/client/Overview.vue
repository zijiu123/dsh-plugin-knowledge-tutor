<script setup lang="ts">
/**
 * 概览页：三块数字 + 进度 + "接下来学什么"。
 *
 * 为什么"接下来"要放这么显眼：打开面板的人最想知道的就是这个。
 * 扔一堆清单等于没回答。
 */
import { computed } from 'vue'
import type { Item } from './api'

const props = defineProps<{
  known: Item[]
  unknown: Item[]
  queue: Item[]
  total: number
}>()

/** 进度百分比：懂了 / 总概念数。没有概念时算 0，别算出 NaN。 */
const percent = computed(() => (props.total === 0 ? 0 : Math.round((props.known.length / props.total) * 100)))

/**
 * 接下来建议学什么。
 * 优先"已经开始但没懂"的（说明正在这条线上），再补待学清单。
 * 最多 3 条——多了就不叫建议了。
 */
const next = computed<Item[]>(() => [...props.unknown.slice(0, 2), ...props.queue].slice(0, 3))

const isEmpty = computed(() => props.total === 0 && props.queue.length === 0)
</script>

<template>
  <div class="wrap">
    <p v-if="isEmpty" class="empty">
      档案还是空的。<br />
      去「学习模式」里问一个你真不懂的概念，它会把结论记到这儿。
    </p>

    <template v-else>
      <div class="stats">
        <div class="stat">
          <div class="num">{{ known.length }}</div>
          <div class="cap">已掌握</div>
        </div>
        <div class="stat">
          <div class="num">{{ unknown.length + queue.length }}</div>
          <div class="cap">还没学会</div>
        </div>
        <div class="stat">
          <div class="num">{{ percent }}<span class="unit">%</span></div>
          <div class="cap">完成度</div>
        </div>
      </div>

      <div class="bar" role="progressbar" :aria-valuenow="percent" aria-valuemin="0" aria-valuemax="100">
        <div class="bar-fill" :style="{ width: percent + '%' }" />
      </div>

      <section v-if="next.length > 0" class="block">
        <h3 class="block-title">接下来学</h3>
        <ul class="next">
          <li v-for="item in next" :key="item.name" class="next-row">
            <span class="arrow">›</span>
            <span class="next-name">{{ item.name }}</span>
            <span class="next-note">
              {{ item.note ?? (item.kind === 'todo' ? '在待学清单里' : item.verdict) }}
            </span>
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>

<style scoped>
.wrap {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.empty {
  margin: 0;
  padding: 48px 20px;
  text-align: center;
  font-size: 13px;
  line-height: 24px;
  color: var(--dsw-alias-label-tertiary, #8b93a1);
}

.stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 12px;
}

.stat {
  padding: 16px 18px;
  border-radius: 14px;
  background: var(--dsw-alias-bg-module-platform, #fff);
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.07));
}

.num {
  font-size: 26px;
  font-weight: 600;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
  color: var(--dsw-alias-label-primary, #1a1d23);
}

.unit {
  margin-left: 2px;
  font-size: 14px;
  font-weight: 500;
  opacity: 0.55;
}

.cap {
  margin-top: 6px;
  font-size: 12px;
  color: var(--dsw-alias-label-tertiary, #8b93a1);
}

.bar {
  height: 6px;
  border-radius: 999px;
  overflow: hidden;
  background: rgba(127, 127, 127, 0.16);
}

.bar-fill {
  height: 100%;
  border-radius: 999px;
  background: var(--dsw-alias-state-business-primary, #4b7bec);
  transition: width 0.35s cubic-bezier(0.4, 0, 0.2, 1);
}

.block-title {
  margin: 0 0 10px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--dsw-alias-label-secondary, #5b6472);
}

.next {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 1px;
  border-radius: 12px;
  overflow: hidden;
  background: var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.06));
}

.next-row {
  display: flex;
  align-items: baseline;
  gap: 10px;
  padding: 11px 14px;
  background: var(--dsw-alias-bg-module-platform, #fff);
  transition: background 0.15s ease;
}

.next-row:hover {
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.07));
}

.arrow {
  flex: none;
  color: var(--dsw-alias-state-business-primary, #4b7bec);
}

.next-name {
  flex: none;
  max-width: 55%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dsw-alias-label-primary, #1a1d23);
}

.next-note {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--dsw-alias-label-tertiary, #8b93a1);
}
</style>
