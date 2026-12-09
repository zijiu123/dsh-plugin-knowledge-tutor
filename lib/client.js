/**
 * ══════════════════════════════════════════════════════════════════════════
 * 这个文件：浏览器半边（界面 + mermaid 渲染）
 * ══════════════════════════════════════════════════════════════════════════
 *
 * ▍它为什么会存在
 *   1. 左栏一个图标，点开占满主区域：导航栏 + 概览 / 还没学会 / 已掌握 / 设置
 *   2. 点一条概念能展开详情，并且能就地改（标记懂了、标为没懂、移出清单、删除）
 *   3. 设置页的开关是真的，改了会写进 config.json，下一轮讲解就按它来
 *   4. 把模型输出的 mermaid 代码块画成图（宿主那个绘图插件换了皮肤就不认了）
 *
 * ▍为什么不用 Vue
 * 试过了，能做但没必要：插槽只吃 React，Vue 得塞进一个壳，等于两套 UI 运行时
 * 共存、多一个构建步骤、多 120KB 产物。React 同样能做这套界面，改完刷新就生效。
 * 那次尝试留在 experiments/vue-panel-src/。
 *
 * ▍三条硬规矩
 *   1. 必须用 window.__ModuleLoader__.load({ id, factory }) 这个壳
 *   2. 只能 require 宿主给的包（react）
 *   3. 所有钩子都包 try/catch —— 面板挂了不能拖累对话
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
     * 全部用宿主的设计变量（--dsw-...），主题切换不会错乱。
     * 类名统一 kt- 前缀。视觉上刻意做"轻"：浅边框、很小很软的阴影、
     * 大圆角、行间 1px 缝。重边框和大色块是"丑"的主要来源。
     */
    const CSS = [
      // 面板自己当滚动容器。
      // 踩过两次：只给 min-height 时内容一长就被宿主裁掉、翻不动；
      // 只给 max-height 又会在切页签时整块高度跳变。
      // 所以给它确定的高度（撑满宿主给的空间，兜底 100vh），内容在框里滚：
      // 框不动 → 不跳；内容超长 → 能翻。
      '.kt-tutor{width:100%;box-sizing:border-box;max-width:820px;margin:0 auto;padding:28px 24px 40px;font-size:13px;color:var(--dsw-alias-label-primary,#1a1d23);height:100%;max-height:100vh;overflow-y:auto;overscroll-behavior:contain;scrollbar-gutter:stable}',

      // 头部
      '.kt-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;margin-bottom:22px}',
      '.kt-title{margin:0;font-size:19px;font-weight:600;letter-spacing:-.02em}',
      '.kt-sub{margin:6px 0 0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary,#8b93a1)}',

      // 按钮
      '.kt-btn{height:30px;padding:0 14px;border-radius:9px;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.1));background:var(--dsw-alias-bg-module-platform,#fff);color:var(--dsw-alias-label-primary,#1a1d23);font:inherit;font-size:12px;cursor:pointer;transition:background .15s ease,border-color .15s ease,transform .06s ease}',
      '.kt-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.08))}',
      '.kt-btn:active:not(:disabled){transform:scale(.98)}',
      '.kt-btn:disabled{opacity:.5;cursor:default}',
      '.kt-btn-primary{background:var(--dsw-alias-state-business-primary,#4b7bec);border-color:transparent;color:#fff}',
      '.kt-btn-primary:hover:not(:disabled){filter:brightness(1.06);background:var(--dsw-alias-state-business-primary,#4b7bec)}',
      '.kt-btn-danger{color:#d64545;border-color:rgba(214,69,69,.35)}',
      '.kt-btn-danger:hover:not(:disabled){background:rgba(214,69,69,.08)}',

      // 导航栏：下划线指示器用 transform，不动布局
      '.kt-nav{display:flex;gap:2px;margin-bottom:24px;border-bottom:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.08))}',
      '.kt-tab{position:relative;padding:0 15px 12px;border:0;background:none;font:inherit;font-size:13px;color:var(--dsw-alias-label-tertiary,#8b93a1);cursor:pointer;transition:color .18s ease}',
      '.kt-tab:hover{color:var(--dsw-alias-label-primary,#1a1d23)}',
      '.kt-tab[data-active="true"]{color:var(--dsw-alias-label-primary,#1a1d23);font-weight:600}',
      '.kt-tab::after{content:"";position:absolute;left:9px;right:9px;bottom:-1px;height:2px;border-radius:2px;background:var(--dsw-alias-state-business-primary,#4b7bec);transform:scaleX(0);transform-origin:center;transition:transform .2s cubic-bezier(.4,0,.2,1)}',
      '.kt-tab[data-active="true"]::after{transform:scaleX(1)}',
      '.kt-badge{margin-left:6px;padding:1px 6px;border-radius:999px;font-size:10px;font-weight:500;background:rgba(127,127,127,.13);color:var(--dsw-alias-label-tertiary,#8b93a1)}',

      // 页签切换的淡入：换 key 重挂时触发，避免"啪一下换屏"
      '@keyframes kt-fade{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}',
      '.kt-page{min-height:420px;animation:kt-fade .18s ease both}',

      // 统计卡
      '.kt-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}',
      '.kt-stat{padding:18px 20px;border-radius:16px;background:var(--dsw-alias-bg-module-platform,#fff);border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.07));box-shadow:0 1px 2px rgba(0,0,0,.03)}',
      '.kt-num{font-size:28px;font-weight:600;line-height:1.05;font-variant-numeric:tabular-nums;letter-spacing:-.02em}',
      '.kt-unit{margin-left:2px;font-size:14px;font-weight:500;opacity:.5}',
      '.kt-cap{margin-top:8px;font-size:12px;color:var(--dsw-alias-label-tertiary,#8b93a1)}',

      // 进度条
      '.kt-bar{height:6px;border-radius:999px;overflow:hidden;background:rgba(127,127,127,.14)}',
      '.kt-bar-fill{height:100%;border-radius:999px;background:var(--dsw-alias-state-business-primary,#4b7bec);transition:width .45s cubic-bezier(.4,0,.2,1)}',

      // 区块标题
      '.kt-block-title{margin:0 0 10px;font-size:12px;font-weight:600;letter-spacing:.03em;color:var(--dsw-alias-label-secondary,#5b6472)}',

      // 列表：行之间 1px 缝，不用重边框
      '.kt-list{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:1px;border-radius:14px;overflow:hidden;background:var(--dsw-alias-border-l2,rgba(0,0,0,.06))}',
      '.kt-row{display:flex;align-items:center;gap:10px;padding:12px 16px;background:var(--dsw-alias-bg-module-platform,#fff);transition:background .14s ease;cursor:pointer;border:0;width:100%;font:inherit;text-align:left;color:inherit}',
      '.kt-row:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.07))}',
      '.kt-row-static{cursor:default}',
      '.kt-row-static:hover{background:var(--dsw-alias-bg-module-platform,#fff)}',
      '.kt-chev{margin-left:auto;flex:none;font-size:15px;line-height:1;color:var(--dsw-alias-label-tertiary,#8b93a1);opacity:0;transition:opacity .14s ease,transform .14s ease}',
      '.kt-row:hover .kt-chev{opacity:1;transform:translateX(2px)}',

      // 状态点
      '.kt-dot{flex:none;width:7px;height:7px;border-radius:50%}',
      '.kt-dot-ok{background:#2fb344}',
      '.kt-dot-bad{background:#e5534b}',
      '.kt-dot-todo{background:#8ab4f8}',
      '.kt-dot-idle{background:#c0c4cc}',

      '.kt-name{flex:none;max-width:58%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.kt-note{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;color:var(--dsw-alias-label-tertiary,#8b93a1)}',

      // 分组
      '.kt-group{margin-bottom:22px}',
      '.kt-group:last-child{margin-bottom:0}',
      '.kt-group-title{display:flex;align-items:center;gap:8px;margin:0 0 9px;font-size:12px;font-weight:600;letter-spacing:.03em;color:var(--dsw-alias-label-secondary,#5b6472)}',

      // 空状态
      '.kt-empty{margin:0;padding:56px 24px;text-align:center;font-size:13px;line-height:22px;color:var(--dsw-alias-label-tertiary,#8b93a1)}',
      '.kt-state{margin:0;padding:64px 24px;text-align:center;font-size:13px;color:var(--dsw-alias-label-tertiary,#8b93a1)}',
      '.kt-error{display:flex;flex-direction:column;align-items:center;gap:14px;color:var(--dsw-alias-label-secondary,#5b6472)}',

      // 设置卡
      '.kt-card{padding:18px 20px;border-radius:16px;background:var(--dsw-alias-bg-module-platform,#fff);border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.07));box-shadow:0 1px 2px rgba(0,0,0,.03);margin-bottom:14px}',
      '.kt-path{margin:0 0 8px;font-family:var(--ds-font-family-code,ui-monospace,monospace);font-size:11px;line-height:18px;word-break:break-all}',
      '.kt-hint{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary,#8b93a1)}',

      // 设置项：一行一个，左边说明右边控件
      '.kt-field{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:9px 0;border-top:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.06))}',
      '.kt-field:first-of-type{border-top:0;padding-top:2px}',
      '.kt-field-label{font-size:13px}',
      '.kt-field-desc{margin-top:3px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary,#8b93a1)}',
      '.kt-seg{display:inline-flex;flex:none;padding:2px;border-radius:9px;background:rgba(127,127,127,.1)}',
      '.kt-seg-item{padding:4px 11px;border:0;border-radius:7px;background:none;font:inherit;font-size:12px;color:var(--dsw-alias-label-tertiary,#8b93a1);cursor:pointer;transition:background .15s ease,color .15s ease}',
      '.kt-seg-item[data-on="true"]{background:var(--dsw-alias-bg-module-platform,#fff);color:var(--dsw-alias-label-primary,#1a1d23);font-weight:500;box-shadow:0 1px 2px rgba(0,0,0,.06)}',
      '.kt-sw{flex:none;position:relative;width:38px;height:22px;border-radius:999px;border:0;background:rgba(127,127,127,.24);cursor:pointer;transition:background .18s ease}',
      '.kt-sw[data-on="true"]{background:var(--dsw-alias-state-business-primary,#4b7bec)}',
      '.kt-sw::after{content:"";position:absolute;top:3px;left:3px;width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.2);transition:transform .18s cubic-bezier(.4,0,.2,1)}',
      '.kt-sw[data-on="true"]::after{transform:translateX(16px)}',

      // 详情抽屉
      '.kt-overlay{position:fixed;inset:0;background:rgba(0,0,0,.28);z-index:60;opacity:0;pointer-events:none;transition:opacity .2s ease}',
      '.kt-overlay[data-open="true"]{opacity:1;pointer-events:auto}',
      '.kt-drawer{position:fixed;top:0;right:0;bottom:0;width:min(380px,92vw);z-index:61;display:flex;flex-direction:column;background:var(--dsw-alias-bg-module-platform,#fff);border-left:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.1));box-shadow:-8px 0 24px rgba(0,0,0,.08);transform:translateX(100%);transition:transform .22s cubic-bezier(.4,0,.2,1)}',
      '.kt-drawer[data-open="true"]{transform:none}',
      '.kt-drawer-head{display:flex;align-items:flex-start;gap:12px;padding:20px 20px 14px}',
      '.kt-drawer-title{margin:0;font-size:15px;font-weight:600;line-height:1.4;word-break:break-word}',
      '.kt-drawer-close{margin-left:auto;flex:none;width:26px;height:26px;border:0;border-radius:8px;background:none;color:var(--dsw-alias-label-tertiary,#8b93a1);font-size:16px;line-height:1;cursor:pointer}',
      '.kt-drawer-close:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.08))}',
      '.kt-drawer-body{flex:1;overflow-y:auto;padding:0 20px 20px}',
      '.kt-kv{display:flex;gap:10px;padding:9px 0;border-top:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.06));font-size:12px}',
      '.kt-k{flex:none;width:56px;color:var(--dsw-alias-label-tertiary,#8b93a1)}',
      '.kt-v{flex:1;min-width:0;line-height:18px;word-break:break-word}',
      '.kt-actions{display:flex;flex-wrap:wrap;gap:8px;padding-top:14px}',
      '.kt-domain-pick{display:flex;flex-wrap:wrap;gap:6px;padding:4px 0 12px}',
      '.kt-chip{padding:3px 10px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12));background:none;font:inherit;font-size:11px;color:var(--dsw-alias-label-secondary,#5b6472);cursor:pointer;transition:background .14s ease,border-color .14s ease}',
      '.kt-chip:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.08))}',
      '.kt-chip-on{background:var(--dsw-alias-state-business-primary,#4b7bec);border-color:transparent;color:#fff}',
      '.kt-drawer-foot{padding:14px 20px 20px;border-top:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.06))}',

      // 图
      '.kt-toolbar{display:flex;align-items:center;gap:10px;margin-bottom:16px}',

      '.kt-search{flex:1;min-width:0;height:32px;padding:0 12px;border-radius:10px;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.1));background:transparent;font:inherit;font-size:12px;color:inherit;outline:none;transition:border-color .15s ease}',
      '.kt-search:focus{border-color:var(--dsw-alias-state-business-primary,#4b7bec)}',
      '.kt-search::placeholder{color:var(--dsw-alias-label-tertiary,#8b93a1)}',

      '.kt-toast{position:fixed;left:50%;bottom:32px;transform:translateX(-50%);z-index:62;display:flex;align-items:center;gap:14px;padding:10px 16px;border-radius:12px;background:rgba(28,30,36,.94);color:#fff;font-size:12px;box-shadow:0 6px 20px rgba(0,0,0,.24);animation:kt-fade .18s ease both}',
      '.kt-toast button{border:0;background:none;color:#8ab4f8;font:inherit;font-size:12px;font-weight:600;cursor:pointer;padding:0}',

      '@media (max-width:640px){.kt-stats{grid-template-columns:1fr}.kt-tutor{padding:20px 16px 32px}.kt-field{flex-direction:column;align-items:flex-start;gap:8px}}',

      '.kt-tree-side{position:absolute;top:12px;right:12px;width:min(300px,74%);max-height:calc(100% - 24px);overflow-y:auto;padding:16px 18px;border-radius:14px;background:rgba(22,26,36,.88);border:1px solid rgba(255,255,255,.12);box-shadow:0 8px 24px rgba(0,0,0,.28);backdrop-filter:blur(10px);color:#eef2f8}',
      '.kt-tree-side-head{display:flex;align-items:flex-start;gap:8px;margin-bottom:10px}',
      '.kt-tree-side-title{margin:0;flex:1;font-size:14px;font-weight:600;line-height:1.4;word-break:break-word}',
      '.kt-tree-empty{margin:0;padding:40px 0;text-align:center;font-size:12px;line-height:20px;color:var(--dsw-alias-label-tertiary,#8b93a1)}',
      '.kt-tree-steps{margin-top:12px}',
      '.kt-tree-step{display:flex;align-items:baseline;gap:8px;padding:5px 0;border-top:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.05));font-size:12px}',
      '.kt-tree-step-no{flex:none;width:16px;color:var(--dsw-alias-label-tertiary,#8b93a1);font-variant-numeric:tabular-nums}',
      '.kt-tree-step-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',

      '.kt-tree{position:relative;width:100%;height:min(58vh,460px);border-radius:16px;overflow:hidden;background:radial-gradient(circle at 50% 40%,rgba(70,110,180,.18),rgba(10,14,24,.06) 70%);border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.07))}',
      '.kt-tree-canvas{display:block;width:100%;height:100%;cursor:grab;touch-action:none}',
      '.kt-tree-canvas:active{cursor:grabbing}',
      '.kt-tree-hud{position:absolute;left:14px;bottom:12px;display:flex;gap:12px;align-items:baseline;font-size:11px;color:var(--dsw-alias-label-tertiary,#8b93a1);pointer-events:none}',
      '.kt-tree-tip{opacity:.65}',
      '.kt-tree-card{position:absolute;right:14px;bottom:12px;max-width:56%;padding:9px 13px;border-radius:11px;background:rgba(24,28,38,.78);color:#fff;backdrop-filter:blur(6px)}',
      '.kt-tree-card-title{font-size:12px;font-weight:600;line-height:1.4;word-break:break-word}',
      '.kt-tree-card-kind{margin-top:3px;font-size:11px;color:rgba(255,255,255,.62)}',
      '.kt-md{margin-top:2px;max-height:380px;overflow:auto;padding:4px 2px}',
      '.kt-md h1,.kt-md h2,.kt-md h3{margin:14px 0 8px;line-height:1.35;font-weight:600}',
      '.kt-md h1{font-size:16px}',
      '.kt-md h2{font-size:14px}',
      '.kt-md h3{font-size:13px}',
      '.kt-md p{margin:8px 0;line-height:1.75}',
      '.kt-md ul,.kt-md ol{margin:8px 0;padding-left:20px}',
      '.kt-md li{margin:4px 0;line-height:1.7}',
      '.kt-md code{padding:1px 5px;border-radius:5px;background:rgba(127,127,127,.14);font-family:var(--ds-font-family-code,ui-monospace,monospace);font-size:11px}',
      '.kt-md pre{margin:10px 0;padding:12px 14px;border-radius:10px;background:rgba(127,127,127,.08);overflow-x:auto}',
      '.kt-md pre code{padding:0;background:none;font-size:12px;line-height:1.6;white-space:pre}',
      '.kt-md blockquote{margin:10px 0;padding:6px 0 6px 12px;border-left:3px solid var(--dsw-alias-border-l2,rgba(0,0,0,.15));color:var(--dsw-alias-label-tertiary,#8b93a1)}',
      '.kt-md table{width:100%;border-collapse:collapse;margin:10px 0;font-size:12px}',
      '.kt-md th,.kt-md td{padding:6px 10px;border-bottom:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.08));text-align:left;vertical-align:top}',
      '.kt-md th{font-weight:600;color:var(--dsw-alias-label-secondary,#5b6472)}',
      '.kt-chip-due{flex:none;margin-left:6px;padding:1px 7px;border-radius:999px;font-size:10px;background:rgba(224,160,60,.16);color:#c9852a}',
      '.kt-note-time{flex:none;font-size:11px;color:var(--dsw-alias-label-tertiary,#8b93a1);font-variant-numeric:tabular-nums}',
      '.kt-note-edit{width:100%;min-height:240px;padding:12px 14px;border-radius:10px;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12));background:transparent;color:inherit;font-family:var(--ds-font-family-code,ui-monospace,monospace);font-size:12px;line-height:1.65;resize:vertical;outline:none}',
      '.kt-note-edit:focus{border-color:var(--dsw-alias-state-business-primary,#4b7bec)}',
      '.kt-note{white-space:pre-wrap;word-break:break-word;font-family:var(--ds-font-family-code,ui-monospace,monospace);font-size:12px;line-height:1.65;max-height:340px;overflow:auto;padding:12px 14px;border-radius:10px;background:rgba(127,127,127,.06);margin-top:2px}',
      '.kt-note-toolbar{display:flex;align-items:center;gap:8px;margin-bottom:8px}',
      '.kt-note-title{flex:1;min-width:0;font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.kt-plan-block{margin-bottom:14px}',
      '.kt-plan-head{display:flex;align-items:center;gap:10px;margin-bottom:6px}',
      '.kt-plan-name{flex:1;min-width:0;text-align:left;border:0;background:none;font:inherit;font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary,#1a1d23);cursor:pointer;padding:0}',
      '.kt-plan-time{margin-left:8px;font-size:11px;font-weight:400;color:var(--dsw-alias-label-tertiary,#8b93a1)}',
      '.kt-plan{width:100%;border-collapse:collapse;margin-top:4px;font-size:12px}',
      '.kt-plan th{text-align:left;font-weight:600;color:var(--dsw-alias-label-tertiary,#8b93a1);padding:6px 10px;border-bottom:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.08))}',
      '.kt-plan td{padding:9px 10px;border-bottom:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.05));vertical-align:top;line-height:18px}',
      '.kt-plan tr:last-child td{border-bottom:0}',
      '.kt-plan .kt-step{width:34px;color:var(--dsw-alias-label-tertiary,#8b93a1);font-variant-numeric:tabular-nums}',
      '.kt-plan .kt-state-col{width:52px;text-align:right;color:var(--dsw-alias-label-tertiary,#8b93a1)}',
      '.kt-plan .kt-done{color:#2fb344}',
      '.kt-plan .kt-title{color:var(--dsw-alias-label-primary,#1a1d23);font-weight:500}',
      '.kt-loc{display:flex;gap:8px;margin-top:10px;align-items:center}',
      '.kt-link{margin-top:10px;border:0;background:none;font:inherit;font-size:12px;color:var(--dsw-alias-label-tertiary,#8b93a1);cursor:pointer;text-decoration:underline;text-underline-offset:2px;padding:0}',
      '.kt-link:hover{color:var(--dsw-alias-label-secondary,#5b6472)}',
      '.kt-warn{display:flex;gap:10px;margin-top:10px;padding:10px 12px;border-radius:10px;background:rgba(230,160,60,.12);border:1px solid rgba(230,160,60,.35)}',
      '.kt-warn-icon{flex:none;width:16px;height:16px;border-radius:50%;background:#e0a03c;color:#fff;font-size:11px;font-weight:700;line-height:16px;text-align:center}',
      '.kt-warn-title{font-size:12px;font-weight:600}',
      '.kt-warn-text{margin-top:2px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary,#5b6472)}',
      '.kt-input{flex:1;min-width:0;height:30px;padding:0 10px;border-radius:9px;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12));background:transparent;font:inherit;font-size:12px;color:inherit;outline:none;transition:border-color .15s ease}',
      '.kt-input:focus{border-color:var(--dsw-alias-state-business-primary,#4b7bec)}',
      '.kt-diagram{margin:8px 0;padding:8px;border-radius:8px;background:rgba(127,127,127,.06);overflow-x:auto}',
      '.kt-diagram svg{max-width:100%;height:auto;display:block;margin:0 auto}',
    ].join('\n')

    function injectCss() {
      if (document.querySelector('style[data-plugin="dsh-plugin-knowledge-tutor"]') !== null) return
      const tag = document.createElement('style')
      tag.dataset.plugin = 'dsh-plugin-knowledge-tutor'
      tag.textContent = CSS
      document.head.appendChild(tag)
    }

    // ══════════════════════════════════════════════════════════════════════
    // 二、数据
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

    /** 把档案拆成界面要用的东西；queueItems 是后端按关键词猜过领域的待学项。 */
    function splitArchive(archive, queueItems) {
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
          // 最初学这个概念的那轮会话：面板里"去复习"要跳回去
          sessionId: entry?.sessionId ?? null,
          kind: 'concept',
        }
        if (verdict === '懂了' || verdict === '练成了') known.push(item)
        else unknown.push(item)
      }
      // 后端会额外给一份带领域的待学项；拿不到就退回纯字符串（领域一律未分类）
      const source = Array.isArray(queueItems)
        ? queueItems
        : (archive.queue ?? []).map((name) => ({ name, domain: '未分类' }))
      const queue = source.map((item) => ({
        name: item.name, verdict: '待学', note: null, domain: item.domain ?? '未分类', updatedAt: null, kind: 'todo',
      }))

      // 最近 7 天：算的是"这七天里有多少条被更新过"，给概览页用
      const weekAgo = Date.now() - 7 * 24 * 3600 * 1000
      const recent = known.filter((item) => item.updatedAt !== null && new Date(item.updatedAt).getTime() >= weekAgo).length

      return { known, unknown, queue, total: known.length + unknown.length, recent }
    }

    function dotClass(item) {
      if (item.verdict === '懂了' || item.verdict === '练成了') return 'kt-dot kt-dot-ok'
      if (item.verdict === '没懂') return 'kt-dot kt-dot-bad'
      if (item.kind === 'todo') return 'kt-dot kt-dot-todo'
      return 'kt-dot kt-dot-idle'
    }

    /** 统一取 JSON：失败要把服务端的原因带出来，不然界面只能显示"出错了"。 */
    async function request(url, options) {
      const response = await fetch(url, options)
      const body = await response.json()
      if (body?.ok !== true) {
        throw new Error(body?.error?.message ?? body?.error?.code ?? `请求失败 (${response.status})`)
      }
      return body.value
    }

    const loadArchive = () => request('/tutor/api/archive', { method: 'GET' })
    const loadConfig = () => request('/tutor/api/config', { method: 'GET' })
    const saveConfig = (patch) => request('/tutor/api/config', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(patch),
    })
    /** 搬家：把档案和配置挪到用户指定的目录。 */
    const relocateTo = (root) => request('/tutor/api/location', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ root }),
    })

    /** 生成或删除一份笔记。 */
    const actOnNote = (name, action, extra) => request('/tutor/api/note', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, action, ...(extra ?? {}) }),
    })

    /** 弹系统文件夹选择框。取消时返回 dir=null。 */
    const pickFolder = () => request('/tutor/api/pick-folder', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    })

    /** 清空档案（界面上要用户确认过才发）。 */
    const resetArchive = () => request('/tutor/api/reset', { method: 'POST' })

    /** 让宿主按关键词把没有领域的概念补一次。 */
    const classify = () => request('/tutor/api/classify', { method: 'POST' })

    const actOnConcept = (payload) => request('/tutor/api/concept', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    })

    // ══════════════════════════════════════════════════════════════════════
    // 三、组件
    // ══════════════════════════════════════════════════════════════════════

    /** 概览：三块数字 + 进度 + 接下来学什么。 */
    function Overview({ known, unknown, queue, total, recent, onOpen, plans, openPlan, onOpenPlan, onPlanClear, dueCount, onGoReview }) {
      const percent = total === 0 ? 0 : Math.round((known.length / total) * 100)
      const next = [...unknown.slice(0, 2), ...queue].slice(0, 3)

      if (total === 0 && queue.length === 0) {
        return h('p', { className: 'kt-empty' },
          '档案还是空的。', h('br'), '去「学习模式」里问一个你真不懂的概念，它会把结论记到这儿。')
      }

      return h('div', { className: 'kt-page' },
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

        h('div', { className: 'kt-bar', style: { marginTop: '20px' } },
          h('div', { className: 'kt-bar-fill', style: { width: percent + '%' } })),

        // 注意别把这个按钮推到右边缘：右下角常驻第三方挂件（宠物之类）会盖住它，
        // 点下去点到的是挂件。所以跟着文字靠左排。
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '12px', marginTop: '10px', flexWrap: 'wrap' } },
          h('p', { className: 'kt-hint', style: { margin: '0' } },
            recent > 0 ? '最近 7 天掌握了 ' + String(recent) + ' 个' : '最近 7 天还没有新掌握的概念'),
          dueCount > 0
            ? h('button', { className: 'kt-btn kt-btn-primary', onClick: onGoReview }, '该复习 ' + String(dueCount) + ' 个 →')
            : null),

        // 路线表：开讲前摊开的"走哪几站、每站为了什么"。
        // 可以有好几趟（你换过话题），默认展开最新的那趟，其余折叠成一行。
        plans.length > 0
          ? h('div', { style: { marginTop: '28px' } },
            h('h3', { className: 'kt-block-title' }, '学习路线'),
            plans.map((item) => {
              const open = openPlan === null ? item.concept === plans[0].concept : openPlan === item.concept
              return h('div', { key: item.concept, className: 'kt-plan-block' },
                h('div', { className: 'kt-plan-head' },
                  h('button', {
                    className: 'kt-plan-name',
                    onClick: () => onOpenPlan(open ? '' : item.concept),
                  },
                    (open ? '▾ ' : '▸ ') + item.concept,
                    item.updatedAt
                      ? h('span', { className: 'kt-plan-time' }, '更新于 ' + new Date(item.updatedAt).toLocaleDateString('zh-CN'))
                      : null),
                  h('button', { className: 'kt-btn', onClick: () => onPlanClear(item.concept) }, '结束这趟')),

                open
                  ? h('table', { className: 'kt-plan' },
                    h('thead', null, h('tr', null,
                      h('th', { className: 'kt-step' }, '#'),
                      h('th', null, '要学什么'),
                      h('th', null, '为什么要学'),
                      h('th', { className: 'kt-state-col' }, '状态'))),
                    h('tbody', null,
                      item.steps.map((step, index) => h('tr', { key: step.title },
                        h('td', { className: 'kt-step' }, String(index + 1)),
                        h('td', { className: 'kt-title' }, step.title),
                        h('td', null, step.why),
                        h('td', { className: 'kt-state-col' + (step.status === 'done' ? ' kt-done' : '') },
                          step.status === 'done' ? '✓' : '○')))))
                  : null,
              )
            }))
          : null,

        next.length > 0
          ? h('div', { style: { marginTop: '28px' } },
            h('h3', { className: 'kt-block-title' }, '接下来学'),
            h('ul', { className: 'kt-list' },
              next.map((item) => h('li', { key: 'next-' + item.name },
                h('button', { className: 'kt-row', onClick: () => onOpen(item) },
                  h('span', { className: 'kt-arrow', style: { color: 'var(--dsw-alias-state-business-primary,#4b7bec)' } }, '›'),
                  h('span', { className: 'kt-name' }, item.name),
                  h('span', { className: 'kt-note' },
                    item.note ?? (item.kind === 'todo' ? '在待学清单里' : item.verdict)),
                  h('span', { className: 'kt-chev' }, '›'),
                )),
              ))
            )
          : null,
      )
    }

    /** 一组概念（按领域分组）。待学页和已学页共用。 */
    function ConceptGroups({ groups, empty, onOpen, toolbar, dueSet }) {
      return h('div', { className: 'kt-page' },
        toolbar ?? null,
        groups.length === 0 ? h('p', { className: 'kt-empty' }, empty) : null,
        groups.length === 0 ? null : groups.map(([domain, items]) => h('section', { className: 'kt-group', key: domain },
          h('h3', { className: 'kt-group-title' }, domain, h('span', { className: 'kt-badge' }, String(items.length))),
          h('ul', { className: 'kt-list' },
            items.map((item) => h('li', { key: item.name },
              h('button', { className: 'kt-row', onClick: () => onOpen(item) },
                h('span', { className: dotClass(item) }),
                h('span', { className: 'kt-name' }, item.name),
                dueSet !== undefined && dueSet.has(item.name)
                  ? h('span', { className: 'kt-chip kt-chip-due' }, '该复习')
                  : null,
                h('span', { className: 'kt-note' },
                  item.note ?? (item.kind === 'todo' ? '还没开始' : item.verdict)),
                h('span', { className: 'kt-chev' }, '›'),
              )),
            ),
          ),
        )),
      )
    }

    /** 界面状态存哪：浏览器 localStorage，一个键装全部。 */
    const UI_KEY = 'dsh-tutor-ui-v1'

    /** 读回上次的界面状态。读不到/坏了/没有 localStorage 都返回空对象。 */
    function loadUiState() {
      try {
        const raw = globalThis.localStorage?.getItem(UI_KEY)
        if (raw === null || raw === undefined || raw === '') return {}
        const parsed = JSON.parse(raw)
        return typeof parsed === 'object' && parsed !== null ? parsed : {}
      } catch {
        return {}
      }
    }

    /**
     * 写界面状态。
     *
     * 为什么值得做：用户切到知识树、刷新一下又回到概览；搜索词也没了。
     * 这不算 bug，但每次都像"被打断"。存的是纯外观状态，丢了也不影响数据。
     */
    function saveUiState(patch) {
      try {
        const merged = { ...loadUiState(), ...(patch ?? {}) }
        globalThis.localStorage?.setItem(UI_KEY, JSON.stringify(merged))
      } catch {
        /* 隐私模式/配额满：静默失败，不影响使用 */
      }
    }

    /**
     * 把 ISO 时间写成"人能读"的样子。
     *
     * 为什么要分三档：笔记多了以后，人关心的是"哪份是新的"。
     * 今天写的显示"今天 15:20"，隔一天的显示"昨天"，再早就直接给日期。
     */
    function formatNoteTime(iso) {
      if (iso === null || iso === undefined || iso === '') return ''
      const date = new Date(iso)
      if (Number.isNaN(date.getTime())) return ''
      const now = new Date()
      const time = String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0')
      const isSameDay = date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate()
      if (isSameDay) return '今天 ' + time
      const yesterday = new Date(now)
      yesterday.setDate(now.getDate() - 1)
      if (date.getFullYear() === yesterday.getFullYear() && date.getMonth() === yesterday.getMonth() && date.getDate() === yesterday.getDate()) {
        return '昨天 ' + time
      }
      return (date.getMonth() + 1) + '/' + date.getDate() + ' ' + time
    }

    /** 把一段行内文本里的 **粗体** 和 `代码` 拆成节点。够用就行，不追求完整 markdown。 */
    function renderInline(text, keyPrefix) {
      const parts = []
      const pattern = /(\*\*[^*]+\*\*|`[^`]+`)/g
      let last = 0
      let match = pattern.exec(text)
      while (match !== null) {
        if (match.index > last) parts.push(text.slice(last, match.index))
        const token = match[0]
        if (token.startsWith('**')) {
          parts.push(h('strong', { key: keyPrefix + parts.length }, token.slice(2, -2)))
        } else {
          parts.push(h('code', { key: keyPrefix + parts.length }, token.slice(1, -1)))
        }
        last = match.index + token.length
        match = pattern.exec(text)
      }
      if (last < text.length) parts.push(text.slice(last))
      return parts
    }

    /**
     * 够用的 Markdown 渲染：标题、列表、表格、代码块、引用、粗体、行内代码。
     *
     * 为什么不用现成的库：这个插件零依赖，而面板里要渲染的就是笔记这种
     * 结构简单的文本。自己解析 60 行，比塞一个 30KB 的渲染器划算。
     * 注意全程用 React 节点拼，不走 innerHTML——笔记内容是模型写的，不能当 HTML 信。
     */
    function MarkdownView({ markdown }) {
      const lines = String(markdown ?? '').replace(/\r\n/g, '\n').split('\n')
      const blocks = []
      let index = 0

      const flushList = (ordered, items) => blocks.push(
        ordered
          ? h('ol', { key: 'b' + blocks.length }, items.map((item, i) => h('li', { key: i }, renderInline(item, 'li' + i))))
          : h('ul', { key: 'b' + blocks.length }, items.map((item, i) => h('li', { key: i }, renderInline(item, 'li' + i)))),
      )

      while (index < lines.length) {
        const line = lines[index]

        // 代码块
        if (/^\s*```/.test(line)) {
          const code = []
          index += 1
          while (index < lines.length && !/^\s*```/.test(lines[index])) {
            code.push(lines[index])
            index += 1
          }
          index += 1
          blocks.push(h('pre', { key: 'b' + blocks.length }, h('code', null, code.join('\n'))))
          continue
        }

        // 标题
        const heading = /^(#{1,6})\s+(.*)$/.exec(line)
        if (heading !== null) {
          const level = Math.min(heading[1].length, 3)
          blocks.push(h('h' + level, { key: 'b' + blocks.length }, renderInline(heading[2], 'h')))
          index += 1
          continue
        }

        // 表格
        if (/^\s*\|/.test(line)) {
          const rows = []
          while (index < lines.length && /^\s*\|/.test(lines[index])) {
            rows.push(lines[index])
            index += 1
          }
          const cellsOf = (row) => row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim())
          const header = cellsOf(rows[0])
          const body = rows.slice(1).filter((row) => !/^[\s|:-]+$/.test(row)).map(cellsOf)
          blocks.push(h('table', { key: 'b' + blocks.length },
            h('thead', null, h('tr', null, header.map((cell, i) => h('th', { key: i }, renderInline(cell, 'th' + i))))),
            h('tbody', null, body.map((row, r) => h('tr', { key: r }, row.map((cell, c) => h('td', { key: c }, renderInline(cell, 'td' + c))))))))
          continue
        }

        // 列表
        if (/^\s*[-*]\s+/.test(line)) {
          const items = []
          while (index < lines.length && /^\s*[-*]\s+/.test(lines[index])) {
            items.push(lines[index].replace(/^\s*[-*]\s+/, ''))
            index += 1
          }
          flushList(false, items)
          continue
        }
        if (/^\s*\d+[.)]\s+/.test(line)) {
          const items = []
          while (index < lines.length && /^\s*\d+[.)]\s+/.test(lines[index])) {
            items.push(lines[index].replace(/^\s*\d+[.)]\s+/, ''))
            index += 1
          }
          flushList(true, items)
          continue
        }

        // 引用
        if (/^\s*>\s?/.test(line)) {
          const quoted = []
          while (index < lines.length && /^\s*>/.test(lines[index])) {
            quoted.push(lines[index].replace(/^\s*>\s?/, ''))
            index += 1
          }
          blocks.push(h('blockquote', { key: 'b' + blocks.length }, renderInline(quoted.join(' '), 'q')))
          continue
        }

        // 空行
        if (line.trim() === '') {
          index += 1
          continue
        }

        // 普通段落
        blocks.push(h('p', { key: 'b' + blocks.length }, renderInline(line, 'p')))
        index += 1
      }

      return h('div', { className: 'kt-md' }, blocks)
    }

    /**
     * 把档案折成一棵三层树：领域 → 主题 → 站。
     *
     * 为什么单独拆成一个纯函数：画图那部分没法测（要 canvas），
     * 但"谁挂在谁下面、学会了没"这部分可以——而且它才是容易出错的地方。
     *
     * 节点 kind：
     *   root   根
     *   domain 领域（AI / 编程 / …）
     *   topic  主题（概念或计划的名字）
     *   step   计划里的一站
     */
    function buildTree(archive) {
      const concepts = archive?.concepts ?? {}
      const plans = archive?.plans ?? {}
      const queue = Array.isArray(archive?.queue) ? archive.queue : []

      const root = { id: 'root', kind: 'root', label: '我的知识树', children: [] }
      const domainNodes = new Map()

      const ensureDomain = (domain) => {
        const name = domain && String(domain).trim() !== '' ? domain : '未分类'
        if (domainNodes.has(name)) return domainNodes.get(name)
        const node = { id: 'domain:' + name, kind: 'domain', label: name, children: [], done: false }
        domainNodes.set(name, node)
        root.children.push(node)
        return node
      }

      // 主题：计划和概念都算，同名合并
      const topics = new Map()
      for (const [name, entry] of Object.entries(concepts)) {
        topics.set(name, {
          name,
          domain: entry?.domain ?? '未分类',
          verdict: entry?.verdict ?? null,
          done: entry?.verdict === '懂了' || entry?.verdict === '练成了',
          steps: [],
        })
      }
      for (const [name, plan] of Object.entries(plans)) {
        const existing = topics.get(name)
        const steps = Array.isArray(plan?.steps) ? plan.steps : []
        if (existing === undefined) {
          topics.set(name, { name, domain: '未分类', verdict: null, done: false, steps })
        } else {
          existing.steps = steps
        }
      }

      for (const topic of topics.values()) {
        const parent = ensureDomain(topic.domain)
        const node = {
          id: 'topic:' + topic.name,
          kind: 'topic',
          label: topic.name,
          done: topic.done,
          verdict: topic.verdict,
          children: [],
        }
        parent.children.push(node)
        for (const step of topic.steps) {
          node.children.push({
            id: 'step:' + topic.name + ':' + step.title,
            kind: 'step',
            label: step.title,
            done: step.status === 'done',
            children: [],
          })
        }
      }

      // 待学项挂在根上单独一层，标成"种子"
      for (const item of queue) {
        root.children.push({
          id: 'queue:' + item,
          kind: 'seed',
          label: item,
          done: false,
          children: [],
        })
      }

      return root
    }

    /**
     * 把一个树的节点翻译成"给人看的一段东西"。
     *
     * 纯函数，不碰 canvas 也不碰 React——因为"点这个节点该显示什么"
     * 才是容易搞错的地方（比如 step 节点要知道自己属于哪个主题）。
     */
    function describeNode(root, archive, id) {
      if (id === null || id === undefined) return null
      const [kind, ...rest] = String(id).split(':')

      if (kind === 'root') {
        const stats = countTree(root)
        return {
          title: '我的知识树',
          kindLabel: '全部',
          fields: [
            { k: '知识点', v: String(stats.total) },
            { k: '已掌握', v: String(stats.done) },
            { k: '领域', v: String(root.children.filter((child) => child.kind === 'domain').length) },
          ],
          steps: [],
        }
      }

      if (kind === 'domain') {
        const name = rest.join(':')
        const node = root.children.find((child) => child.kind === 'domain' && child.label === name)
        const topics = node === undefined ? [] : node.children
        return {
          title: name,
          kindLabel: '领域',
          fields: [
            { k: '主题', v: String(topics.length) },
            { k: '已掌握', v: String(topics.filter((topic) => topic.done).length) },
          ],
          steps: [],
        }
      }

      if (kind === 'topic') {
        const name = rest.join(':')
        const entry = archive?.concepts?.[name] ?? null
        const plan = archive?.plans?.[name] ?? null
        const steps = Array.isArray(plan?.steps) ? plan.steps : []
        return {
          title: name,
          kindLabel: entry === null ? '在学' : entry.verdict,
          fields: [
            { k: '领域', v: entry?.domain ?? '未分类' },
            { k: '更新', v: entry?.updatedAt ? new Date(entry.updatedAt).toLocaleDateString('zh-CN') : '—' },
            ...(entry?.note ? [{ k: '卡在', v: entry.note }] : []),
          ],
          steps: steps.map((step) => ({ title: step.title, status: step.status })),
          openable: true,
        }
      }

      if (kind === 'step') {
        const topic = rest[0] ?? ''
        const title = rest.slice(1).join(':')
        const plan = archive?.plans?.[topic] ?? null
        const step = (plan?.steps ?? []).find((item) => item.title === title)
        return {
          title,
          kindLabel: step?.status === 'done' ? '已完成' : '还没学',
          fields: [
            { k: '属于', v: topic },
            { k: '为什么学', v: step?.why ?? '—' },
          ],
          steps: [],
          openable: true,
        }
      }

      // 待学的种子
      return {
        title: rest.join(':'),
        kindLabel: '待学',
        fields: [{ k: '状态', v: '还在待学清单里，没开始' }],
        steps: [],
      }
    }

    /** 数一遍：一共几个知识点、会了几个。 */
    function countTree(root) {
      let total = 0
      let done = 0
      const walk = (node) => {
        if (node.kind === 'topic' || node.kind === 'step' || node.kind === 'seed') {
          total += 1
          if (node.done) done += 1
        }
        for (const child of node.children) walk(child)
      }
      walk(root)
      return { total, done }
    }

    /**
     * 把树摊到 3D 坐标上。
     *
     * 三层各占一个环：领域在外圈、主题在内圈、站在更小的环上。
     * 用环而不是直线，是因为转起来好看，而且分支不会互相压住。
     */
    function layoutTree(root) {
      const nodes = []
      const edges = []

      const push = (node, x, y, z, depth) => {
        const item = { ...node, x, y, z, depth }
        nodes.push(item)
        return item
      }

      const rootNode = push(root, 0, 0, 0, 0)
      const domains = root.children.filter((child) => child.kind === 'domain')
      const seeds = root.children.filter((child) => child.kind !== 'domain')

      domains.forEach((domain, domainIndex) => {
        const angle = (domainIndex / Math.max(1, domains.length)) * Math.PI * 2
        const node = push(domain, Math.cos(angle) * 150, Math.sin(domainIndex * 1.7) * 14, Math.sin(angle) * 150, 1)
        edges.push({ from: rootNode, to: node })

        domain.children.forEach((topic, topicIndex) => {
          const spread = (topicIndex / Math.max(1, domain.children.length)) * Math.PI * 2
          const tx = node.x + Math.cos(spread) * 62
          const tz = node.z + Math.sin(spread) * 62
          const topicNode = push(topic, tx, node.y + 26, tz, 2)
          edges.push({ from: node, to: topicNode })

          topic.children.forEach((step, stepIndex) => {
            const ring = (stepIndex / Math.max(1, topic.children.length)) * Math.PI * 2
            const stepNode = push(step, tx + Math.cos(ring) * 26, topicNode.y + 20, tz + Math.sin(ring) * 26, 3)
            edges.push({ from: topicNode, to: stepNode })
          })
        })
      })

      // 待学的种子放在最底下，像还没发芽的
      seeds.forEach((seed, index) => {
        const angle = (index / Math.max(1, seeds.length)) * Math.PI * 2
        const node = push(seed, Math.cos(angle) * 92, -58, Math.sin(angle) * 92, 1)
        edges.push({ from: rootNode, to: node })
      })

      return { nodes, edges }
    }

    /**
     * 知识树：三层 3D 结构，能拖能缩放，点节点看详情。
     *
     * 为什么自己画不用 three.js：宿主没有对我们暴露静态文件，
     * 真 three.js 只能塞进包里（90KB → 800KB）或者走 CDN（离线就废）。
     * 这里需要的其实只有「透视投影 + 深度排序 + 旋转」三件事，
     * 下面两百行就够了，而且不会因为网络挂掉。
     */
    function KnowledgeTree({ root, archive, onOpenTopic, onGoNotes }) {
      const canvasRef = react.useRef(null)
      const viewRef = react.useRef({ yaw: 0.6, pitch: -0.35, zoom: 1, manual: false })
      const [selected, setSelected] = react.useState(null)
      // 画循环里要读"当前选中谁"，但不希望每次点击都重启动画，
      // 所以用 ref 传值，effect 依赖只留 tree。
      const selectedRef = react.useRef(null)
      react.useEffect(() => { selectedRef.current = selected }, [selected])

      const tree = react.useMemo(() => layoutTree(root), [root])
      const stats = react.useMemo(() => countTree(root), [root])

      /**
       * 把 3D 坐标投到屏幕上。
       *
       * 注意它要在组件作用域里：同一个投影函数，画的时候要用，
       * 点击做命中测试的时候也要用。之前它藏在 useEffect 里，
       * 点击那一侧根本引用不到 → 点节点直接抛错、什么都不显示。
       */
      const project = (node, width, height) => {
        const view = viewRef.current
        const cosYaw = Math.cos(view.yaw)
        const sinYaw = Math.sin(view.yaw)
        const cosPitch = Math.cos(view.pitch)
        const sinPitch = Math.sin(view.pitch)

        const x1 = node.x * cosYaw - node.z * sinYaw
        const z1 = node.x * sinYaw + node.z * cosYaw
        const y2 = node.y * cosPitch - z1 * sinPitch
        const z2 = node.y * sinPitch + z1 * cosPitch

        const depth = z2 + 460
        const scale = (view.zoom * 420) / Math.max(60, depth)
        return { sx: width / 2 + x1 * scale, sy: height / 2 + y2 * scale, scale, depth }
      }

      react.useEffect(() => {
        const canvas = canvasRef.current
        if (canvas === null || typeof canvas.getContext !== 'function') return undefined
        const ctx = canvas.getContext('2d')
        if (ctx === null || ctx === undefined) return undefined
        let frame = 0
        let alive = true

        const draw = () => {
          if (!alive) return
          const view = viewRef.current
          // 没在拖的时候让自己慢慢转——静止的图看着像死了
          if (!view.manual) view.yaw += 0.0022

          const ratio = window.devicePixelRatio || 1
          const width = canvas.clientWidth || 640
          const height = canvas.clientHeight || 420
          if (canvas.width !== Math.floor(width * ratio) || canvas.height !== Math.floor(height * ratio)) {
            canvas.width = Math.floor(width * ratio)
            canvas.height = Math.floor(height * ratio)
          }
          ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
          ctx.clearRect(0, 0, width, height)

          const projected = new Map()
          for (const node of tree.nodes) projected.set(node.id, project(node, width, height))

          // 先画远的，近的盖在上面 —— 这才是"有深度"的关键
          const ordered = [...tree.nodes].sort((left, right) => projected.get(right.id).depth - projected.get(left.id).depth)

          // 边
          for (const edge of tree.edges) {
            const a = projected.get(edge.from.id)
            const b = projected.get(edge.to.id)
            const alpha = Math.max(0.06, Math.min(0.34, 0.34 - (a.depth + b.depth) / 2400))
            ctx.strokeStyle = 'rgba(120,150,200,' + alpha.toFixed(3) + ')'
            ctx.lineWidth = Math.max(0.6, Math.min(1.6, (a.scale + b.scale) * 0.5))
            ctx.beginPath()
            ctx.moveTo(a.sx, a.sy)
            ctx.lineTo(b.sx, b.sy)
            ctx.stroke()
          }

          // 节点
          for (const node of ordered) {
            const p = projected.get(node.id)
            const size = Math.max(1.6, Math.min(9, (node.kind === 'domain' ? 7 : node.kind === 'topic' ? 5 : 3.2) * p.scale))
            const isSelected = selectedRef.current === node.id

            if (node.done) {
              // 学会了：发光。越靠外圈光越亮，像结了果
              const glow = ctx.createRadialGradient(p.sx, p.sy, 0, p.sx, p.sy, size * 3.4)
              glow.addColorStop(0, 'rgba(120,230,170,0.55)')
              glow.addColorStop(1, 'rgba(120,230,170,0)')
              ctx.fillStyle = glow
              ctx.beginPath()
              ctx.arc(p.sx, p.sy, size * 3.4, 0, Math.PI * 2)
              ctx.fill()
              ctx.fillStyle = '#5fd39a'
            } else if (node.kind === 'seed') {
              ctx.fillStyle = 'rgba(150,170,210,0.35)'
            } else if (node.verdict === '没懂') {
              ctx.fillStyle = '#e5736b'
            } else {
              ctx.fillStyle = 'rgba(150,165,200,0.55)'
            }

            ctx.beginPath()
            ctx.arc(p.sx, p.sy, size, 0, Math.PI * 2)
            ctx.fill()

            if (isSelected) {
              ctx.strokeStyle = 'rgba(255,255,255,0.9)'
              ctx.lineWidth = 1.6
              ctx.beginPath()
              ctx.arc(p.sx, p.sy, size + 4, 0, Math.PI * 2)
              ctx.stroke()
            }

            // 只在够大或者被选中时写字，不然满屏蚂蚁
            const showLabel = isSelected || (node.kind === 'domain' && p.scale > 0.55) || (node.kind === 'topic' && p.scale > 0.95)
            if (showLabel) {
              ctx.fillStyle = isSelected ? 'rgba(255,255,255,0.96)' : 'rgba(180,195,220,0.72)'
              ctx.font = (node.kind === 'domain' ? '12px ' : '11px ') + 'system-ui, sans-serif'
              ctx.textAlign = 'center'
              const label = node.label.length > 12 ? node.label.slice(0, 11) + '…' : node.label
              ctx.fillText(label, p.sx, p.sy - size - 6)
            }
          }

          frame = window.requestAnimationFrame(draw)
        }

        frame = window.requestAnimationFrame(draw)

        // 页面切到后台就别画了：rAF 在后台照样每秒触发 60 次，
        // 白烧 CPU 和电池。切回来再接着画。
        const onVisibility = () => {
          if (document.hidden === true) {
            if (frame !== 0) {
              window.cancelAnimationFrame(frame)
              frame = 0
            }
            return
          }
          if (frame === 0 && alive) frame = window.requestAnimationFrame(draw)
        }
        document.addEventListener('visibilitychange', onVisibility)

        return () => {
          alive = false
          document.removeEventListener('visibilitychange', onVisibility)
          if (frame !== 0) window.cancelAnimationFrame(frame)
        }
      }, [tree])

      // 指针：拖 = 转，滚 = 缩放，点 = 选
      const handlers = {
        onPointerDown: (event) => {
          const view = viewRef.current
          view.dragging = { x: event.clientX, y: event.clientY, moved: 0 }
          view.manual = true
        },
        onPointerMove: (event) => {
          const view = viewRef.current
          if (view.dragging === undefined) return
          const dx = event.clientX - view.dragging.x
          const dy = event.clientY - view.dragging.y
          view.dragging = { x: event.clientX, y: event.clientY, moved: view.dragging.moved + Math.abs(dx) + Math.abs(dy) }
          view.yaw += dx * 0.008
          view.pitch = Math.max(-1.1, Math.min(1.1, view.pitch + dy * 0.006))
        },
        onPointerUp: (event) => {
          const view = viewRef.current
          const moved = view.dragging?.moved ?? 0
          view.dragging = undefined
          // 几乎没动 = 当点击：挑最近的节点
          if (moved > 6) return
          const canvas = canvasRef.current
          if (canvas === null) return
          const rect = canvas.getBoundingClientRect()
          const x = event.clientX - rect.left
          const y = event.clientY - rect.top
          let best = null
          let bestDistance = 26
          for (const node of tree.nodes) {
            const p = project(node, rect.width, rect.height)
            const distance = Math.hypot(p.sx - x, p.sy - y)
            if (distance < bestDistance) {
              bestDistance = distance
              best = node
            }
          }
          setSelected(best === null ? null : best.id)
        },
        onWheel: (event) => {
          event.preventDefault()
          const view = viewRef.current
          view.zoom = Math.max(0.45, Math.min(2.6, view.zoom * (event.deltaY > 0 ? 0.92 : 1.08)))
        },
      }

      const detail = react.useMemo(() => describeNode(root, archive, selected), [root, archive, selected])

      return h('div', { className: 'kt-tree' },
        h('canvas', { ref: canvasRef, className: 'kt-tree-canvas', ...handlers }),

        h('div', { className: 'kt-tree-hud' },
          h('span', null, stats.done + ' / ' + stats.total + ' 个知识点'),
          h('span', { className: 'kt-tree-tip' }, selected === null ? '拖一下转起来，点一个点看详情' : '点空白处取消选择')),

        // 详情浮在右边，不占树的宽度 —— 树本来就小，一劈两半更看不清
        detail === null
          ? null
          : h('aside', { className: 'kt-tree-side' },
            h('div', { className: 'kt-tree-side-head' },
              h('h3', { className: 'kt-tree-side-title' }, detail.title),
              h('span', { className: 'kt-badge' }, detail.kindLabel),
              h('button', { className: 'kt-drawer-close', onClick: () => setSelected(null), 'aria-label': '关闭' }, '×')),

            detail.fields.map((field) => h('div', { className: 'kt-kv', key: field.k },
              h('span', { className: 'kt-k' }, field.k),
              h('span', { className: 'kt-v' }, field.v))),

            detail.steps.length > 0
              ? h('div', { className: 'kt-tree-steps' },
                h('div', { className: 'kt-block-title' }, '这一段的路'),
                detail.steps.map((step, index) => h('div', { className: 'kt-tree-step', key: step.title },
                  h('span', { className: 'kt-tree-step-no' }, String(index + 1)),
                  h('span', { className: 'kt-tree-step-title' }, step.title),
                  h('span', { className: step.status === 'done' ? 'kt-done' : '' }, step.status === 'done' ? '✓' : '○'))))
              : null,

            detail.openable === true
              ? h('div', { className: 'kt-actions' },
                h('button', { className: 'kt-btn kt-btn-primary', onClick: () => onOpenTopic(detail.title) }, '打开详情'),
                h('button', { className: 'kt-btn', onClick: onGoNotes }, '看笔记'))
              : null),
      )
    }

    /**
     * 笔记页：每个学习主题一份。
     *
     * 两种来源标在徽标上：导师写的（对话里整理的，含提问）> 面板生成的（只有骨架）。
     * 用户自己决定要不要生成——不点就不生成，不占地方。
     */
    function NotesView({ topics, onGenerate, onDelete, onCopy, onExport, onOpenDir, busy, preview, onTogglePreview, editing, draft, onEditStart, onEditChange, onEditSave, onEditCancel, onDetailed }) {
      const withNote = topics.filter((topic) => topic.note !== null)
      // 有笔记的按时间倒序（新的在上），还没笔记的排后面
      const ordered = [...topics].sort((left, right) => {
        if (left.noteAt === null && right.noteAt === null) return 0
        if (left.noteAt === null) return 1
        if (right.noteAt === null) return -1
        return String(right.noteAt).localeCompare(String(left.noteAt))
      })

      return h('div', { className: 'kt-page' },
        // 顶部一条：预览/源码 + 打开目录
        h('div', { className: 'kt-toolbar' },
          h('button', {
            className: 'kt-btn',
            onClick: () => onTogglePreview(preview !== true),
            disabled: withNote.length === 0,
          }, preview === true ? '看源码' : '看预览'),
          h('button', { className: 'kt-btn', onClick: () => onOpenDir('notes') }, '打开笔记目录'),
          h('span', { className: 'kt-hint', style: { flex: '1', textAlign: 'right' } },
            withNote.length === 0 ? '还没有笔记' : String(withNote.length) + ' 份笔记')),

        topics.length === 0
          ? h('p', { className: 'kt-empty' }, '还没有可以记笔记的主题。', h('br'), '去学习模式里学点东西，回这儿就能给它记笔记。')
          : null,

        ordered.map((topic) => h('div', { className: 'kt-card', key: topic.concept },
          h('div', { className: 'kt-note-toolbar' },
            h('span', { className: 'kt-note-title' }, topic.concept),
            topic.note === null
              ? null
              : h('span', { className: 'kt-badge' }, (topic.note.source === 'model' ? '导师整理' : '面板生成') + (topic.note.editedAt ? ' · 已改' : '')),
            topic.note === null
              ? null
              : h('span', { className: 'kt-note-time', title: new Date(topic.note.editedAt ?? topic.note.updatedAt).toLocaleString('zh-CN') },
                formatNoteTime(topic.note.editedAt ?? topic.note.updatedAt)),

            topic.note === null
              ? h('button', { className: 'kt-btn kt-btn-primary', disabled: busy, onClick: () => onGenerate(topic.concept) }, '生成笔记')
              : h(react.Fragment, null,
                h('button', { className: 'kt-btn', disabled: busy, onClick: () => onEditStart(topic.concept, topic.note.markdown) }, '编辑'),
                h('button', {
                  className: 'kt-btn',
                  disabled: busy,
                  title: '跳到上次学这个概念的那轮会话，替你发一句"整理成笔记"',
                  onClick: () => onDetailed(topic.concept),
                }, '让导师写详细版'),
                h('button', { className: 'kt-btn', disabled: busy, onClick: () => onCopy(topic.note.markdown) }, '复制'),
                h('button', { className: 'kt-btn', disabled: busy, onClick: () => onExport(topic.concept) }, '导出 .md'),
                h('button', { className: 'kt-btn', disabled: busy, onClick: () => onGenerate(topic.concept) }, '重新生成'),
                h('button', { className: 'kt-btn kt-btn-danger', disabled: busy, onClick: () => onDelete(topic.concept) }, '删除'))),

          topic.note === null
            ? h('div', null,
              h('p', { className: 'kt-hint' }, '还没有笔记。点「生成笔记」从档案里拼一份骨架。'),
              h('button', {
                className: 'kt-btn',
                style: { marginTop: '8px' },
                disabled: busy,
                onClick: () => onDetailed(topic.concept),
              }, '让导师写详细版（含你问过的问题）'))
            : editing === topic.concept
              ? h('div', null,
                h('textarea', {
                  className: 'kt-note-edit',
                  value: draft,
                  spellCheck: false,
                  onChange: (event) => onEditChange(event.target.value),
                }),
                h('div', { className: 'kt-actions' },
                  h('button', { className: 'kt-btn kt-btn-primary', disabled: busy, onClick: onEditSave }, '保存'),
                  h('button', { className: 'kt-btn', disabled: busy, onClick: onEditCancel }, '取消')))
              : preview === true
                ? h(MarkdownView, { markdown: topic.note.markdown })
                : h('pre', { className: 'kt-note' }, topic.note.markdown),
        )),
      )
    }

    /**
     * 存储位置：输入框 + 保存 + 还原默认。
     *
     * 为什么要它：用户可能想把档案放到别的盘（比如 D:\学习）。但数据目录本身
     * 是可配置的、配置又存在数据目录里——所以后端留了一个固定不动的指针文件
     * location.json，这个输入框改的是指针指向哪。
     */
    function LocationField({ current, onRelocate, onPickFolder, busy, picking, systemDrive }) {
      const [value, setValue] = react.useState(current)
      const [manual, setManual] = react.useState(false)
      react.useEffect(() => { setValue(current) }, [current])

      return h('div', null,
        h('div', { className: 'kt-field-label', style: { marginTop: '14px' } }, '档案存放位置'),
        h('div', { className: 'kt-field-desc', style: { marginTop: '3px' } }, '档案和配置都放这个目录。复制过去，原文件留作备份。'),
        h('div', { className: 'kt-path', style: { marginTop: '8px' } }, current || '（还没读到）'),

        systemDrive
          ? h('div', { className: 'kt-warn' },
            h('span', { className: 'kt-warn-icon' }, '!'),
            h('div', null,
              h('div', { className: 'kt-warn-title' }, '现在放在系统盘'),
              h('div', { className: 'kt-warn-text' }, '装系统、清理、重装都可能连带它。建议换个空闲的盘（比如 D:）。')))
          : null,

        h('div', { className: 'kt-loc' },
          h('button', { className: 'kt-btn kt-btn-primary', disabled: busy || picking, onClick: onPickFolder },
            picking ? '请在弹窗里选…' : '选择文件夹…'),
          systemDrive
            ? h('button', { className: 'kt-btn', disabled: busy || picking, onClick: () => onRelocate('') }, '还原默认')
            : h('button', { className: 'kt-btn', disabled: busy || picking, onClick: () => onRelocate('') }, '还原默认')),

        h('button', {
          className: 'kt-link',
          onClick: () => setManual(manual !== true),
        }, manual ? '收起手填' : '或手动输入路径'),

        manual
          ? h('div', { className: 'kt-loc' },
            h('input', {
              className: 'kt-input',
              value,
              placeholder: '绝对路径，例如 D:\\我的学习档案',
              onChange: (event) => setValue(event.target.value),
            }),
            h('button', { className: 'kt-btn', disabled: busy, onClick: () => onRelocate(value) }, '保存'))
          : null,
      )
    }

    /**
     * 拼一段"接着上次学"的提示词。
     *
     * 为什么带上结论和卡点：新会话是白纸，只给概念名等于从头再来。
     * 把档案里已有的判断塞进去，导师才知道从哪一层接上。
     */
    function buildPrompt(item) {
      const parts = ['我想接着学「' + item.name + '」。']
      if (item.verdict && item.verdict !== '待学') parts.push('上次的结论是：' + item.verdict + '。')
      if (item.note) parts.push('当时卡在：' + item.note + '。')
      parts.push('请从断点接着讲，不要从头开始。')
      return parts.join('')
    }

    /**
     * 试着打开一个新会话。
     *
     * 客户端没有"新建会话并发送"的接口（翻遍已装插件只有 openSession(id)，
     * 那是打开已有会话）。但外壳侧栏有个新建按钮，点它等于用户自己点——比 DOM 注入安全。
     * 找不到就算了，用户自己点也一样。
     */
    function openNewSession() {
      try {
        const button = document.querySelector('button[class*="newSession"]')
        if (button instanceof HTMLElement) {
          button.click()
          return true
        }
      } catch { /* 拿不到就算了 */ }
      return false
    }

    /** 一个开关，绑定一个布尔配置项。 */
    function Toggle({ label, desc, value, onChange }) {
      return h('div', { className: 'kt-field' },
        h('div', null,
          h('div', { className: 'kt-field-label' }, label),
          desc ? h('div', { className: 'kt-field-desc' }, desc) : null),
        h('button', {
          className: 'kt-sw',
          'data-on': String(value === true),
          'aria-pressed': value === true,
          onClick: () => onChange(value !== true),
        }),
      )
    }

    /** 二选一的分段控件。 */
    function Segmented({ label, desc, value, options, onChange }) {
      return h('div', { className: 'kt-field' },
        h('div', null,
          h('div', { className: 'kt-field-label' }, label),
          desc ? h('div', { className: 'kt-field-desc' }, desc) : null),
        h('div', { className: 'kt-seg' },
          options.map((option) => h('button', {
            key: option.value,
            className: 'kt-seg-item',
            'data-on': String(value === option.value),
            onClick: () => onChange(option.value),
          }, option.label))),
      )
    }

    /**
     * 设置页。
     *
     * 每个控件都是真的：改了立刻 POST，服务端写进 config.json，
     * 下一轮装配提示词时会被拼成一段"这一轮的设定"传给模型。
     */
    function Settings({ config, path, onSave, saving, missing, onClassify, dir, onRelocate, onExport, onExportAll, onImport, onReset, onPickFolder, picking, systemDrive, version, checking, onCheckUpdate }) {
      if (config === null) return h('p', { className: 'kt-state' }, '读取配置…')

      const set = (patch) => onSave(patch)

      return h('div', { className: 'kt-page' },
        h('div', { className: 'kt-card' },
          h('h3', { className: 'kt-block-title' }, '讲法'),
          h(Segmented, {
            label: '语气',
            desc: '影响它说话的温度，不影响内容',
            value: config.tone,
            options: [{ value: 'calm', label: '平和' }, { value: 'warm', label: '温和' }],
            onChange: (tone) => set({ tone }),
          }),
          h(Segmented, {
            label: '比喻',
            desc: '卡住才用，还是常举例子',
            value: config.metaphor,
            options: [{ value: 'onDemand', label: '卡住才用' }, { value: 'often', label: '常举例' }],
            onChange: (metaphor) => set({ metaphor }),
          }),
          h(Segmented, {
            label: '一条消息推进几层',
            desc: '层数多信息量大，但容易看晕',
            value: config.depth,
            options: [{ value: 'oneLayer', label: '一层' }, { value: 'twoLayer', label: '两层' }],
            onChange: (depth) => set({ depth }),
          }),
          h(Segmented, {
            label: '出题',
            desc: '讲完之后要不要提议做两道题',
            value: config.quiz,
            options: [{ value: 'offer', label: '可以提议' }, { value: 'never', label: '不要' }],
            onChange: (quiz) => set({ quiz }),
          }),
          h(Segmented, {
            label: '学习路线',
            desc: '按摸底裁剪会跳过你已经会的站；完整路线从头列到尾',
            value: config.planMode,
            options: [{ value: 'adaptive', label: '按摸底裁剪' }, { value: 'full', label: '完整路线' }],
            onChange: (planMode) => set({ planMode }),
          }),
        ),

        h('div', { className: 'kt-card' },
          h('h3', { className: 'kt-block-title' }, '行为'),
          h(Toggle, {
            label: '讲之前先读档',
            desc: '关掉后它可能想不起你之前卡在哪',
            value: config.recallFirst,
            onChange: (recallFirst) => set({ recallFirst }),
          }),
          h(Toggle, {
            label: '动手前先问一句',
            desc: '「要我现在动手，还是给你步骤自己来」',
            value: config.askBeforeActing,
            onChange: (askBeforeActing) => set({ askBeforeActing }),
          }),
          h(Toggle, {
            label: '允许自动记档',
            desc: '关掉后它不会自己往档案里写东西',
            value: config.autoRecord,
            onChange: (autoRecord) => set({ autoRecord }),
          }),
          saving ? h('p', { className: 'kt-hint', style: { marginTop: '10px' } }, '保存中…') : null,
        ),

        h('div', { className: 'kt-card' },
          h('h3', { className: 'kt-block-title' }, '档案'),
          h('p', { className: 'kt-path' }, path || '（还没读到）'),
          h('p', { className: 'kt-hint' }, '纯本地文件，不上传。删掉它就等于重置。'),
          h(LocationField, { current: dir, onRelocate, onPickFolder, busy: saving, picking, systemDrive }),
          h('div', { className: 'kt-actions', style: { paddingTop: '14px' } },
            h('button', { className: 'kt-btn', onClick: onExport, disabled: saving }, '导出笔记 JSON'),
            h('button', { className: 'kt-btn', onClick: onExportAll, disabled: saving }, '导出全部（换电脑用）'),
            h('label', { className: 'kt-btn', style: { cursor: 'pointer' } },
              '导入备份',
              h('input', {
                type: 'file',
                accept: '.json,application/json',
                style: { display: 'none' },
                onChange: (event) => {
                  const file = event.target.files?.[0]
                  if (file) onImport(file)
                  event.target.value = ''
                },
              })),
            h('button', { className: 'kt-btn kt-btn-danger', onClick: onReset, disabled: saving }, '清空档案'),
          ),
          h('div', { className: 'kt-actions', style: { paddingTop: '10px', alignItems: 'center' } },
            h('span', { className: 'kt-hint', style: { flex: '1' } }, '当前版本 ' + (version || '未知')),
            h('button', { className: 'kt-btn', onClick: onCheckUpdate, disabled: checking }, checking ? '检查中…' : '检查更新')),
          missing > 0
            ? h('div', { className: 'kt-field', style: { marginTop: '12px' } },
              h('div', null,
                h('div', { className: 'kt-field-label' }, '有 ' + String(missing) + ' 条没有分类'),
                h('div', { className: 'kt-field-desc' }, '按概念名里的关键词自动猜一次，猜不出会留着')),
              h('button', { className: 'kt-btn', onClick: onClassify, disabled: saving }, '自动补全'))
            : null,
        ),
      )
    }

    /**
     * 详情抽屉：点一条概念滑出来，显示细节，并且能就地改。
     *
     * 为什么用抽屉而不是跳页：改一条结论不该丢掉当前列表的位置，
     * 也不该重新加载整个页面。
     */
    function Drawer({ item, onClose, onAction, busy, onStart, onReview, reviewMiss }) {
      const open = item !== null
      // "去学它"的结果就地显示在这里——全局提示条在屏幕底部，容易被输入框和浮层挡住。
      const [startResult, setStartResult] = react.useState(null)

      // Esc 关闭：键盘用户不该非得去点那个叉。
      react.useEffect(() => {
        if (!open) return undefined
        const onKey = (event) => { if (event.key === 'Escape') onClose() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [open, onClose])

      const verdicts = [
        { value: '懂了', label: '懂了' },
        { value: '没懂', label: '没懂' },
        { value: '练成了', label: '练成了' },
        { value: '听过不了解', label: '听过不了解' },
      ]

      // 所有动作都放在内容区里，不贴抽屉底部：
      // 屏幕右下角常有第三方浮层（宠物、朗读面板），会把底部按钮盖住，点了没反应。
      const body = h('div', { className: 'kt-drawer-body' },
        h('div', { className: 'kt-kv' },
          h('span', { className: 'kt-k' }, '结论'),
          h('span', { className: 'kt-v' }, item === null ? '' : item.verdict)),
        h('div', { className: 'kt-kv' },
          h('span', { className: 'kt-k' }, '领域'),
          h('span', { className: 'kt-v' }, item === null ? '' : (item.domain || '未分类'))),

        // 领域能手改：模型判错、或者老数据没填时，用户自己点一下。只对真概念显示。
        item !== null && item.kind === 'concept'
          ? h('div', { className: 'kt-domain-pick' },
            DOMAIN_ORDER.filter((domain) => domain !== '未分类').map((domain) => h('button', {
              key: domain,
              className: 'kt-chip' + (item.domain === domain ? ' kt-chip-on' : ''),
              disabled: busy,
              onClick: () => onAction({ action: 'set', verdict: item.verdict, domain }),
            }, domain)))
          : null,

        item !== null && item.note
          ? h('div', { className: 'kt-kv' },
            h('span', { className: 'kt-k' }, '卡在'),
            h('span', { className: 'kt-v' }, item.note))
          : null,
        item !== null && item.updatedAt
          ? h('div', { className: 'kt-kv' },
            h('span', { className: 'kt-k' }, '记录于'),
            h('span', { className: 'kt-v' }, new Date(item.updatedAt).toLocaleString('zh-CN')))
          : null,

        h('div', { className: 'kt-actions' },
          verdicts.map((option) => h('button', {
            key: option.value,
            className: 'kt-btn' + (item !== null && item.verdict === option.value ? ' kt-btn-primary' : ''),
            disabled: busy,
            onClick: () => onAction({ action: 'set', verdict: option.value }),
          }, option.label))),

        item !== null && (item.verdict === '懂了' || item.verdict === '练成了')
          ? h('div', { style: { marginTop: '10px' } },
            h('button', {
              className: 'kt-btn kt-btn-primary',
              style: { width: '100%' },
              disabled: busy,
              onClick: () => onReview(item),
            }, '去复习'),
            reviewMiss === true
              ? h('p', { className: 'kt-hint', style: { margin: '8px 0 0' } },
                '找不到这个概念最初的会话了（可能已归档或被删除）。可以直接新开一轮，或者点下面「不用再提醒」。')
              : null,
            h('button', {
              className: 'kt-btn',
              style: { width: '100%', marginTop: '8px' },
              disabled: busy,
              onClick: () => onAction({ action: 'review' }),
            }, '不用再提醒'))
          : null,
        item !== null && item.kind === 'concept'
          ? h('button', {
            className: 'kt-btn kt-btn-primary',
            style: { width: '100%', marginTop: '10px' },
            disabled: busy,
            onClick: () => {
              const pending = onStart(item)
              if (pending !== null && typeof pending?.then === 'function') {
                pending.then((result) => setStartResult(result))
              }
            },
          }, '去学它')
          : null,

        startResult === null
          ? null
          : h('div', { className: 'kt-start' },
            h('p', { className: 'kt-hint', style: { margin: '10px 0 6px' } },
              startResult.copied
                ? '提示词已复制，点下面按钮开新会话（选「学习模式」），粘进去就行。'
                : '复制没成功，手动复制这段：'),
            startResult.copied
              ? null
              : h('pre', { className: 'kt-note' }, startResult.prompt),
            h('button', {
              className: 'kt-btn',
              style: { marginTop: '8px' },
              onClick: () => openNewSession(),
            }, '打开新会话')),

        h('div', { className: 'kt-actions', style: { paddingTop: '14px' } },
          item !== null && item.kind === 'todo'
            ? h('button', {
              className: 'kt-btn',
              disabled: busy,
              onClick: () => onAction({ action: 'queue-remove' }),
            }, '移出待学清单')
            : h('button', {
              className: 'kt-btn',
              disabled: busy,
              onClick: () => onAction({ action: 'forget' }),
            }, '又忘了，放回清单'),
          h('button', {
            className: 'kt-btn kt-btn-danger',
            disabled: busy,
            onClick: () => onAction({ action: 'delete' }),
          }, '删除这条')),
      )

      return h(react.Fragment, null,
        h('div', { className: 'kt-overlay', 'data-open': String(open), onClick: onClose }),
        h('aside', { className: 'kt-drawer', 'data-open': String(open) },
          open
            ? h(react.Fragment, null,
              h('div', { className: 'kt-drawer-head' },
                h('h3', { className: 'kt-drawer-title' }, item.name),
                h('button', { className: 'kt-drawer-close', onClick: onClose, 'aria-label': '关闭' }, '×')),
              body)
            : null),
      )
    }

    /** 面板外壳：头部 + 导航栏 + 内容 + 抽屉。 */
    function Panel() {
      // 初始值直接取上次的：刷新不再回到概览
      const savedUi = react.useMemo(() => loadUiState(), [])
      const [tab, setTab] = react.useState(savedUi.tab ?? 'overview')
      const [loading, setLoading] = react.useState(true)
      const [error, setError] = react.useState(null)
      const [archive, setArchive] = react.useState(null)
      const [archiveFilePath, setArchiveFilePath] = react.useState('')
      const [config, setConfig] = react.useState(null)
      const [configPath, setConfigPath] = react.useState('')
      const [selected, setSelected] = react.useState(null)
      const [busy, setBusy] = react.useState(false)
      const [saving, setSaving] = react.useState(false)
      const [queueItems, setQueueItems] = react.useState(null)
      const [query, setQuery] = react.useState(typeof savedUi.query === 'string' ? savedUi.query : '')
      const [undo, setUndo] = react.useState(null)
      const [notice, setNotice] = react.useState(null)
      const [openPlan, setOpenPlan] = react.useState(typeof savedUi.openPlan === 'string' ? savedUi.openPlan : null)
      const [preview, setPreview] = react.useState(savedUi.preview !== false)
      const [picking, setPicking] = react.useState(false)
      // 笔记编辑：正在改哪一篇、草稿内容
      const [editingNote, setEditingNote] = react.useState(null)
      const [noteDraft, setNoteDraft] = react.useState('')
      const [storage, setStorage] = react.useState({ dir: '', systemDrive: false })
      // 到期该复习的概念名（后端算，界面只负责显示）
      const [due, setDue] = react.useState([])
      const [version, setVersion] = react.useState('')
      const [checking, setChecking] = react.useState(false)

      const load = react.useCallback(() => {
        setLoading(true)
        setError(null)
        Promise.all([loadArchive(), loadConfig()])
          .then(([archiveResult, configResult]) => {
            setArchive(archiveResult.archive)
            setArchiveFilePath(archiveResult.path)
            setQueueItems(archiveResult.queueItems ?? null)
            setStorage({
              dir: archiveResult.dataDir ?? '',
              systemDrive: archiveResult.systemDrive === true,
            })
            setDue(Array.isArray(archiveResult.due) ? archiveResult.due : [])
            setVersion(archiveResult.version ?? '')
            setConfig(configResult.config)
            setConfigPath(configResult.path)
          })
          .catch((err) => setError(err?.message ?? String(err)))
          .finally(() => setLoading(false))
      }, [])

      react.useEffect(() => { load() }, [load])

      const split = react.useMemo(
        () => splitArchive(archive ?? { version: 1, concepts: {}, queue: [] }, queueItems),
        [archive, queueItems])

      // 有多少条概念还没领域——设置页那个「自动补全」按钮靠它决定显不显示
      const missing = react.useMemo(
        () => Object.values(archive?.concepts ?? {}).filter((entry) => !entry?.domain).length,
        [archive])

      const onClassify = react.useCallback(() => {
        setSaving(true)
        classify()
          .then((result) => setArchive(result.archive))
          .catch((err) => setError(err?.message ?? String(err)))
          .finally(() => setSaving(false))
      }, [])

      /** 所有可以记笔记的主题：概念、计划、已有笔记的并集。 */
      const topics = react.useMemo(() => {
        const notes = archive?.notes ?? {}
        const merged = new Map()
        for (const [name, entry] of Object.entries(archive?.concepts ?? {})) {
          merged.set(name, { concept: name, at: entry?.updatedAt ?? null })
        }
        for (const [name, plan] of Object.entries(archive?.plans ?? {})) {
          const previous = merged.get(name)
          merged.set(name, { concept: name, at: previous?.at ?? plan?.updatedAt ?? null })
        }
        for (const [name, note] of Object.entries(notes)) {
          const previous = merged.get(name)
          merged.set(name, { concept: name, at: note?.updatedAt ?? previous?.at ?? null })
        }
        return [...merged.values()]
          .map((item) => {
            const note = notes[item.concept] ?? null
            return {
              ...item,
              note,
              // 笔记页按这个排序：编辑过的时间优先，其次生成时间
              noteAt: note === null ? null : (note.editedAt ?? note.updatedAt ?? null),
            }
          })
          .sort((left, right) => String(right.at ?? '').localeCompare(String(left.at ?? '')))
      }, [archive])

      /** 所有学习计划，最近更新的在前。 */
      const plans = react.useMemo(() => {
        const entries = Object.entries(archive?.plans ?? {})
          .filter(([, entry]) => Array.isArray(entry?.steps) && entry.steps.length > 0)
          .map(([concept, entry]) => ({ concept, steps: entry.steps, updatedAt: entry.updatedAt }))
        entries.sort((left, right) => String(right.updatedAt ?? '').localeCompare(String(left.updatedAt ?? '')))
        return entries
      }, [archive])

      /** 数据目录 = 配置路径去掉文件名。给设置页的输入框当当前值。 */
      const dataDir = react.useMemo(() => {
        if (!configPath) return ''
        const sep = configPath.includes('\\') ? '\\' : '/'
        const at = configPath.lastIndexOf(sep)
        return at > 0 ? configPath.slice(0, at) : configPath
      }, [configPath])

      /** 开始编辑一篇笔记。 */
      const onEditStart = react.useCallback((concept, markdown) => {
        setEditingNote(concept)
        setNoteDraft(markdown ?? '')
      }, [])

      /** 保存编辑后的笔记。 */
      const onEditSave = react.useCallback(() => {
        if (editingNote === null) return
        setBusy(true)
        actOnNote(editingNote, 'save', { markdown: noteDraft })
          .then((result) => {
            setArchive(result.archive)
            setEditingNote(null)
            setNotice({ kind: 'info', text: '笔记已保存。' })
          })
          .catch((err) => setError(err?.message ?? String(err)))
          .finally(() => setBusy(false))
      }, [editingNote, noteDraft])

      /**
       * 让导师写详细笔记：跳到那轮会话，并替你发一句话。
       *
       * 详细笔记必须由导师写——它才记得你课上问过什么。面板能做的只是把话带到。
       * 会话找不到时（老数据没有 sessionId、或已归档）明确告诉用户，不假装成功。
       */
      const onDetailedNote = react.useCallback((concept) => {
        const entry = archive?.concepts?.[concept] ?? null
        const sessionId = entry?.sessionId ?? null
        if (sessionId === null) {
          setNotice({ kind: 'info', text: '找不到这个概念的会话（可能是旧数据或已归档）。' })
          return
        }

        // 先让宿主登记"下一篇笔记记到 X 下"，再发消息。
        // 这样即使模型把笔记写成整轮课的名字，宿主也会归到 X 上——不靠模型自觉。
        request('/tutor/api/note', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: concept, action: 'request' }),
        }).catch(() => null).then(async () => {
          const opened = openSessionById(sessionId)
          const text = '帮我把「' + concept + '」这一部分整理成详细笔记，'
            + '包括讲清的要点、我问过的问题、我踩过的坑。'
          const sent = await sendToSession(sessionId, text)
          setNotice({
            kind: 'info',
            text: sent
              ? '已跳到那轮会话并发出了请求，笔记会记在「' + concept + '」下。'
              : opened
                ? '已跳到那轮会话，但自动发送没成功——手动说一句"帮我整理成笔记"即可。'
                : '跳转失败：这个会话可能已归档。',
          })
        })
      }, [archive])

      /** 去复习：跳到"上次学这个概念"的会话；找不到就告诉用户，而不是开新的。 */
      const [reviewMiss, setReviewMiss] = react.useState(false)
      const onReview = react.useCallback((item) => {
        const opened = openSessionById(item?.sessionId)
        setReviewMiss(opened !== true)
        if (opened !== true) {
          setNotice({ kind: 'info', text: '找不到这个概念最初的会话了。' })
        }
      }, [])

      /** 导出整包（档案 + 配置），换电脑直接导入。 */
      const onExportAll = react.useCallback(() => {
        request('/tutor/api/bundle', { method: 'GET' })
          .then((result) => {
            const blob = new Blob([JSON.stringify(result.bundle, null, 2)], { type: 'application/json' })
            const url = URL.createObjectURL(blob)
            const link = document.createElement('a')
            link.href = url
            link.download = 'tutor-backup.json'
            link.click()
            URL.revokeObjectURL(url)
            setNotice({ kind: 'info', text: '已导出全部（档案 + 配置）。' })
          })
          .catch((err) => setNotice({ kind: 'info', text: '导出失败：' + (err?.message ?? String(err)) }))
      }, [])

      /** 导入整包。导入前会覆盖当前档案——所以先问一句。 */
      const onImport = react.useCallback((file) => {
        if (!window.confirm('导入会覆盖当前的档案和设置，确定？\n（导入前会自动留一份备份）')) return
        file.text()
          .then((text) => request('/tutor/api/bundle', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ bundle: JSON.parse(text) }),
          }))
          .then((result) => {
            setArchive(result.archive)
            load()
            setNotice({ kind: 'info', text: '已导入：概念 ' + result.concepts + ' / 路线 ' + result.plans + ' / 笔记 ' + result.notes })
          })
          .catch((err) => setNotice({ kind: 'info', text: '导入失败：' + (err?.message ?? String(err)) }))
      }, [load])

      /** 手动检查 npm 上有没有新版本（不自动联网）。 */
      const onCheckUpdate = react.useCallback(() => {
        setChecking(true)
        fetch('https://registry.npmjs.org/dsh-plugin-knowledge-tutor/latest')
          .then((response) => response.json())
          .then((info) => {
            const latest = String(info?.version ?? '')
            if (latest === '') throw new Error('读不到版本号')
            setNotice({
              kind: 'info',
              text: latest === version
                ? '已是最新版 ' + latest
                : '有新版本 ' + latest + '（当前 ' + version + '），在插件面板里重新安装即可',
            })
          })
          .catch(() => setNotice({ kind: 'info', text: '查不到（可能没联网），当前版本 ' + version }))
          .finally(() => setChecking(false))
      }, [version])

      /** 弹系统文件夹选择框；选好了直接搬家。 */
      const onPickFolder = react.useCallback(() => {
        setPicking(true)
        pickFolder()
          .then((result) => {
            if (result?.dir) return relocateTo(result.dir).then(() => load())
            return undefined
          })
          .catch((err) => setError(err?.message ?? String(err)))
          .finally(() => setPicking(false))
      }, [load])

      /** 搬家：成功后会重拉一次，路径和档案都会刷新。 */
      const onRelocate = react.useCallback((root) => {
        setSaving(true)
        relocateTo(root)
          .then(() => load())
          .catch((err) => setError(err?.message ?? String(err)))
          .finally(() => setSaving(false))
      }, [load])

      // 搜索：名字和备注都搜。空查询等于不过滤。
      const keyword = query.trim().toLowerCase()
      const matches = (item) => keyword === '' ||
        item.name.toLowerCase().includes(keyword) ||
        (item.note ?? '').toLowerCase().includes(keyword)

      const queueGroups = react.useMemo(
        () => groupByDomain([...split.unknown, ...split.queue].filter(matches)), [split, keyword])
      const knownGroups = react.useMemo(
        () => groupByDomain(split.known.filter(matches)), [split, keyword])

      /** 对某条概念执行一个动作，然后用服务端返回的档案刷新界面。 */
      const onAction = react.useCallback((payload) => {
        if (selected === null) return
        const target = selected
        setBusy(true)
        actOnConcept({ name: target.name, ...payload })
          .then((result) => {
            setArchive(result.archive)
            if (payload.action === 'delete') {
              setSelected(null)
              // 删除立刻生效，但留 8 秒撤销窗口——秒删是最烦人的交互之一
              setUndo({ item: target })
            }
          })
          .catch((err) => setError(err?.message ?? String(err)))
          .finally(() => setBusy(false))
      }, [selected])

      /** 撤销刚才那次删除：把概念（或待学项）原样写回去。 */
      const onUndo = react.useCallback(() => {
        const target = undo?.item
        if (target === undefined || target === null) return
        setUndo(null)
        setBusy(true)
        const restore = target.kind === 'todo'
          ? actOnConcept({ name: target.name, action: 'queue-add' })
          : actOnConcept({ name: target.name, action: 'set', verdict: target.verdict, note: target.note, domain: target.domain })
        restore
          .then((result) => setArchive(result.archive))
          .catch((err) => setError(err?.message ?? String(err)))
          .finally(() => setBusy(false))
      }, [undo])

      // 撤销窗口只开 8 秒，到点自动收掉
      react.useEffect(() => {
        if (undo === null) return undefined
        const id = window.setTimeout(() => setUndo(null), 8000)
        return () => window.clearTimeout(id)
      }, [undo])

      /**
       * 去学它：拼提示词 → 复制 → 提示用户开新会话。
       * 复制失败也要把提示词显示出来，不能让人卡在"什么都没发生"。
       */
      // 返回值给抽屉就地显示——右下角的提示条容易被输入框和浮层挡住，看不见。
      const onStart = react.useCallback((item) => {
        const prompt = buildPrompt(item)
        const finish = (copied) => {
          setNotice({ kind: 'start', text: copied ? '提示词已复制。' : '复制失败，手动复制下面的提示词。' })
          return { copied, prompt }
        }
        try {
          if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            return navigator.clipboard.writeText(prompt).then(() => finish(true)).catch(() => finish(false))
          }
        } catch { /* 落到下面的兜底 */ }
        return Promise.resolve(finish(false))
      }, [])

      // 提示条 12 秒后自动收起，别一直挂在那儿
      react.useEffect(() => {
        if (notice === null) return undefined
        const id = window.setTimeout(() => setNotice(null), 12000)
        return () => window.clearTimeout(id)
      }, [notice])

      /** 生成笔记（面板骨架）。点了才会有，不点不占地方。 */
      const onGenerateNote = react.useCallback((concept) => {
        setBusy(true)
        actOnNote(concept, 'generate')
          .then((result) => setArchive(result.archive))
          .catch((err) => setError(err?.message ?? String(err)))
          .finally(() => setBusy(false))
      }, [])

      const onDeleteNote = react.useCallback((concept) => {
        if (!window.confirm('删掉「' + concept + '」的笔记？')) return
        setBusy(true)
        actOnNote(concept, 'delete')
          .then((result) => setArchive(result.archive))
          .catch((err) => setError(err?.message ?? String(err)))
          .finally(() => setBusy(false))
      }, [])

      /** 导出成 .md 到数据目录下的 notes/。 */
      const onExportNote = react.useCallback((concept) => {
        setBusy(true)
        actOnNote(concept, 'export')
          .then((result) => {
            setArchive(result.archive)
            setNotice({ kind: 'info', text: '已导出：' + result.file })
          })
          .catch((err) => setNotice({ kind: 'info', text: '导出失败：' + (err?.message ?? String(err)) }))
          .finally(() => setBusy(false))
      }, [])

      /** 在系统文件管理器里打开笔记目录，用什么程序看由用户自己选。 */
      const onOpenDir = react.useCallback((which) => {
        request('/tutor/api/reveal', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ which }),
        })
          .then((result) => setNotice({ kind: 'info', text: '已打开：' + result.dir }))
          .catch((err) => setNotice({ kind: 'info', text: '打不开目录：' + (err?.message ?? String(err)) }))
      }, [])

      const onCopyNote = react.useCallback((text) => {
        try {
          if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            navigator.clipboard.writeText(text)
              .then(() => setNotice({ kind: 'info', text: '笔记已复制到剪贴板。' }))
              .catch(() => setNotice({ kind: 'info', text: '复制失败，手动选中文字吧。' }))
            return
          }
        } catch { /* 落到下面 */ }
        setNotice({ kind: 'info', text: '这个环境不让写剪贴板，手动选中文字吧。' })
      }, [])

      /** 导出：纯前端拼个 Blob 下载，不走后端。 */
      const onExport = react.useCallback(() => {
        try {
          const blob = new Blob([JSON.stringify(archive ?? {}, null, 2)], { type: 'application/json' })
          const url = URL.createObjectURL(blob)
          const link = document.createElement('a')
          link.href = url
          link.download = 'tutor-archive.json'
          link.click()
          URL.revokeObjectURL(url)
        } catch (err) {
          setError(err?.message ?? String(err))
        }
      }, [archive])

      /** 清空档案：二次确认，不可撤销。 */
      const onReset = react.useCallback(() => {
        if (!window.confirm('清空档案？所有概念和待学清单都会没，不能撤销。')) return
        setBusy(true)
        resetArchive()
          .then((result) => setArchive(result.archive))
          .catch((err) => setError(err?.message ?? String(err)))
          .finally(() => setBusy(false))
      }, [])

      /** 改配置：先乐观更新界面，失败再回滚并报错。 */
      const onSaveConfig = react.useCallback((patch) => {
        setSaving(true)
        setConfig((current) => ({ ...current, ...patch }))
        saveConfig(patch)
          .then((result) => setConfig(result.config))
          .catch((err) => {
            setError(err?.message ?? String(err))
            load()
          })
          .finally(() => setSaving(false))
      }, [load])

      /** 列表页顶部的搜索框。切换页签时保留关键字——用户可能想在这两页之间对照。 */
      const toolbar = h('div', { className: 'kt-toolbar' },
        h('input', {
          className: 'kt-search',
          placeholder: '搜索概念或备注…',
          value: query,
          onChange: (event) => setQuery(event.target.value),
        }))

      // 外观状态变了就写回 localStorage（数据状态不存）
      react.useEffect(() => {
        saveUiState({ tab, query, openPlan, preview })
      }, [tab, query, openPlan, preview])

      const tabs = [
        { id: 'overview', label: '概览', count: null },
        { id: 'queue', label: '还没学会', count: split.unknown.length + split.queue.length },
        { id: 'known', label: '已掌握', count: split.known.length },
        { id: 'notes', label: '笔记', count: topics.filter((topic) => topic.note !== null).length },
        { id: 'tree', label: '知识树', count: null },
        { id: 'settings', label: '设置', count: null },
      ]

      return h('div', { className: 'kt-tutor' },
        h('header', { className: 'kt-head' },
          h('div', null,
            h('h2', { className: 'kt-title' }, '学习导师'),
            h('p', { className: 'kt-sub' }, '你的待学清单、进度和讲法设置')),
          h('button', { className: 'kt-btn', disabled: loading, onClick: load },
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

        loading && archive === null
          ? h('p', { className: 'kt-state' }, '读取学习档案…')
          : error !== null
            ? h('div', { className: 'kt-state kt-error' },
              h('p', null, error),
              h('button', { className: 'kt-btn', onClick: load }, '重试'))
            : tab === 'overview'
              ? h(Overview, {
                ...split,
                onOpen: setSelected,
                plans,
                openPlan,
                dueCount: due.length,
                onGoReview: () => setTab('known'),
                onOpenPlan: setOpenPlan,
                onPlanClear: (concept) => {
                  setBusy(true)
                  actOnConcept({ name: concept, action: 'plan-clear' })
                    .then((result) => {
                      setArchive(result.archive)
                      // 点了要有回音，否则用户以为没生效
                      setNotice({ kind: 'info', text: '已结束「' + concept + '」这趟路线，概念还留在档案里。' })
                    })
                    .catch((err) => setError(err?.message ?? String(err)))
                    .finally(() => setBusy(false))
                },
              })
              : tab === 'queue'
                ? h(ConceptGroups, { groups: queueGroups, empty: '没有匹配的。', onOpen: setSelected, toolbar })
                : tab === 'known'
                  ? h(ConceptGroups, { groups: knownGroups, empty: '没有匹配的。', onOpen: setSelected, toolbar, dueSet: new Set(due) })
                  : tab === 'tree'
                    ? h(KnowledgeTree, {
                      root: buildTree(archive ?? {}),
                      archive: archive ?? {},
                      onOpenTopic: (name) => {
                        const entry = archive?.concepts?.[name] ?? null
                        setSelected({
                          name,
                          verdict: entry?.verdict ?? '听过不了解',
                          note: entry?.note ?? null,
                          domain: entry?.domain ?? '未分类',
                          updatedAt: entry?.updatedAt ?? null,
                          kind: 'concept',
                        })
                      },
                      onGoNotes: () => setTab('notes'),
                    })
                    : tab === 'notes'
                    ? h(NotesView, { topics, onGenerate: onGenerateNote, onDelete: onDeleteNote, onCopy: onCopyNote, onExport: onExportNote, onOpenDir, busy, preview, onTogglePreview: setPreview, editing: editingNote, draft: noteDraft, onEditStart, onEditChange: setNoteDraft, onEditSave, onEditCancel: () => setEditingNote(null), onDetailed: onDetailedNote })
                    : h(Settings, { config, path: configPath || archiveFilePath, onSave: onSaveConfig, saving, missing, onClassify, dir: storage.dir || dataDir, onRelocate, onExport, onReset, onPickFolder, picking, systemDrive: storage.systemDrive, version, checking, onCheckUpdate, onExportAll, onImport }),

        h(Drawer, { item: selected, onClose: () => setSelected(null), onAction, busy, onStart, onReview, reviewMiss }),

        // 去学它的提示条：比撤销条高一点，两条同时出现也不打架
        notice !== null
          ? h('div', { className: 'kt-toast', style: { bottom: '88px' } },
            h('span', null, notice.text),
            notice.kind === 'start'
              ? h('button', { onClick: () => { openNewSession(); setNotice(null) } }, '打开新会话')
              : null,
            h('button', { onClick: () => setNotice(null) }, '知道了'))
          : null,

        // 撤销条：删除后 8 秒内有效
        undo !== null
          ? h('div', { className: 'kt-toast' },
            h('span', null, '已删除「' + undo.item.name + '」'),
            h('button', { onClick: onUndo }, '撤销'))
          : null,
      )
    }

    // ══════════════════════════════════════════════════════════════════════
    // 四、mermaid 渲染
    // ══════════════════════════════════════════════════════════════════════

    const RUNTIME_URL = '/api/dsh-diagrams/vendor/mermaid.js'
    const MERMAID_START = /^\s*(graph|flowchart|sequenceDiagram|classDiagram|stateDiagram|stateDiagram-v2|erDiagram|gantt|pie|mindmap|timeline|journey|gitGraph|quadrantChart|requirementDiagram|C3Context|C4Context)\b/
    const CLAIMED = 'data-diagram-claimed'
    const CONTAINER_CLASS = 'kt-diagram'

    // apply(ctx) 时把宿主 ctx 存下来：组件里要调 uiWorkspace.openSession 跳会话。
    let hostCtx = null

    /**
     * 按会话 id 跳过去。
     *
     * 客户端没有"跳会话"的公开常量，用的是宿主服务 uiWorkspace.openSession(id)。
     * 服务可能不暴露（不同版本），所以两种取法都试，失败返回 false 让界面说清楚。
     */
    /**
     * 从 Cordis 的追踪代理里取出服务原始实例。
     *
     * 宿主用 Symbol.for('cordis.original') 挂原始对象，读它就能拿到真身；
     * 拿不到就原样返回。这是之前做访问闸门时踩出来的写法。
     */
    function plainService(service) {
      try {
        const original = service?.[Symbol.for('cordis.original')]
        return original === undefined ? service : original
      } catch {
        return service
      }
    }

    function openSessionById(sessionId) {
      if (typeof sessionId !== 'string' || sessionId === '') return false
      const candidates = []
      try {
        if (typeof hostCtx?.get === 'function') candidates.push(hostCtx.get('uiWorkspace'))
      } catch { /* 拿不到就算了 */ }
      try { candidates.push(hostCtx?.uiWorkspace) } catch { /* 同上 */ }
      for (const candidate of candidates) {
        try {
          const workspace = plainService(candidate)
          if (workspace !== null && workspace !== undefined && typeof workspace.openSession === 'function') {
            workspace.openSession(sessionId)
            return true
          }
        } catch { /* 换下一个 */ }
      }
      return false
    }

    /**
     * 往指定会话里发一句话（用来让导师写详细笔记）。
     *
     * 客户端插件的正确入口是会话控制器：ctx.sessions.using(id, …, ref =>
     * ref.binding.session.prompt([{type:'text',text}], 'queue'))。
     * 等价于你在输入框里打一句、按发送。之前用的 ctx.remote 是宿主侧的服务，
     * 客户端拿不到，所以点了没反应。
     */
    async function sendToSession(sessionId, text) {
      if (typeof sessionId !== 'string' || sessionId === '') return false
      const candidates = []
      try {
        if (typeof hostCtx?.get === 'function') candidates.push(hostCtx.get('sessions'))
      } catch { /* 拿不到就算了 */ }
      try { candidates.push(hostCtx?.sessions) } catch { /* 同上 */ }

      for (const candidate of candidates) {
        try {
          const sessions = plainService(candidate)
          if (sessions === null || sessions === undefined || typeof sessions.using !== 'function') continue
          await sessions.using(sessionId, { source: 'knowledge-tutor' }, async (reference) => {
            await reference.ready
            const result = await reference.binding.session.prompt([{ type: 'text', text }], 'queue')
            if (result !== undefined && result !== null && result.ok === false) {
              throw new Error(result.error?.message ?? 'prompt rejected')
            }
          })
          return true
        } catch { /* 换下一个 */ }
      }
      return false
    }

    let runtimePromise = null
    let seq = 0
    let timer = null

    /** 运行时只加载一次；失败返回 null。 */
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
          if (!mermaid) {
            console.warn('[tutor] mermaid 运行时加载了但没有全局对象')
            resolve(null)
            return
          }
          try {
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

    /** 找还没处理的 mermaid 代码块（只看正文开头，不看类名）。 */
    function findBlocks(root) {
      let list = []
      try {
        list = Array.from(root.querySelectorAll('pre'))
      } catch {
        list = []
      }
      return list.filter((pre) =>
        pre instanceof HTMLPreElement &&
        !pre.hasAttribute(CLAIMED) &&
        pre.closest('.' + CONTAINER_CLASS) === null &&
        textOf(pre) !== '' &&
        MERMAID_START.test(textOf(pre)))
    }

    function textOf(pre) {
      return (pre.textContent ?? '').trim()
    }

    /** 画一块。失败就撤销标记、保留源码。 */
    async function renderBlock(pre, mermaid) {
      pre.setAttribute(CLAIMED, '1')
      const id = 'kt-mermaid-' + (++seq)
      let svg
      try {
        const result = await mermaid.render(id, textOf(pre))
        svg = typeof result === 'string' ? result : result?.svg
      } catch (error) {
        console.warn('[tutor] 这块 mermaid 没画出来（源码保留）：', error?.message ?? error)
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

    /** 攒 400 毫秒再扫——流式输出时 DOM 每秒变几十次，每次都扫会卡。 */
    function scheduleSweep() {
      if (timer !== null) return
      timer = window.setTimeout(() => {
        timer = null
        void sweep()
      }, 400)
    }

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

    /** 左栏图标（SVG 组件，不是图片路径）。 */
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

    const PANEL_ID = 'knowledge-tutor-panel'

    function apply(ctx) {
      hostCtx = ctx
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

    return {
      apply,
      inject: ['slots'],
      // 给测试用的口子：树的数据结构是纯函数，值得单独测；
      // 画图那部分要 canvas，测不了，只能靠眼睛。
      __internals: { buildTree, countTree, layoutTree, describeNode, loadUiState, saveUiState, formatNoteTime },
    }
  },
})
