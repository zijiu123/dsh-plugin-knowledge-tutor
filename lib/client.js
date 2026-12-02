/**
 * ══════════════════════════════════════════════════════════════════════════
 * 这个文件：浏览器半边（设置页那一节 + 自己把 mermaid 代码块画成图）
 * ══════════════════════════════════════════════════════════════════════════
 *
 * ▍它为什么会存在
 * 两个原因，都是被逼出来的：
 *
 * 1. 设置页里需要有一块地方显示"这个模式在干什么"。宿主的界面是插件拼起来的，
 *    想加一节就得写浏览器端代码。
 * 2. 更重要的：**图渲染坏了**。本机装着 @linxin666/dsh-client-ui-diagrams，
 *    但它找图的判据很硬——只认 div.md-code-block 里那个 _infostring_ 写着
 *    mermaid 的块。换过皮肤之后类名对不上，它一块都找不到，于是模型画的图
 *    全长成了源码。所以这里自己写了一个更宽容的版本。
 *
 * ▍这份文件为什么长得这么怪（window.__ModuleLoader__.load 那个壳）
 * 它不是普通的 npm 模块，是宿主的模块加载器要求的一种格式：
 * 你交出 { id, factory }，宿主稍后调用 factory，把 require 递给你。
 * require('react') 拿到的就是宿主那份 React —— 全应用共用一份，
 * 这样插件里的组件才能跟宿主组件混在同一个 React 树里。
 *
 * ▍三条硬规矩（每条都是踩出来的）
 * 1. 必须用这个壳，不能写 export default。
 * 2. 只能 require 宿主给的包（react），自己的代码不要 import 别的。
 * 3. 所有钩子都包 try/catch —— 面板挂了、图渲染挂了，都不能拖累对话。
 */
