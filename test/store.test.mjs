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
