/**
 * ══════════════════════════════════════════════════════════════════════════
 * 这个文件：浏览器半边（界面 + mermaid 渲染）
 * ══════════════════════════════════════════════════════════════════════════
 *
 * ▍它为什么会存在
 * 三件事：
 *   1. 左栏一个图标入口，点开占满主区域，看学习档案（导航栏 + 四个页签）
 *   2. 把模型输出的 mermaid 代码块画成图（宿主那个绘图插件换了皮肤就不认了）
 *   3. 顺手在设置页里也挂一份同样的面板
 *
 * ▍为什么不用 Vue
 * 试过了，技术上可行但没必要。宿主的插槽只吃 React 组件，Vue 必须塞进一个壳，
 * 结果就是两套 UI 运行时共存、多一个构建步骤、多 120KB 产物，每次改界面还得
 * 重新 build —— 而 React 里这套界面同样能做，改完刷新就生效。
 * 那次尝试的产物留在 experiments/vue-panel/ 里，能跑，但不再是主线。
 *
 * ▍这份文件为什么长得怪（window.__ModuleLoader__.load）
 * 它必须是宿主模块加载器要求的格式：交出 { id, factory }，宿主稍后调用
 * factory 并把 require 递进来。require('react') 拿到的就是宿主那份 React。
 *
 * ▍三条硬规矩
 * 1. 必须用这个壳，不能写 export default
 * 2. 只能 require 宿主给的包（react），不 import 别的
 * 3. 所有钩子都包 try/catch —— 面板挂了不能拖累对话
 */
