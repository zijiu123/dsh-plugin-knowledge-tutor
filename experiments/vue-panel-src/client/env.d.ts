/**
 * 类型声明。
 *
 * 为什么要单独一个文件：TypeScript 不认识两样东西——
 *  1. `.vue` 文件（它不知道那是组件）
 *  2. 宿主塞在 window 上的 __ModuleLoader__
 * 不给声明，编译器会一路报错，构建虽然还能过但满屏红。
 */

declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>
  export default component
}

interface Window {
  /** 宿主的模块加载器。脚本执行时用它注册插件。 */
  __ModuleLoader__: {
    load: (module: {
      id: string
      factory: (require: (name: string) => any) => unknown
    }) => void
  }
}
