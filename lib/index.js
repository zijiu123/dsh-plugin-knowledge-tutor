/**
 * ══════════════════════════════════════════════════════════════════════════
 * 这个文件：宿主半边 —— 给面板开数据接口
 * ══════════════════════════════════════════════════════════════════════════
 *
 * ▍它为什么会存在
 * 档案和配置都在磁盘上，浏览器读不到。面板要显示、要能改，就必须由宿主
 * 读文件、通过 HTTP 交给浏览器。
 *
 * ▍它在哪一层
 * 宿主级（cordis.patch.yml 里那一行 knowledge-tutor），不是 preset 里。
 * 因为界面一直在，而 preset 只在「学习模式」的会话里存在。
 *
 * ▍四条接口
 *   GET  /tutor/api/archive   读档案
 *   POST /tutor/api/concept   改一条（标记懂了 / 标为没懂 / 删除 / 移出清单）
 *   GET  /tutor/api/config    读配置
 *   POST /tutor/api/config    写配置
 *
 * ▍路由怎么挂（踩过坑，记下来）
 * 第一版抄的是 dsh-emotion 的写法：
 *     ctx.inject(['webServer','webRuntime'], (svcCtx) => svcCtx.get('webServer') …)
 * 结果路由一直 404，而 curl 它自己的 /emotion/api 也是 405 —— 那套延迟方案在
 * 这个版本上根本没生效。
 * 真正能用的是 dsh-pet 的写法：'webServer' 写进 inject，然后
 *     ctx.effect(() => ctx.webServer.register({ kind:'prefix', path, handler }))
 * 三个细节缺一不可：register 必须 .call(ctx.webServer)（它是 class 方法，
 * 丢了 this 会报错）、传对象不传两个参数、必须做信任围栏。
 */

import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { withHostAdmission } from './admission.js'
import { DOMAINS, VERDICTS, archivePath, buildSkeletonNote, classifyMissing, configPath, dataDir, deleteNote, dueConcepts, exportBundle, exportNoteFile, importBundle, markReviewedIn, saveNoteText, guessDomain, isSystemDrive, locationPath, notesDir, readArchive, readConfig, requestNote, relocate, writeArchive, writeConfig, writeNote } from './store.js'

export const name = 'knowledge-tutor'

/** 自己的版本号：给面板显示，用户能知道装的是哪一版。 */
const PACKAGE_VERSION = (() => {
  try {
    return JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version ?? 'unknown'
  } catch {
    return 'unknown'
  }
})()

/**
 * 声明需要 webServer 服务。
 * 注意：写进 inject 意味着没有这个服务的部署（headless / SDK）里整个插件会
 * 一直等待。这个插件本来就是给界面用的，所以可以接受——但要知道这个代价。
 */
export const inject = ['webServer']

/**
 * 信任围栏：只允许"本机页面"调这些接口。
 *
 * 为什么必须有：浏览器里开着的任意一个网站，都能往你本机端口发请求。
 * 同源策略拦不住 <img> / <script> 这类，所以服务端自己得判。
 * 三条：Host 必须是 loopback 或受信主机；sec-fetch-site 不能是 cross-site；
 * Origin 要么没有（桌面壳），要么跟 Host 同源。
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

/** 读请求体并解析成对象。超 64KB 直接拒，防止被灌死。 */
async function readBody(req) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > 65536) throw new Error('request body too large')
    chunks.push(chunk)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  return text.trim() === '' ? {} : JSON.parse(text)
}

/** 洗一个概念名：去空格，不许为空。 */
function requireName(payload) {
  const name = typeof payload?.name === 'string' ? payload.name.trim() : ''
  if (name === '') throw new Error('缺少 concept 名字')
  return name
}

/**
 * 改一条概念。
 *
 * 为什么要集中成一个 action 参数，而不是四条接口：它们改的是同一份数据、
 * 校验同一套规则，分开写会复制四份校验。
 */
