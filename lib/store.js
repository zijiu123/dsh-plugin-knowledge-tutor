/**
 * ══════════════════════════════════════════════════════════════════════════
 * 这个文件：档案和配置的读写（宿主侧唯一入口）
 * ══════════════════════════════════════════════════════════════════════════
 *
 * ▍它为什么会存在
 * 一开始"读档案"这件事被抄了三份：工具层一份、面板路由一份、以后写接口又要
 * 一份。三份一定会漂移——某天改了个字段，改了两处忘了第三处，档案就写坏了。
 * 所以抽出这一个文件，谁要读写档案都走它。
 *
 * ▍数据放在哪
 *   $DSH_HOME/tutor/archive.json   学习档案
 *   $DSH_HOME/tutor/config.json    用户配置
 * 都是纯本地文件，不上传。删掉就等于重置。
 *
 * ▍为什么写文件要先写 .tmp 再改名
 * 直接覆盖的话，写到一半断电/崩溃会留下半个 JSON——下次就读不出来，
 * 用户的档案就废了。先写临时文件、写完再 rename，改名是原子操作，
 * 要么成功要么没发生，不会出现"半个文件"。
 *
 * ▍为什么所有读函数都不抛异常
 * 文件不存在（第一次用）、JSON 被手改坏了、权限不够——这几种都应该表现为
 * "档案是空的"，而不是让整个面板或整个工具调用崩掉。
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'

/** 档案格式版本。改结构时递增。 */
export const ARCHIVE_VERSION = 1

/** 配置格式版本。 */
export const CONFIG_VERSION = 1

/** 结论的合法取值。工具参数、写接口校验、界面按钮都用这一份。 */
export const VERDICTS = ['懂了', '没懂', '练成了', '听过不了解']

/** 领域的建议取值。不是白名单——模型写别的也接受，只是排序时会排到后面。 */
export const DOMAINS = ['AI', '编程', '数学', '物理', '语言', '经济', '人文', '未分类']

/** DSH 的家目录：优先 DSH_HOME，否则 ~/.dsh。这一层永远不动。 */
function dshRoot() {
  const home = process.env.DSH_HOME
  return home !== undefined && home !== '' ? home : join(homedir(), '.dsh')
}

/**
 * 指针文件：固定放在 DSH 家目录下，只记一行数据搬哪去了。
 *
 * 为什么需要它：用户可能想把档案挪到别的盘，但配置本身也存在被挪走的目录里——
 * 那就成了自己搬自己。所以留一个不动的指针，「数据在哪」这件事由它回答。
 */
export function locationPath() {
  return join(dshRoot(), 'tutor', 'location.json')
}

/** 读指针；没有或坏了就返回 null（等于用默认目录）。 */
function readCustomRoot() {
  try {
    const file = locationPath()
    if (!existsSync(file)) return null
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    const root = typeof parsed?.root === 'string' ? parsed.root.trim() : ''
    return root === '' ? null : root
  } catch {
    return null
  }
}

/**
 * 数据目录：用户指定过就用它，否则默认 /tutor。
 * 注意出口是「目录」不是「文件」——档案和配置都放这个目录下。
 */
export function dataDir() {
  return readCustomRoot() ?? join(dshRoot(), 'tutor')
}

/** 档案文件路径。 */
export function archivePath() {
  return join(dataDir(), 'archive.json')
}

/** 配置文件路径。 */
export function configPath() {
  return join(dataDir(), 'config.json')
}

/**
 * 搬家：把档案和配置复制到新目录，然后更新指针。
 *
 * 三条安全规则：
 *   1. 只收绝对路径（相对路径会跟着工作目录跑，用户根本预判不了）
 *   2. 目标目录已经有 archive.json 就拒绝，避免覆盖别人的数据
 *   3. 复制而不是移动：原文件留着当备份，用户确认没问题自己去删
 *
 * 传空字符串表示「回到默认位置」（删掉指针即可，数据留在原地不动）。
 */
