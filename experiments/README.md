# 实验：Vue + TS 版面板

**结论：能做，但不用。** 留在这里当学习材料，不再是主线。

## 为什么放弃

技术上它跑得通：外层一个十几行的 React 壳，里面 `createApp` 把 Vue 挂进去，
构建产物也能在假 DOM 里注册好所有插槽。但在这个宿主里它不划算：

1. **插槽只吃 React 组件**，Vue 必须包一层，等于两套 UI 运行时共存
2. **多一个构建步骤**：改界面要 `vite build`，React 版改完刷新就生效
3. **多 120KB 产物**（gzip 45KB）——Vue 运行时被打进去了
4. **出问题看不到**：构建产物在宿主里没跑起来时，拿不到浏览器控制台就只能靠重启试

而导航栏、卡片、进度条、下划线动画这些，React 一样做，还没上面这些成本。

## 要跑它

```bash
pnpm install                     # 装 vue/vite（devDependencies）
node node_modules/vite/bin/vite.js build --config experiments/vue-panel-src/vite.config.ts
```

产物会输出到 `experiments/vue-panel-src/lib/client.js`（不覆盖主线的那个）。
想换成 Vue 版，把产物拷到 `lib/client.js` 即可——但先想清楚上面四条。

## 当时的源码

- `src/client/index.ts` —— React 壳 + mermaid 渲染
- `src/client/Panel.vue` —— 外壳：导航栏 + 四个页签
- `src/client/Overview.vue` —— 三块数字 + 进度条 + 接下来学
- `src/client/ConceptGroups.vue` —— 按领域分组的概念列表
- `src/client/Settings.vue` —— 设置页（预告）
- `src/client/api.ts` —— 拉数据 + 分组
