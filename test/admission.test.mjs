/**
 * 访问闸门的测试。
 *
 * 这段代码跟宿主版本强相关（两种形状的接口），所以每种形状都要钉住：
 * 说错一个字，闸门就会"默认放行"——那比没有闸门更危险，因为外面看不出来。
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'

const { hostRejection, withHostAdmission } = await import('../lib/admission.js')

/** 造一个假 ctx：get('connection') 返回我们塞的服务。 */
function makeCtx(connection) {
  return {
    get: (name) => (name === 'connection' ? connection : undefined),
    logger: { warn: () => {} },
  }
}

test('没有 connection 服务（老宿主）→ 放行，不报错', () => {
  assert.equal(hostRejection(makeCtx(undefined), {}), undefined)
  assert.equal(hostRejection({}, {}), undefined)
})

test('requestRejection 返回状态码 → 原样拒绝', () => {
  const ctx = makeCtx({ requestRejection: () => 403 })
  assert.equal(hostRejection(ctx, {}), 403)
})

test('requestRejection 返回非数字 → 退回自己的围栏（放行）', () => {
  const ctx = makeCtx({ requestRejection: () => 'nope' })
  assert.equal(hostRejection(ctx, {}), undefined)
})

test('requestRejection 抛错 → 放行但不崩', () => {
  const ctx = makeCtx({
    requestRejection: () => {
      throw new Error('boom')
    },
  })
  assert.equal(hostRejection(ctx, {}), undefined)
})

test('新版 admit：{ rejection } 拒绝，{ peer } 放行', () => {
  assert.equal(hostRejection(makeCtx({ admit: () => ({ rejection: 401 }) }), {}), 401)
  assert.equal(hostRejection(makeCtx({ admit: () => ({ peer: { id: 1 } }) }), {}), undefined)
})

test('admit 返回不认识的形状 → 放行（不能误杀也不能敞开）', () => {
  assert.equal(hostRejection(makeCtx({ admit: () => 'weird' }), {}), undefined)
  assert.equal(hostRejection(makeCtx({ admit: () => null }), {}), undefined)
})

test('包一层之后：被拒就不进处理函数', async () => {
  const ctx = makeCtx({ requestRejection: () => 403 })
  let handled = false
  const wrapped = withHostAdmission(ctx, {
    kind: 'prefix',
    path: '/x',
    handler: async () => {
      handled = true
    },
  })

  assert.equal(wrapped.kind, 'prefix', 'kind/path 要原样透传')
  assert.equal(wrapped.path, '/x')

  const response = { statusCode: 200, end() {} }
  await wrapped.handler({}, response)
  assert.equal(handled, false, '被拒绝时不该进处理函数')
  assert.equal(response.statusCode, 403)
})

test('包一层之后：放行就进处理函数', async () => {
  const ctx = makeCtx(undefined)
  let handled = false
  const wrapped = withHostAdmission(ctx, {
    kind: 'prefix',
    path: '/x',
    handler: async () => {
      handled = true
    },
  })
  await wrapped.handler({}, { statusCode: 200, end() {} })
  assert.equal(handled, true)
})