export function relocate(nextRoot) {
  const currentDir = dataDir()
  const raw = String(nextRoot ?? '').trim()

  if (raw === '') {
    try { rmSync(locationPath(), { force: true }) } catch { /* 删不掉也无所谓 */ }
    return { root: join(dshRoot(), 'tutor'), moved: false, reset: true }
  }

  if (!isAbsolute(raw)) throw new Error('要给绝对路径，比如 D:\我的学习档案')

  const target = resolve(raw)
  if (target === currentDir) return { root: target, moved: false, reset: false }

  mkdirSync(target, { recursive: true })

  // 目标目录已有档案就拒绝——宁可让用户先备份，也别悄悄覆盖
  if (existsSync(join(target, 'archive.json')) && existsSync(archivePath())) {
    throw new Error('目标目录已经有一个 archive.json 了，先把它挪开再试')
  }

  for (const name of ['archive.json', 'config.json']) {
    const from = join(currentDir, name)
    if (existsSync(from)) copyFileSync(from, join(target, name))
  }

  mkdirSync(dirname(locationPath()), { recursive: true })
  writeFileSync(locationPath(), JSON.stringify({ root: target }, null, 2), 'utf8')

  return { root: target, moved: true, reset: false }
}

/** 空档案骨架。 */
function emptyArchive() {
  return { version: ARCHIVE_VERSION, concepts: {}, queue: [], plans: {}, notes: {} }
}

/**
 * 读档案。任何异常都退回空档案，绝不抛。
 * 逐字段检查是为了容忍被手改坏的文件：至少保证 concepts 是对象、queue 是数组。
 */
export function readArchive() {
  try {
    const file = archivePath()
    if (!existsSync(file)) return emptyArchive()
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    if (typeof parsed !== 'object' || parsed === null) return emptyArchive()
    return {
      version: ARCHIVE_VERSION,
      concepts: typeof parsed.concepts === 'object' && parsed.concepts !== null ? parsed.concepts : {},
      queue: Array.isArray(parsed.queue) ? parsed.queue : [],
      // 学习计划：一个概念一趟路线，每站带"为什么要学"。老档案没这个字段，给空表
      plans: typeof parsed.plans === 'object' && parsed.plans !== null ? parsed.plans : {},
      // 笔记：一个主题一份，谁写的标在 source 里（model 导师写的 / panel 面板拼的）
      notes: typeof parsed.notes === 'object' && parsed.notes !== null ? parsed.notes : {},
      // 待归档的笔记请求：面板点了"让导师写详细版"就记一条，
      // 模型写完笔记时宿主动把它归到这个概念下（见 tools.js 的 tutor_note）。
      pendingNote: typeof parsed.pendingNote === 'object' && parsed.pendingNote !== null ? parsed.pendingNote : null,
    }
  } catch {
    return emptyArchive()
  }
}

/** 写档案：先写 .tmp 再改名，避免写出半个 JSON。 */
export function writeArchive(archive) {
  const file = archivePath()
  mkdirSync(dataDir(), { recursive: true })
  backupArchive(file)
  const temp = `${file}.tmp`
  writeFileSync(temp, JSON.stringify(archive, null, 2), 'utf8')
  renameSync(temp, file)
}

/**
 * 写之前先留一份备份，只保留最近 5 份。
 *
 * .tmp + rename 只能防"写出半个文件"，防不了"写对了但内容错了"——
 * 误删、误清空、模型记错，都属于后一种。那种时候唯一的救命稻草就是上一版。
 * 备份失败绝不能影响主写入，所以整段包在 try 里。
 */
function backupArchive(file) {
  try {
    if (!existsSync(file)) return
    // 轮转：最老的丢掉，其余各往后挪一号，当前版本进 .bak1
    for (let i = 4; i >= 1; i -= 1) {
      const from = file + '.bak' + i
      const to = file + '.bak' + (i + 1)
      if (existsSync(from)) {
        try { renameSync(from, to) } catch { /* 挪不动就跳过 */ }
      }
    }
    copyFileSync(file, file + '.bak1')
  } catch { /* 备份只是保险，失败不影响写 */ }
}

