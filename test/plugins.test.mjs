/**
 * 三个宿主侧插件的"身份证"检查。
 *
 * 为什么单独一个文件：`name` 和 `inject` 不是业务逻辑，但少了它们，
 * 宿主会在激活阶段直接拒掉整组 preset，界面上只表现为"学习模式不见了"。
 * 2026-12-03 就是这么丢过一次——重构把这两行跟旧代码一起删了，
 * 报错是 "cannot get property tools without inject"，而 list_plugins 里
 * 那一行还显示 active，查了很久。
 *
 * 所以这里不管它们干什么，只管它们声明得对不对。
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'

process.env.DSH_HOME = process.env.DSH_HOME || process.cwd()

const tools = await import('../lib/tools.js')
const prompt = await import('../lib/prompt.js')
const host = await import('../lib/index.js')

test('tools.js 声明 name 和 inject: tools', () => {
  assert.equal(typeof tools.name, 'string')
  assert.deepEqual(tools.inject, ['tools'])
  assert.equal(typeof tools.apply, 'function')
})

test('prompt.js 声明 name 和 inject: systemPrompt', () => {
  assert.equal(typeof prompt.name, 'string')
  assert.deepEqual(prompt.inject, ['systemPrompt'])
  assert.equal(typeof prompt.apply, 'function')
})

test('index.js（宿主路由）声明 name 和 inject: webServer', () => {
  assert.equal(typeof host.name, 'string')
  assert.deepEqual(host.inject, ['webServer'])
  assert.equal(typeof host.apply, 'function')
})
