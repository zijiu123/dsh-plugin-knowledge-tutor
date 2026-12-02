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
.kt-section{display:flex;flex-direction:column;gap:10px;padding:4px 0 8px;font-size:13px}
.kt-line{color:var(--dsw-alias-label-secondary);line-height:20px}
.kt-path{font-family:var(--ds-font-family-code,ui-monospace,monospace);font-size:12px;color:var(--dsw-alias-label-tertiary)}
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

    /** 设置页里显示的内容。目前是占位，真正的清单面板等宿主开数据路由再做。 */
    function TutorSection() {
      return h('div', { className: 'kt-section' },
        h('div', { className: 'kt-line' }, '学习档案由 tutor_recall / tutor_record 两个工具读写。'),
        h('div', { className: 'kt-line' }, '图由本插件自己渲染，不依赖其它绘图插件。'),
        h('div', { className: 'kt-path' }, '$DSH_HOME/tutor/archive.json'),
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
     * 实测过这个地址返回 200、5.5MB。
     */
    const RUNTIME_URL = '/api/dsh-diagrams/vendor/mermaid.js'

    /**
     * 判据：代码块正文以这些词开头，就当它是 mermaid 图。
     *
     * 为什么不用类名判断（那个插件就是这么干的，然后坏了）：类名会随渲染器、
     * 皮肤变化。而"这段文字以 flowchart 开头"是内容本身，换什么皮肤都成立。
     * 宁可多认几个，也不要漏。
     */
    const MERMAID_START = /^\s*(graph|flowchart|sequenceDiagram|classDiagram|stateDiagram|stateDiagram-v2|erDiagram|gantt|pie|mindmap|timeline|journey|gitGraph|quadrantChart|requirementDiagram|C3Context|C4Context)\b/

    /** 标记"这块已经处理过了"，防止重复渲染。属性名跟官方绘图插件保持一致，两边不会抢。 */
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
     * 失败时返回 null 而不是 reject —— 调用方只要看到 null 就放弃渲染，
     * 不要抛异常（抛了会污染整条调用链）。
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
            // startOnLoad: false 意思是"别自动扫描页面"，我们自己控制什么时候画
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
     * 在整页里找"还没处理的 mermaid 代码块"。
     *
     * 返回的每一条都是一个 pre 元素——也就是聊天里那个代码块的正文区。
     * 排除条件有三条：
     *   - 已经被标记过的（我们自己标的，或者官方插件标的）
     *   - 已经在我们的容器里的（防止把自己生成的 SVG 再抓一遍）
     *   - 正文不以 mermaid 关键字开头的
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
     * 画一块。
     *
     * 步骤：先标记（防止别的扫描再来抓它）→ 取源码 → 让 mermaid 画成 SVG →
     * 塞进一个新 div → 把原 pre 藏起来。
     *
     * 为什么藏而不删：代码块旁边那个"复制"按钮还要从 pre 里读源码。
     * 删了用户就复制不到了。
     *
     * 画失败怎么办：把标记撤销、保留源码。用户至少还能看到原文，
     * 而不是看到一片空白。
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

    /**
     * 扫一遍整页，把没画的都画出来。
     * 一张一张画（await 在循环里），因为 mermaid 画图是同步重活，
     * 同时画十张会把页面卡住。
     */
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
     *
     * 模型回话是一个字一个字蹦出来的，DOM 每秒变几十次。如果每次都扫，
     * 页面会卡。所以用 setTimeout 攒 400 毫秒——期间再多的变化也只扫一次。
     */
    function scheduleSweep() {
      if (timer !== null) return
      timer = window.setTimeout(() => {
        timer = null
        void sweep()
      }, 400)
    }

    /**
     * 启动渲染器。
     *
     * MutationObserver 是浏览器自带的"盯着 DOM 变化"的钩子。
     * 这里盯整个 body 的子节点变化，一有变化就安排扫描。
     * 返回的 stop 函数用来在插件卸载时停掉观察，避免内存泄漏。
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

    // ══════════════════════════════════════════════════════════════════════
    // 第三部分：把上面两件事挂到宿主上
    // ══════════════════════════════════════════════════════════════════════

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

      // 3. 注册设置页那一节。
      //    'settings.section' 是宿主留出来的插槽名；order 决定它排在第几，
      //    label 是这一节的标题。
      try {
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'knowledge-tutor',
          order: 47,
          label: () => '学习导师',
        }, TutorSection), 'knowledge-tutor: settings section')
      } catch (error) {
        console.warn('[tutor] 面板挂载失败：', error?.message ?? error)
      }
    }

    // 导出的东西：apply 是必须的；inject 声明"我需要 slots 服务"。
    return { apply, inject: ['slots'] }
  },
})