/**
 * 写一份学习计划。
 *
 * 为什么要有它：用户最常问的是"我为什么要学这些"。等到讲一半再解释就晚了——
 * 他已经在怀疑自己被拖进基础题里。所以开讲前先把路线和理由摊开，
 * 他随时能看到"我走到第几站、这一步是为了什么"。
 *
 * steps 每项形如 { title, why }；重复写同一个概念是覆盖（路线可以改）。
 */
export function writePlan(concept, steps) {
  const archive = readArchive()
  const plan = writePlanIn(archive, concept, steps)
  writeArchive(archive)
  return plan
}

/** 在已有 archive 上写计划（不碰磁盘），让调用方合并成一次写。 */
export function writePlanIn(archive, concept, steps) {
  // 重写计划时不能把已完成的状态抹掉。
  //
  // 2026-12-03 踩过：用户指出漏了一站前置概念，模型补计划重写了一遍，
  // 结果前面两站"懂了"全变回 todo —— 因为这里无脑把 status 设成 'todo'。
  // 所以：同名站沿用旧状态；再对一遍概念表，结论是"懂了/练成了"的也算完成。
  const previous = archive.plans?.[concept]?.steps ?? []
  const doneTitles = new Set(previous.filter((step) => step.status === 'done').map((step) => step.title))
  const learned = Object.entries(archive.concepts ?? {})
    .filter(([, entry]) => entry?.verdict === '懂了' || entry?.verdict === '练成了')
    .map(([name]) => name)

  const isLearned = (title) => {
    if (title.length < 2) return false
    return learned.some((name) => name === title || name.includes(title) || title.includes(name))
  }

  const clean = steps
    .map((step) => {
      const title = typeof step?.title === 'string' ? step.title.trim() : ''
      return {
        title,
        why: typeof step?.why === 'string' ? step.why.trim() : '',
        status: doneTitles.has(title) || isLearned(title) ? 'done' : 'todo',
      }
    })
    .filter((step) => step.title !== '')

  archive.plans = archive.plans ?? {}
  archive.plans[concept] = { steps: clean, updatedAt: new Date().toISOString() }
  return archive.plans[concept]
}

/**
 * 把计划里跟这个概念同名的那一站标记成完成。
 * tutor_record 写完结论时顺手调一下——学完一站，表上要跟着打勾。
 */
/**
 * 在**已有的 archive 对象**上打勾，不碰磁盘。
 *
 * 为什么要拆出来：原来 markPlanStepDone 自己读一遍、写一遍，
 * 而调用它的 tutor_record 刚写完一次——一次记录就是 2 读 2 写。
 * 多出来的那次写不只是慢，还多开了一次写坏数据的窗口。
 */
export function markPlanStepDoneIn(archive, concept) {
  let changed = false
  // 站名和记录名很少一字不差：计划写「一次调用」，记录可能是
  // 「一次调用是什么：发消息收文字」。所以除了全等，还认互相包含。
  // 限两个字以上，免得短词误伤一大片。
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
    }
    if (changed) plan.updatedAt = new Date().toISOString()
  }
  return changed
}

/** 兼容旧用法：自己读、改、写一次。写盘调用才能用它。 */
export function markPlanStepDone(concept) {
  const archive = readArchive()
  const changed = markPlanStepDoneIn(archive, concept)
  if (changed) writeArchive(archive)
  return changed
}

/**
 * 让"我问的问题"立刻出现在面板里。
 *
 * 为什么需要：tutor_record 是收尾才调的，讲到一半档案是空的——
 * 用户打开面板看到"还没有"，会以为问题没进去。所以开讲建计划时就先落一条
 * "听过不了解"，等收尾再更新成真实结论。领域先按关键词猜一个。
 */
export function ensureTopic(concept) {
  const archive = readArchive()
  const added = ensureTopicIn(archive, concept)
  if (added) writeArchive(archive)
  return added
}

/** 在已有 archive 上建主题记录（不碰磁盘）。 */
export function ensureTopicIn(archive, concept) {
  if (archive.concepts[concept] !== undefined) return false
  archive.concepts[concept] = {
    verdict: '听过不了解',
    note: null,
    domain: guessDomain(concept),
    updatedAt: new Date().toISOString(),
  }
  return true
}

