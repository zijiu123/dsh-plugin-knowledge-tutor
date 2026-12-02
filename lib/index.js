/**
 * ══════════════════════════════════════════════════════════════════════════
 * 这个文件：宿主半边 —— 给面板开一条只读的数据路由
 * ══════════════════════════════════════════════════════════════════════════
 *
 * ▍它为什么会存在
 * 学习档案存在磁盘上（$DSH_HOME/tutor/archive.json），浏览器读不到磁盘。
 * 想让人在界面上看见"待学清单"，就得由宿主读文件、再通过一条 HTTP 路由交给浏览器。
 *
 * ▍它在哪一层
 * 宿主级（cordis.patch.yml 里那一行 knowledge-tutor），不是 preset 里。
 * 因为界面一直在，而 preset 只在「学习模式」的会话里存在。
 *
 * ▍路由怎么挂（这里踩过一个坑，记下来）
 * 第一版抄的是 dsh-emotion 的写法：
 *     ctx.inject(['webServer','webRuntime'], (svcCtx) => { svcCtx.get('webServer') … })
 * 结果路由一直 404，而且 curl 它的 /emotion/api 也是 405 —— 说明那套延迟方案在
 * 这个版本上根本没生效（或者是服务名对不上，一直在等）。
 *
 * 真正能用的是 dsh-pet 的写法：服务直接挂在 ctx 上，把 'webServer' 写进 inject，
 * 然后 ctx.effect(() => ctx.webServer.register({...})) 就完事。
 * 这条路由是本机验证过的（curl 返回 200）。
 *
 * ▍三个细节，少一个就挂不上
 *   1. register 要用 .call(ctx.webServer) 调用 —— 它是 class 方法，丢了 this 会报错
 *   2. 必须传对象 { kind: 'prefix', path, handler }，不是 (path, handler)
 *   3. 必须做"信任围栏"，否则你随便开个网页都能读走你的学习档案
 */

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

export const name = 'knowledge-tutor'

/**
 * 声明需要 webServer 服务。
 * 这是 dsh-pet 的写法：写进 inject，服务就绪后 apply 里直接能用 ctx.webServer。
 * （对比：dsh-emotion 用的是延迟 inject，那种写法在本机没跑通。）
 */
export const inject = ['webServer']

/** 档案路径。跟 lib/tools.js 里算的必须一致，所以两边都用同一套逻辑。 */
function archivePath() {
  const home = process.env.DSH_HOME
  const root = home !== undefined && home !== '' ? home : join(homedir(), '.dsh')
  return join(root, 'tutor', 'archive.json')
}

/** 读档案；读不到就当空的。绝不因为读文件失败把路由搞崩。 */
function readArchive() {
  try {
    const file = archivePath()
    if (!existsSync(file)) return { version: 1, concepts: {}, queue: [] }
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    return {
      version: 1,
      concepts: typeof parsed?.concepts === 'object' && parsed.concepts !== null ? parsed.concepts : {},
      queue: Array.isArray(parsed?.queue) ? parsed.queue : [],
    }
  } catch {
    return { version: 1, concepts: {}, queue: [] }
  }
}

/**
 * 信任围栏：只允许"本机页面"调这条路由。
 *
 * 为什么必须有：浏览器里开着的任意一个网站，都能往你本机端口发请求。
 * 同源策略拦不住 <img> / <script> 这类，所以服务端自己得判。
 *
 * 三条判定（照 better-sidebar 的 isTrustedApiRequest 抄的）：
 *   1. Host 头必须是 loopback（127.x / localhost）或受信主机
 *   2. sec-fetch-site 不能是 cross-site
 *   3. Origin 要么没有（桌面壳 dsh-app://app），要么跟 Host 同源
 */
function makeFence(trustedHosts) {
  const isLoopback = (hostname) =>
    hostname === 'localhost' ||
    hostname === '[::1]' ||
    (/^127(\.\d{1,3}){3}$/.test(hostname) && hostname.split('.').every((p) => Number(p) <= 255))

  return function fence(req) {
    try {
      const host = req.headers?.host
      if (!host) return false
      const hostUrl = new URL(`http://${host}`)

      if (!isLoopback(hostUrl.hostname)) {
        const trusted = trustedHosts.some((entry) => {
          try {
            return new URL(`http://${entry}`).hostname === hostUrl.hostname
          } catch {
            return false
          }
        })
        if (!trusted) return false
      }

      if (req.headers['sec-fetch-site'] === 'cross-site') return false

      const origin = req.headers.origin
      if (origin === undefined || origin === 'dsh-app://app') return true
      try {
        return new URL(origin).hostname === hostUrl.hostname
      } catch {
        return false
      }
    } catch {
      return false
    }
  }
}

export function apply(ctx) {
  const register = ctx.webServer?.register
  if (typeof register !== 'function') {
    console.warn('[tutor] webServer 不可用，面板数据接口没挂上')
    return
  }

  // trustedHosts 拿不到就空数组（等于只信 loopback，够用）
  let trustedHosts = []
  try {
    trustedHosts = ctx.webRuntime?.trustedHosts ?? []
  } catch { /* 没有 webRuntime 也无所谓 */ }
  const fence = makeFence(trustedHosts)

  /** 统一回 JSON。headersSent 之后不能再写，否则 Node 会抛错。 */
  const json = (res, status, body) => {
    if (res.headersSent === true) {
      res.destroy?.()
      return
    }
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify(body))
  }

  ctx.effect(() => register.call(ctx.webServer, {
    kind: 'prefix',
    path: '/tutor/api',
    handler: async (req, res) => {
      try {
        if (!fence(req)) return json(res, 403, { ok: false, error: { code: 'forbidden' } })

        const pathname = new URL(req.url ?? '/', 'http://dsh.internal').pathname

        // 目前只有一个方法：读档案
        if (pathname === '/tutor/api/archive') {
          if (req.method !== 'GET' && req.method !== 'POST') {
            return json(res, 405, { ok: false, error: { code: 'method-not-allowed' } })
          }
          return json(res, 200, {
            ok: true,
            value: { archive: readArchive(), path: archivePath() },
          })
        }

        return json(res, 404, { ok: false, error: { code: 'not-found' } })
      } catch (error) {
        return json(res, 400, {
          ok: false,
          error: { code: 'bad-request', message: error instanceof Error ? error.message : String(error) },
        })
      }
    },
  }), 'knowledge-tutor: /tutor/api route')

  console.log('[tutor] 面板数据接口已挂上：/tutor/api/archive')
}
