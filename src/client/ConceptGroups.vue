<script setup lang="ts">
/**
 * 一组概念（按领域分组后的一坨）。
 *
 * 为什么单独抽出来：待学页和已学页用的是同一个东西，只是数据不同。
 * 写两遍以后改样式要改两处，一定会漏。
 */
import type { Item } from './api'

defineProps<{
  /** [领域, 条目[]][] —— 已经排好序的 */
  groups: Array<[string, Item[]]>
  /** 一条都没有时显示的话 */
  empty: string
}>()

/** 状态点：懂了绿、没懂红、待学蓝、其他灰。 */
function dotClass(item: Item): string {
  if (item.verdict === '懂了' || item.verdict === '练成了') return 'ok'
  if (item.verdict === '没懂') return 'bad'
  if (item.kind === 'todo') return 'todo'
  return 'idle'
}
</script>

<template>
  <div class="wrap">
    <p v-if="groups.length === 0" class="empty">{{ empty }}</p>

    <section v-for="[domain, items] in groups" :key="domain" class="group">
      <h3 class="group-title">
        {{ domain }}
        <span class="count">{{ items.length }}</span>
      </h3>

      <ul class="list">
        <li v-for="item in items" :key="item.name" class="row">
          <span class="dot" :class="dotClass(item)" />
          <span class="name">{{ item.name }}</span>
          <span v-if="item.note" class="note">{{ item.note }}</span>
          <span v-else class="note muted">{{ item.kind === 'todo' ? '还没开始' : item.verdict }}</span>
        </li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.wrap {
  display: flex;
  flex-direction: column;
  gap: 22px;
}

.empty {
  margin: 0;
  padding: 28px 0;
  text-align: center;
  font-size: 13px;
  color: var(--dsw-alias-label-tertiary, #8b93a1);
}

.group-title {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 8px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--dsw-alias-label-secondary, #5b6472);
}

.count {
  padding: 1px 7px;
  border-radius: 999px;
  font-weight: 500;
  background: rgba(127, 127, 127, 0.12);
  color: var(--dsw-alias-label-tertiary, #8b93a1);
}

.list {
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

.row {
  display: flex;
  align-items: baseline;
  gap: 10px;
  padding: 11px 14px;
  background: var(--dsw-alias-bg-module-platform, #fff);
  transition: background 0.15s ease;
}

.row:hover {
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.07));
}

.dot {
  flex: none;
  align-self: center;
  width: 7px;
  height: 7px;
  border-radius: 50%;
}

.dot.ok {
  background: #2fb344;
}
.dot.bad {
  background: #e5534b;
}
.dot.todo {
  background: #8ab4f8;
}
.dot.idle {
  background: #c0c4cc;
}

.name {
  flex: none;
  max-width: 62%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dsw-alias-label-primary, #1a1d23);
}

.note {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--dsw-alias-label-tertiary, #8b93a1);
}

.note.muted {
  opacity: 0.75;
}
</style>
