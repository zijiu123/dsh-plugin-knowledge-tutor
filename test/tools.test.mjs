/**
 * tools.js 的测试。
 *
 * 测的是"模型能不能用对这三个工具"：
 *   1. 三个工具都注册上了
 *   2. 每个工具的返回值符合自己声明的 output.schema（缺字段宿主会报错）
 *   3. tutor_record 的 domain 是必填——这是面板分组的前提
 *   4. 标成"懂了"之后，同名项要从待学清单里消失
 */
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'tutor-tools-'))

const tools = await import('../lib/tools.js')
const store = await import('../lib/store.js')

/** 摆一个假的工具注册表，把注册上来的东西收起来。 */
const registered = new Map()
tools.apply({
  tools: {
    register(definition) {
      registered.set(definition.name, definition)
      return () => {}
    },
  },
})

/** 按 output.schema 的 required 校验返回值，模拟宿主会做的事。 */
function run(name, args) {
  const definition = registered.get(name)
  assert.ok(definition, `没有注册工具 ${name}`)
  const value = definition.execute(args ?? {})
  const required = definition.output.schema.required ?? []
  for (const key of required) {
    assert.ok(key in value, `${name} 的返回缺字段 ${key}`)
  }
  return value
}

test('插件声明了 name 和 inject —— 少一个整组 preset 会被拒', () => {
  // 2026-12-03 踩过：重构时把这两行跟旧存储代码一起删了，
  // 宿主报 "cannot get property tools without inject"，学习模式从选择器里消失。
  assert.equal(typeof tools.name, 'string')
  assert.ok(tools.name.length > 0, 'name 不能为空')
  assert.deepEqual(tools.inject, ['tools'], 'inject 必须声明 tools')
})

test('三个工具都注册了', () => {
  assert.deepEqual([...registered.keys()].sort(), ['tutor_note', 'tutor_ping', 'tutor_plan', 'tutor_recall', 'tutor_record'])
})

test('domain 是必填参数', () => {
  const definition = registered.get('tutor_record')
  assert.ok(definition.parameters.required.includes('domain'), 'domain 必须必填，否则面板分不了组')
})

test('空档案时 recall 会说要先摸底', () => {
  const value = run('tutor_recall', {})
  assert.equal(value.isEmpty, true)
  assert.match(value.text, /档案为空/)
})

test('record 写进去，recall 能读出来', () => {
  run('tutor_record', { concept: '闭包', verdict: '没懂', note: '作用域断了', domain: '编程', next: ['作用域'] })

  const single = run('tutor_recall', { topic: '闭包' })
  assert.equal(single.isEmpty, false)
  assert.match(single.text, /没懂/)

  const all = run('tutor_recall', {})
  assert.match(all.text, /还没懂/)
  assert.match(all.text, /待学清单/)
})

test('标成懂了的项会从待学清单里消失', () => {
  run('tutor_record', { concept: '作用域', verdict: '懂了', domain: '编程' })
  const all = run('tutor_recall', {})
  assert.doesNotMatch(all.text, /待学清单：.*作用域/, '学会了就不该再挂在待学里')
})

test('非法 verdict 会被拦下', () => {
  assert.throws(() => run('tutor_record', { concept: 'x', verdict: '好像懂了', domain: 'AI' }), /verdict/)
})

test('ping 报出档案路径和条数', () => {
  const value = run('tutor_ping')
  assert.ok(value.archive.endsWith('archive.json'))
  assert.ok(value.concepts >= 1)
})

test('tutor_plan 把路线和"为什么学"记下来', () => {
  run('tutor_plan', {
    concept: '写一个 agent',
    steps: [
      { title: '变量', why: '模型返回的话要装进去，不然没法判断下一步' },
      { title: '函数', why: '工具就是个函数，先会写最简单的那个' },
      { title: '循环', why: 'agent 要自己转圈，靠它判断要不要再来一轮' },
    ],
  })
  const archive = store.readArchive()
  const plan = archive.plans['写一个 agent']
  assert.equal(plan.steps.length, 3)
  assert.match(plan.steps[0].why, /模型返回/)
  assert.equal(plan.steps[0].status, 'todo')
})

test('开讲建计划时会顺手记一条主题，面板立刻看得见', () => {
  const archive = store.readArchive()
  assert.ok(archive.concepts['写一个 agent'], '计划创建后应有一条主题记录')
  assert.equal(archive.concepts['写一个 agent'].verdict, '听过不了解')
})

test('学完一站，计划表上会打勾', () => {
  run('tutor_record', { concept: '变量', verdict: '懂了', domain: '编程' })
  const archive = store.readArchive()
  const plan = archive.plans['写一个 agent']
  assert.equal(plan.steps.find((step) => step.title === '变量').status, 'done')
  assert.equal(plan.steps.find((step) => step.title === '函数').status, 'todo')
})

test('tutor_plan 拒绝空路线', () => {
  assert.throws(() => run('tutor_plan', { concept: 'x', steps: [] }), /至少/)
})

test('tutor_note 把笔记写进档案', () => {
  run('tutor_note', { concept: '写一个 agent', markdown: '# 写一个 agent\n\n- 工具调用是手' })
  const note = store.readArchive().notes['写一个 agent']
  assert.ok(note, '笔记应该存下来')
  assert.equal(note.source, 'model', '导师写的是 model 来源')
  assert.match(note.markdown, /工具调用是手/)
})

test('面板点了某个概念：模型写成别的名字也会被归到它', () => {
  store.requestNote('Python 缩进即语法')
  run('tutor_note', { concept: 'AI agent 开发', markdown: '# 归属测试' })
  const notes = store.readArchive().notes
  assert.ok(notes['Python 缩进即语法'], '应该归到用户点的那个概念')
  assert.ok(!notes['AI agent 开发'], '不该落在模型自己起的名字下')
})

test('tutor_note 拒绝空笔记', () => {
  assert.throws(() => run('tutor_note', { concept: 'x', markdown: '   ' }), /不能为空/)
})