/**
 * 写一份笔记。
 *
 * source 用来区分谁写的：'model' 是导师在对话里整理的（含用户提过的问题），
 * 'panel' 是面板从档案拼出来的骨架。面板里两种都显示，但标出来源，
 * 免得用户以为骨架里漏了问题。
 */
export function writeNote(concept, markdown, source) {
  const archive = readArchive()
  archive.notes = archive.notes ?? {}
  archive.notes[concept] = {
    markdown: String(markdown ?? ''),
    source: source === 'model' ? 'model' : 'panel',
    updatedAt: new Date().toISOString(),
  }
  writeArchive(archive)
  return archive.notes[concept]
}

/**
 * 改一份笔记的正文（用户手动编辑）。
 *
 * 保留原来的 source：一份"导师整理"的笔记被用户补了两句，它还是导师整理的底子，
 * 所以额外记一个 editedAt，让界面能标出"改过"。不覆盖 source 是为了不丢来源信息。
 */
export function saveNoteText(concept, markdown) {
  const archive = readArchive()
  const note = archive.notes?.[concept]
  if (note === undefined) throw new Error('这个主题还没有笔记')
  archive.notes[concept] = {
    ...note,
    markdown: String(markdown ?? ''),
    editedAt: new Date().toISOString(),
  }
  writeArchive(archive)
  return archive.notes[concept]
}

/** 删掉一份笔记。返回是否真的删了。 */
export function deleteNote(concept) {
  const archive = readArchive()
  if (archive.notes?.[concept] === undefined) return false
  delete archive.notes[concept]
  writeArchive(archive)
  return true
}

/**
 * 这个目录是不是在系统盘上。
 *
 * 为什么要提示：档案默认放 $DSH_HOME，也就是 C 盘用户目录。C 盘是系统盘，
 * 装系统、清理、重装都容易连带；数据放别的盘更稳。但也不能强制——
 * 所以只提示，让用户自己决定。
 */
export function isSystemDrive(dir) {
  const match = /^([a-zA-Z]):/.exec(String(dir ?? ''))
  if (match === null) return false
  const system = String(process.env.SystemDrive ?? 'C:').replace(':', '').toLowerCase()
  return match[1].toLowerCase() === system
}

/**
 * 复习间隔（天）。学完之后第 1、3、7、16、35 天各提醒一次。
 *
 * 为什么用固定梯度而不是 SM-2 那种算法：用户只学几个概念，间隔的绝对精度
 * 不重要，"别忘了还有这回事"才重要。固定梯度可预测、能解释、不用问用户打分。
 */
export const REVIEW_INTERVALS = [1, 3, 7, 16, 35]

/**
 * 这个概念下次该在什么时候复习；不需要复习时返回 null。
 *
 * 只对"已经懂了/练成了"的概念有意义——没学会的东西本来就在待学清单里，
 * 不该再提醒复习。
 */
export function reviewDueAt(entry) {
  if (entry === null || entry === undefined) return null
  const verdict = entry.verdict
  if (verdict !== '懂了' && verdict !== '练成了') return null

  const reviewed = Number.isInteger(entry.reviewCount) ? entry.reviewCount : 0
  const base = Date.parse(entry.lastReviewedAt ?? entry.updatedAt ?? '')
  if (Number.isNaN(base)) return null

  const interval = REVIEW_INTERVALS[Math.min(reviewed, REVIEW_INTERVALS.length - 1)]
  return new Date(base + interval * 24 * 3600 * 1000).toISOString()
}

/** 现在到期了吗。now 可传时间戳，方便测试。 */
export function isReviewDue(entry, now = Date.now()) {
  const dueAt = reviewDueAt(entry)
  if (dueAt === null) return false
  return Date.parse(dueAt) <= now
}

/** 一份档案里所有到期该复习的概念名。 */
export function dueConcepts(archive, now = Date.now()) {
  const names = []
  for (const [name, entry] of Object.entries(archive?.concepts ?? {})) {
    if (isReviewDue(entry, now)) names.push(name)
  }
  return names
}

