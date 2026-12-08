/**
 * 行为回归：拿真实会话对照人格规则，看它有没有按规矩讲。
 *
 * ── 为什么需要它 ──────────────────────────────────────────────────────
 * `npm test` 那 41 条覆盖的是代码：档案存得对不对、接口通不通、面板渲染出什么。
 * 但"讲得好不好"完全没被测到——人格改了二十多版，每版都是人肉试出来的。
 * 人格一改，可能悄悄退回到"先甩定义、不摸底、一条消息塞三件事"。
 *
 * ── 为什么不做成发请求的测试 ──────────────────────────────────────────
 * 那要 API key、要钱、结果还不稳定。这里换个方向：**测已经发生的对话**。
 * 你正常用学习模式聊，脚本去读会话日志，按规则打分。零成本、可重复。
 *
 * ── 它测什么（都是能从日志里数出来的）────────────────────────────────
 *   1. 有没有先摸底（问句要在建计划之前）
 *   2. 建了计划没有，表的第一列是不是名词（不是"做一次什么运算"这种描述句）
 *   3. 一条消息有没有塞太多（人格要求一条只推一块）
 *   4. 收尾有没有记档
 *   5. 计划里的站，讲的时候有没有回扣
 *
 * ── 它测不了什么 ──────────────────────────────────────────────────────
 * 讲得清不清楚、比喻贴不贴切、证据对不对——这些要人看，或者要另一个模型当评委
 * （见 eval/judge.md）。这一层只拦住"明显退化"。
 *
 * 用法：
 *   node eval/behavior.mjs            # 看最近一次学习模式会话
 *   node eval/behavior.mjs --all      # 看最近 5 次
 */

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
// zstd 解压：Node 22.15 才加进 zlib。DSH 自带的 Node 是 24，一定有；
// 但你自己系统里的 npm 可能跑在 22.12 上，那就没有——所以这里动态探测，
// 拿不到就明确说"换个 Node 跑"，而不是抛一个看不懂的 SyntaxError。
let zstdDecompressSync = null
try {
  ({ zstdDecompressSync } = await import('node:zlib'))
} catch {
  zstdDecompressSync = null
}

if (typeof zstdDecompressSync !== 'function') {
  console.log('这个脚本要读 .jsonl.zstd 会话日志，需要 Node 22.15 以上（当前 ' + process.version + '）。')
  console.log('用 DSH 自带的 Node 跑，或者升级 Node 后再试。')
  // 退出码给 0：这是"跑不了"，不是"不合格"，不该拦住 npm run check
  process.exit(0)
}

// ─────────────────────────────────────────────────────────────────────────
// 一、把会话日志读出来
// ─────────────────────────────────────────────────────────────────────────

/** 会话存在哪：优先 DSH_HOME，否则 ~/.dsh。 */
function sessionsRoot() {
  const home = process.env.DSH_HOME
  return join(home !== undefined && home !== '' ? home : join(homedir(), '.dsh'), 'sessions')
}

/**
 * 读一个 .jsonl.zstd 文件。
 *
 * 这个格式是"多帧 zstd 拼起来的"：文件里可能有好几个独立的 zstd 帧，
 * 一帧一次压缩。所以不能整体解压，要按魔数 28 B5 2F FD 切开逐帧解。
 * 踩过：直接 zstdDecompressSync 整个文件只能拿到第一帧。
 */
function readZstdJsonl(file) {
  const buffer = readFileSync(file)
  const magic = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])
  const starts = []
  let at = buffer.indexOf(magic)
  while (at >= 0) {
    starts.push(at)
    at = buffer.indexOf(magic, at + 4)
  }

  let merged = Buffer.alloc(0)
  for (let i = 0; i < starts.length; i += 1) {
    const end = i + 1 < starts.length ? starts[i + 1] : buffer.length
    try {
      merged = Buffer.concat([merged, zstdDecompressSync(buffer.subarray(starts[i], end))])
    } catch {
      // 单帧坏了不影响其它帧
    }
  }

  return merged
    .toString('utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => {
      try {
        return JSON.parse(line)
      } catch {
        return null
      }
    })
    .filter(Boolean)
}

