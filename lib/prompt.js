/**
 * ══════════════════════════════════════════════════════════════════════════
 * 这个文件：把「学习模式」的系统提示词收窄到只剩人格，并且从 persona.md 读
 * ══════════════════════════════════════════════════════════════════════════
 *
 * ▍它为什么会存在
 * 建一个 preset 不等于建了一个"干净的新模式"。宿主会把一整套标准提示词
 * （身份段、工作台描述、工具指引、文件引用规则……）一起装进来——那些段落
 * 描述的是标准模式的全套能力。于是出现过很荒唐的一幕：学习模式里根本没有
 * 终端，但模型一本正经地说"我能帮你跑命令、改文件"。
 *
 * 人格里写一百句"你没有终端"也压不住外面那层包装。这个文件就是在装配的
 * 最后一步把它们拦掉：只放行人格那一段。
 *
 * ▍第二个职责：让人格可以不重启就改
 * 人格原来写死在 cordis.patch.yml 里，改一个字就要重启整个 DSH——一晚上
 * 重启了七八次，全是为了改几句话。现在人格是 persona.md 这个纯文本文件，
 * 这个文件在每次装配提示词时读一遍（带缓存），所以改完下一句话就生效。
 *
 * ▍做法是抄的，不是发明的
 * 参考实现是 @linxin666/dsh-liangshen 里的 presets/liangshen/minimal-prompt.mjs。
 * 它干的是同一件事（把提示词收窄到人格），只是它绑了自己那套工具目录。
 * 我们只留"收窄 + 读盘"这两件，其余全部砍掉。
 */

// 读文件用。注意这里 import 的是 node:fs —— Node 自带模块，不会被当成
// npm 包去 node_modules 里找，所以不会出现"包解析失败"那种事故。
import { readFileSync, statSync } from 'node:fs'
// 把 import.meta.url（一个 file:// 开头的 URL）翻译成本机路径，好用来拼文件位置。
import { fileURLToPath } from 'node:url'
import { readConfig, renderConfigBlock } from './store.js'

/** Cordis 插件名，加载器报错时显示这个。 */
export const name = 'knowledge-tutor-prompt'

/**
 * 声明依赖：等宿主的提示词服务就绪再调 apply。
 * 少了它，apply 里拿到的 ctx 上可能根本没有 on 这个方法。
 */
export const inject = ['systemPrompt']

/**
 * 承载人格的段名。
 *
 * 为什么有三个：`@deepseek-ai/dsh-persona` 注册的是 deployment:persona-prefix，
 * 另外两个是旧版宿主的叫法。留着它们几乎不花钱，但能在换版本时少踩一次坑。
 * "新的在前"只是习惯，真正的匹配是遍历这个数组。
 */
const PERSONA_SECTION_NAMES = ['deployment:persona-prefix', 'deployment:persona', 'persona']

/**
 * 计划模式的策略段。
 * 我们没挂 plan-mode，所以正常情况下它不存在；留着是为了万一将来挂了，
 * 收窄时不会把它的规则也一起砍掉。
 */
const PLAN_POLICY_SECTION_NAME = 'plan:policy'

/**
 * 追加到人格末尾的那一行工作目录。
 *
 * 为什么要它：收窄之后提示词里只剩人格，模型不知道自己在哪个目录干活。
 * 这一行是唯一需要告诉它的环境事实。
 * 前面用两个换行，是为了跟人格正文分开，读起来不粘在一起。
 */
const WORKSPACE_LINE_PREFIX = '\n\nYour working directory is '

/**
 * persona.md 的绝对路径。
 *
 * import.meta.url 是"当前这个文件"的地址；new URL('../persona.md', ...) 表示
 * "往上退一级、再取 persona.md"。因为我们这个文件在 lib/ 里，退一级正好是
 * 项目根目录。
 */
const PERSONA_FILE = fileURLToPath(new URL('../persona.md', import.meta.url))

/**
 * 缓存。
 *
 * 每次装配都读一次磁盘太浪费（一轮对话要装配好几次）。所以记住上次读到的
 * 文件时间（mtimeMs）和大小（size），两个都没变就说明文件没动过，直接用缓存。
 * 只要改了 persona.md，时间戳一定变，就会重新读——这就是"改完立刻生效"的原理。
 */
let cache = { mtimeMs: -1, size: -1, text: null }

/**
 * 读 persona.md。
 *
 * 读不到或内容为空时返回 null——这不是错误，是一种正常状态：调用方会退回
 * cordis.patch.yml 里那句兜底人格。宁可人格不完整，也不能让会话没有提示词。
 */
