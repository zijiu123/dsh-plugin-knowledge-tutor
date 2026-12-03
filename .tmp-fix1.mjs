import { readFileSync, writeFileSync } from 'node:fs'
const must = (c, m) => { if (!c) { console.error('!! ' + m); process.exit(1) } }
let s = readFileSync('lib/store.js', 'utf8')
const rep = (from, to, tag) => { must(s.includes(from), tag); s = s.replace(from, to) }

// ── 1) 写档案前自动留备份，只保留最近 5 份 ──
rep(`/** 写档案：先写 .tmp 再改名，避免写出半个 JSON。 */
export function writeArchive(archive) {
  const file = archivePath()
  mkdirSync(join(dshRoot(), 'tutor'), { recursive: true })`,
`/**
 * 写之前先留一份备份，只保留最近 5 份。
 *
 * 为什么要有它：.tmp + rename 只能防"写出半个文件"，防不了"写对了但内容错了"——
 * 比如误删、误清空、模型记错。那种时候唯一的救命稻草就是上一版。
 * 备份失败绝不能影响主写入，所以整段包在 try 里。
 */
function backupArchive(file) {
  try {
    if (!existsSync(file)) return
    // 轮转：最老的那份丢掉，其余各往后挪一号，当前版本进 .bak1
    for (let i = 4; i >= 1; i -= 1) {
      const from = file + '.bak' + i
      const to = file + '.bak' + (i + 1)
      if (existsSync(from)) {
        try { renameSync(from, to) } catch { /* 挪不动就跳过，下次再试 */ }
      }
    }
    copyFileSync(file, file + '.bak1')
  } catch { /* 备份只是保险，失败不影响写 */ }
}

/** 写档案：先备份，再写 .tmp，最后改名——避免写出半个 JSON。 */
export function writeArchive(archive) {
  const file = archivePath()
  mkdirSync(dataDir(), { recursive: true })
  backupArchive(file)`)

// ── 2) 打勾匹配放宽：站名被包含也算 ──
rep(`export function markPlanStepDone(concept) {
  const archive = readArchive()
  let changed = false
  for (const plan of Object.values(archive.plans ?? {})) {
    for (const step of plan.steps ?? []) {
      if (step.title === concept && step.status !== 'done') {
        step.status = 'done'
        changed = true
      }
    }`,
`export function markPlanStepDone(concept) {
  const archive = readArchive()
  let changed = false
  // 站名和记录名很少一字不差：计划写「一次调用」，记录可能是
  // 「一次调用是什么：发消息收文字」。所以除了全等，还认互相包含。
  // 限两个字以上，免得「AI」这种短词误伤一大片。
  const matches = (title) => {
    if (title === concept) return true
    if (title.length < 2 || concept.length < 2) return false
    return concept.includes(title) || title.includes(concept)
  }
  for (const plan of Object.values(archive.plans ?? {})) {
    for (const step of plan.steps ?? []) {
      if (matches(step.title) && step.status !== 'done') {
        step.status = 'done'
        changed = true
      }
    }`)

// ── 3) 结束这趟：删掉一份计划 ──
rep(`/**
 * 默认配置。`,
`/** 结束一趟：把这份计划删掉（概念和待学清单不受影响）。 */
export function clearPlan(concept) {
  const archive = readArchive()
  if (archive.plans === undefined || archive.plans === null) return false
  if (!Object.prototype.hasOwnProperty.call(archive.plans, concept)) return false
  delete archive.plans[concept]
  writeArchive(archive)
  return true
}

/**
 * 默认配置。`)

writeFileSync('lib/store.js', s, 'utf8')
console.log('store.js 改完')