/** 在已有 archive 上记一次复习（不写盘）。 */
export function markReviewedIn(archive, concept, when = new Date().toISOString()) {
  const entry = archive?.concepts?.[concept]
  if (entry === undefined) return false
  archive.concepts[concept] = {
    ...entry,
    reviewCount: (Number.isInteger(entry.reviewCount) ? entry.reviewCount : 0) + 1,
    lastReviewedAt: when,
  }
  return true
}

/** 记一次复习（自己读改写）。 */
export function markReviewed(concept) {
  const archive = readArchive()
  const changed = markReviewedIn(archive, concept)
  if (changed) writeArchive(archive)
  return changed
}

/** 导出整个档案 + 配置，给"换电脑 / 备份"用。 */
export function exportBundle() {
  return {
    kind: 'dsh-plugin-knowledge-tutor',
    format: 1,
    exportedAt: new Date().toISOString(),
    archive: readArchive(),
    config: readConfig(),
  }
}

/**
 * 导入一个整包。
 *
 * 只认本插件导出的形状；archive 里逐字段清洗——导入是最容易把坏数据带进档案的入口，
 * 宁可少导也不要写坏。导入前 writeArchive 会先备份当前档案。
 */
export function importBundle(bundle) {
  if (bundle === null || typeof bundle !== 'object') throw new Error('不是一个对象')
  if (bundle.kind !== 'dsh-plugin-knowledge-tutor') throw new Error('这不是本插件导出的备份')

  const archive = bundle.archive
  if (archive === null || typeof archive !== 'object') throw new Error('备份里没有档案')

  const concepts = {}
  for (const [name, entry] of Object.entries(archive.concepts ?? {})) {
    if (entry === null || typeof entry !== 'object') continue
    const verdict = VERDICTS.includes(entry.verdict) ? entry.verdict : '听过不了解'
    concepts[name] = {
      verdict,
      note: typeof entry.note === 'string' ? entry.note : null,
      domain: typeof entry.domain === 'string' ? entry.domain : null,
      updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : new Date().toISOString(),
      ...(Number.isInteger(entry.reviewCount) ? { reviewCount: entry.reviewCount } : {}),
      ...(typeof entry.lastReviewedAt === 'string' ? { lastReviewedAt: entry.lastReviewedAt } : {}),
    }
  }

  const plans = {}
  for (const [name, plan] of Object.entries(archive.plans ?? {})) {
    if (plan === null || typeof plan !== 'object' || !Array.isArray(plan.steps)) continue
    plans[name] = {
      updatedAt: typeof plan.updatedAt === 'string' ? plan.updatedAt : new Date().toISOString(),
      steps: plan.steps
        .filter((step) => step !== null && typeof step === 'object' && typeof step.title === 'string')
        .map((step) => ({
          title: step.title,
          why: typeof step.why === 'string' ? step.why : '',
          status: step.status === 'done' ? 'done' : 'todo',
        })),
    }
  }

  const notes = {}
  for (const [name, note] of Object.entries(archive.notes ?? {})) {
    if (note === null || typeof note !== 'object' || typeof note.markdown !== 'string') continue
    notes[name] = {
      markdown: note.markdown,
      source: note.source === 'model' ? 'model' : 'panel',
      updatedAt: typeof note.updatedAt === 'string' ? note.updatedAt : new Date().toISOString(),
    }
  }

  const nextArchive = {
    version: ARCHIVE_VERSION,
    concepts,
    queue: Array.isArray(archive.queue) ? archive.queue.filter((item) => typeof item === 'string') : [],
    plans,
    notes,
  }

  writeArchive(nextArchive)

  if (bundle.config !== null && typeof bundle.config === 'object') writeConfig(bundle.config)

  return {
    concepts: Object.keys(concepts).length,
    plans: Object.keys(plans).length,
    notes: Object.keys(notes).length,
    queue: nextArchive.queue.length,
  }
}