export function applyConceptAction(payload) {
  const name = requireName(payload)
  const action = typeof payload?.action === 'string' ? payload.action : ''
  const archive = readArchive()
  const exists = Object.prototype.hasOwnProperty.call(archive.concepts, name)

  switch (action) {
    // 标记结论（界面上的"懂了/没懂"按钮走这条）
    case 'set': {
      const verdict = typeof payload?.verdict === 'string' ? payload.verdict : ''
      if (!VERDICTS.includes(verdict)) throw new Error(`verdict 只能是：${VERDICTS.join(' / ')}`)
      // 只覆盖传进来的字段。界面点「懂了」时不该把原来的备注和领域冲掉。
      const previous = exists ? archive.concepts[name] : {}
      const note = 'note' in payload ? (typeof payload.note === 'string' && payload.note.trim() !== '' ? payload.note.trim() : null) : (previous.note ?? null)
      const domain = 'domain' in payload ? (typeof payload.domain === 'string' && payload.domain.trim() !== '' ? payload.domain.trim() : null) : (previous.domain ?? null)
      archive.concepts[name] = {
        verdict,
        note,
        domain,
        updatedAt: new Date().toISOString(),
        // 面板改结论时不要把"最初在哪个会话学的"弄丢
        sessionId: previous.sessionId ?? null,
      }
      // 学会了就把"待学"里的同名项撤掉，免得清单越拖越长
      if (verdict === '懂了' || verdict === '练成了') {
        archive.queue = archive.queue.filter((item) => item !== name)
      }
      break
    }

    // 复习过了：记一次，下次提醒往后退
    case 'review': {
      if (!markReviewedIn(archive, name)) throw new Error('这个概念还没有记录')
      break
    }

    // 又忘了：打回待学，并进清单
    case 'forget': {
      const previous = exists ? archive.concepts[name] : {}
      archive.concepts[name] = {
        verdict: '没懂',
        note: previous.note ?? null,
        domain: previous.domain ?? null,
        updatedAt: new Date().toISOString(),
      }
      if (!archive.queue.includes(name)) archive.queue.push(name)
      break
    }

    // 删除：概念和清单里的同名项一起删
    case 'delete': {
      delete archive.concepts[name]
      archive.queue = archive.queue.filter((item) => item !== name)
      break
    }

    // 结束这一趟：只删计划，不动概念和待学清单。
    //
    // ⚠ 这里必须直接改本地这份 archive，不能调 store.clearPlan()——
    // 那个函数会自己读一遍、删掉、写盘，然后本函数末尾的 writeArchive(archive)
    // 又把开头读到的旧对象写回去，改动当场被覆盖。表现是接口返回 ok，
    // 但计划纹丝不动（2026-12-03 踩过）。
    case 'plan-clear': {
      if (archive.plans !== undefined && archive.plans !== null) delete archive.plans[name]
      break
    }

    // 只是把它从待学清单里拿掉（概念本身还在）
    case 'queue-remove': {
      archive.queue = archive.queue.filter((item) => item !== name)
      break
    }

    // 重新加回待学清单
    case 'queue-add': {
      if (!archive.queue.includes(name)) archive.queue.push(name)
      break
    }

    default:
      throw new Error(`未知 action：${action || '(空)'}`)
  }

  writeArchive(archive)
  return archive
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

  const ok = (res, value) => json(res, 200, { ok: true, value })
  const fail = (res, status, code, message) => json(res, status, { ok: false, error: { code, message } })

  // withHostAdmission：先过宿主自己的浏览器闸门，再走我们的围栏（见 lib/admission.js）
  ctx.effect(() => register.call(ctx.webServer, withHostAdmission(ctx, {
    kind: 'prefix',
    path: '/tutor/api',
    handler: async (req, res) => {
      try {
        if (!fence(req)) return fail(res, 403, 'forbidden', 'forbidden')

        const pathname = new URL(req.url ?? '/', 'http://dsh.internal').pathname
        const method = req.method ?? 'GET'

        // ── 读档案 ──
        if (pathname === '/tutor/api/archive') {
          if (method !== 'GET' && method !== 'POST') return fail(res, 405, 'method-not-allowed', 'use GET')
          const archive = readArchive()
          // 待学清单存的是纯字符串（没有领域）。这里按关键词临时猜一个，
          // 让面板能把它们分到对应的组里；不落盘，等模型下次记档才写成真的。
          const queueItems = archive.queue.map((name) => ({
            name,
            domain: guessDomain(name) ?? '未分类',
          }))
          return ok(res, {
            archive,
            path: archivePath(),
            queueItems,
            // 到期该复习的概念：界面用来提醒，判断逻辑只在 store 里写一份
            due: dueConcepts(archive),
            // 界面用来决定要不要提示"建议换个盘"
            dataDir: dataDir(),
            systemDrive: isSystemDrive(dataDir()),
            version: PACKAGE_VERSION,
          })
        }

        // ── 改一条 ──
        if (pathname === '/tutor/api/concept') {
          if (method !== 'POST') return fail(res, 405, 'method-not-allowed', 'use POST')
          const payload = await readBody(req)
          const archive = applyConceptAction(payload)
          return ok(res, { archive, path: archivePath() })
        }

        // ── 存储位置：把档案和配置挪到用户指定的目录 ──
        if (pathname === '/tutor/api/location') {
          if (method !== 'POST') return fail(res, 405, 'method-not-allowed', 'use POST')
          const payload = await readBody(req)
          const result = relocate(payload?.root)
          return ok(res, {
            ...result,
            dataDir: dataDir(),
            locationPath: locationPath(),
            archivePath: archivePath(),
            configPath: configPath(),
            archive: readArchive(),
            config: readConfig(),
          })
        }

        // ── 清空档案（界面上要二次确认才发这个请求） ──
        if (pathname === '/tutor/api/reset') {
          if (method !== 'POST') return fail(res, 405, 'method-not-allowed', 'use POST')
          writeArchive({ version: 1, concepts: {}, queue: [], plans: {} })
          return ok(res, { archive: readArchive(), path: archivePath() })
        }

        // ── 给没有领域的老数据补一次分类 ──
        if (pathname === '/tutor/api/classify') {
          if (method !== 'POST') return fail(res, 405, 'method-not-allowed', 'use POST')
          const result = classifyMissing()
          return ok(res, { ...result, archive: readArchive(), path: archivePath() })
        }

        // ── 整包导出 / 导入（换电脑、备份）──
        if (pathname === '/tutor/api/bundle') {
          if (method === 'GET') return ok(res, { bundle: exportBundle(), path: archivePath() })
          if (method === 'POST') {
            const payload = await readBody(req)
            const result = importBundle(payload?.bundle ?? payload)
            return ok(res, { ...result, archive: readArchive(), path: archivePath() })
          }
          return fail(res, 405, 'method-not-allowed', 'use GET or POST')
        }

        // ── 笔记：面板自己拼骨架，或删掉 ──
        if (pathname === '/tutor/api/note') {
          if (method !== 'POST') return fail(res, 405, 'method-not-allowed', 'use POST')
          const payload = await readBody(req)
          const name = requireName(payload)
          if (payload?.action === 'delete') {
            deleteNote(name)
          } else if (payload?.action === 'request') {
            // 登记"下一篇笔记记到这个概念下"
            return ok(res, { pending: requestNote(name), archive: readArchive(), path: archivePath() })
          } else if (payload?.action === 'save') {
            // 用户自己改的笔记正文
            if (typeof payload?.markdown !== 'string') return fail(res, 400, 'bad-body', 'save 需要 markdown 字符串')
            saveNoteText(name, payload.markdown)
            return ok(res, { archive: readArchive(), path: archivePath() })
          } else if (payload?.action === 'export') {
            // 落一个真实 .md 文件，配合 /tutor/api/reveal 打开目录
            const file = exportNoteFile(name)
            return ok(res, { file, dir: notesDir(), archive: readArchive(), path: archivePath() })
          } else if (payload?.action === 'generate') {
            // 面板拿不到对话，只能从档案拼；导师写的那份更全，所以这里只在
            // 没有笔记、或者用户主动要求覆盖时写
            writeNote(name, buildSkeletonNote(name), 'panel')
          } else {
            return fail(res, 400, 'bad-action', 'action 只能是 generate 或 delete')
          }
          return ok(res, { archive: readArchive(), path: archivePath() })
        }

        // ── 选一个文件夹（给"搬家"用，用户不用手打路径）──
        //
        // 为什么用 PowerShell 而不是浏览器的 input[type=file]：浏览器出于安全
        // 不给绝对路径，拿不到就没法搬家。Windows 的 FolderBrowserDialog 是
        // 系统自带的，不需要装任何东西；宿主要是 Electron 就直接用它自己的 dialog。
        if (pathname === '/tutor/api/pick-folder') {
          if (method !== 'POST') return fail(res, 405, 'method-not-allowed', 'use POST')
          if (process.platform !== 'win32') return fail(res, 400, 'unsupported', '这个平台暂不支持文件夹选择')

          const script = [
            'Add-Type -AssemblyName System.Windows.Forms | Out-Null',
            '$f = New-Object System.Windows.Forms.FolderBrowserDialog',
            "$f.Description = '选择学习档案存放的文件夹'",
            '$f.ShowNewFolderButton = $true',
            "if ($f.ShowDialog() -eq 'OK') { Write-Output $f.SelectedPath }",
          ].join('; ')

          const dir = await new Promise((resolve) => {
            try {
              const child = spawn('powershell', ['-NoProfile', '-STA', '-Command', script], {
                windowsHide: true,
              })
              let out = ''
              let settled = false
              const done = (value) => {
                if (settled) return
                settled = true
                resolve(value)
              }
              child.stdout.on('data', (chunk) => { out += chunk.toString() })
              child.on('error', () => done(null))
              child.on('close', () => {
                const picked = out.trim()
                done(picked === '' ? null : picked)
              })
              // 用户把窗口一直开着也不至于永远等着
              setTimeout(() => {
                try { child.kill() } catch { /* 已经退出就算了 */ }
                done(null)
              }, 120000).unref?.()
            } catch {
              resolve(null)
            }
          })

          // 取消选择不是错误，返回 null 让界面知道没选
          return ok(res, { dir, cancelled: dir === null })
        }

        // ── 打开文件夹：让用户用自己的编辑器看 .md ──
        //
        // 只允许打开两个已知目录（数据目录和笔记目录），不接受任意路径——
        // 这个接口能启动进程，放任意路径进来就是命令注入的入口。
        if (pathname === '/tutor/api/reveal') {
          if (method !== 'POST') return fail(res, 405, 'method-not-allowed', 'use POST')
          const payload = await readBody(req)
          const which = payload?.which === 'notes' ? 'notes' : 'data'
          const dir = which === 'notes' ? notesDir() : dataDir()

          if (process.platform !== 'win32' && process.platform !== 'darwin' && process.platform !== 'linux') {
            return fail(res, 400, 'unsupported', '这个平台打不开文件管理器')
          }

          try {
            // detached + stdio ignore：别让子进程拖住宿主
            const command = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open'
            const child = spawn(command, [dir], { detached: true, stdio: 'ignore' })
            child.unref()
          } catch (error) {
            return fail(res, 500, 'spawn-failed', error instanceof Error ? error.message : String(error))
          }

          return ok(res, { opened: true, dir })
        }

        // ── 配置 ──
        if (pathname === '/tutor/api/config') {
          if (method === 'GET') return ok(res, { config: readConfig(), path: configPath() })
          if (method === 'POST') {
            const patch = await readBody(req)
            if (typeof patch !== 'object' || patch === null || Array.isArray(patch)) {
              return fail(res, 400, 'bad-body', '需要 JSON 对象')
            }
            return ok(res, { config: writeConfig(patch), path: configPath() })
          }
          return fail(res, 405, 'method-not-allowed', 'use GET or POST')
        }

        // ── 支持的取值，给界面用（免得界面里再抄一份枚举） ──
        if (pathname === '/tutor/api/meta') {
          return ok(res, { verdicts: VERDICTS, domains: DOMAINS })
        }

        return fail(res, 404, 'not-found', `未知路径 ${pathname}`)
      } catch (error) {
        return fail(res, 400, 'bad-request', error instanceof Error ? error.message : String(error))
      }
    },
  })), 'knowledge-tutor: /tutor/api routes')

  console.log('[tutor] 面板数据接口已挂上：/tutor/api/{archive,concept,config,meta}')
}
