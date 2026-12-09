/**
 * 写接口的测试（lib/index.js 里的 applyConceptAction）。
 *
 * 为什么要单独测它：这里是所有"改数据"动作的唯一入口，而且它自己做
 * 读-改-写。2026-12-03 就栽在这上面——`plan-clear` 内部又调了 store.clearPlan()，
 * 那个函数自己写了一次盘，回到外层又被 writeArchive(旧的 archive) 覆盖回去。
 * 接口返回 ok、界面上什么都不变，找了一轮才发现。
 *
 * 所以这里测的不是"函数被调用了"，而是"盘上的结果对不对"。
 */
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'tutor-api-'))

const store = await import('../lib/store.js')
const host = await import('../lib/index.js')

/** 每条用例前铺一份干净档案。 */
function seed() {
  store.writeArchive({
    version: 1,
    concepts: { 闭包: { verdict: '没懂', note: '作用域断了', domain: '编程' } },
    queue: ['作用域'],
    plans: {
      甲课程: { updatedAt: '2026-12-03T00:00:00.000Z', steps: [{ title: '甲', why: '乙', status: 'todo' }] },
      乙课程: { updatedAt: '2026-12-03T01:00:00.000Z', steps: [{ title: '丙', why: '丁', status: 'todo' }] },
    },
  })
}

test('plan-clear 真的删掉计划（不能读-改-写互相覆盖）', () => {
  seed()
  host.applyConceptAction({ name: '甲课程', action: 'plan-clear' })
  const after = store.readArchive()
  assert.equal(after.plans['甲课程'], undefined, '甲课程应该被删掉')
  assert.ok(after.plans['乙课程'], '别的计划不能被牵连')
  assert.ok(after.concepts['闭包'], '概念不受影响')
  assert.deepEqual(after.queue, ['作用域'], '待学清单不受影响')
})

test('set 改结论，并把学会的从待学清单里撤掉', () => {
  seed()
  host.applyConceptAction({ name: '作用域', action: 'set', verdict: '懂了', domain: '编程' })
  const after = store.readArchive()
  assert.equal(after.concepts['作用域'].verdict, '懂了')
  assert.deepEqual(after.queue, [], '学会了就不该挂在待学里')
})

test('set 只改传进来的字段，不冲掉备注和领域', () => {
  seed()
  host.applyConceptAction({ name: '闭包', action: 'set', verdict: '懂了' })
  const after = store.readArchive()
  assert.equal(after.concepts['闭包'].note, '作用域断了', '备注要保住')
  assert.equal(after.concepts['闭包'].domain, '编程', '领域要保住')
})

test('forget 把它打回待学清单', () => {
  seed()
  host.applyConceptAction({ name: '闭包', action: 'forget' })
  const after = store.readArchive()
  assert.equal(after.concepts['闭包'].verdict, '没懂')
  assert.ok(after.queue.includes('闭包'))
})

test('review：面板点"复习过了"会记账', () => {
  seed()
  host.applyConceptAction({ name: '闭包', action: 'review' })
  const entry = store.readArchive().concepts['闭包']
  assert.equal(entry.reviewCount, 1)
  assert.ok(entry.lastReviewedAt)
  // 不存在的不许瞎记
  assert.throws(() => host.applyConceptAction({ name: '没有这个', action: 'review' }), /还没有记录/)
})

test('note save：面板改的正文能存进去', () => {
  seed()
  store.writeNote('闭包', '旧', 'panel')
  host.applyConceptAction({ name: '闭包', action: 'set', verdict: '没懂' })
  // save 走的是另一条路由，这里直接验 store 函数被路由调用后的效果
  store.saveNoteText('闭包', '新正文')
  assert.equal(store.readArchive().notes['闭包'].markdown, '新正文')
})

test('delete 连概念带清单一起清', () => {
  seed()
  host.applyConceptAction({ name: '作用域', action: 'delete' })
  const after = store.readArchive()
  assert.equal(after.concepts['作用域'], undefined)
  assert.deepEqual(after.queue, [])
})

test('非法 verdict 会被拒', () => {
  seed()
  assert.throws(() => host.applyConceptAction({ name: '闭包', action: 'set', verdict: '好像懂了' }), /verdict/)
})

test('未知 action 会被拒', () => {
  seed()
  assert.throws(() => host.applyConceptAction({ name: '闭包', action: '乱写' }), /未知/)
})