/** 笔记请求的有效期：超过这个时间的请求不再生效，免得几天后被误用。 */
const NOTE_REQUEST_TTL_MS = 15 * 60 * 1000

/**
 * 登记一条"请把笔记记到某概念下"的请求。
 *
 * 为什么要它：从面板点"让导师写详细版"时，只能给会话发一句话，
 * 模型很可能按整轮课的名字存笔记。与其反复在提示词里求它，不如让宿主管：
 * 模型写完，宿主把笔记归到用户真正点的那条上。
 */
export function requestNote(concept) {
  const archive = readArchive()
  archive.pendingNote = { concept: String(concept ?? ''), at: new Date().toISOString() }
  writeArchive(archive)
  return archive.pendingNote
}

/** 取走还没过期的笔记请求（取一次就清掉，避免串到下一份）。 */
export function consumeNoteRequest() {
  const archive = readArchive()
  const pending = archive.pendingNote
  if (pending === null || pending === undefined) return null
  archive.pendingNote = null
  writeArchive(archive)
  const age = Date.now() - Date.parse(pending.at ?? '')
  if (Number.isNaN(age) || age > NOTE_REQUEST_TTL_MS) return null
  return pending.concept
}

/** 笔记导出到哪：数据目录下的 notes/。 */
export function notesDir() {
  return join(dataDir(), 'notes')
}

/** 把主题名洗成安全文件名：去掉 Windows 不允许的字符，限制长度。 */
function safeFileName(concept) {
  const cleaned = String(concept ?? '')
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
  return cleaned === '' ? 'note' : cleaned
}

/**
 * 把一份笔记写成一个 .md 文件，返回路径。
 *
 * 为什么要有它：面板里再怎么渲染，用户也可能想拿去别处用（Typora、Obsidian、
 * 贴到别的地方）。所以给一个真实的 .md 落盘，配一个"打开目录"的按钮，
 * 用什么程序打开由他自己挑。
 */
export function exportNoteFile(concept) {
  const archive = readArchive()
  const note = archive.notes?.[concept]
  if (note === undefined) throw new Error('这个主题还没有笔记')

  mkdirSync(notesDir(), { recursive: true })
  const file = join(notesDir(), safeFileName(concept) + '.md')
  writeFileSync(file, note.markdown, 'utf8')
  return file
}

/**
 * 从档案拼一份骨架笔记。
 *
 * 为什么要有它：面板不能调模型，拿不到"用户问过什么"。但档案里有结论、卡点、
 * 路线、待学——这些已经够拼出一份能看的笔记了。想要更全的，让导师写。
 */
export function buildSkeletonNote(concept) {
  const archive = readArchive()
  const conceptEntry = archive.concepts?.[concept] ?? null
  const plan = archive.plans?.[concept] ?? null
  const lines = []

  lines.push('# ' + concept)
  lines.push('')
  if (conceptEntry !== null) {
    lines.push('- 结论：' + (conceptEntry.verdict ?? '未记录') + (conceptEntry.domain ? '（' + conceptEntry.domain + '）' : ''))
    if (conceptEntry.note) lines.push('- 当时卡在：' + conceptEntry.note)
    if (conceptEntry.updatedAt) lines.push('- 最近一次记录：' + new Date(conceptEntry.updatedAt).toLocaleString('zh-CN'))
    lines.push('')
  }

  if (plan !== null && Array.isArray(plan.steps) && plan.steps.length > 0) {
    lines.push('## 这一段要走的路')
    lines.push('')
    lines.push('| # | 要学什么 | 为什么要学 | 状态 |')
    lines.push('|---|---|---|---|')
    plan.steps.forEach((step, index) => {
      lines.push('| ' + (index + 1) + ' | ' + step.title + ' | ' + (step.why || '') + ' | ' + (step.status === 'done' ? '已完成' : '未开始') + ' |')
    })
    lines.push('')
  }

  if (Array.isArray(archive.queue) && archive.queue.length > 0) {
    lines.push('## 还没弄懂的')
    lines.push('')
    for (const item of archive.queue) lines.push('- ' + item)
    lines.push('')
  }

  lines.push('> 这份是面板从档案拼的骨架：只有结论、卡点和路线，没有你课上的提问。')
  lines.push('> 想要完整版，在学习模式里说一句"帮我记个笔记"，导师会连你问过的问题一起写。')
  return lines.join('\n')
}