window.__ModuleLoader__.load({
  id: 'dsh-plugin-knowledge-tutor',

  /**
   * factory 是宿主调用的入口。require 是宿主给的"取包"函数。
   * 返回值里必须有一个 apply(ctx)，宿主拿它来挂载这个插件。
   */
  factory: (require) => {
    const react = require('react')
    // h 是 React.createElement 的简写。不写 JSX 是因为这里没经过编译，
    // 是浏览器直接跑的源码。
    const h = react.createElement

    // ══════════════════════════════════════════════════════════════════════
    // 第一部分：设置页里那一节
    // ══════════════════════════════════════════════════════════════════════

    /**
     * 样式。为什么用 var(--dsw-...)：
     * 那些是宿主定义的颜色变量，会跟着深浅色主题自动变。
     * 写死颜色的话，用户换主题这里就会瞎。
     */
    const CSS = `
.kt-section{display:flex;flex-direction:column;gap:18px;padding:4px 0 8px;font-size:13px}
.kt-muted{font-size:12px;color:var(--dsw-alias-label-tertiary);line-height:18px}
.kt-hero{display:flex;flex-direction:column;gap:8px;padding:12px;border-radius:12px;background:rgba(127,127,127,.06)}
.kt-hero-top{display:flex;align-items:baseline;gap:8px}
.kt-hero-num{font-size:20px;font-weight:600;color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums}
.kt-bar{height:6px;border-radius:3px;background:rgba(127,127,127,.18);overflow:hidden}
.kt-bar-fill{height:100%;border-radius:3px;background:var(--dsw-alias-state-business-primary,#4b7bec);transition:width .25s ease}
.kt-hero-foot{display:flex;align-items:center;gap:12px}
.kt-hero-foot .kt-muted{flex:0 0 auto}
.kt-hero-foot .kt-btn{margin-left:auto}
.kt-block{display:flex;flex-direction:column;gap:8px}
.kt-head{font-size:12px;font-weight:600;letter-spacing:.02em;color:var(--dsw-alias-label-secondary)}
.kt-clickable{cursor:pointer;user-select:none}
.kt-next{display:flex;align-items:baseline;gap:8px;padding:8px 10px;border-radius:10px;background:rgba(127,127,127,.05)}
.kt-next-arrow{color:var(--dsw-alias-state-business-primary,#4b7bec)}
.kt-group{display:flex;flex-direction:column;gap:6px;margin-top:2px}
.kt-group-head{font-size:12px;color:var(--dsw-alias-label-tertiary);padding-top:4px}
.kt-card{display:flex;align-items:baseline;gap:8px;padding:8px 10px;border-radius:10px;border:.5px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-module-platform,#fff)}
.kt-card-name{color:var(--dsw-alias-label-primary);flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.kt-card-note{flex:1 1 auto;min-width:0;font-size:12px;color:var(--dsw-alias-label-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.kt-dot{flex:none;width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-label-tertiary)}
.kt-dot-ok{background:#2fb344}
.kt-dot-bad{background:#e5534b}
.kt-dot-todo{background:#8ab4f8}
.kt-dot-idle{background:#c0c4cc}
.kt-foot{display:flex;align-items:center;gap:10px;padding-top:8px;border-top:.5px solid var(--dsw-alias-border-l2)}
.kt-path{flex:1;min-width:0;font-family:var(--ds-font-family-code,ui-monospace,monospace);font-size:11px;color:var(--dsw-alias-label-tertiary);word-break:break-all}
.kt-btn{flex:none;height:28px;padding:0 12px;border-radius:8px;border:.5px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-module-platform,#fff);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;cursor:pointer}
.kt-btn:hover{background:var(--dsw-alias-interactive-bg-hover)}
.kt-page{max-width:760px;margin:0 auto;padding:24px 20px}
.kt-page-head{font-size:16px;font-weight:600;margin-bottom:16px;color:var(--dsw-alias-label-primary)}
.kt-diagram{margin:8px 0;padding:8px;border-radius:8px;background:rgba(127,127,127,.06);overflow-x:auto}
.kt-diagram svg{max-width:100%;height:auto;display:block;margin:0 auto}
`

    /**
     * 往页面里插一段 CSS。
     * 先检查有没有插过——这个函数可能被调多次，重复插会产生一堆一样的 style 标签。
     */
    function injectCss() {
      if (document.querySelector('style[data-plugin="dsh-plugin-knowledge-tutor"]') !== null) return
      const tag = document.createElement('style')
      tag.dataset.plugin = 'dsh-plugin-knowledge-tutor'
      tag.textContent = CSS
      document.head.appendChild(tag)
    }

    /** 领域的显示顺序。不在这里的排后面，未分类垫底。 */
    const DOMAIN_ORDER = ['AI', '编程', '数学', '物理', '语言', '经济', '人文', '未分类']

    /**
     * 按领域分组。
     * 为什么要有这个：待学清单只会变长，十项之后平铺就看不了。
     * 返回 [[领域, 条目…], …]，按 DOMAIN_ORDER 排，不认识的领域排在已知领域之后。
     */
    function groupByDomain(items) {
      const groups = new Map()
      for (const item of items) {
        const key = typeof item.domain === 'string' && item.domain !== '' ? item.domain : '未分类'
        if (!groups.has(key)) groups.set(key, [])
        groups.get(key).push(item)
      }
      const rank = (domain) => {
        const index = DOMAIN_ORDER.indexOf(domain)
        return index < 0 ? DOMAIN_ORDER.length : index
      }
      return [...groups.entries()].sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]))
    }

    /**
     * 面板主体。
     *
     * 结构（从上到下）：进度 → 下一步 → 待学（按领域）→ 已学（折叠）。
     * 为什么"下一步"放这么靠前：打开面板的人最想知道的是"我现在该干嘛"，
     * 扔一堆清单等于没回答。
     *
     * 数据从哪来：宿主那条 /tutor/api/archive（见 lib/index.js）。
     */
    function TutorSection() {
      const [loading, setLoading] = react.useState(true)
      const [error, setError] = react.useState(null)
      const [data, setData] = react.useState(null)
      const [showKnown, setShowKnown] = react.useState(false)

      // 拉一次档案。useCallback 让 useEffect 的依赖稳定，不然会无限重跑。
      const load = react.useCallback(async () => {
        setLoading(true)
        setError(null)
        try {
          const response = await fetch('/tutor/api/archive', { method: 'GET' })
          const body = await response.json()
          if (body?.ok !== true) throw new Error(body?.error?.message ?? body?.error?.code ?? '接口返回失败')
          setData(body.value)
        } catch (err) {
          setError(err?.message ?? String(err))
        } finally {
          setLoading(false)
        }
      }, [])

      react.useEffect(() => { void load() }, [load])

      if (loading) return h('div', { className: 'kt-section' }, h('div', { className: 'kt-muted' }, '读取学习档案…'))
      if (error !== null) {
        return h('div', { className: 'kt-section' },
          h('div', { className: 'kt-muted' }, '档案没读出来：' + error),
          h('button', { className: 'kt-btn', onClick: () => void load() }, '重试'),
        )
      }

      const archive = data?.archive ?? { concepts: {}, queue: [] }
      const entries = Object.entries(archive.concepts ?? {})
      const known = []
      const unknown = []
      for (const [name, value] of entries) {
        const item = {
          name,
          verdict: value?.verdict ?? '未记录',
          note: value?.note ?? null,
          domain: value?.domain ?? '未分类',
          updatedAt: value?.updatedAt ?? null,
        }
        if (item.verdict === '懂了' || item.verdict === '练成了') known.push(item)
        else unknown.push(item)
      }
      const queue = (archive.queue ?? []).map((name) => ({ name, verdict: '待学', note: null, domain: '未分类' }))

      const total = entries.length
      const percent = total === 0 ? 0 : Math.round((known.length / total) * 100)

      // 下一步：先列"已经开始但没懂"的（最多 2 条），再补待学清单。
      const next = [...unknown.slice(0, 2), ...queue].slice(0, 3)

      /** 一张概念卡片。dot 的颜色表示状态。 */
      const card = (item) => h('div', { className: 'kt-card', key: item.name },
        h('span', {
          className: 'kt-dot ' + (
            item.verdict === '懂了' || item.verdict === '练成了' ? 'kt-dot-ok'
              : item.verdict === '没懂' ? 'kt-dot-bad'
                : item.verdict === '待学' ? 'kt-dot-todo'
                  : 'kt-dot-idle'),
        }),
        h('span', { className: 'kt-card-name' }, item.name),
        item.note ? h('span', { className: 'kt-card-note' }, item.note) : null,
      )

      /** 一组（一个领域） */
      const group = ([domain, list]) => h('div', { className: 'kt-group', key: domain },
        h('div', { className: 'kt-group-head' }, domain + '（' + list.length + '）'),
        list.map(card),
      )

      return h('div', { className: 'kt-section' },
        // ① 进度
        h('div', { className: 'kt-hero' },
          h('div', { className: 'kt-hero-top' },
            h('span', { className: 'kt-hero-num' }, String(known.length) + ' / ' + String(total)),
            h('span', { className: 'kt-muted' }, '个概念已经懂了'),
          ),
          h('div', { className: 'kt-bar' }, h('div', { className: 'kt-bar-fill', style: { width: percent + '%' } })),
          h('div', { className: 'kt-hero-foot' },
            h('span', { className: 'kt-muted' }, '还没学会 ' + String(queue.length + unknown.length) + ' 项'),
            h('button', { className: 'kt-btn', onClick: () => void load() }, '刷新'),
          ),
        ),

        // ② 下一步
        next.length === 0
          ? h('div', { className: 'kt-muted' }, '档案是空的。去学习模式里问一个你真不懂的概念，它会把结论记到这儿。')
          : h('div', { className: 'kt-block' },
            h('div', { className: 'kt-head' }, '下一步'),
            next.map((item) => h('div', { className: 'kt-next', key: 'next-' + item.name },
              h('span', { className: 'kt-next-arrow' }, '▸'),
              h('span', { className: 'kt-card-name' }, item.name),
              h('span', { className: 'kt-card-note' }, item.note ?? (item.verdict === '待学' ? '在待学清单里' : item.verdict)),
            )),
          ),

        // ③ 待学清单
        h('div', { className: 'kt-block' },
          h('div', { className: 'kt-head' }, '还没学会（' + String(queue.length + unknown.length) + '）'),
          queue.length + unknown.length === 0
            ? h('div', { className: 'kt-muted' }, '空了。')
            : groupByDomain([...unknown, ...queue]).map(group),
        ),

        // ④ 已学（默认折叠）
        h('div', { className: 'kt-block' },
          h('div', {
            className: 'kt-head kt-clickable',
            onClick: () => setShowKnown((v) => !v),
          }, (showKnown ? '▾ ' : '▸ ') + '已掌握（' + String(known.length) + '）'),
          showKnown
            ? (known.length === 0 ? h('div', { className: 'kt-muted' }, '还没有。') : groupByDomain(known).map(group))
            : null,
        ),

        // ⑤ 页脚：档案路径
        h('div', { className: 'kt-foot' }, h('span', { className: 'kt-path' }, data?.path ?? '')),
      )
    }

    // ══════════════════════════════════════════════════════════════════════
    // 第二部分：自己把 mermaid 画成图
    // ══════════════════════════════════════════════════════════════════════

    /**
     * mermaid 运行时的地址。
     *
     * 这是宿主已经在提供的一个静态文件（那个坏掉的绘图插件也从这儿取）。
     * 我们直接复用，不自己打包一份 5MB 的库 —— 那样又慢又容易版本打架。
     */
    const RUNTIME_URL = '/api/dsh-diagrams/vendor/mermaid.js'

    /**
     * 判据：代码块正文以这些词开头，就当它是 mermaid 图。
     *
     * 为什么不用类名判断：类名会随渲染器、皮肤变化。而"这段文字以 flowchart
     * 开头"是内容本身，换什么皮肤都成立。宁可多认几个，也不要漏。
     */
    const MERMAID_START = /^\s*(graph|flowchart|sequenceDiagram|classDiagram|stateDiagram|stateDiagram-v2|erDiagram|gantt|pie|mindmap|timeline|journey|gitGraph|quadrantChart|requirementDiagram|C3Context|C4Context)\b/

    /** 标记"这块已经处理过了"，防止重复渲染。属性名跟官方绘图插件一致，两边不会抢。 */
    const CLAIMED = 'data-diagram-claimed'

    /** 渲染出来的容器类名，样式在上面 CSS 里。 */
    const CONTAINER_CLASS = 'kt-diagram'

    /** 运行时只加载一次的缓存（Promise 形式，避免并发时加载两遍）。 */
    let runtimePromise = null

    /** 给每张图一个唯一 id。mermaid 内部要靠 id 生成 SVG，重复会互相干扰。 */
    let seq = 0

    /** 合并扫描的定时器：流式输出时 DOM 变化极频繁，不能每次都扫。 */
    let timer = null

    /**
     * 加载 mermaid 运行时。
     *
     * 三种情况：
     *   - 全局已经有了（别的插件加载过）→ 直接用，省一次网络请求
     *   - 正在加载 → 返回同一个 Promise，不会重复插 script
     *   - 没加载过 → 插一个 script，等它 onload
     *
     * 失败时返回 null 而不是 reject —— 调用方看到 null 就放弃渲染，不要抛异常。
     */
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
            // startOnLoad: false = 别自动扫描页面，我们自己控制什么时候画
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

    /**
     * 找"还没处理的 mermaid 代码块"。
     *
     * 返回的每一条都是一个 pre 元素——聊天里那个代码块的正文区。
     * 排除三种：已经标记过的、已经在我们容器里的、正文不以 mermaid 关键字开头的。
     */
    function findBlocks(root) {
      const found = []
      const pres = root instanceof Element && root.tagName === 'PRE' ? [root] : []
      let list = []
      try {
        list = Array.from(root.querySelectorAll('pre'))
      } catch {
        list = []
      }
      for (const pre of [...pres, ...list]) {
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
     * 画一块。先标记 → 取源码 → 画成 SVG → 塞进新 div → 把原 pre 藏起来。
     * 为什么藏而不删：代码块旁边的"复制"按钮还要从 pre 里读源码。
     * 画失败就把标记撤销、保留源码，至少还能看到原文。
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

    /** 扫一遍整页。一张一张画，因为 mermaid 画图是同步重活，同时画十张会卡。 */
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
      for (const pre of blocks) {
        await renderBlock(pre, mermaid)
      }
    }

    /**
     * 安排一次扫描。
     * 模型回话是一个字一个字蹦的，DOM 每秒变几十次；用 setTimeout 攒 400 毫秒，
     * 期间再多的变化也只扫一次，不然页面会卡。
     */
    function scheduleSweep() {
      if (timer !== null) return
      timer = window.setTimeout(() => {
        timer = null
        void sweep()
      }, 400)
    }

    /**
     * 启动渲染器。MutationObserver 是浏览器自带的"盯着 DOM 变化"的钩子。
     * 返回的 stop 用来在插件卸载时停掉观察，避免内存泄漏。
     */
    function startDiagramRenderer() {
      try {
        const observer = new MutationObserver(() => scheduleSweep())
        observer.observe(document.body, { childList: true, subtree: true })
        // 立刻扫一次：页面刚打开时历史消息里可能已经有图了
        scheduleSweep()
        return () => observer.disconnect()
      } catch (error) {
        console.warn('[tutor] 图渲染器启动失败：', error?.message ?? error)
        return () => {}
      }
    }

    /**
     * 左栏那个小图标。
     * 宿主要的是一个 React 组件（不是图片路径），所以直接画 SVG。
     * stroke: currentColor 让它跟着主题变色，深色浅色都不会瞎。
     */
    function TutorPanelIcon() {
      return h('svg', {
        viewBox: '0 0 24 24', width: 20, height: 20, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
      },
        h('path', { d: 'M4 5.5A1.5 1.5 0 0 1 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5z' }),
        h('path', { d: 'M20 5.5A1.5 1.5 0 0 0 18.5 4H13v16h5.5A1.5 1.5 0 0 0 20 18.5z' }),
        h('path', { d: 'M7 9h1.5M7 12.5h1.5M15.5 9H17M15.5 12.5H17' }),
      )
    }

    /** 点左栏图标后占满主区域的那一整页。外面包一层标题，免得内容飘着。 */
    function TutorPage() {
      return h('div', { className: 'kt-page' },
        h('div', { className: 'kt-page-head' }, '学习导师'),
        h(TutorSection),
      )
    }

    /** 左栏入口和整页共用的 id，两边必须一致，否则点了没反应。 */
    const PANEL_ID = 'knowledge-tutor-panel'

    function apply(ctx) {
      // 1. 插样式。失败无所谓，最多少点美化。
      try {
        injectCss()
      } catch (error) {
        console.warn('[tutor] 样式注入失败：', error?.message ?? error)
      }

      // 2. 起图渲染器。ctx.effect 是宿主的生命周期包装：
      //    传进去的函数会被执行，它返回的函数会在插件卸载时被调用（清理用）。
      try {
        const stop = startDiagramRenderer()
        ctx.effect?.(() => stop, 'knowledge-tutor: mermaid renderer')
      } catch (error) {
        console.warn('[tutor] 图渲染器挂载失败：', error?.message ?? error)
      }

      // 3. 挂到左侧栏：一个图标入口 + 一整页。
      //
      //    为什么不用右侧工作区：那套是 dock 系统（dsh-client-ui-dockkit）。
      //    sidebarRightTabs.register 只是让宿主"知道有这种标签"，
      //    真正显示还得往 dock 布局里插一个实例——browser-view 是靠"打开浏览器"
      //    这个动作插进去的，我们没有那个动作，注册完它就一直躺在那里不显示。
      //
      //    左栏这套是 skill-explorer / 任务看板 / 智能体 都在用的，确定能显示：
      //      sidebar.panellist  图标入口（点它进主区域）
      //      main               占满主区域的那一整页
      //    两边的 id 必须一致，否则点了没反应。
      try {
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 72,
          label: () => '学习导师',
        }, TutorPanelIcon), 'knowledge-tutor: sidebar entry')
      } catch (error) {
        console.warn('[tutor] 左栏入口挂载失败：', error?.message ?? error)
      }

      try {
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
        }, TutorPage), 'knowledge-tutor: main page')
      } catch (error) {
        console.warn('[tutor] 主区域页面挂载失败：', error?.message ?? error)
      }

      // 4. 顺手也留一份在设置页。
      //    注意：你的 profile 把设置页关了（ui-settings enabled: false），
      //    所以这一段现在不会渲染。留着无害，哪天重新打开设置页它自己就出来了。
      try {
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'knowledge-tutor',
          order: 47,
          label: () => '学习导师',
        }, TutorSection), 'knowledge-tutor: settings section')
      } catch (error) {
        console.warn('[tutor] 设置页面板挂载失败：', error?.message ?? error)
      }
    }

    // 导出的东西：apply 是必须的；inject 声明"我需要哪些服务"。
    // 不需要 sidebarRightTabs：右栏是 dock 系统，注册了也不显示，改走左栏入口。
    return { apply, inject: ['slots'] }
  },
})
