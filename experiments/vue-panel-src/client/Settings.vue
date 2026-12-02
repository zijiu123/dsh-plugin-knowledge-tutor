<script setup lang="ts">
/**
 * 设置页 —— 现在是"预告"，不是能用的表单。
 *
 * 为什么先放出来：界面上有个看得见的位置，比写十行注释管用。
 * 真要能改，得先有写入口（POST /tutor/api/config），那是 P1 的事。
 * 所以这里的控件全部 disabled，并且明确写"还没接上"——不做假开关。
 */
defineProps<{
  /** 档案在磁盘上的路径，只读展示 */
  path: string
}>()

/** 计划中的配置项。等 P1 接上写入口就变成真控件。 */
const planned = [
  { group: '讲法', items: ['语气：平和 / 温和', '比喻：卡住才用 / 常举例', '一条消息推进一层 / 两层', '讲完提议出题'] },
  { group: '行为', items: ['讲之前先读档', '动手前先问"我来还是你来"', '允许自动记档'] },
  { group: '档案', items: ['导出 archive.json', '重置（二次确认）'] },
]
</script>

<template>
  <div class="wrap">
    <section class="card">
      <h3 class="card-title">档案位置</h3>
      <p class="path">{{ path || '（还没读到）' }}</p>
      <p class="hint">这是纯本地文件，不上传。删掉它就等于重置。</p>
    </section>

    <section v-for="block in planned" :key="block.group" class="card">
      <h3 class="card-title">
        {{ block.group }}
        <span class="tag">P1</span>
      </h3>
      <ul class="list">
        <li v-for="item in block.items" :key="item" class="item">
          <span class="switch" aria-hidden="true" />
          <span class="text">{{ item }}</span>
        </li>
      </ul>
    </section>

    <p class="footnote">这些开关还没接上——它们得先有一条写入口。现在改配置只能手改 config.json。</p>
  </div>
</template>

<style scoped>
.wrap {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.card {
  padding: 16px 18px;
  border-radius: 14px;
  background: var(--dsw-alias-bg-module-platform, #fff);
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.07));
}

.card-title {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 10px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--dsw-alias-label-secondary, #5b6472);
}

.tag {
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 500;
  background: rgba(127, 127, 127, 0.12);
  color: var(--dsw-alias-label-tertiary, #8b93a1);
}

.path {
  margin: 0 0 8px;
  font-family: var(--ds-font-family-code, ui-monospace, monospace);
  font-size: 11px;
  line-height: 18px;
  word-break: break-all;
  color: var(--dsw-alias-label-primary, #1a1d23);
}

.hint,
.footnote {
  margin: 0;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary, #8b93a1);
}

.list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.item {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 13px;
  color: var(--dsw-alias-label-secondary, #5b6472);
}

.switch {
  flex: none;
  width: 26px;
  height: 15px;
  border-radius: 999px;
  background: rgba(127, 127, 127, 0.22);
  opacity: 0.6;
}

.text {
  opacity: 0.8;
}
</style>