/**
 * 把计划里的站和概念表对一遍，能对上的标完成。
 *
 * 用于修历史数据：先学了概念、后来才建计划，或者重写计划把状态丢了。
 * 幂等，跑几次结果一样。
 */
export function reconcilePlans() {
  const archive = readArchive()
  const learned = Object.entries(archive.concepts ?? {})
    .filter(([, entry]) => entry?.verdict === '懂了' || entry?.verdict === '练成了')
    .map(([name]) => name)

  let changed = 0
  for (const plan of Object.values(archive.plans ?? {})) {
    for (const step of plan.steps ?? []) {
      if (step.status === 'done' || step.title.length < 2) continue
      const hit = learned.some((name) => name === step.title || name.includes(step.title) || step.title.includes(name))
      if (hit) {
        step.status = 'done'
        changed += 1
      }
    }
  }
  if (changed > 0) writeArchive(archive)
  return changed
}

/**
 * 结束一趟：把这份计划删掉（概念和待学清单不受影响）。 */
export function clearPlan(concept) {
  const archive = readArchive()
  if (archive.plans === undefined || archive.plans === null) return false
  if (!Object.prototype.hasOwnProperty.call(archive.plans, concept)) return false
  delete archive.plans[concept]
  writeArchive(archive)
  return true
}

/**
 * 默认配置。
 *
 * 每一项都对应人格里的一条规矩——把它写进 config 是为了让用户能关掉它，
 * 而不是让开发者改代码。
 */
export const DEFAULT_CONFIG = {
  version: CONFIG_VERSION,
  /** 语气：calm 平和 / warm 温和 */
  tone: 'calm',
  /** 比喻：onDemand 卡住才用 / often 常举例 */
  metaphor: 'onDemand',
  /** 一条消息推进几层：oneLayer / twoLayer */
  depth: 'oneLayer',
  /** 讲完是否提议出题：offer / never */
  quiz: 'offer',
  /**
   * 学习路线怎么列：
   *   adaptive 按摸底裁剪——他会的那几站跳过，只列要学的
   *   full     完整路线——不管他会多少，从头列到尾
   * 为什么要有两个：有人只想补自己缺的，有人想确认自己没漏。
   * 这是用户的偏好，不该替他决定。
   */
  planMode: 'adaptive',
  /** 讲之前是否强制先读档 */
  recallFirst: true,
  /** 动手前是否先问"我来还是你来" */
  askBeforeActing: true,
  /** 是否允许它自己写档案 */
  autoRecord: true,
}

/**
 * 读配置。缺哪项补哪项——这样以后加新配置项，老用户的 config.json 不用迁移。
 * 任何异常都退回默认配置。
 */
export function readConfig() {
  try {
    const file = configPath()
    if (!existsSync(file)) return { ...DEFAULT_CONFIG }
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    if (typeof parsed !== 'object' || parsed === null) return { ...DEFAULT_CONFIG }
    return { ...DEFAULT_CONFIG, ...parsed, version: CONFIG_VERSION }
  } catch {
    return { ...DEFAULT_CONFIG }
  }
}

/** 写配置。只认默认配置里有的键，别把乱七八糟的东西写进去。 */
export function writeConfig(patch) {
  const merged = { ...readConfig(), ...(patch ?? {}), version: CONFIG_VERSION }
  const clean = { version: CONFIG_VERSION }
  for (const key of Object.keys(DEFAULT_CONFIG)) {
    if (key === 'version') continue
    if (merged[key] !== undefined) clean[key] = merged[key]
  }
  mkdirSync(dataDir(), { recursive: true })
  const file = configPath()
  const temp = `${file}.tmp`
  writeFileSync(temp, JSON.stringify(clean, null, 2), 'utf8')
  renameSync(temp, file)
  return clean
}

