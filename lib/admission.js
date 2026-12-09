/**
 * ══════════════════════════════════════════════════════════════════════════
 * 这个文件：让面板的 HTTP 接口过一遍宿主自己的访问校验
 * ══════════════════════════════════════════════════════════════════════════
 *
 * ▍为什么要它
 * 我们的接口原本只有自己写的围栏（只信 loopback、检查 Origin 和 sec-fetch-site）。
 * 这套能挡掉跨站请求，但**不是宿主认的那套**——市场收录时就给插件挂了一句警告：
 *
 *   "Its HTTP routes have no DSH access check, so a web page open in your
 *    browser could call them."
 *
 * 宿主其实提供了一个统一的"浏览器请求闸门"：`connection` 服务。它会判断
 * 这个请求是不是来自一个已认证的浏览器页面，不合法就给出 403/401。
 * 面板的接口应该先问它，再走我们自己的围栏——两层，不是替代。
 *
 * ▍为什么写得这么绕（`ctx.get` + `Symbol.for('cordis.original')`）
 * 1. `connection` 是**可选**服务：老版本宿主没有它。直接写 `ctx.connection`
 *    会因为没在 inject 里声明而抛错，所以只能用 `ctx.get('connection')` 探测。
 * 2. `ctx.get()` 返回的是 Cordis 的追踪代理，代理会把方法的 `this` 绑到调用方
 *    的 fiber 上。服务内部再读自己的兄弟服务（比如 authentication）就会抛
 *    "cannot get property … without inject"，而抛错会让闸门**默认放行**。
 *    所以要先从代理里取出原始实例（宿主用 Symbol.for 注册的那个符号）。
 * 3. 取不到、抛错、返回的形状不认识——一律退回我们自己那套围栏，并记一条日志。
 *    闸门可以缺，但不能因为它坏了就把整个接口敞开。
 *
 * ▍对照来源
 * 这个写法参照了 palx666/dsh-batch-review 的 lib/admission.js（它的同类警告
 * 已经被撤掉）。不是抄代码，是抄"怎么跟宿主那套对接"。
 */

/** Cordis 在服务实例上挂的原始对象符号（用 Symbol.for，所以能跨包读到）。 */
const TRACEABLE_ORIGINAL = Symbol.for('cordis.original')

/** 同一个上下文只抱怨一次，别每个请求刷一行。 */
const WARNED = new WeakMap()

/** 取出宿主的 connection 服务；没有就返回 undefined（老版本宿主）。 */
function hostConnection(ctx) {
  try {
    if (typeof ctx?.get === 'function') {
      const service = ctx.get('connection')
      if (service !== undefined && service !== null) return service
    }
  } catch {
    // ctx.get 本身抛错：退到属性读取
  }
  try {
    return Reflect.get(ctx, 'connection')
  } catch {
    return undefined
  }
}

/** 把追踪代理换成原始实例；不是代理就原样返回。 */
function plainService(service) {
  try {
    const original = service?.[TRACEABLE_ORIGINAL]
    return original === undefined ? service : original
  } catch {
    return service
  }
}

/** 记录一次问题（同一条只记一次），日志本身出错不能影响判定。 */
function warnOnce(ctx, message) {
  try {
    if (ctx === null || (typeof ctx !== 'object' && typeof ctx !== 'function')) return
    let seen = WARNED.get(ctx)
    if (seen === undefined) {
      seen = new Set()
      WARNED.set(ctx, seen)
    }
    if (seen.has(message)) return
    seen.add(message)
    const logger = ctx.logger
    if (typeof logger?.warn === 'function') logger.warn(message)
  } catch {
    /* 日志坏了也不影响闸门 */
  }
}

/** 把任意值安全地转成一段能打印的文字。 */
function shown(value) {
  try {
    return typeof value === 'string' ? JSON.stringify(value) : String(value)
  } catch {
    return '一个打印不出来的值'
  }
}

/** 取出错误信息，取不到就给个兜底。 */
function reason(error) {
  try {
    return String(error?.message ?? error)
  } catch {
    return '一个打印不出来的错误'
  }
}

/**
 * 这个请求该被宿主拒绝吗？返回状态码表示拒绝，返回 undefined 表示放行。
 *
 * 宿主的版本有两种形状：
 *   - 0.2.2：`requestRejection(request)` 直接返回状态码
 *   - 0.2.3：改用 `admit(request)`，返回 `{ rejection }` 或 `{ peer }`
 * 两种都试；都不认识就当作"没有闸门"，退回自己的围栏。
 */
export function hostRejection(ctx, request) {
  const service = hostConnection(ctx)
  if (service === undefined) return undefined

  const connection = plainService(service)

  if (typeof connection?.requestRejection === 'function') {
    try {
      const rejection = connection.requestRejection(request)
      if (Number.isInteger(rejection)) return rejection
      if (rejection !== undefined) {
        warnOnce(
          ctx,
          'knowledge-tutor: connection.requestRejection 返回了 ' + shown(rejection) + '（不是状态码），退回自己的围栏',
        )
      }
      return undefined
    } catch (error) {
      warnOnce(ctx, 'knowledge-tutor: connection.requestRejection 抛错（' + reason(error) + '），退回自己的围栏')
      return undefined
    }
  }

  if (typeof connection?.admit === 'function') {
    try {
      const admission = connection.admit(request)
      if (Number.isInteger(admission?.rejection)) return admission.rejection
      if (admission === null || admission === undefined) return undefined
      if (typeof admission === 'object' && 'peer' in admission) return undefined
      warnOnce(ctx, 'knowledge-tutor: connection.admit 返回了 ' + shown(admission) + '，退回自己的围栏')
      return undefined
    } catch (error) {
      warnOnce(ctx, 'knowledge-tutor: connection.admit 抛错（' + reason(error) + '），退回自己的围栏')
      return undefined
    }
  }

  warnOnce(ctx, 'knowledge-tutor: connection 服务既没有 requestRejection 也没有 admit，退回自己的围栏')
  return undefined
}

/**
 * 包一层：先过宿主闸门，过了才进我们自己的处理函数。
 * `kind` / `path` 这些字段原样透传，注册接口看到的形状不变。
 */
export function withHostAdmission(ctx, definition) {
  return {
    ...definition,
    handler: async (request, response) => {
      const rejection = hostRejection(ctx, request)
      if (rejection !== undefined) {
        response.statusCode = rejection
        response.end()
        return
      }
      return definition.handler(request, response)
    },
  }
}
