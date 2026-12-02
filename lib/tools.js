/**
 * ══════════════════════════════════════════════════════════════════════════
 * 这个文件：学习模式的工具层（tutor_recall / tutor_record / tutor_ping）
 * ══════════════════════════════════════════════════════════════════════════
 *
 * ▍它为什么会存在
 * 光有"人格"，模型能讲得好，但它记不住你。你昨天说"闭包没懂"，今天开新
 * 会话，它还是白纸一张——因为每次会话都是全新的上下文，昨天的对话根本没
 * 带过来。这个文件就是来解决"跨会话记忆"的：它提供两个工具，一个负责读
 * 档案，一个负责写档案。
 *
 * ▍它为什么是"工具"，不是"自动记录"
 * 如果插件自己偷偷截取对话内容存起来，会存一堆没用的闲聊。让模型自己决定
 * "这一轮该记什么"，才是准的——因为它知道哪句是结论、哪个词是前置概念。
 * 所以这里只提供能力，由模型来调用。
 *
 * ▍它挂在哪
 * 它不是宿主插件，是「学习模式」这个 preset 里的一个子插件。也就是说：
 * 只有选了学习模式的会话，才有这三个工具；标准模式里它们不存在。
 * 挂载点在 cordis.patch.yml 里那一行 `learning-mode-tools`。
 *
 * ▍为什么一行 import 宿主包都没有
 * 踩过坑：子插件里只要有一个包解析失败（比如版本对不上、包名改名了），
 * 整个 preset 会被"激活审计"拒掉——界面上连学习模式都消失，而且
 * list_plugins 还显示它是 active，极难排查。
 * 所以这里只 import Node 自带的东西（node:fs / node:os / node:path），
 * 那些是运行时一定有的，不会解析失败。
 */

// node:fs 是 Node 自带的文件读写模块。前面加 node: 是明确告诉解析器"这是内置模块"，
// 不会被当成 npm 包去 node_modules 里找。
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
// 拿用户主目录用的（~ 在 Windows 上是 C:\Users\你的名字）
import { homedir } from 'node:os'
// 拼路径用的。为什么不自己拼字符串？因为 Windows 用 \ 而 Linux 用 /，
// path.join 会自动按平台选对的分隔符。
import { join } from 'node:path'

/** Cordis 插件名。加载器出错时报的就是这个名字，方便你认。 */
export const name = 'knowledge-tutor-tools'

/**
 * 声明"我需要工具注册表"。
 * inject 的意思是：宿主有个叫 tools 的服务，等它准备好再调我的 apply()。
 * 没写进去的服务，在 apply 里就是 undefined —— 所以用哪个服务就得声明哪个。
 */
export const inject = ['tools']

/** 档案格式的版本号。以后想改结构（比如加字段），就靠它判断要不要迁移旧文件。 */
const ARCHIVE_VERSION = 1

/**
 * 结论只允许这四种。
 * 写成常量是为了两处复用：工具参数里的 enum（告诉模型只能选这四个），
 * 和下面写档案时的校验。写死两遍容易忘改一边。
 */
const VERDICTS = ['懂了', '没懂', '练成了', '听过不了解']

// ══════════════════════════════════════════════════════════════════════════
// 一、档案存在哪、怎么读写
// ══════════════════════════════════════════════════════════════════════════

/**
 * 数据根目录。
 *
 * 优先用环境变量 DSH_HOME（DSH 自己的家目录，一般是 C:\Users\你\.dsh），
 * 拿不到就退回用户主目录 + .dsh。
 *
 * 为什么放这儿而不是插件目录里：插件目录是我们写代码的地方，将来可能被
 * 重装、被删、被 git 覆盖。用户的学习档案是他的数据，不该跟代码混在一起。
 */
function dataRoot() {
  const home = process.env.DSH_HOME
  return home !== undefined && home !== '' ? home : join(homedir(), '.dsh')
}

/**
 * 档案文件的完整路径。
 * 导出是为了测试脚本和排查问题能直接问到"你到底存哪了"。
 */
