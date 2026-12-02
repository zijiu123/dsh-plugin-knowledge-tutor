/**
 * ══════════════════════════════════════════════════════════════════════════
 * 这个文件：浏览器半边的入口（构建目标）
 * ══════════════════════════════════════════════════════════════════════════
 *
 * ▍它为什么会存在
 * 宿主的插槽只吃 React 组件，而界面想用 Vue 写。所以这里是"翻译层"：
 *   1. 用宿主给的 React 造一个几行的壳组件
 *   2. 这个壳在挂载时 createApp(Panel) 把 Vue 应用塞进一个 div
 *   3. 卸载时 unmount，不留垃圾
 *
 * ▍为什么要构建
 * Vue 要被打包进来（宿主不提供 Vue）。src/client 这一整棵树由 vite 编成
 * 一个 IIFE 文件，输出到 lib/client.js —— 也就是 package.json 里
 * dsh.client 指向的那个文件。
 *
 * ▍这个文件同时还要保住"图渲染"
 * mermaid 渲染是上一版写在 client.js 里的，现在 client.js 变成构建产物了，
 * 所以那段逻辑必须搬到这个源文件里来，否则一构建就丢——图又变回源码。
 */

import { createApp } from 'vue'
import Panel from './Panel.vue'

// ══════════════════════════════════════════════════════════════════════════
// 一、mermaid 渲染（从旧版 client.js 搬过来的）
// ══════════════════════════════════════════════════════════════════════════

/** 宿主已经在服务这个运行时，直接复用，不自己打包 5MB 的 mermaid。 */
const RUNTIME_URL = '/api/dsh-diagrams/vendor/mermaid.js'

/** 认这些开头就当它是 mermaid。不看类名——类名会随皮肤变，内容不会。 */
const MERMAID_START =
  /^\s*(graph|flowchart|sequenceDiagram|classDiagram|stateDiagram|stateDiagram-v2|erDiagram|gantt|pie|mindmap|timeline|journey|gitGraph|quadrantChart|requirementDiagram|C3Context|C4Context)\b/

/** 标记"这块处理过了"。跟官方绘图插件用同一个属性名，两边不会抢。 */
const CLAIMED = 'data-diagram-claimed'

/** 渲染出来的容器类名。 */
const CONTAINER_CLASS = 'kt-diagram'

interface MermaidApi {
  initialize: (config: Record<string, unknown>) => void
  render: (id: string, source: string) => Promise<string | { svg?: string }>
}

let runtimePromise: Promise<MermaidApi | null> | null = null
let seq = 0
let timer: number | null = null