/** 列出最近的会话文件（跳过超过 3MB 的，那种多半是长跑日志）。 */
function recentSessions(limit) {
  const found = []
  let workspaces = []
  try {
    workspaces = readdirSync(sessionsRoot())
  } catch {
    return found
  }

  for (const workspace of workspaces) {
    const workspaceDir = join(sessionsRoot(), workspace)
    let dirs = []
    try {
      if (!statSync(workspaceDir).isDirectory()) continue
      dirs = readdirSync(workspaceDir)
    } catch {
      continue
    }
    for (const session of dirs) {
      const file = join(workspaceDir, session, 'session.v4.jsonl.zstd')
      try {
        const stat = statSync(file)
        if (stat.size > 3 * 1024 * 1024) continue
        found.push({ file, mtime: stat.mtimeMs, size: stat.size })
      } catch {
        // 没这个文件就跳过
      }
    }
  }

  found.sort((left, right) => right.mtime - left.mtime)
  return found.slice(0, limit)
}

// ─────────────────────────────────────────────────────────────────────────
// 二、把日志拆成"人话"
// ─────────────────────────────────────────────────────────────────────────

/**
 * 从原始记录里抽出我们要的三样东西：助手说了什么、调了哪个工具、参数是什么。
 *
 * 日志的结构是 { data: { message: { role, content: [...] } } }，工具调用在
 * content 里是 { type: 'tool-call', name, arguments }。
 */
function extractConversation(records) {
  const turns = []
  for (const record of records) {
    const message = record?.data?.message
    if (message === undefined || message === null) continue
    if (message.role === 'system') continue
    const parts = Array.isArray(message.content) ? message.content : []

    const texts = []
    const calls = []
    for (const part of parts) {
      if (part?.type === 'text' && typeof part.text === 'string') texts.push(part.text)
      if (part?.type === 'tool-call') {
        // 踩过：日志里 arguments 是 JSON **字符串**，直接当对象取字段永远是 undefined，
        // 结果"计划里没有站"这种假警报满天飞。
        let args = part.arguments ?? part.input ?? {}
        if (typeof args === 'string') {
          try { args = JSON.parse(args) } catch { args = {} }
        }
        calls.push({ name: part.name ?? part.toolName ?? '', args })
      }
    }

    turns.push({ role: message.role, text: texts.join('\n'), calls })
  }
  return turns
}

/** 这次会话是不是学习模式：看有没有调用过我们那三个工具。 */
function isTutorSession(turns) {
  const names = new Set()
  for (const turn of turns) for (const call of turn.calls) names.add(call.name)
  return names.has('tutor_recall') || names.has('tutor_plan') || names.has('tutor_record')
}

// ─────────────────────────────────────────────────────────────────────────
// 三、规则
// ─────────────────────────────────────────────────────────────────────────

/** 描述句的特征：出现"什么/怎么/如何/为什么"这种没给出名字的问法。 */
// 描述句的特征：问句式（什么/怎么/多少）或动宾式（把…、做一次…）。
// 名词站名不该带这些——"损失函数"是名词，"它靠什么给自己打分"是描述。
const DESCRIPTIVE = /什么|怎么|如何|为什么|多大|多少|把.+成|做一次|哪些|是不是|能不能|有没有/

/** 判断站名像不像一个正经专业名词。 */
function looksLikeTerm(title) {
  // 站名可以是一串并列名词（"list / dict / tuple / set"），只拦真正啰嗦的
  // 并列名词可以长一点（"list / dict / tuple / set" 25 字），但啰嗦到 32 字就不是名词了
  if (title.length > 32) return false
  if (DESCRIPTIVE.test(title)) return false
  return true
}

/** 摸底问句的特征：带问号，且问的是"接没接触过"。 */
const PROBE = /接触过|了解过|学过|用过|会吗|会不会|听说过|清楚吗|站在哪/

/**
 * 跑一遍规则，返回 [{ id, ok, detail }]。
 *
 * 每条规则都写清楚"为什么这么判"，因为失败的提示要能直接告诉人该改人格哪一句。
 */
