/**
 * store.js 的测试。
 *
 * 为什么测这三个：它们是"数据会不会坏"的底座——
 *   1. 档案读不到时不能抛（否则整轮对话崩）
 *   2. 写配置要合并且只认白名单键（否则随便塞字段进去）
 *   3. 搬家要能复制、要拒绝相对路径、要能还原
 *
 * 用 node:test，不引第三方断言库——这个项目不该为了跑测试多装依赖。
 */
import assert from 'node:assert/strict'
import { mkdtempSync, existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

// 每个测试文件独立进程，所以这里改 DSH_HOME 是安全的
const home = mkdtempSync(join(tmpdir(), 'tutor-test-'))
process.env.DSH_HOME = home

const store = await import('../lib/store.js')

test('档案不存在时读出来是空的，不抛', () => {
  const archive = store.readArchive()
  assert.deepEqual(archive.concepts, {})
  assert.deepEqual(archive.queue, [])
})

test('写进去能读回来，并且真的落盘', () => {
  store.writeArchive({ version: 1, concepts: { 闭包: { verdict: '没懂', domain: '编程' } }, queue: ['作用域'] })
  const archive = store.readArchive()
  assert.equal(archive.concepts['闭包'].verdict, '没懂')
  assert.deepEqual(archive.queue, ['作用域'])
  assert.ok(existsSync(store.archivePath()))
})

test('档案被手改坏时退回空档，不抛', () => {
  mkdirSync(join(home, 'tutor'), { recursive: true })
  writeFileSync(store.archivePath(), '{ 这不是 JSON', 'utf8')
  const archive = store.readArchive()
  assert.deepEqual(archive.concepts, {})
})

test('配置：缺项补默认，只认白名单键', () => {
  const config = store.readConfig()
  assert.equal(config.tone, 'calm')
  assert.equal(config.recallFirst, true)

  store.writeConfig({ tone: 'warm', 不存在的键: 123 })
  const after = store.readConfig()
  assert.equal(after.tone, 'warm')
  assert.equal('不存在的键' in after, false, '白名单外的键不该被写进去')
})

test('学习路线两种模式都会写进提示词', () => {
  store.writeConfig({ ...store.DEFAULT_CONFIG, planMode: 'adaptive' })
  assert.match(store.renderConfigBlock(store.readConfig()), /按摸底裁剪/)
  store.writeConfig({ ...store.DEFAULT_CONFIG, planMode: 'full' })
  assert.match(store.renderConfigBlock(store.readConfig()), /完整的一套/)
})

test('配置翻译成提示词那段，切换开关会改变措辞', () => {
  store.writeConfig({ ...store.DEFAULT_CONFIG, tone: 'warm', depth: 'twoLayer', quiz: 'never' })
  const text = store.renderConfigBlock(store.readConfig())
  assert.match(text, /温和/)
  assert.match(text, /两层/)
  assert.match(text, /不要提议出题/)
})

test('关键词分类：能猜的猜出来，猜不出的留着', () => {
  assert.equal(store.guessDomain('相对论（同时的相对性）'), '物理')
  assert.equal(store.guessDomain('python 变量'), '编程')
  assert.equal(store.guessDomain('CPI 的一篮子'), '经济')
  assert.equal(store.guessDomain('哎呀这个'), null)
})

test('批量补全只动没领域的，补完不重复补', () => {
  store.writeArchive({
    version: 1,
    concepts: {
      相对论: { verdict: '没懂', domain: null },
      已经分好的: { verdict: '懂了', domain: 'AI' },
      完全看不懂的: { verdict: '没懂', domain: null },
    },
    queue: [],
  })
  const result = store.classifyMissing()
  assert.equal(result.changed, 1)
  assert.deepEqual(result.stillMissing, ['完全看不懂的'])
  assert.equal(store.readArchive().concepts['相对论'].domain, '物理')
  assert.equal(store.readArchive().concepts['已经分好的'].domain, 'AI', '已有的不该被覆盖')
})

test('写档案会自动留备份，最多 5 份', () => {
  // 前面几个测试已经写过好几次，现在至少该有 .bak1
  assert.ok(existsSync(store.archivePath() + '.bak1'), '写之前应该留一份 .bak1')

  // 连写 7 次，轮转后不该超过 bak5
  for (let i = 0; i < 7; i += 1) {
    store.writeArchive({ version: 1, concepts: { ['第' + i + '次']: { verdict: '没懂', domain: 'AI' } }, queue: [], plans: {} })
  }
  assert.ok(existsSync(store.archivePath() + '.bak1'))
  assert.ok(existsSync(store.archivePath() + '.bak5'))
  assert.equal(existsSync(store.archivePath() + '.bak6'), false, '只该留 5 份')
})

test('骨架笔记：有结论、路线、待学，并说明它不含课堂提问', () => {
  store.writeArchive({
    version: 1,
    concepts: { 闭包: { verdict: '没懂', note: '作用域断了', domain: '编程' } },
    queue: ['作用域'],
    plans: { 闭包: { updatedAt: new Date().toISOString(), steps: [{ title: '闭包', why: '看懂回调', status: 'todo' }] } },
    notes: {},
  })
  const md = store.buildSkeletonNote('闭包')
  assert.match(md, /# 闭包/)
  assert.match(md, /结论：没懂/)
  assert.match(md, /作用域断了/)
  assert.match(md, /看懂回调/)
  assert.match(md, /这份是面板从档案拼的骨架/)
})

test('笔记请求：登记后能用一次，过期就作废', () => {
  store.writeArchive({ version: 1, concepts: {}, queue: [], plans: {}, notes: {}, pendingNote: null })
  store.requestNote('闭包')
  assert.equal(store.consumeNoteRequest(), '闭包')
  assert.equal(store.consumeNoteRequest(), null, '取过一次就没了')

  // 过期（模拟 20 分钟前登记的）
  const archive = store.readArchive()
  archive.pendingNote = { concept: '旧请求', at: new Date(Date.now() - 20 * 60 * 1000).toISOString() }
  store.writeArchive(archive)
  assert.equal(store.consumeNoteRequest(), null, '超过 15 分钟不算数')
})

test('整包导出 / 导入：能原样搬走，并且拒绝外来的备份', () => {
  store.writeArchive({
    version: 1,
    concepts: { 闭包: { verdict: '懂了', domain: '编程', reviewCount: 2, lastReviewedAt: '2026-12-01T00:00:00.000Z' } },
    queue: ['作用域'],
    plans: { 闭包: { steps: [{ title: '作用域', why: '地基', status: 'done' }] } },
    notes: { 闭包: { markdown: '# 闭包', source: 'model' } },
  })
  store.writeConfig({ tone: 'warm' })

  const bundle = store.exportBundle()
  assert.equal(bundle.kind, 'dsh-plugin-knowledge-tutor')
  assert.equal(bundle.archive.concepts['闭包'].reviewCount, 2)

  // 清空再导入
  store.writeArchive({ version: 1, concepts: {}, queue: [], plans: {}, notes: {} })
  const result = store.importBundle(bundle)
  assert.equal(result.concepts, 1)
  assert.equal(result.notes, 1)
  assert.equal(store.readArchive().concepts['闭包'].verdict, '懂了')
  assert.equal(store.readArchive().plans['闭包'].steps[0].status, 'done')

  // 外来的备份不认
  assert.throws(() => store.importBundle({ kind: '别的东西' }), /本插件/)
  assert.throws(() => store.importBundle(null), /不是一个对象/)
})

test('导入会清洗坏字段，不把坏数据写进档案', () => {
  const result = store.importBundle({
    kind: 'dsh-plugin-knowledge-tutor',
    format: 1,
    archive: {
      concepts: { 脏的: { verdict: '瞎写的', domain: 123, note: {} }, 坏的: null },
      queue: ['好的', 42, null],
      plans: { 甲: { steps: [{ title: 'ok', why: 5, status: 'weird' }, null] } },
      notes: { 甲: { markdown: '正文' }, 乙: { markdown: 42 } },
    },
  })
  const archive = store.readArchive()
  assert.equal(archive.concepts['脏的'].verdict, '听过不了解', '非法结论退回默认')
  assert.equal(archive.concepts['脏的'].domain, null, '非字符串领域置空')
  assert.ok(archive.concepts['坏的'] === undefined, 'null 条目丢掉')
  assert.deepEqual(archive.queue, ['好的'])
  assert.equal(archive.plans['甲'].steps.length, 1)
  assert.equal(archive.plans['甲'].steps[0].status, 'todo', '非法状态退回 todo')
  assert.ok(archive.notes['乙'] === undefined, '缺 markdown 的笔记丢掉')
  assert.equal(result.concepts, 1)
})

test('复习：间隔是按梯度往后推的', () => {
  const now = Date.parse('2026-12-09T12:00:00Z')
  const daysAgo = (d) => new Date(now - d * 86400000).toISOString()

  // 刚学完 → 第 1 天后才提醒
  assert.equal(store.isReviewDue({ verdict: '懂了', updatedAt: daysAgo(0.5) }, now), false)
  assert.equal(store.isReviewDue({ verdict: '懂了', updatedAt: daysAgo(2) }, now), true)

  // 复习过一次之后，间隔变成 3 天
  assert.equal(store.isReviewDue({ verdict: '懂了', updatedAt: daysAgo(10), reviewCount: 1, lastReviewedAt: daysAgo(2) }, now), false)
  assert.equal(store.isReviewDue({ verdict: '懂了', updatedAt: daysAgo(10), reviewCount: 1, lastReviewedAt: daysAgo(4) }, now), true)

  // 没学会的、没记录的都不该被提醒复习
  assert.equal(store.isReviewDue({ verdict: '没懂', updatedAt: daysAgo(99) }, now), false)
  assert.equal(store.isReviewDue(null, now), false)
})

test('复习：记一次会把计数加一、时间刷新', () => {
  store.writeArchive({ version: 1, concepts: { 闭包: { verdict: '懂了', domain: '编程' } }, queue: [], plans: {}, notes: {} })
  assert.equal(store.markReviewed('闭包'), true)
  let entry = store.readArchive().concepts['闭包']
  assert.equal(entry.reviewCount, 1)
  assert.ok(entry.lastReviewedAt)
  assert.equal(store.markReviewed('不存在'), false)
})

test('复习：dueConcepts 只挑到期且已学会的', () => {
  const old = new Date(Date.now() - 10 * 86400000).toISOString()
  const fresh = new Date().toISOString()
  const archive = {
    concepts: {
      老的: { verdict: '懂了', updatedAt: old },
      新的: { verdict: '懂了', updatedAt: fresh },
      没懂: { verdict: '没懂', updatedAt: old },
    },
  }
  assert.deepEqual(store.dueConcepts(archive), ['老的'])
})

test('改笔记：保留来源，多记一个编辑时间', () => {
  store.writeArchive({ version: 1, concepts: {}, queue: [], plans: {}, notes: {} })
  store.writeNote('闭包', '# 旧正文', 'model')
  const edited = store.saveNoteText('闭包', '# 新正文\n\n补一句')
  assert.match(edited.markdown, /补一句/)
  assert.equal(edited.source, 'model', '来源不该被改')
  assert.ok(edited.editedAt, '应该记下编辑时间')
  assert.match(store.readArchive().notes['闭包'].markdown, /补一句/)
  assert.throws(() => store.saveNoteText('不存在的', 'x'), /还没有笔记/)
})

test('导出笔记：落成真实的 .md 文件', () => {
  store.writeArchive({ version: 1, concepts: {}, queue: [], plans: {}, notes: {} })
  store.writeNote('Python 的模块/包', '# 模块\n\n- 一条', 'model')
  const file = store.exportNoteFile('Python 的模块/包')
  assert.ok(existsSync(file), '文件应该真的存在')
  assert.match(file, /notes/, '应该落在 notes 目录')
  assert.match(file, /Python 的模块-包\.md$/, '斜杠要被洗成连字符')
  assert.match(readFileSync(file, 'utf8'), /一条/)
  assert.throws(() => store.exportNoteFile('不存在的'), /还没有笔记/)
})

test('写笔记 / 删笔记', () => {
  store.writeArchive({ version: 1, concepts: {}, queue: [], plans: {}, notes: {} })
  store.writeNote('甲', '# 甲', 'model')
  assert.equal(store.readArchive().notes['甲'].source, 'model')
  assert.equal(store.deleteNote('甲'), true)
  assert.equal(store.readArchive().notes['甲'], undefined)
  assert.equal(store.deleteNote('甲'), false, '删第二次应返回 false')
})

test('能认出系统盘', () => {
  assert.equal(store.isSystemDrive('C:\\Users\\x'), true)
  assert.equal(store.isSystemDrive('D:\\data'), false)
  assert.equal(store.isSystemDrive('/home/x'), false)
})

test('重写计划不会抹掉已完成的站', () => {
  store.writeArchive({
    version: 1,
    concepts: { 甲站: { verdict: '懂了', domain: 'AI' } },
    queue: [],
    plans: { 课程: { updatedAt: new Date().toISOString(), steps: [{ title: '甲站', why: 'x', status: 'done' }] } },
  })
  // 用户指出漏了一站，模型重写整个计划 —— 前面学完的不能变回 todo
  store.writePlan('课程', [{ title: '甲站', why: 'x' }, { title: '乙站', why: 'y' }])
  const steps = store.readArchive().plans['课程'].steps
  assert.equal(steps[0].status, 'done', '同名站要保住完成状态')
  assert.equal(steps[1].status, 'todo')
})

test('打勾认得"包含"关系：记录名比站名长也能对上', () => {
  store.writeArchive({
    version: 1,
    concepts: {},
    queue: [],
    plans: { 课程: { updatedAt: new Date().toISOString(), steps: [
      { title: '一次调用', why: 'x', status: 'todo' },
      { title: '工具调用', why: 'y', status: 'todo' },
    ] } },
  })
  store.markPlanStepDone('一次调用是什么：发消息收文字')
  const plan = store.readArchive().plans['课程']
  assert.equal(plan.steps[0].status, 'done', '站名被包含也算完成')
  assert.equal(plan.steps[1].status, 'todo', '别的站不该受影响')
})

test('结束这趟只删计划，概念还在', () => {
  store.writeArchive({
    version: 1,
    concepts: { 闭包: { verdict: '没懂', domain: '编程' } },
    queue: ['作用域'],
    plans: { 课程: { updatedAt: new Date().toISOString(), steps: [{ title: 'a', why: 'b', status: 'todo' }] } },
  })
  assert.equal(store.clearPlan('课程'), true)
  const after = store.readArchive()
  assert.deepEqual(after.plans, {})
  assert.equal(after.concepts['闭包'].verdict, '没懂')
  assert.deepEqual(after.queue, ['作用域'])
})

test('搬运之后又把指针改回来，别影响后面的用例', () => {
  // 上面的搬家用例把数据目录改到别处了，这里还原，免得后续断言看错地方
  store.relocate('')
  assert.ok(store.dataDir().endsWith('tutor'))
})

test('搬家：复制到新目录、指针指向新位置', () => {
  store.writeArchive({ version: 1, concepts: { 闭包: { verdict: '没懂', domain: '编程' } }, queue: [] })
  const target = join(mkdtempSync(join(tmpdir(), 'tutor-target-')), '我的学习档案')

  const result = store.relocate(target)
  assert.equal(result.moved, true)
  assert.equal(store.dataDir(), target)
  assert.equal(store.readArchive().concepts['闭包'].verdict, '没懂', '数据要跟着过来')
  assert.equal(JSON.parse(readFileSync(store.locationPath(), 'utf8')).root, target)
})

test('搬家：拒绝相对路径', () => {
  assert.throws(() => store.relocate('相对路径'), /绝对路径/)
})

test('搬家：还原默认只删指针，不删数据', () => {
  const before = store.dataDir()
  const result = store.relocate('')
  assert.equal(result.reset, true)
  assert.equal(store.dataDir(), join(home, 'tutor'))
  assert.equal(existsSync(store.locationPath()), false)
  // 数据还在原来的目录里（还原默认不等于删档）
  assert.ok(existsSync(join(before, 'archive.json')))
})
