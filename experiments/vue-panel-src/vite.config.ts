/**
 * 构建配置：把 src/client 编成一个 IIFE 文件，输出到 lib/client.js。
 *
 * ▍为什么要构建
 * 宿主的插槽只吃 React 组件，但界面想用 Vue 写。做法是外层留一个几行的
 * React 包壳，里面 createApp 把 Vue 挂进去。Vue 必须被打包进来，
 * 所以需要这一步。
 *
 * ▍为什么是 iife 不是 esm
 * 宿主的模块加载器是把 client.js 当脚本执行的（执行时它会自己去调
 * window.__ModuleLoader__.load）。IIFE 在两种加载方式下都能跑，ESM 不行。
 *
 * ▍emptyOutDir 为什么必须是 false
 * 输出目录是 lib/，而 lib/ 里还有宿主半边 index.js / tools.js / prompt.js。
 * 一旦允许清空目录，构建一次就把那三个删了——整个插件直接挂。
 */
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import cssInjectedByJs from 'vite-plugin-css-injected-by-js'
import { fileURLToPath } from 'node:url'

const entry = fileURLToPath(new URL('./src/client/index.ts', import.meta.url))

export default defineConfig({
  // 这个插件把 SFC 里的样式内联进 JS，运行时自己插 <style>。
  // 不装它的话 Vite 会抽出独立的 .css 文件，而宿主只加载 client.js，样式永远加载不到。
  plugins: [vue(), cssInjectedByJs()],
  build: {
    lib: {
      entry,
      formats: ['iife'],
      name: 'KnowledgeTutorPanel',
      fileName: () => 'client.js',
    },
    outDir: 'lib',
    emptyOutDir: false,
    minify: true,
    target: 'chrome110',
  },
})