export function archivePath() {
  return join(dataRoot(), 'tutor', 'archive.json')
}

/**
 * 一份空档案的骨架。
 * concepts 是「概念 → 记录」的字典，queue 是「还没学的东西」的清单。
 */
function emptyArchive() {
  return { version: ARCHIVE_VERSION, concepts: {}, queue: [] }
}

/**
 * 读档案。
 *
 * 关键点：**任何异常都不许抛出去**。
 * 文件不存在（第一次用）、JSON 写坏了、权限不够——这几种情况都只应该表现
 * 为"档案是空的"，而不是让 tutor_recall 崩掉、进而毁掉整轮对话。
 * 所以整个函数包在 try/catch 里，出错就返回空档案。
 *
 * 读出来之后还要逐字段检查：万一是旧版本或者被手改坏了，至少保证
 * concepts 是对象、queue 是数组，不然下面用到它们的地方会崩。
 */
export function loadArchive() {
  const file = archivePath()
  try {
    if (!existsSync(file)) return emptyArchive()
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    if (typeof parsed !== 'object' || parsed === null) return emptyArchive()
    return {
      version: ARCHIVE_VERSION,
      concepts: typeof parsed.concepts === 'object' && parsed.concepts !== null ? parsed.concepts : {},
      queue: Array.isArray(parsed.queue) ? parsed.queue : [],
    }
  } catch {
    return emptyArchive()
  }
}

/**
 * 写档案。
 *
 * 为什么先写 .tmp 再改名（renameSync）：
 * 如果直接覆盖原文件，写到一半断电/崩溃，会留下半个 JSON——下次就读不出来了，
 * 用户的档案就废了。先写临时文件、写完整了再改名，改名在文件系统里是原子操作，
 * 要么成功要么没发生，不会出现"半个文件"。
 *
 * mkdirSync 的 recursive: true 意思是"目录不存在就一路建出来"，已经存在也不报错。
 */
export function saveArchive(archive) {
  const file = archivePath()
  mkdirSync(join(dataRoot(), 'tutor'), { recursive: true })
  const temp = `${file}.tmp`
  writeFileSync(temp, JSON.stringify(archive, null, 2), 'utf8')
  renameSync(temp, file)
}

/** 统一把输入洗一遍：转字符串、去首尾空格。模型给的东西不能信任，先规整。 */
function normalize(text) {
  return String(text ?? '').trim()
}

/**
 * 把 concepts 分成两桶：懂了 / 还没懂。
 *
 * 为什么要有这一步：档案里存的是一堆键值对，但模型需要的是"他懂什么、他卡在
 * 什么上"。分好桶再给它，它就不用自己遍历判断了。
 *
 * 排序按更新时间倒序（最新的在最前），因为最近聊的通常最相关。
 */
function bucket(concepts) {
  const known = []
  const unknown = []
  for (const [concept, entry] of Object.entries(concepts)) {
    const verdict = entry?.verdict
    if (verdict === '懂了' || verdict === '练成了') {
      known.push({ concept, verdict, note: entry.note ?? null, updatedAt: entry.updatedAt ?? null })
    } else {
      unknown.push({ concept, verdict: verdict ?? '未记录', note: entry.note ?? null, updatedAt: entry.updatedAt ?? null })
    }
  }
  const byTime = (a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? ''))
  known.sort(byTime)
  unknown.sort(byTime)
  return { known, unknown }
}

// ══════════════════════════════════════════════════════════════════════════
// 二、注册三个工具
// ══════════════════════════════════════════════════════════════════════════

/**
 * apply 是 Cordis 插件的入口。宿主加载这个文件后，会调用 apply(ctx) 一次。
 * ctx 是"我能用的东西"清单，比如 ctx.tools 就是工具注册表。
 */