/** 运行时只加载一次；失败返回 null（调用方看到 null 就放弃，不抛异常）。 */
function loadRuntime(): Promise<MermaidApi | null> {
  const existing = (globalThis as { mermaid?: MermaidApi }).mermaid
  if (existing) return Promise.resolve(existing)
  if (runtimePromise !== null) return runtimePromise

  runtimePromise = new Promise((resolve) => {
    const script = document.createElement('script')
    script.src = RUNTIME_URL
    script.async = true
    script.onload = () => {
      const mermaid = (globalThis as { mermaid?: MermaidApi }).mermaid
      if (!mermaid) {
        console.warn('[tutor] mermaid 运行时加载了但没有全局对象')
        resolve(null)
        return
      }
      try {
        mermaid.initialize({ startOnLoad: false })
      } catch (error) {
        console.warn('[tutor] mermaid.initialize 失败：', error)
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

/** 找还没处理的 mermaid 代码块。判据只看正文开头。 */
function findBlocks(root: ParentNode): HTMLPreElement[] {
  const found: HTMLPreElement[] = []
  for (const pre of Array.from(root.querySelectorAll('pre'))) {
    if (pre.hasAttribute(CLAIMED)) continue
    if (pre.closest(`.${CONTAINER_CLASS}`) !== null) continue
    const text = (pre.textContent ?? '').trim()
    if (text === '' || !MERMAID_START.test(text)) continue
    found.push(pre)
  }
  return found
}

/** 画一块。失败就撤销标记、保留源码。 */
async function renderBlock(pre: HTMLPreElement, mermaid: MermaidApi): Promise<void> {
  pre.setAttribute(CLAIMED, '1')
  const source = (pre.textContent ?? '').trim()
  const id = `kt-mermaid-${++seq}`
  let svg: string | undefined
  try {
    const result = await mermaid.render(id, source)
    svg = typeof result === 'string' ? result : result?.svg
  } catch (error) {
    console.warn('[tutor] 这块 mermaid 没画出来（源码保留）：', error)
    pre.removeAttribute(CLAIMED)
    return
  }
  if (!svg || svg.trim() === '') {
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
async function sweep(): Promise<void> {
  const blocks = findBlocks(document.body)
  if (blocks.length === 0) return
  const mermaid = await loadRuntime()
  if (mermaid === null) return
  for (const pre of blocks) await renderBlock(pre, mermaid)
}

/** 攒 400 毫秒再扫一次——流式输出时 DOM 每秒变几十次，每次都扫会卡。 */
function scheduleSweep(): void {
  if (timer !== null) return
  timer = window.setTimeout(() => {
    timer = null
    void sweep()
  }, 400)
}

/** 起渲染器；返回停止函数。 */
function startDiagramRenderer(): () => void {
  try {
    const observer = new MutationObserver(() => scheduleSweep())
    observer.observe(document.body, { childList: true, subtree: true })
    scheduleSweep()
    return () => observer.disconnect()
  } catch (error) {
    console.warn('[tutor] 图渲染器启动失败：', error)
    return () => {}
  }
}

// ══════════════════════════════════════════════════════════════════════════
// 二、交给宿主的模块
// ══════════════════════════════════════════════════════════════════════════

window.__ModuleLoader__.load({
  id: 'dsh-plugin-knowledge-tutor',

  factory: (require) => {
    const react = require('react')
    const h = react.createElement

    /**
     * Vue 的宿主壳。
     *
     * 它自己什么都不画，只负责：造一个 div → 挂载时把 Vue 应用 mount 上去 →
     * 卸载时 umount。为什么用 useEffect：React 保证 DOM 已经在了才跑它，
     * 而且返回的函数会在组件卸载时调用，用来清理。
     */
    function VueHost() {
      const holder = react.useRef(null)

      react.useEffect(() => {
        const target = holder.current
        if (!target) return undefined
        const app = createApp(Panel)
        app.mount(target)
        return () => {
          app.unmount()
          // Vue 卸载后会留下空容器，清掉它，免得反复进出面板堆一堆空 div
          target.innerHTML = ''
        }
      }, [])

      return h('div', { ref: holder, className: 'kt-vue-root' })
    }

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

    /** 左栏入口和主区域整页共用的 id。 */
    const PANEL_ID = 'knowledge-tutor-panel'

    function apply(ctx: any) {
      try {
        const stop = startDiagramRenderer()
        ctx.effect?.(() => stop, 'knowledge-tutor: mermaid renderer')
      } catch (error) {
        console.warn('[tutor] 图渲染器挂载失败：', error)
      }

      // 左栏入口：一个图标
      try {
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 72,
          label: () => '学习导师',
        }, PanelIcon), 'knowledge-tutor: sidebar entry')
      } catch (error) {
        console.warn('[tutor] 左栏入口挂载失败：', error)
      }

      // 主区域整页：Vue 应用挂在这儿
      try {
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
        }, VueHost), 'knowledge-tutor: main page')
      } catch (error) {
        console.warn('[tutor] 主区域页面挂载失败：', error)
      }

      // 设置页里也挂一份。你的 profile 里设置页是开着的，这是你最早看到面板的入口，
      // 别因为改版把它弄丢。
      try {
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'knowledge-tutor',
          order: 47,
          label: () => '学习导师',
        }, VueHost), 'knowledge-tutor: settings section')
      } catch (error) {
        console.warn('[tutor] 设置页挂载失败：', error)
      }

    }

    return { apply, inject: ['slots'] }
  },
})