/**
 * 关键词 → 领域。只用来给没有领域的老数据做一次性补全。
 * 为什么要有它：领域是模型记档时判的，但加这个字段之前记的东西全是空的，
 * 全堆在「未分类」里等于没整理。让用户手动一条条标太烦。
 * 注意顺序：先匹配到的赢。「函数」既像数学又像编程，放编程更常见。
 */
const DOMAIN_KEYWORDS = [
  { domain: 'AI', words: ['agent', '智能体', '大模型', '模型', 'transformer', 'token', '提示词', 'prompt', '注意力', '向量', '嵌入', '微调', '神经网络', '推理', '上下文'] },
  { domain: '编程', words: ['变量', '函数', '闭包', '作用域', '数组', '对象', '循环', '递归', 'python', 'javascript', '代码', '编译', '接口', 'api', '调用', '赋值', '参数', '指针', '插件', '程序', '执行', '代码块', 'github', 'git', '仓库', '分支', '合并'] },
  { domain: '数学', words: ['导数', '积分', '概率', '矩阵', '方程', '极限', '集合', '统计', '复利', '期望'] },
  { domain: '物理', words: ['相对论', '光速', '量子', '熵', '能量', '引力', '波', '温度', '力'] },
  { domain: '语言', words: ['英语', '语法', '音标', '拼读', '单词', '时态', '元音', '辅音', '句子'] },
  { domain: '经济', words: ['通货', 'cpi', '通胀', '成本', '利率', '供需', '市场', 'gdp', '失业', '税'] },
  { domain: '人文', words: ['历史', '哲学', '伦理', '法律', '文学', '艺术', '宗教', '社会'] },
]

/** 按概念名猜一个领域；猜不出返回 null（宁可留空，也别乱填）。 */
export function guessDomain(name) {
  const text = String(name ?? '').toLowerCase()
  for (const row of DOMAIN_KEYWORDS) {
    for (const word of row.words) {
      if (text.includes(word)) return row.domain
    }
  }
  return null
}

/** 给所有没有领域的概念补一次；返回补了几条、还剩几条猜不出。 */
export function classifyMissing() {
  const archive = readArchive()
  let changed = 0
  const stillMissing = []
  for (const [name, entry] of Object.entries(archive.concepts)) {
    if (entry?.domain !== undefined && entry?.domain !== null && String(entry.domain).trim() !== '') continue
    const hit = guessDomain(name)
    if (hit === null) { stillMissing.push(name); continue }
    archive.concepts[name] = { ...entry, domain: hit }
    changed += 1
  }
  if (changed > 0) writeArchive(archive)
  return { changed, stillMissing }
}

/**
 * 把配置翻译成一段给模型看的话。
 *
 * 为什么不直接改人格文件：人格是开发者写的东西（"怎么讲"），配置是用户的
 * 东西（"这一轮怎么讲"）。混在一起，以后升级人格就会覆盖用户配置。
 * 所以每次装配提示词时把这段拼在人格末尾。
 */
export function renderConfigBlock(config) {
  const lines = []
  lines.push(config.tone === 'warm' ? '语气：温和一些，但不要讨好。' : '语气：平和、直接。')
  lines.push(config.metaphor === 'often' ? '比喻：可以常举例子。' : '比喻：能不用就不用，他卡住时才用。')
  lines.push(config.depth === 'twoLayer' ? '一条消息最多推进两层。' : '一条消息只推进一层。')
  lines.push(config.quiz === 'never' ? '不要提议出题。' : '讲完可以提议"要不要我出两道题"。')
  lines.push(config.planMode === 'full'
    ? '路线：给完整的一套，从第一站列到最后一站，不管他已经会多少。'
    : '路线：按摸底裁剪——他已经会的那几站不要列进表里，用一句话带过，只列还要学的。')
  if (config.recallFirst === false) lines.push('不想查档案时可以不查。')
  if (config.askBeforeActing === false) lines.push('他要你动手就直接动手，不用先问。')
  if (config.autoRecord === false) lines.push('不要自己写档案；他要记的时候再记。')
  return `【这一轮的设定】\n${lines.join('\n')}`
}