window.__ModuleLoader__.load({
  id: 'dsh-plugin-knowledge-tutor',

  factory: (require) => {
    const react = require('react')
    const h = react.createElement

    // ══════════════════════════════════════════════════════════════════════
    // 一、样式
    // ══════════════════════════════════════════════════════════════════════

    /**
     * 全部用宿主的设计变量（--dsw-...），这样深浅色主题切换不会错乱。
     * 类名统一 kt- 前缀，避免跟别的插件撞。
     */
    const CSS = [
      '.kt-tutor{max-width:780px;margin:0 auto;padding:28px 24px 48px;font-size:13px;color:var(--dsw-alias-label-primary,#1a1d23)}',
      '.kt-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;margin-bottom:20px}',
      '.kt-title{margin:0;font-size:18px;font-weight:600;letter-spacing:-.01em}',
      '.kt-sub{margin:5px 0 0;font-size:12px;color:var(--dsw-alias-label-tertiary,#8b93a1)}',
      '.kt-refresh{height:30px;padding:0 14px;border-radius:9px;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.1));background:var(--dsw-alias-bg-module-platform,#fff);color:var(--dsw-alias-label-primary,#1a1d23);font:inherit;font-size:12px;cursor:pointer;transition:background .15s ease}',
      '.kt-refresh:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.08))}',
      '.kt-refresh:disabled{opacity:.55;cursor:default}',
      '.kt-nav{display:flex;gap:4px;margin-bottom:22px;border-bottom:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.08))}',
      '.kt-tab{position:relative;padding:0 14px 11px;border:0;background:none;font:inherit;font-size:13px;color:var(--dsw-alias-label-tertiary,#8b93a1);cursor:pointer;transition:color .15s ease}',
      '.kt-tab:hover{color:var(--dsw-alias-label-primary,#1a1d23)}',
      '.kt-tab[data-active="true"]{color:var(--dsw-alias-label-primary,#1a1d23);font-weight:600}',
      '.kt-tab::after{content:"";position:absolute;left:10px;right:10px;bottom:-1px;height:2px;border-radius:2px;background:var(--dsw-alias-state-business-primary,#4b7bec);transform:scaleX(0);transform-origin:center;transition:transform .18s ease}',
      '.kt-tab[data-active="true"]::after{transform:scaleX(1)}',
      '.kt-badge{margin-left:5px;padding:1px 6px;border-radius:999px;font-size:10px;font-weight:500;background:rgba(127,127,127,.13);color:var(--dsw-alias-label-tertiary,#8b93a1)}',
      '.kt-state{margin:0;padding:56px 20px;text-align:center;font-size:13px;color:var(--dsw-alias-label-tertiary,#8b93a1)}',
      '.kt-error{display:flex;flex-direction:column;align-items:center;gap:12px;color:var(--dsw-alias-label-secondary,#5b6472)}',
      '.kt-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}',
      '.kt-stat{padding:16px 18px;border-radius:14px;background:var(--dsw-alias-bg-module-platform,#fff);border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.07))}',
      '.kt-num{font-size:26px;font-weight:600;line-height:1.1;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-primary,#1a1d23)}',
      '.kt-unit{margin-left:2px;font-size:14px;font-weight:500;opacity:.55}',
      '.kt-cap{margin-top:6px;font-size:12px;color:var(--dsw-alias-label-tertiary,#8b93a1)}',
      '.kt-bar{height:6px;border-radius:999px;overflow:hidden;background:rgba(127,127,127,.16)}',
      '.kt-bar-fill{height:100%;border-radius:999px;background:var(--dsw-alias-state-business-primary,#4b7bec);transition:width .35s cubic-bezier(.4,0,.2,1)}',
      '.kt-block-title{margin:0 0 10px;font-size:12px;font-weight:600;letter-spacing:.04em;color:var(--dsw-alias-label-secondary,#5b6472)}',
      '.kt-list{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:1px;border-radius:12px;overflow:hidden;background:var(--dsw-alias-border-l2,rgba(0,0,0,.06))}',
      '.kt-row{display:flex;align-items:baseline;gap:10px;padding:11px 14px;background:var(--dsw-alias-bg-module-platform,#fff);transition:background .15s ease}',
      '.kt-row:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.07))}',
      '.kt-arrow{flex:none;color:var(--dsw-alias-state-business-primary,#4b7bec)}',
      '.kt-dot{flex:none;align-self:center;width:7px;height:7px;border-radius:50%}',
      '.kt-dot-ok{background:#2fb344}',
      '.kt-dot-bad{background:#e5534b}',
      '.kt-dot-todo{background:#8ab4f8}',
      '.kt-dot-idle{background:#c0c4cc}',
      '.kt-name{flex:none;max-width:60%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-primary,#1a1d23)}',
      '.kt-note{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;color:var(--dsw-alias-label-tertiary,#8b93a1)}',
      '.kt-group-title{display:flex;align-items:center;gap:8px;margin:0 0 8px;font-size:12px;font-weight:600;letter-spacing:.04em;color:var(--dsw-alias-label-secondary,#5b6472)}',
      '.kt-group{margin-bottom:20px}',
      '.kt-empty{padding:28px 0;text-align:center;font-size:13px;color:var(--dsw-alias-label-tertiary,#8b93a1)}',
      '.kt-card{padding:16px 18px;border-radius:14px;background:var(--dsw-alias-bg-module-platform,#fff);border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.07));margin-bottom:14px}',
      '.kt-path{margin:0 0 8px;font-family:var(--ds-font-family-code,ui-monospace,monospace);font-size:11px;line-height:18px;word-break:break-all;color:var(--dsw-alias-label-primary,#1a1d23)}',
      '.kt-hint{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary,#8b93a1)}',
      '.kt-item{display:flex;align-items:center;gap:10px;font-size:13px;color:var(--dsw-alias-label-secondary,#5b6472);margin-top:9px}',
      '.kt-switch{flex:none;width:26px;height:15px;border-radius:999px;background:rgba(127,127,127,.22);opacity:.6}',
      '.kt-tag{display:inline-block;margin-left:8px;padding:1px 7px;border-radius:999px;font-size:10px;font-weight:500;background:rgba(127,127,127,.12);color:var(--dsw-alias-label-tertiary,#8b93a1)}',
      '.kt-diagram{margin:8px 0;padding:8px;border-radius:8px;background:rgba(127,127,127,.06);overflow-x:auto}',
      '.kt-diagram svg{max-width:100%;height:auto;display:block;margin:0 auto}',
    ].join('\n')

    /** 插样式；先看插过没有，避免重复。 */
    function injectCss() {
      if (document.querySelector('style[data-plugin="dsh-plugin-knowledge-tutor"]') !== null) return
      const tag = document.createElement('style')
      tag.dataset.plugin = 'dsh-plugin-knowledge-tutor'
      tag.textContent = CSS
      document.head.appendChild(tag)
    }

    // ══════════════════════════════════════════════════════════════════════
    // 二、数据整理（纯函数，跟界面无关）
    // ══════════════════════════════════════════════════════════════════════

    /** 领域显示顺序。不在这儿的排后面，未分类垫底。 */
    const DOMAIN_ORDER = ['AI', '编程', '数学', '物理', '语言', '经济', '人文', '未分类']

    /** 按领域分组，返回 [[领域, 条目[]], …]。 */
    function groupByDomain(items) {
      const groups = new Map()
      for (const item of items) {
        const key = item.domain && item.domain.trim() !== '' ? item.domain : '未分类'
        const bucket = groups.get(key)
        if (bucket) bucket.push(item)
        else groups.set(key, [item])
      }
      const rank = (domain) => {
        const index = DOMAIN_ORDER.indexOf(domain)
        return index < 0 ? DOMAIN_ORDER.length : index
      }
      return [...groups.entries()].sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]))
    }

    /** 把档案拆成界面要用的四样东西。 */
    function splitArchive(archive) {
      const known = []
      const unknown = []
      for (const [name, entry] of Object.entries(archive.concepts ?? {})) {
        const verdict = entry?.verdict ?? '未记录'
        const item = {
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
      const queue = (archive.queue ?? []).map((name) => ({
        name, verdict: '待学', note: null, domain: '未分类', updatedAt: null, kind: 'todo',
      }))
      return { known, unknown, queue, total: known.length + unknown.length }
    }

    /** 状态点对应的类名。 */
    function dotClass(item) {
      if (item.verdict === '懂了' || item.verdict === '练成了') return 'kt-dot kt-dot-ok'
      if (item.verdict === '没懂') return 'kt-dot kt-dot-bad'
      if (item.kind === 'todo') return 'kt-dot kt-dot-todo'
      return 'kt-dot kt-dot-idle'
    }

    // ══════════════════════════════════════════════════════════════════════
    // 三、界面组件
    // ══════════════════════════════════════════════════════════════════════

    /** 概览页：三块数字 + 进度条 + 接下来学什么。 */
    function Overview({ known, unknown, queue, total }) {
      const percent = total === 0 ? 0 : Math.round((known.length / total) * 100)
      // 先列"已经开始但没懂"的，再补待学清单；最多三条，多了不叫建议
      const next = [...unknown.slice(0, 2), ...queue].slice(0, 3)

      if (total === 0 && queue.length === 0) {
        return h('p', { className: 'kt-empty' },
          '档案还是空的。', h('br'), '去「学习模式」里问一个你真不懂的概念，它会把结论记到这儿。')
      }

      return h('div', null,
        h('div', { className: 'kt-stats' },
          h('div', { className: 'kt-stat' },
            h('div', { className: 'kt-num' }, String(known.length)),
            h('div', { className: 'kt-cap' }, '已掌握')),
          h('div', { className: 'kt-stat' },
            h('div', { className: 'kt-num' }, String(unknown.length + queue.length)),
            h('div', { className: 'kt-cap' }, '还没学会')),
          h('div', { className: 'kt-stat' },
            h('div', { className: 'kt-num' }, String(percent), h('span', { className: 'kt-unit' }, '%')),
            h('div', { className: 'kt-cap' }, '完成度')),
        ),

        h('div', { className: 'kt-bar', style: { marginTop: '18px' } },
          h('div', { className: 'kt-bar-fill', style: { width: percent + '%' } })),

        next.length > 0
          ? h('div', { style: { marginTop: '24px' } },
            h('h3', { className: 'kt-block-title' }, '接下来学'),
            h('ul', { className: 'kt-list' },
              next.map((item) => h('li', { className: 'kt-row', key: item.name },
                h('span', { className: 'kt-arrow' }, '›'),
                h('span', { className: 'kt-name' }, item.name),
                h('span', { className: 'kt-note' },
                  item.note ?? (item.kind === 'todo' ? '在待学清单里' : item.verdict)),
              )),
            ))
          : null,
      )
    }

    /** 一组概念（按领域分组后的一坨）。待学页和已学页共用。 */
    function ConceptGroups({ groups, empty }) {
      if (groups.length === 0) return h('p', { className: 'kt-empty' }, empty)
      return h('div', null,
        groups.map(([domain, items]) => h('section', { className: 'kt-group', key: domain },
          h('h3', { className: 'kt-group-title' }, domain, h('span', { className: 'kt-badge' }, String(items.length))),
          h('ul', { className: 'kt-list' },
            items.map((item) => h('li', { className: 'kt-row', key: item.name },
              h('span', { className: dotClass(item) }),
              h('span', { className: 'kt-name' }, item.name),
              h('span', { className: 'kt-note' },
                item.note ?? (item.kind === 'todo' ? '还没开始' : item.verdict)),
            )),
          ),
        )),
      )
    }

    /** 设置页 —— 现在是预告。开关是禁用的，不做假开关。 */
    function Settings({ path }) {
      const planned = [
        { group: '讲法', items: ['语气：平和 / 温和', '比喻：卡住才用 / 常举例', '一条消息推进一层 / 两层', '讲完提议出题'] },
        { group: '行为', items: ['讲之前先读档', '动手前先问"我来还是你来"', '允许自动记档'] },
        { group: '档案', items: ['导出 archive.json', '重置（二次确认）'] },
      ]
      return h('div', null,
        h('div', { className: 'kt-card' },
          h('h3', { className: 'kt-block-title' }, '档案位置'),
          h('p', { className: 'kt-path' }, path || '（还没读到）'),
          h('p', { className: 'kt-hint' }, '这是纯本地文件，不上传。删掉它就等于重置。')),
        planned.map((block) => h('div', { className: 'kt-card', key: block.group },
          h('h3', { className: 'kt-block-title' }, block.group, h('span', { className: 'kt-tag' }, 'P1')),
          block.items.map((item) => h('div', { className: 'kt-item', key: item },
            h('span', { className: 'kt-switch' }),
            h('span', null, item))),
        )),
      )
    }

    /**
     * 面板外壳：标题 + 导航栏 + 内容区。
     * 数据只在这里拉一次，切页签不重新请求。
     */
    function Panel() {
      const [tab, setTab] = react.useState('overview')
      const [loading, setLoading] = react.useState(true)
      const [error, setError] = react.useState(null)
      const [payload, setPayload] = react.useState(null)

      const load = react.useCallback(() => {
        setLoading(true)
        setError(null)
        fetch('/tutor/api/archive', { method: 'GET' })
          .then((response) => response.json())
          .then((body) => {
            if (body?.ok !== true) throw new Error(body?.error?.message ?? body?.error?.code ?? '接口返回失败')
            setPayload(body.value)
          })
          .catch((err) => setError(err?.message ?? String(err)))
          .finally(() => setLoading(false))
      }, [])

      react.useEffect(() => { load() }, [load])

      const split = react.useMemo(() => {
        const archive = payload?.archive ?? { version: 1, concepts: {}, queue: [] }
        return splitArchive(archive)
      }, [payload])

      const queueGroups = react.useMemo(
        () => groupByDomain([...split.unknown, ...split.queue]), [split])
      const knownGroups = react.useMemo(() => groupByDomain(split.known), [split])

      const tabs = [
        { id: 'overview', label: '概览', count: null },
        { id: 'queue', label: '还没学会', count: split.unknown.length + split.queue.length },
        { id: 'known', label: '已掌握', count: split.known.length },
        { id: 'settings', label: '设置', count: null },
      ]

      return h('div', { className: 'kt-tutor' },
        h('header', { className: 'kt-head' },
          h('div', null,
            h('h2', { className: 'kt-title' }, '学习导师'),
            h('p', { className: 'kt-sub' }, '你的待学清单、进度和设置')),
          h('button', { className: 'kt-refresh', disabled: loading, onClick: load },
            loading ? '读取中…' : '刷新')),

        h('nav', { className: 'kt-nav' },
          tabs.map((item) => h('button', {
            key: item.id,
            className: 'kt-tab',
            'data-active': String(tab === item.id),
            role: 'tab',
            onClick: () => setTab(item.id),
          },
            item.label,
            item.count !== null ? h('span', { className: 'kt-badge' }, String(item.count)) : null,
          ))),

        loading && payload === null
          ? h('p', { className: 'kt-state' }, '读取学习档案…')
          : error !== null
            ? h('div', { className: 'kt-state kt-error' },
              h('p', null, '档案没读出来：' + error),
              h('button', { className: 'kt-refresh', onClick: load }, '重试'))
            : tab === 'overview'
              ? h(Overview, { known: split.known, unknown: split.unknown, queue: split.queue, total: split.total })
              : tab === 'queue'
                ? h(ConceptGroups, { groups: queueGroups, empty: '都学完了。去学习模式里问点新东西吧。' })
                : tab === 'known'
                  ? h(ConceptGroups, { groups: knownGroups, empty: '还没有掌握的概念。' })
                  : h(Settings, { path: payload?.path ?? '' }),
      )
    }

    // ══════════════════════════════════════════════════════════════════════
    // 四、mermaid 渲染
    // ══════════════════════════════════════════════════════════════════════

    /** 宿主已经在服务这个运行时，直接复用，不自己打包 5MB 的 mermaid。 */
    const RUNTIME_URL = '/api/dsh-diagrams/vendor/mermaid.js'

    /** 认这些开头就当它是 mermaid。不看类名——类名会随皮肤变，内容不会。 */
    const MERMAID_START = /^\s*(graph|flowchart|sequenceDiagram|classDiagram|stateDiagram|stateDiagram-v2|erDiagram|gantt|pie|mindmap|timeline|journey|gitGraph|quadrantChart|requirementDiagram|C3Context|C4Context)\b/

    /** 标记"这块处理过了"。属性名跟官方绘图插件一致，两边不会抢。 */
    const CLAIMED = 'data-diagram-claimed'

    /** 渲染出来的容器类名。 */
    const CONTAINER_CLASS = 'kt-diagram'

    let runtimePromise = null
    let seq = 0
    let timer = null

    /** 运行时只加载一次；失败返回 null（调用方看到 null 就放弃，不抛异常）。 */
    function loadRuntime() {
      if (globalThis.mermaid !== undefined && globalThis.mermaid !== null) {
        return Promise.resolve(globalThis.mermaid)
      }
      if (runtimePromise !== null) return runtimePromise
      runtimePromise = new Promise((resolve) => {
        const script = document.createElement('script')
        script.src = RUNTIME_URL
        script.async = true
        script.onload = () => {
          const mermaid = globalThis.mermaid
          if (mermaid === undefined || mermaid === null) {
            console.warn('[tutor] mermaid 运行时加载了但没有全局对象')
            resolve(null)
            return
          }
          try {
            // startOnLoad:false = 别自动扫描页面，我们自己控制什么时候画
            mermaid.initialize({ startOnLoad: false })
          } catch (error) {
            console.warn('[tutor] mermaid.initialize 失败：', error?.message ?? error)
          }
          resolve(mermaid)
        }
        script.onerror = () => {
          console.warn('[tutor] mermaid 运行时加载失败：', RUNTIME_URL)
          resolve(null)
        }
        document.head.appendChild(script)
      })
      return runtimePromise
    }

    /** 找"还没处理的 mermaid 代码块"。判据只看正文开头，不看外层类名。 */
    function findBlocks(root) {
      const found = []
      let list = []
      try {
        list = Array.from(root.querySelectorAll('pre'))
      } catch {
        list = []
      }
      for (const pre of list) {
        if (!(pre instanceof HTMLPreElement)) continue
        if (pre.hasAttribute(CLAIMED)) continue
        if (pre.closest('.' + CONTAINER_CLASS) !== null) continue
        const text = (pre.textContent ?? '').trim()
        if (text === '' || !MERMAID_START.test(text)) continue
        found.push(pre)
      }
      return found
    }

    /**
     * 画一块：先标记 → 取源码 → 画成 SVG → 塞进新 div → 把原 pre 藏起来。
     * 为什么藏而不删：代码块旁边的"复制"按钮还要从 pre 里读源码。
     * 画失败就撤销标记、保留源码。
     */
    async function renderBlock(pre, mermaid) {
      pre.setAttribute(CLAIMED, '1')
      const source = (pre.textContent ?? '').trim()
      const id = 'kt-mermaid-' + (++seq)
      let svg
      try {
        const result = await mermaid.render(id, source)
        svg = typeof result === 'string' ? result : result?.svg
      } catch (error) {
        console.warn('[tutor] 这块 mermaid 没画出来（源码保留）：', error?.message ?? error)
        pre.removeAttribute(CLAIMED)
        return
      }
      if (typeof svg !== 'string' || svg.trim() === '') {
        pre.removeAttribute(CLAIMED)
        return
      }
      const container = document.createElement('div')
      container.className = CONTAINER_CLASS
      container.innerHTML = svg
      pre.style.display = 'none'
      pre.after(container)
    }

    /** 扫一遍整页；一张一张画，因为 mermaid 画图是同步重活。 */
    async function sweep() {
      let blocks = []
      try {
        blocks = findBlocks(document.body)
      } catch (error) {
        console.warn('[tutor] 扫描 mermaid 块失败：', error?.message ?? error)
        return
      }
      if (blocks.length === 0) return
      const mermaid = await loadRuntime()
      if (mermaid === null) return
      for (const pre of blocks) await renderBlock(pre, mermaid)
    }

    /** 攒 400 毫秒再扫一次——流式输出时 DOM 每秒变几十次，每次都扫会卡。 */
    function scheduleSweep() {
      if (timer !== null) return
      timer = window.setTimeout(() => {
        timer = null
        void sweep()
      }, 400)
    }

    /** 起渲染器；返回停止函数。 */
    function startDiagramRenderer() {
      try {
        const observer = new MutationObserver(() => scheduleSweep())
        observer.observe(document.body, { childList: true, subtree: true })
        scheduleSweep()
        return () => observer.disconnect()
      } catch (error) {
        console.warn('[tutor] 图渲染器启动失败：', error?.message ?? error)
        return () => {}
      }
    }

    // ══════════════════════════════════════════════════════════════════════
    // 五、挂载
    // ══════════════════════════════════════════════════════════════════════

    /** 左栏图标。宿主要的是一张 SVG 组件，不是图片路径。 */
    function PanelIcon() {
      return h('svg', {
        viewBox: '0 0 24 24', width: 20, height: 20, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
      },
        h('path', { d: 'M4 5.5A1.5 1.5 0 0 1 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5z' }),
        h('path', { d: 'M20 5.5A1.5 1.5 0 0 0 18.5 4H13v16h5.5A1.5 1.5 0 0 0 20 18.5z' }),
        h('path', { d: 'M7 9h1.5M7 12.5h1.5M15.5 9H17M15.5 12.5H17' }),
      )
    }

    /** 左栏入口和主区域整页共用的 id，两边必须一致，否则点了没反应。 */
    const PANEL_ID = 'knowledge-tutor-panel'

    function apply(ctx) {
      try {
        injectCss()
      } catch (error) {
        console.warn('[tutor] 样式注入失败：', error?.message ?? error)
      }

      try {
        const stop = startDiagramRenderer()
        ctx.effect?.(() => stop, 'knowledge-tutor: mermaid renderer')
      } catch (error) {
        console.warn('[tutor] 图渲染器挂载失败：', error?.message ?? error)
      }

      try {
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 72,
          label: () => '学习导师',
        }, PanelIcon), 'knowledge-tutor: sidebar entry')
      } catch (error) {
        console.warn('[tutor] 左栏入口挂载失败：', error?.message ?? error)
      }

      try {
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
        }, Panel), 'knowledge-tutor: main page')
      } catch (error) {
        console.warn('[tutor] 主区域页面挂载失败：', error?.message ?? error)
      }

      try {
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'knowledge-tutor',
          order: 47,
          label: () => '学习导师',
        }, Panel), 'knowledge-tutor: settings section')
      } catch (error) {
        console.warn('[tutor] 设置页挂载失败：', error?.message ?? error)
      }
    }

    return { apply, inject: ['slots'] }
  },
})
