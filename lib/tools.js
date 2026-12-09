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
// 档案读写统一走 store.js —— 那里是宿主和工具共用的一份，别在这儿再抄一遍。
import { VERDICTS, archivePath, consumeNoteRequest, ensureTopicIn, markPlanStepDoneIn, markReviewedIn, readArchive as loadArchive, writeArchive as saveArchive, writeNote, writePlanIn } from './store.js'

/**
 * Cordis 插件名。加载器出错时报的就是这个名字，方便你认。
 *
 * ⚠ 别删它和下面的 inject——2026-12-03 那次重构把这两行跟旧的存储代码
 * 一起删掉了，结果宿主报 "cannot get property tools without inject"，
 * 整组 preset 被激活审计拒掉：选择器里学习模式直接消失，
 * 而 list_plugins 里那一行还显示 active，极难查。
 * test/tools.test.mjs 现在有一条专门盯着它们。
 */
export const name = 'knowledge-tutor-tools'

/**
 * 声明"我需要工具注册表"。
 * 宿主要先把 tools 服务准备好才会调 apply()；没声明的话，
 * apply 里访问 ctx.tools 会直接抛 "cannot get property tools without inject"。
 */
export const inject = ['tools']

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
        // 必填。为什么：可选的时候模型八成不填，面板按领域分组就全落到「未分类」。
        // 可选：这次是"复习"而不是"第一次学"
        reviewed: {
          type: 'boolean',
          description: '如果用户是在复习已经学过的内容（而不是第一次学），传 true。会让下次提醒往后推。',
        },
        domain: {
          type: 'string',
          description: '属于哪个领域，两到四个字，从这几个里挑：AI / 编程 / 数学 / 物理 / 语言 / 经济 / 人文。都不合适就自己起一个简短的。',
        },
        next: {
          type: 'array',
          items: { type: 'string' },
          description: '可选：新冒出来的前置概念，会进待学清单。',
        },
      },
      required: ['concept', 'verdict', 'domain'], // 这两个不给就不让调，模型会被宿主拦下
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
    execute(args, exec) {
      // 会话 id：用于面板里"跳回上次学这个的那轮对话"。拿不到就留空，不报错。
      const sessionId = (() => {
        try {
          const id = exec?.agent?.session?.id
          return typeof id === 'string' && id !== '' ? id : null
        } catch {
          return null
        }
      })()
      const concept = normalize(args?.concept)
      const verdict = normalize(args?.verdict)

      // 参数校验：不合法就抛错。宿主会把错误回给模型，它就知道该怎么重试。
      // 这里比"悄悄存个错的"好——错的结论进了档案会一直骗人。
      if (concept === '') throw new Error('tutor_record 需要 concept')
      if (!VERDICTS.includes(verdict)) throw new Error(`verdict 只能是：${VERDICTS.join(' / ')}`)

      const archive = loadArchive()

      // 同一个概念再记一次就是覆盖——这符合直觉：结论会变，只留最新的。
      // 保留原来的会话 id（这次记录可能来自另一轮，但我们想记住"最初学它"的地方）
      const previousSession = archive.concepts[concept]?.sessionId
      archive.concepts[concept] = {
        verdict,
        note: normalize(args?.note) || null,
        domain: normalize(args?.domain) || null,
        updatedAt: new Date().toISOString(),
        sessionId: previousSession ?? sessionId,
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

      // 先在内存里打完勾，再一次性写盘 —— 原来这里是"写完再让另一个函数读改写"，
      // 一次记录两次写盘，多一次写坏的机会。
      // 复习过一轮：把提醒往后退，结论仍然以这次为准
      if (args?.reviewed === true) markReviewedIn(archive, concept)
      markPlanStepDoneIn(archive, concept)
      saveArchive(archive)
      const tail = incoming.length > 0 ? `，新增待学：${incoming.join('、')}` : ''
      return {
        text: `已记录「${concept}」：${verdict}${tail}。待学清单现在有 ${archive.queue.length} 项。`,
        queueSize: archive.queue.length,
      }
    },
  })

  // ────────────────────────────────────────────────────────────────────────
  // 工具三：tutor_note —— 把这一轮讲的东西整理成笔记
  // ────────────────────────────────────────────────────────────────────────
  // 为什么单独一个工具：讲完就忘是常态，而"他问过什么"只有你看得到——
  // 面板只能从档案拼骨架，拼不出课堂上的提问。所以笔记由你在对话里写。
  ctx.tools.register({
    name: 'tutor_note',
    description: [
      '把这一段学的东西整理成一份笔记，存进档案，用户以后能在面板里看。',
      '用户说"记个笔记/总结一下"，或者一站讲完他明显有收获时，主动写一份。',
      '笔记里要有：讲清了哪几点、他问过的问题、踩过的坑。用 markdown，别写空话。',
    ].join('\n'),
    parameters: {
      type: 'object',
      properties: {
        concept: {
          type: 'string',
          description: '笔记属于哪个概念：必须用用户指名的那个概念原字（跟计划里的站名、档案里的概念名一致）。'
            + '不要因为整轮课叫别的名字就写成那个名字——笔记挂在错的概念下，用户就找不到了。',
        },
        markdown: { type: 'string', description: '笔记正文，markdown。分小节，写具体的，不写"掌握了基本概念"这种空话' },
      },
      required: ['concept', 'markdown'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { text: { type: 'string' }, length: { type: 'number' } },
        required: ['text', 'length'],
      },
      render: (_args, value) => [{ type: 'text', text: value.text }],
    },
    execute(args) {
      const concept = normalize(args?.concept)
      const markdown = typeof args?.markdown === 'string' ? args.markdown.trim() : ''
      if (concept === '') throw new Error('tutor_note 需要 concept')
      if (markdown === '') throw new Error('tutor_note 的 markdown 不能为空')

      // 先看有没有"用户从面板点了某个概念"的待归档请求。
      // 有就以它为准——模型写成什么名字都不影响最终归到用户点的那条。
      const pinned = consumeNoteRequest()
      const target = pinned !== null && pinned !== '' ? pinned : concept
      writeNote(target, markdown, 'model')

      const remapped = target !== concept
      return {
        text: remapped
          ? `笔记已存：记在「${target}」下（用户从面板点的就是这个）${markdown.length} 字。`
          : `笔记已存：「${target}」${markdown.length} 字。用户可以在面板的「笔记」页里看和导出。`,
        length: markdown.length,
      }
    },
  })

  // ────────────────────────────────────────────────────────────────────────
  // 工具三：tutor_plan —— 开讲前先把路线和"为什么学"摊开
  // ────────────────────────────────────────────────────────────────────────
  // 为什么需要它：用户最常问的一句话是"我为什么要学这些基础"。等他问出口时，
  // 人已经在怀疑自己被拖进基础题了。所以开讲前先给一张表：走哪几站、每站为了什么。
  ctx.tools.register({
    name: 'tutor_plan',
    description: [
      '开讲之前，把这一趟要经过的几站列出来，每站写清"为什么要学它"。',
      '用户最常问的就是"我为什么要学这些"——提前摊开，他随时知道自己走到第几站、这一步为了什么。',
      '一个概念写一份计划；路线变了就再调一次覆盖。写完在聊天里用一张表格展示给他看。',
    ].join('\n'),
    parameters: {
      type: 'object',
      properties: {
        concept: { type: 'string', description: '这趟要学的东西（比如"写一个 agent"或"python 入门"）' },
        steps: {
          type: 'array',
          description: '按顺序的几站，三到六站为宜；每一站都要能说清"学完能干嘛"',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string', description: '这一站的名字，尽量短' },
              why: { type: 'string', description: '为什么要先学它、学完能拿来干什么，一句话' },
            },
            required: ['title', 'why'],
            additionalProperties: false,
          },
        },
      },
      required: ['concept', 'steps'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          text: { type: 'string' },
          count: { type: 'number' },
        },
        required: ['text', 'count'],
      },
      render: (_args, value) => [{ type: 'text', text: value.text }],
    },
    execute(args) {
      const concept = normalize(args?.concept)
      const steps = Array.isArray(args?.steps) ? args.steps : []
      if (concept === '') throw new Error('tutor_plan 需要 concept')
      if (steps.length === 0) throw new Error('tutor_plan 至少给一站')

      // 计划 + 主题记录在内存里一起改，最后只写一次盘
      const archive = loadArchive()
      const plan = writePlanIn(archive, concept, steps)
      // 开讲就建一条主题记录，别等收尾——面板要立刻看得见"我在学这个"
      ensureTopicIn(archive, concept)
      saveArchive(archive)
      return {
        text: `计划已记下：「${concept}」共 ${plan.steps.length} 站。现在按顺序讲第一站，讲完回扣一句"这是第几站"。`,
        count: plan.steps.length,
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
