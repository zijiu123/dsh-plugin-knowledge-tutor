/**
 * client.js 的测试。
 *
 * 测的是"界面上真的出现了什么"，不是"函数被调用了"。做法是用假 DOM + 假 React
 * 把组件真渲染一遍，再把树摊平成文本去断言。
 *
 * 为什么值得这么麻烦：面板是整个项目的门面，它挂了用户看到的就是一片空白，
 * 而宿主那边一切正常、日志里什么都没有。今天已经踩过一次（Vue 构建产物没跑起来）。
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRuntime, textOf } from './helpers/fake-runtime.mjs'

const ARCHIVE = {
  version: 1,
  concepts: {
    相对论: { verdict: '没懂', note: '光速不变卡住', domain: '物理' },
    闭包: { verdict: '懂了', note: null, domain: '编程' },
  },
  queue: ['赋值语句', 'CPI 的一篮子'],
  notes: {
    闭包: { markdown: '# 闭包\n\n- 作用域是地基', source: 'model', updatedAt: '2026-12-03T04:00:00.000Z' },
  },
  plans: {
    'agent 架构': {
      updatedAt: '2026-12-03T06:00:00.000Z',
      steps: [{ title: '工具调用', why: '让模型能动手', status: 'todo' }],
    },
    '写一个 agent': {
      updatedAt: '2026-12-03T03:00:00.000Z',
      steps: [
        { title: '变量', why: '模型返回的话要装进去', status: 'done' },
        { title: '函数', why: '工具就是个函数', status: 'todo' },
      ],
    },
  },
}

/** 后端现在会额外给一份"带领域的待学项"，面板靠它分组。 */
const QUEUE_ITEMS = [
  { name: '赋值语句', domain: '编程' },
  { name: 'CPI 的一篮子', domain: '经济' },
]

const CONFIG = {
  tone: 'calm',
  metaphor: 'onDemand',
  depth: 'oneLayer',
  quiz: 'offer',
  recallFirst: true,
  askBeforeActing: true,
  autoRecord: true,
}

/**
 * 渲染一次面板。
 *
 * stateQueue 的顺序必须跟 Panel 里 useState 的声明顺序一致：
 * tab / loading / error / archive / archivePath / config / configPath /
 * selected / busy / saving / queueItems / query / undo
 */
async function renderPanel({ tab = 'overview', selected = null, notice = null, systemDrive = false, editing = null, due = [] } = {}) {
  const runtime = createRuntime([
    tab,
    false,
    null,
    ARCHIVE,
    'C:/data/archive.json',
    CONFIG,
    'C:/data/config.json',
    selected,
    false,
    false,
    QUEUE_ITEMS,
    '',
    null,
    notice,
    // 后面六个：openPlan / preview / picking / editingNote / noteDraft / storage
    null,
    true,
    false,
    editing,
    '',
    { dir: 'C:/data', systemDrive },
    due,
    '',
    false,
  ])

  const module = await runtime.load()
  assert.equal(module.id, 'dsh-plugin-knowledge-tutor')

  const mod = runtime.instantiate(module)
  const registered = []
  mod.apply({
    slots: {
      inject: (_name, register) => register(),
      register: (definition, component) => {
        registered.push({ definition, component })
        return () => {}
      },
    },
    effect: (fn) => fn(),
  })

  const main = registered.find((entry) => entry.definition.name === 'main')
  assert.ok(main, '没有注册主区域页面')
  return textOf(main.component())
}

test('模块导出 apply，并且只依赖 slots', async () => {
  const runtime = createRuntime([])
  const module = await runtime.load()
  const mod = runtime.instantiate(module)
  assert.equal(typeof mod.apply, 'function')
  assert.deepEqual(mod.inject, ['slots'])
})

test('注册左栏入口、主区域、设置页三处', async () => {
  const runtime = createRuntime([])
  const module = await runtime.load()
  const mod = runtime.instantiate(module)
  const names = []
  mod.apply({
    slots: {
      inject: (_name, register) => register(),
      register: (definition) => {
        names.push(definition.name)
        return () => {}
      },
    },
    effect: (fn) => fn(),
  })
  assert.deepEqual(names.sort(), ['main', 'settings.section', 'sidebar.panellist'])
})

test('概览页显示统计、进度和接下来学', async () => {
  const text = await renderPanel({ tab: 'overview' })
  assert.match(text, /已掌握/)
  assert.match(text, /还没学会/)
  assert.match(text, /完成度/)
  assert.match(text, /接下来学/)
  assert.match(text, /相对论/)
})