function readPersona() {
  try {
    const stat = statSync(PERSONA_FILE)
    // 时间戳和大小都没变 → 文件没动过，直接用缓存
    if (stat.mtimeMs === cache.mtimeMs && stat.size === cache.size) return cache.text
    const text = readFileSync(PERSONA_FILE, 'utf8').trim()
    cache = { mtimeMs: stat.mtimeMs, size: stat.size, text: text === '' ? null : text }
    return cache.text
  } catch {
    return null
  }
}

/**
 * apply：注册那个"装配时动手"的钩子。
 *
 * config 来自 cordis.patch.yml 里这一行的 config 字段，目前只有一个开关：
 * keepPlanPolicy（默认 true，表示计划模式那段规则要留着）。
 */
export function apply(ctx, config) {
  const keepPlanPolicy = config?.keepPlanPolicy !== false

  /** 只警告一次，避免每轮提示词都刷一行日志。 */
  let warned = false

  /**
   * 核心钩子：system-prompt/assemble。
   *
   * 宿主每轮要发给模型之前，会把系统提示词"装配"出来——也就是把各个插件
   * 注册的段落（persona、identity、tools、workspace……）拼成一个数组。
   * 这个事件让我们能在拼完之后、发出去之前动手改。
   *
   * 参数说明：
   *   _assembly —— 这次装配本身（我们不用）
   *   context   —— 上下文，能拿到 agent、session、cwd 这些
   *   next      —— 调用它才会拿到宿主拼好的结果。**必须先 await next()**，
   *                然后返回一个（可能被我们改过的）新结果。
   */
  ctx.on('system-prompt/assemble', async (_assembly, context, next) => {
    const assembled = await next()

    // 万一这版宿主给的不是数组，原样还回去——别在别人的数据结构上猜。
    if (!Array.isArray(assembled?.sections)) return assembled

    // 要放行的段名清单
    const keep = new Set([
      ...PERSONA_SECTION_NAMES,
      ...(keepPlanPolicy ? [PLAN_POLICY_SECTION_NAME] : []),
    ])

    // 过滤：只留下清单里的段，其余（身份段、工具指引、工作台描述……）全丢
    const kept = assembled.sections.filter(section => keep.has(section?.name))

    /**
     * 安全阀一：如果一段都没匹配上，说明这版宿主的段名变了。
     * 这时候**绝对不能**返回空 sections —— 那等于让模型在没有任何指令的
     * 情况下说话，表现会很怪。所以原样返回（等于这次没收到窄），并记一条
     * 警告，方便以后排查。
     */
    if (kept.length === 0) {
      if (!warned) {
        warned = true
        try {
          ctx.logger?.warn?.(`${name}: 没匹配到人格段，保留原提示词（现有段：${assembled.sections.map(s => s?.name).join(', ')}）`)
        } catch { /* 日志服务不可用也绝不能影响会话 */ }
      }
      return assembled
    }

    // 读人格文件（可能命中缓存）
    const fileText = readPersona()
    const cwd = context?.agent?.session?.header?.cwd

    /**
     * 把人格段的文本换成 persona.md 的内容。
     * 文件读不到（fileText === null）就保留原来的 prefix —— 安全阀二。
     */
    let sections = kept.map(section => {
      if (!PERSONA_SECTION_NAMES.includes(section?.name)) return section
      if (fileText === null || typeof section?.text !== 'string') return section
      // 人格是开发者写的"怎么讲"，配置是用户的"这一轮怎么讲"。
      // 拼在末尾而不是改人格文件，这样以后升级人格不会覆盖用户配置。
      const settings = renderConfigBlock(readConfig())
      return { ...section, text: fileText + '\n\n' + settings }
    })

    // 找到人格段，在末尾补上工作目录那一行
    const persona = sections.find(section =>
      PERSONA_SECTION_NAMES.includes(section?.name) && typeof section?.text === 'string')

    if (persona !== undefined && typeof cwd === 'string' && cwd.length > 0) {
      const line = `${WORKSPACE_LINE_PREFIX}${cwd}.`
      // 幂等：人格里已经有这一行了（比如上一轮加过），就不再重复加
      if (!persona.text.includes(line)) {
        sections = sections.map(section => section === persona
          ? { ...section, text: `${section.text}${line}` }
          : section)
      }
    }

    return { ...assembled, sections }
  })
}
