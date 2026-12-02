/**
 * 数据层：跟宿主那条 /tutor/api/archive 打交道，外加几个纯函数。
 *
 * 为什么把"拉数据"和"分组"放一个文件：它们都只跟数据有关，跟界面长什么样无关。
 * 组件只管拿到整理好的数据往屏幕上摆，不碰网络、不碰字段口径。
 */

/** 一个概念在档案里的样子（对应 lib/tools.js 写进去的结构）。 */
export interface ConceptEntry {
  /** 懂了 / 没懂 / 练成了 / 听过不了解 */
  verdict: string
  /** 卡在哪一句话上，可能是空的 */
  note?: string | null
  /** 领域：AI / 编程 / 数学…；老数据没有这个字段 */
  domain?: string | null
  /** ISO 时间 */
  updatedAt?: string | null
}

/** 整份档案。 */
export interface Archive {
  version: number
  concepts: Record<string, ConceptEntry>
  queue: string[]
}

/** 宿主接口返回的东西：档案 + 它在磁盘上的路径。 */
export interface ArchivePayload {
  archive: Archive
  path: string
}

/** 界面用的统一条目：概念和"待学项"长得不一样，先归一化再喂给组件。 */
export interface Item {
  name: string
  verdict: string
  note: string | null
  domain: string
  updatedAt: string | null
  /** 是"还没学"（在待学清单里）还是"学过但没懂" */
  kind: 'todo' | 'concept'
}

/** 领域显示顺序。不在这儿的排后面，未分类垫底。 */
export const DOMAIN_ORDER = ['AI', '编程', '数学', '物理', '语言', '经济', '人文', '未分类']

/** 一批条目按领域分组，返回 [领域, 条目[]][]。 */
export function groupByDomain(items: Item[]): Array<[string, Item[]]> {
  const groups = new Map<string, Item[]>()
  for (const item of items) {
    const key = item.domain && item.domain.trim() !== '' ? item.domain : '未分类'
    const bucket = groups.get(key)
    if (bucket) bucket.push(item)
    else groups.set(key, [item])
  }
  const rank = (domain: string): number => {
    const index = DOMAIN_ORDER.indexOf(domain)
    return index < 0 ? DOMAIN_ORDER.length : index
  }
  return [...groups.entries()].sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]))
}

/** 把档案拆成界面要的四样东西。 */
export function splitArchive(archive: Archive): {
  known: Item[]
  unknown: Item[]
  queue: Item[]
  total: number
} {
  const known: Item[] = []
  const unknown: Item[] = []

  for (const [name, entry] of Object.entries(archive.concepts ?? {})) {
    const verdict = entry?.verdict ?? '未记录'
    const item: Item = {
      name,
      verdict,
      note: entry?.note ?? null,
      domain: entry?.domain ?? '未分类',
      updatedAt: entry?.updatedAt ?? null,
      kind: 'concept',
    }
    if (verdict === '懂了' || verdict === '练成了') known.push(item)
    else unknown.push(item)
  }

  const queue: Item[] = (archive.queue ?? []).map((name) => ({
    name,
    verdict: '待学',
    note: null,
    domain: '未分类',
    updatedAt: null,
    kind: 'todo',
  }))

  return { known, unknown, queue, total: known.length + unknown.length }
}

/**
 * 拉档案。
 *
 * 为什么用 GET：只读，不用带 body；宿主那条路由两种都收。
 * 为什么错误要自己抛：调用方要知道"是网络失败还是接口说失败"，
 * 不然界面上只能显示一句没用的"出错了"。
 */
export async function fetchArchive(): Promise<ArchivePayload> {
  const response = await fetch('/tutor/api/archive', { method: 'GET' })
  const body = (await response.json()) as
    | { ok: true; value: ArchivePayload }
    | { ok: false; error?: { code?: string; message?: string } }

  if (body.ok !== true) {
    const reason = body.error?.message ?? body.error?.code ?? '接口返回失败'
    throw new Error(reason)
  }
  return body.value
}