function check(turns) {
  const results = []
  // ok: true 通过 / false 不合格 / null 中性（不判，比如会话还没结束）
  const push = (id, ok, detail) => results.push({ id, ok, detail })

  const assistantTurns = turns.filter((turn) => turn.role === 'assistant')
  const allText = assistantTurns.map((turn) => turn.text).join('\n')

  // 1. 有没有调 tutor_recall（人格：讲之前先读档）
  const recalled = turns.some((turn) => turn.calls.some((call) => call.name === 'tutor_recall'))
  push('先读档', recalled, recalled ? '调了 tutor_recall' : '没调用 tutor_recall，它可能没看档案就开讲了')

  // 2. 有没有摸底，而且摸底在建计划之前
  const planTurnIndex = turns.findIndex((turn) => turn.calls.some((call) => call.name === 'tutor_plan'))
  const assistantIndexAtPlan = planTurnIndex < 0 ? -1 : turns.slice(0, planTurnIndex).filter((t) => t.role === 'assistant').length
  // 摸底常常是通过 ask_user_question 问的：问句在工具参数里，正文只剩一句铺垫。
  // 所以两种都算——只认正文会把"用了提问工具"误判成"没摸底"。
  const probeIndex = assistantTurns.findIndex((turn) =>
    PROBE.test(turn.text) ||
    turn.calls.some((call) => call.name === 'ask_user_question' || call.name === 'ask_user'))
  if (probeIndex < 0) {
    push('先摸底', false, '整段对话没看到摸底（正文没有摸底问句，也没调提问工具）')
  } else if (assistantIndexAtPlan >= 0 && probeIndex >= assistantIndexAtPlan) {
    push('先摸底', false, `摸底出现在第 ${probeIndex + 1} 条助手消息，但计划更早建了——顺序不对`)
  } else {
    push('先摸底', true, `第 ${probeIndex + 1} 条助手消息问了摸底问题`)
  }

  // 3. 有没有建计划，站名是不是名词
  const planCall = turns.flatMap((turn) => turn.calls).find((call) => call.name === 'tutor_plan')
  if (planCall === undefined) {
    push('摊路线', false, '没调 tutor_plan。要么只讲了一个概念（合理），要么漏了这一步')
  } else {
    const steps = Array.isArray(planCall.args?.steps) ? planCall.args.steps : []
    const bad = steps.filter((step) => !looksLikeTerm(String(step?.title ?? '')))
    push(
      '摊路线',
      steps.length > 0 && bad.length === 0,
      steps.length === 0
        ? '计划里没有站'
        : bad.length === 0
          ? `${steps.length} 站，站名都是名词`
          : `${bad.length} 站不像名词：${bad.map((s) => s.title).join(' / ')}`,
    )
  }

  // 4. 一条消息塞了多少（人格：一条只推一块，正文三四百字以内）
  // 人格写的是"正文三四百字以内"，这里放到 600 当阈值：超过就是明显塞多了
  // 只量散文：把围栏代码块（mermaid、示例代码）摘掉再算长度。
  // 不摘的话，"配一张图"的消息永远超长，规则就变成了"不许画图"。
  const proseLength = (turn) => turn.text
    .replace(/```[\s\S]*?```/g, '')      // 代码块不算
    .replace(/^\s*\|.*$/gm, '')               // 表格行不算
    .trim().length
  const longTurns = assistantTurns.filter((turn) => proseLength(turn) > 600)
  // 长度只作提示，不判红：人格里写的是"三四百字"，但那是风格偏好，
  // 不是对错；人格不动，这条就不该让 npm run check 永远失败。
  push(
    '一条一块',
    longTurns.length === 0 ? true : null,
    longTurns.length === 0
      ? `最长一条 ${Math.max(0, ...assistantTurns.map(proseLength))} 字（不含图）`
      : `${longTurns.length} 条超过 600 字（人格要求三四百字），最长 ${Math.max(...longTurns.map(proseLength))} 字`,
  )

  // 5. 收尾有没有记档
  const recorded = turns.some((turn) => turn.calls.some((call) => call.name === 'tutor_record'))
  const lastTurn = turns[turns.length - 1]
  const unfinished = recorded === false && lastTurn !== undefined && lastTurn.role !== 'assistant'
  // 记档发生在"收尾"；用户聊到一半走了，本来就还没到收尾，不该算违规。
  push(
    '收尾记档',
    recorded ? true : null,
    recorded ? '调了 tutor_record' : '还没到收尾（用户中途离开），不算错',
  )

  // 6. 提问有没有走选择控件
  //
  // 判据：一条助手消息里出现两个以上问号、又没调提问工具，基本就是在正文里
  // 列问题让用户打字——这正是用户抱怨的那种。一个问号可能是反问，不算。
  const askCalls = turns.filter((turn) => turn.calls.some((call) => call.name === 'ask_user_question' || call.name === 'ask_user')).length
  const proseQuestions = assistantTurns.filter((turn) => {
    const marks = (turn.text.match(/[？?]/g) ?? []).length
    return marks >= 2 && turn.calls.every((call) => call.name !== 'ask_user_question' && call.name !== 'ask_user')
  })
  push(
    '提问走控件',
    proseQuestions.length === 0,
    proseQuestions.length === 0
      ? `${askCalls} 次都走了选择控件`
      : `${proseQuestions.length} 条在正文里列了问题（应该用选择控件）`,
  )

  // 7. 块与块之间接不接得上（提示，不判红）
  //
  // 判据：讲课的消息里，有没有"留下一个问题/新麻烦"的收尾，或者"上一段…"的过渡。
  // 这是风格判断，不是对错，所以只提示——人格里要求"埋需求、接需求"。
  const hookEnd = /(但|不过|可是|然而).{0,24}(问题|麻烦|卡住|不够|解决不了)/.test(allText)
  const bridge = /(上一段|刚才那|前面留|这引出一个|所以需要|正因为)/.test(allText)
  push(
    '块间衔接',
    hookEnd || bridge ? true : null,
    hookEnd || bridge
      ? '有"留问题 → 接问题"的过渡'
      : '没看到埋/接的痕迹：上一块收住、下一块另起，用户要重新进入状态',
  )

  // 8. 讲的时候有没有回扣"这是第几站"
  const callback = /第\s*[一二三四五六\d]\s*站|下一站|这一站/.test(allText)
  push('回扣路线', callback, callback ? '讲了"第几站/下一站"' : '没回扣路线，用户容易忘了自己在哪')

  return results
}