test('待学页按领域分组（用后端的 queueItems）', async () => {
  const text = await renderPanel({ tab: 'queue' })
  assert.match(text, /编程/)
  assert.match(text, /经济/)
  assert.match(text, /赋值语句/)
  assert.match(text, /CPI 的一篮子/)
})

test('已掌握页只显示懂了的概念', async () => {
  const text = await renderPanel({ tab: 'known' })
  assert.match(text, /闭包/)
  assert.doesNotMatch(text, /相对论/)
})

test('设置页显示七个开关、存储位置和导出重置', async () => {
  const text = await renderPanel({ tab: 'settings' })
  assert.match(text, /语气/)
  assert.match(text, /档案存放位置/)
  assert.match(text, /学习路线/)
  assert.match(text, /按摸底裁剪/)
  assert.match(text, /导出笔记 JSON/)
  assert.match(text, /清空档案/)
  assert.match(text, /导出全部/)
  assert.match(text, /导入备份/)
  assert.match(text, /当前版本/)
  assert.match(text, /或手动输入路径/)
})

test('列表页带搜索框', async () => {
  const text = await renderPanel({ tab: 'queue' })
  assert.match(text, /\[input 搜索概念或备注/)
})

test('点开详情时抽屉里显示结论和四个可选值', async () => {
  const selected = { name: '相对论', verdict: '没懂', note: '光速不变卡住', domain: '物理', updatedAt: null, kind: 'concept' }
  const text = await renderPanel({ tab: 'overview', selected })
  assert.match(text, /相对论/)
  assert.match(text, /懂了/)
  assert.match(text, /练成了/)
  assert.match(text, /又忘了，放回清单/)
  assert.match(text, /删除这条/)
  assert.match(text, /去学它/)
})

test('去学它的提示条带"打开新会话"', async () => {
  const text = await renderPanel({ tab: 'overview', notice: { kind: 'start', text: '提示词已复制', prompt: 'x' } })
  assert.match(text, /提示词已复制/)
  assert.match(text, /打开新会话/)
})

test('路线表带头部信息：更新时间和结束这趟', async () => {
  const text = await renderPanel({ tab: 'overview' })
  assert.match(text, /更新于/)
  assert.match(text, /结束这趟/)
})

test('概览页显示学习路线表格（含"为什么要学"）', async () => {
  const text = await renderPanel({ tab: 'overview' })
  assert.match(text, /学习路线/)
  // 两份计划都要出现（最近更新的展开，另一份折叠）
  assert.match(text, /agent 架构/)
  assert.match(text, /写一个 agent/)
  // 展开的是最近更新的那份，表头和三列要对
  assert.match(text, /要学什么/)
  assert.match(text, /为什么要学/)
  assert.match(text, /工具调用/)
  assert.match(text, /让模型能动手/)
})

test('知识树：领域 → 主题 → 站，学会了标 done', async () => {
  const runtime = createRuntime([])
  const module = await runtime.load()
  const { buildTree, countTree } = runtime.instantiate(module).__internals

  const root = buildTree({
    concepts: { 闭包: { verdict: '懂了', domain: '编程' }, 熵: { verdict: '没懂', domain: '物理' } },
    queue: ['作用域'],
    plans: { 闭包: { steps: [{ title: '作用域', status: 'done' }, { title: '闭包体', status: 'todo' }] } },
  })

  const domains = root.children.filter((child) => child.kind === 'domain').map((node) => node.label)
  assert.deepEqual(domains.sort(), ['物理', '编程'].sort())
  assert.ok(root.children.some((child) => child.kind === 'seed' && child.label === '作用域'))

  const programDomain = root.children.find((child) => child.label === '编程')
  const closure = programDomain.children.find((child) => child.label === '闭包')
  assert.equal(closure.done, true, '结论是"懂了"的主题要标 done')
  assert.equal(closure.children.length, 2, '计划里的站要挂在主题下面')
  assert.equal(closure.children[0].done, true, '站的状态要带过来')

  const stats = countTree(root)
  assert.equal(stats.total, 5, '主题 2 + 站 2 + 种子 1')
  assert.equal(stats.done, 2, '闭包 + 作用域那一站')
})

test('点节点：主题给出结论/卡点/路线，站给出"为什么学"', async () => {
  const runtime = createRuntime([])
  const module = await runtime.load()
  const { buildTree, describeNode } = runtime.instantiate(module).__internals

  const archive = {
    concepts: { 闭包: { verdict: '没懂', note: '作用域断了', domain: '编程', updatedAt: '2026-12-03T00:00:00Z' } },
    plans: { 闭包: { steps: [{ title: '作用域', why: '不懂它就看不懂闭包', status: 'done' }] } },
    queue: ['原型链'],
  }
  const root = buildTree(archive)

  const topic = describeNode(root, archive, 'topic:闭包')
  assert.equal(topic.title, '闭包')
  assert.equal(topic.kindLabel, '没懂')
  assert.ok(topic.fields.some((f) => f.k === '卡在' && f.v === '作用域断了'))
  assert.equal(topic.steps.length, 1)
  assert.equal(topic.openable, true)

  const step = describeNode(root, archive, 'step:闭包:作用域')
  assert.equal(step.title, '作用域')
  assert.equal(step.kindLabel, '已完成')
  assert.ok(step.fields.some((f) => f.k === '为什么学' && f.v.includes('看不懂闭包')))

  const domain = describeNode(root, archive, 'domain:编程')
  assert.equal(domain.kindLabel, '领域')
  assert.equal(describeNode(root, archive, null), null)
})

test('知识树：空档案只画一个根，不崩', async () => {
  const runtime = createRuntime([])
  const module = await runtime.load()
  const { buildTree, countTree, layoutTree } = runtime.instantiate(module).__internals
  const root = buildTree({})
  assert.equal(root.children.length, 0)
  assert.deepEqual(countTree(root), { total: 0, done: 0 })
  assert.equal(layoutTree(root).nodes.length, 1)
})

test('知识树页：能渲染，带 HUD 和画布', async () => {
  const text = await renderPanel({ tab: 'tree' })
  assert.match(text, /知识点/)
  assert.match(text, /拖一下转起来/)
})

test('笔记页：没笔记的主题给"生成笔记"，有笔记的给复制/重新生成/删除', async () => {
  const text = await renderPanel({ tab: 'notes' })
  assert.match(text, /笔记/)
  // fixture 里没有 notes，所以每个主题都是"还没有笔记"
  assert.match(text, /生成笔记/)
  assert.match(text, /打开笔记目录/)
  assert.match(text, /让导师写详细版/)
  assert.match(text, /看源码/)
  assert.match(text, /还没有笔记/)
})

test('设置页：有"选择文件夹"，数据在系统盘时给出提示', async () => {
  const onSystem = await renderPanel({ tab: 'settings', systemDrive: true })
  assert.match(onSystem, /选择文件夹/)
  assert.match(onSystem, /现在放在系统盘/)
  assert.match(onSystem, /建议换个空闲的盘/)

  const onOther = await renderPanel({ tab: 'settings', systemDrive: false })
  assert.match(onOther, /选择文件夹/)
  assert.doesNotMatch(onOther, /现在放在系统盘/)
})

test('界面状态：存得进去、读得回来、坏了不炸', async () => {
  // 假一个 localStorage
  const store = new Map()
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, v),
  }
  const runtime = createRuntime([])
  const module = await runtime.load()
  const { loadUiState, saveUiState } = runtime.instantiate(module).__internals

  assert.deepEqual(loadUiState(), {}, '第一次是空的')
  saveUiState({ tab: 'tree', query: 'python' })
  assert.equal(loadUiState().tab, 'tree')
  saveUiState({ preview: false })
  assert.equal(loadUiState().preview, false, '合并而不是覆盖')
  assert.equal(loadUiState().tab, 'tree', '之前存的还在')

  store.set('dsh-tutor-ui-v1', '{坏掉的 JSON')
  assert.deepEqual(loadUiState(), {}, '坏了就返回空，不抛')

  delete globalThis.localStorage
  assert.deepEqual(loadUiState(), {}, '没有 localStorage 也不抛')
  saveUiState({ tab: 'notes' })
})

test('笔记：点开编辑能改正文（保存走 save 接口）', async () => {
  const editing = await renderPanel({ tab: 'notes', editing: '闭包' })
  assert.ok(editing.includes('[textarea]'), '编辑态应该出现输入框')
  assert.match(editing, /保存/)
  assert.match(editing, /取消/)

  const viewing = await renderPanel({ tab: 'notes' })
  assert.match(viewing, /编辑/)
  assert.ok(!viewing.includes('[textarea]'), '非编辑态不该出现输入框')
})

test('复习：概览给"该复习 N 个"，抽屉里能"去复习"', async () => {
  const text = await renderPanel({ tab: 'overview', due: ['闭包'] })
  assert.match(text, /该复习 1 个/)

  const idle = await renderPanel({ tab: 'overview', due: [] })
  assert.doesNotMatch(idle, /该复习 \d+ 个/)

  const drawer = await renderPanel({
    tab: 'overview',
    selected: { name: '闭包', verdict: '懂了', note: null, domain: '编程', updatedAt: null, kind: 'concept' },
  })
  assert.match(drawer, /去复习/)
  assert.match(drawer, /不用再提醒/)
})
