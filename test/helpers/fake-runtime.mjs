/**
 * 给 client.js 用的假运行环境。
 *
 * 为什么要这么一大坨：client.js 是浏览器代码，跑在 Node 里没有 document、
 * 没有 React、没有 window.__ModuleLoader__。这些假件只干一件事——
 * 让组件函数能被执行、结果能被摊平成文本，好让我们断言"界面上出现了什么"。
 *
 * 不追求把 React 实现对，只求：
 *   - 函数组件会被真正调用（这样 props 传错、字段取错就会炸出来）
 *   - 列表会被展开
 *   - 文本和标签能按顺序读出来
 */

/** 造一个够用的 DOM 元素假件。 */
function makeElement(tag) {
  return {
    tagName: String(tag).toUpperCase(),
    className: '',
    style: {},
    dataset: {},
    children: [],
    classList: { contains: () => false, add() {}, remove() {} },
    setAttribute() {},
    getAttribute() {
      return null
    },
    hasAttribute() {
      return false
    },
    removeAttribute() {},
    querySelector() {
      return null
    },
    querySelectorAll() {
      return []
    },
    closest() {
      return null
    },
    after() {},
    appendChild(child) {
      this.children.push(child)
      return child
    },
    addEventListener() {},
    removeEventListener() {},
  }
}

/**
 * 装上假的全局环境，返回一个"加载 client.js"的函数。
 *
 * @param {unknown[]} stateQueue useState 依次返回什么，用来伪造"加载完成"等状态
 * @returns {{ load: () => Promise<any>, captured: { id: string, factory: Function } | null }}
 */
export function createRuntime(stateQueue = []) {
  const documentStub = {
    body: makeElement('body'),
    head: makeElement('head'),
    createElement: (tag) => makeElement(tag),
    createElementNS: (_ns, tag) => makeElement(tag),
    createTextNode: (text) => ({ nodeType: 3, textContent: text }),
    createComment: (text) => ({ nodeType: 8, textContent: text }),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {},
  }

  globalThis.document = documentStub
  globalThis.window = globalThis
  globalThis.MutationObserver = class {
    observe() {}
    disconnect() {}
  }
  globalThis.HTMLPreElement = class {}
  globalThis.Element = class {}
  globalThis.Node = class {}
  globalThis.SVGElement = class {}
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' })
  globalThis.fetch = async () => ({ status: 200, json: async () => ({ ok: true, value: {} }) })

  if (globalThis.window.setTimeout === undefined) {
    globalThis.window.setTimeout = () => 1
    globalThis.window.clearTimeout = () => {}
    globalThis.window.addEventListener = () => {}
    globalThis.window.removeEventListener = () => {}
  }

  let index = 0
  const react = {
    createElement: (tag, props, ...children) => ({
      tag,
      props: props ?? {},
      children: children.flat().filter((child) => child !== null && child !== undefined && child !== false),
    }),
    // 按预先排好的队列返回状态，用来伪造"数据已经加载完"那一刻
    useState: (initial) => [stateQueue[index++] ?? initial, () => {}],
    useEffect: () => {},
    useCallback: (fn) => fn,
    // useRef 在假运行时里只需要"有个对象、能存值"
    useRef: (initial) => ({ current: initial === undefined ? null : initial }),
    useMemo: (fn) => fn(),
    Fragment: 'Fragment',
  }

  const captured = { current: null }
  globalThis.window.__ModuleLoader__ = {
    load: (module) => {
      captured.current = module
    },
  }

  return {
    async load() {
      await import('../../lib/client.js?t=' + Date.now())
      if (captured.current === null) throw new Error('client.js 没有调用 __ModuleLoader__.load')
      return captured.current
    },
    /** 用假 React 执行 factory，拿到 { apply, inject }。 */
    instantiate(module) {
      return module.factory((name) => (name === 'react' ? react : null))
    },
    resetState() {
      index = 0
    },
  }
}

/**
 * 把渲染出来的树摊平成一行行文本，方便断言。
 *
 * 遇到函数组件会真的调用它——这是关键：只有真跑了，写错的 props 才会暴露。
 */
export function flatten(tree) {
  const lines = []
  const walk = (node, depth) => {
    if (node === null || node === undefined || node === false) return
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth)
      return
    }
    if (typeof node === 'string' || typeof node === 'number') {
      lines.push({ depth, text: String(node) })
      return
    }
    if (typeof node === 'function') {
      walk(node({}), depth)
      return
    }
    if (typeof node !== 'object') return

    // 函数组件：带上 props 真调用一次
    if (typeof node.tag === 'function') {
      walk(node.tag(node.props), depth)
      return
    }
    if (node.tag === 'Fragment') {
      for (const child of node.children ?? []) walk(child, depth)
      return
    }

    const className = node.props?.className ?? ''
    if (node.tag === 'input') {
      lines.push({ depth, text: '[input ' + (node.props.placeholder ?? '') + ']' })
    } else if (node.tag === 'textarea') {
      lines.push({ depth, text: '[textarea]' })
    } else if (typeof node.tag === 'string') {
      lines.push({ depth, text: '<' + node.tag + (className ? ' class=' + String(className).split(' ')[0] : '') + '>' })
    }
    for (const child of node.children ?? []) walk(child, depth + 1)
  }
  walk(tree, 0)
  return lines
}

/** 所有文本拼成一个大字符串，判断"界面上有没有这句话"最方便。 */
export function textOf(tree) {
  return flatten(tree)
    .map((line) => line.text)
    .join(' ')
}