export function apply(ctx) {
  // ────────────────────────────────────────────────────────────────────────
  // 工具一：tutor_recall —— 讲之前先读档
  // ────────────────────────────────────────────────────────────────────────
  // 为什么需要它：模型每轮都是"失忆"的。不先把档案塞给它，它就不会知道
  // 这个人上次卡在作用域、待学清单里还挂着三个词。
  ctx.tools.register({
    name: 'tutor_recall',

    /**
     * description 是写给模型看的"什么时候该用我"。
     * 它比代码本身还重要：模型会不会调用这个工具，几乎全看这段字。
     * 所以这里不是写"读取学习档案"，而是写清"讲任何概念之前先调它"。
     */
    description: [
      '读取这个用户的学习档案：他自认懂了什么、卡在什么上、待学清单里还挂着哪些没学的东西。',
      '开始讲解任何概念之前先调用它；不确定他水平的时候也调用它。',
      '档案是空的就照常摸底，不要向用户提起这个工具，也不要说"我看到你没有记录"。',
    ].join('\n'),

    /**
     * parameters 是 JSON Schema，描述"调用时要传什么"。
     * 注意 additionalProperties: false —— 告诉模型不许自己加没定义的字段，
     * 否则它可能塞一堆乱七八糟的键进来。
     */
    parameters: {
      type: 'object',
      properties: {
        topic: { type: 'string', description: '只想看某个概念时填它；留空返回全部概览。' },
      },
      additionalProperties: false,
    },

    /**
     * output 是**必填**的，少了它整行插件加载失败（sing-oncall 就栽在这）。
     * schema 描述"我返回什么"，render 决定"结果怎么显示给用户看"。
     * 这里 render 只取 text 字段，所以用户看到的是干净的一段话，
     * 而不是一整坨 JSON。
     */
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          text: { type: 'string' },
          isEmpty: { type: 'boolean' },
        },
        required: ['text', 'isEmpty'],
      },
      render: (_args, value) => [{ type: 'text', text: value.text }],
    },

    /**
     * 声明"这个工具只读，多轮同时调也安全"。
     * 宿主看到它，就可以并发执行，不用排队等。
     */
    isConcurrencySafe: () => true,

    /**
     * 真正的活儿。参数是模型填的 args，返回的对象必须符合上面的 output.schema。
     * 注意：这里返回的文字是给"模型"看的原料，模型会拿它组织成给你的话。
     */
    execute(args) {
      const archive = loadArchive()
      const topic = normalize(args?.topic)

      // 只查一个概念：直接返回那一条，模型一眼就知道该不该接着上次讲。
      if (topic !== '') {
        const hit = archive.concepts[topic]
        if (hit === undefined) {
          return { text: `档案里没有「${topic}」。这是第一次聊它，按摸底流程来。`, isEmpty: true }
        }
        return {
          text: `「${topic}」：${hit.verdict}${hit.note ? `（卡在：${hit.note}）` : ''}，记录于 ${hit.updatedAt ?? '未知时间'}。`,
          isEmpty: false,
        }
      }

      // 查全部：分桶后拼成人话。
      const { known, unknown } = bucket(archive.concepts)
      if (known.length === 0 && unknown.length === 0 && archive.queue.length === 0) {
        return { text: '档案为空。这是这个用户的第一个概念，先摸底。', isEmpty: true }
      }
      const lines = []
      if (known.length > 0) lines.push(`自认懂了：${known.map(k => k.concept).join('、')}`)
      if (unknown.length > 0) lines.push(`还没懂：${unknown.map(k => k.concept).join('、')}`)
      if (archive.queue.length > 0) lines.push(`待学清单：${archive.queue.join('、')}`)
      // 最后这句是给模型的指令，不是给用户的——防止它把档案当台词念出来。
      lines.push('不要一次把这些全倒给用户；用它决定从哪里开口。')
      return { text: lines.join('\n'), isEmpty: false }
    },
  })

  // ────────────────────────────────────────────────────────────────────────
  // 工具二：tutor_record —— 一轮结束写档
  // ────────────────────────────────────────────────────────────────────────
  ctx.tools.register({
    name: 'tutor_record',
    description: [
      '把这一轮的教学结果写进档案。一轮对话收尾时调用；用户明确表示懂了或没懂时也调用；',
      '冒出一个他需要先学的前置概念时，用 next 把它挂进待学清单。',
      '不要把"看起来不需要记"当理由跳过它 —— 不写，下次会话就是白纸。',
    ].join('\n'),
    parameters: {
      type: 'object',
      properties: {
        concept: { type: 'string', description: '本轮聊的概念。' },
        verdict: {
          type: 'string',
          enum: VERDICTS, // 枚举：模型只能从这四个里选，不能自己造词
          description: '结论：懂了 / 没懂 / 练成了 / 听过不了解。',
        },
        note: { type: 'string', description: '可选：卡在哪一句话上，或用他本人的原话。' },
        domain: {
          type: 'string',
          description: '这个属于哪个领域，两到四个字：AI / 编程 / 数学 / 物理 / 语言 / 经济 / 人文。拿不准就不填。',
        },
        next: {
          type: 'array',
          items: { type: 'string' },
          description: '可选：新冒出来的前置概念，会进待学清单。',
        },
      },
      required: ['concept', 'verdict'], // 这两个不给就不让调，模型会被宿主拦下
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          text: { type: 'string' },
          queueSize: { type: 'number' },
        },
        required: ['text', 'queueSize'],
      },
      render: (_args, value) => [{ type: 'text', text: value.text }],
    },
    execute(args) {
      const concept = normalize(args?.concept)
      const verdict = normalize(args?.verdict)

      // 参数校验：不合法就抛错。宿主会把错误回给模型，它就知道该怎么重试。
      // 这里比"悄悄存个错的"好——错的结论进了档案会一直骗人。
      if (concept === '') throw new Error('tutor_record 需要 concept')
      if (!VERDICTS.includes(verdict)) throw new Error(`verdict 只能是：${VERDICTS.join(' / ')}`)

      const archive = loadArchive()

      // 同一个概念再记一次就是覆盖——这符合直觉：结论会变，只留最新的。
      archive.concepts[concept] = {
        verdict,
        note: normalize(args?.note) || null,
        domain: normalize(args?.domain) || null,
        updatedAt: new Date().toISOString(), // ISO 时间，排序和显示都方便
      }

      const incoming = Array.isArray(args?.next) ? args.next.map(normalize).filter(Boolean) : []

      // 已经学会了的东西，不该继续挂在待学清单里——不然清单只会变长。
      if (verdict === '懂了' || verdict === '练成了') {
        archive.queue = archive.queue.filter(item => item !== concept)
      }
      // 新出现的概念加进队列，重复的不加。
      for (const item of incoming) {
        if (!archive.queue.includes(item)) archive.queue.push(item)
      }

      saveArchive(archive)
      const tail = incoming.length > 0 ? `，新增待学：${incoming.join('、')}` : ''
      return {
        text: `已记录「${concept}」：${verdict}${tail}。待学清单现在有 ${archive.queue.length} 项。`,
        queueSize: archive.queue.length,
      }
    },
  })

  // ────────────────────────────────────────────────────────────────────────
  // 工具三：tutor_ping —— 探活
  // ────────────────────────────────────────────────────────────────────────
  // 为什么留一个"没用"的工具：排查问题时，能一句话确认"工具层挂上了没有、
  // 档案在哪个路径、里面几个条目"。没有它，就只能靠翻会话日志解压。
  ctx.tools.register({
    name: 'tutor_ping',
    description: '探活。确认学习模式的工具层是否挂上、档案文件在哪。只在排查问题时用，正常对话不要调。',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          text: { type: 'string' },
          archive: { type: 'string' },
          concepts: { type: 'number' },
          queue: { type: 'number' },
        },
        required: ['text', 'archive', 'concepts', 'queue'],
      },
      render: (_args, value) => [{ type: 'text', text: value.text }],
    },
    isConcurrencySafe: () => true,
    execute() {
      const archive = loadArchive()
      const concepts = Object.keys(archive.concepts).length
      return {
        text: `工具层在。档案：${archivePath()}（${concepts} 个概念，${archive.queue.length} 项待学）`,
        archive: archivePath(),
        concepts,
        queue: archive.queue.length,
      }
    },
  })
}