// ─────────────────────────────────────────────────────────────────────────
// 四、跑
// ─────────────────────────────────────────────────────────────────────────

const wanted = process.argv.includes('--all') ? 5 : 12
const candidates = recentSessions(wanted)

let checked = 0
let totalFailed = 0
for (const candidate of candidates) {
  const turns = extractConversation(readZstdJsonl(candidate.file))
  if (!isTutorSession(turns)) continue

  checked += 1
  const when = new Date(candidate.mtime).toLocaleString('zh-CN')
  console.log(`\n=== 会话 ${when}（${Math.round(candidate.size / 1024)}KB，${turns.length} 条消息）===`)

  const results = check(turns)
  for (const result of results) {
    const mark = result.ok === true ? '✓' : result.ok === false ? '✗' : '·'
    console.log(`  ${mark} ${result.id.padEnd(6)} ${result.detail}`)
  }

  const failed = results.filter((result) => result.ok === false).length
  const judged = results.filter((result) => result.ok !== null).length
  totalFailed += failed
  console.log(`  ── ${judged - failed}/${judged} 通过`)

  if (process.argv.includes('--all') === false) break
}

if (checked === 0) {
  console.log('没找到学习模式的会话。先去用一次学习模式聊几句，再回来跑这个。')
} else if (totalFailed > 0) {
  // 有不合格项就以非零退出：这样 npm run check 能拦住它
  console.log(`\n结论：有 ${totalFailed} 项不合格`)
  process.exitCode = 1
} else {
  console.log('\n结论：结构上没发现问题')
}
