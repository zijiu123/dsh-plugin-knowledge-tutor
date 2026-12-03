import { readFileSync, writeFileSync } from 'node:fs'
const must = (c, m) => { if (!c) { console.error('!! ' + m); process.exit(1) } }
let s = readFileSync('lib/store.js', 'utf8')
const rep = (from, to, tag) => { must(s.includes(from), tag); s = s.replace(from, to) }

// 1) 空档案带 plans
rep("  return { version: ARCHIVE_VERSION, concepts: {}, queue: [] }",
    "  return { version: ARCHIVE_VERSION, concepts: {}, queue: [], plans: {} }", '空档案')

// 2) 读档案带上 plans
rep(`    return {
      version: ARCHIVE_VERSION,
      concepts: typeof parsed.concepts === 'object' && parsed.concepts !== null ? parsed.concepts : {},
      queue: Array.isArray(parsed.queue) ? parsed.queue : [],
    }`,
`    return {
      version: ARCHIVE_VERSION,
      concepts: typeof parsed.concepts === 'object' && parsed.concepts !== null ? parsed.concepts : {},
      queue: Array.isArray(parsed.queue) ? parsed.queue : [],
      // 学习计划：一个概念一趟路线，每站带"为什么要学"。老档案没有这个字段，给个空表
      plans: typeof parsed.plans === 'object' && parsed.plans !== null ? parsed.plans : {},
    }`, '读档案')

// 3) reset 也带 plans
rep("          writeArchive({ version: 1, concepts: {}, queue: [] })", "          writeArchive({ version: 1, concepts: {}, queue: [], plans: {} })", 'reset')

// 4) 新增：写计划 / 标记某一步完成
const anchor = '/**\n * 默认配置。'
must(s.includes(anchor), '配置锚点')
s = s.replace(anchor, `/**
 * 写一份学习计划。
 *
 * 为什么要有它：用户最常问的是"我为什么要学这些"。等到讲一半再解释就晚了——
 * 他已经在怀疑自己被拖进基础题里。所以开讲前先把路线和理由摊开，
 * 他随时能看到"我走到第几站、这一步是为了什么"。
 *
 * steps 每项形如 { title, why }；重复写同一个概念就是覆盖（路线可以改）。
 */
export function writePlan(concept, steps) {
  const archive = readArchive()
  const clean = steps
    .map((step) => ({
      title: typeof step?.title === 'string' ? step.title.trim() : '',
      why: typeof step?.why === 'string' ? step.why.trim() : '',
      status: 'todo',
    }))
    .filter((step) => step.title !== '')

  archive.plans = archive.plans ?? {}
  archive.plans[concept] = { steps: clean, updatedAt: new Date().toISOString() }
  writeArchive(archive)
  return archive.plans[concept]
}

/**
 * 把计划里跟这个概念同名的那一站标记成完成。
 * tutor_record 写完结论时顺手调一下——用户学完一站，表上要跟着打勾。
 */
export function markPlanStepDone(concept) {
  const archive = readArchive()
  let changed = false
  for (const plan of Object.values(archive.plans ?? {})) {
    for (const step of plan.steps ?? []) {
      if (step.title === concept && step.status !== 'done') {
        step.status = 'done'
        changed = true
      }
    }
    if (changed) plan.updatedAt = new Date().toISOString()
  }
  if (changed) writeArchive(archive)
  return changed
}

/**
 * 默认配置。`)

writeFileSync('lib/store.js', s, 'utf8')
console.log('store.js 已加 plans')
