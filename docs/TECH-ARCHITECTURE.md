# 技术架构

> 这份讲"东西是怎么跑起来的"：进程在哪、请求怎么走、数据怎么落盘、每个设计挡的是哪个问题。
> 想看给人看的介绍版，去 [intro.html](intro.html)；想看分层和决策总览，去 [ARCHITECTURE.md](ARCHITECTURE.md)。

## 0. 先看哪份

这份是**给维护者查问题用的**：图是时序图/调用图，讲的是"代码里谁调谁"。
想看懂"这个插件是怎么教人学习的"，看 [ARCHITECTURE.md](ARCHITECTURE.md) 的人话版流程图。

## 1. 进程与加载视图

```mermaid
flowchart TB
    subgraph APP["DSH 应用（Electron 主进程）"]
        COR["Cordis 插件树<br/>（启动时按 cordis.patch.yml 组装）"]

        subgraph HOSTROW["宿主行：knowledge-tutor（全局，一直加载）"]
            IDX["index.js<br/>inject: webServer"]
            ADM["admission.js<br/>connection 闸门"]
        end

        subgraph PRESET["preset：learning-mode（每次新会话组装一次）"]
            PRS["persona.md<br/>人格正文，按 mtime 热读"]
            PRM["prompt.js<br/>inject: systemPrompt<br/>砍掉标准模式的段落"]
            TLS["tools.js<br/>inject: tools<br/>注册 5 个工具"]
        end

        STORE["store.js<br/>被上面三者共享"]
        WS["webServer<br/>HTTP :51435+/tutor/api/*"]
    end

    subgraph CLIENT["浏览器（WebView）"]
        UI["client.js<br/>__ModuleLoader__ 工厂"]
    end

    subgraph DISK["磁盘"]
        A["archive.json"]
        C["config.json"]
        L["location.json"]
        N["notes/*.md"]
    end

    UI -->|"fetch /tutor/api"| WS
    WS --> ADM
    ADM --> IDX
    IDX --> STORE
    STORE --> A
    STORE --> C
    STORE --> L
    IDX -->|"导出笔记"| N
    TLS --> STORE
    PRM -->|"读"| PRS
    PRS -.->|"内容拼进 system prompt"| PRM
```

**关键点**：宿主行和 preset 行是**两条独立的加载路径**。

- 宿主行：开机加载一次，`inject: ['webServer']`，给面板提供接口
- preset 行：每次"新建学习模式会话"才组装，包含人格、提示词收窄、工具

所以面板能在没有会话时打开（它只依赖宿主行），而工具在没有会话时不存在。

## 2. 面板的一次请求

```mermaid
sequenceDiagram
    participant UI as client.js（浏览器）
    participant SV as webServer
    participant AD as admission
    participant RT as index.js 路由
    participant ST as store.js
    participant FS as 磁盘

    UI->>SV: GET /tutor/api/archive
    SV->>AD: handler(req,res)
    Note over AD: connection.requestRejection(req)
    alt 宿主判定不可信
        AD-->>UI: 401 / 403（不进处理函数）
    else 通过
        AD->>RT: 原 handler
        RT->>RT: 自己的围栏（Host / Origin / sec-fetch-site）
        RT->>ST: readArchive()
        ST->>FS: 读 archive.json
        FS-->>ST: JSON
        ST-->>RT: 容错后的对象
        RT-->>UI: {ok:true, archive, queueItems, dataDir, systemDrive}
    end
```

**为什么要两层闸门**：

| 层 | 挡什么 | 缺了会怎样 |
|---|---|---|
| `admission` | 非浏览器的进程/未认证的页面 | 市场会给插件挂"无访问校验"的警告 |
| 自己的围栏 | 跨站请求（CSRF 类） | 任何网页都能读到你本机档案 |

只留第二层，市场不认；只留第一层，老版本宿主（没有 `connection` 服务）就完全敞开——所以必须两层，且第一层缺失时退到第二层。

## 3. 一次教学的写盘链路

```mermaid
sequenceDiagram
    participant M as 模型
    participant T as tools.js
    participant ST as store.js
    participant FS as archive.json

    M->>T: tutor_plan(concept, steps)
    T->>ST: writePlan() + ensureTopic()
    ST->>FS: 备份旧文件 → 写 .tmp → rename
    FS-->>ST: 新内容
    ST-->>T: plan
    T-->>M: 已记 5 站

    M->>T: tutor_record(concept, verdict, domain)
    T->>ST: 直接改内存对象（同步）
    ST->>FS: 同上（备份→tmp→rename）
    T->>ST: markPlanStepDone(concept)
    ST->>FS: 再写一次（打勾）
```

**为什么这里不用锁**：`store` 的读-改-写全是**同步**的，Node 单线程里不会被打断。但有个坑——**不能在同一个入口里嵌套调用另一个会写盘的函数**：

```js
// ✗ 错：内层写了一次盘，外层又把开头读到的旧对象写回去
const archive = readArchive()
clearPlan(name)        // 内部自己 read + write
writeArchive(archive)  // 旧数据覆盖回来 → 接口 200 但数据没变

// ✓ 对：只改本地对象，最后统一写一次
const archive = readArchive()
delete archive.plans[name]
writeArchive(archive)
```

这个 bug 真发生过，现在有 `test/api.test.mjs` 钉着。

## 4. 数据目录的解析

```mermaid
flowchart LR
    H["DSH_HOME<br/>(默认 ~/.dsh)"] --> P["tutor/location.json<br/>只有一行：数据搬哪去了"]
    P -->|"有 root"| D["自定义目录<br/>如 D:\\JY"]
    P -->|"没有/坏了"| T["tutor/<br/>默认目录"]
    D --> F["archive.json / config.json / notes/"]
    T --> F
```

**解决什么问题**：用户想把档案放别的盘，但**配置本身就存在这个目录里**——自己搬自己。所以留一个永远不动的指针。

## 5. 数据模型与状态流转

```mermaid
stateDiagram-v2
    state "无记录" as s0
    state "听过不了解" as s1
    state "懂了" as s2
    state "没懂" as s3
    [*] --> s0
    s0 --> s1: tutor_plan / tutor_record
    s1 --> s2: tutor_record
    s1 --> s3: tutor_record
    s3 --> s1: 又忘了（面板）
    s2 --> s3: 面板改结论
    s3 --> s2: 再学一次
    s2 --> [*]: 删除
```

`archive.json` 四个区：

| 区 | 谁写 | 用途 |
|---|---|---|
| `concepts` | `tutor_record` / 面板 | 结论、卡点、领域、时间 |
| `queue` | `tutor_record` 的 `next` | 待学清单（纯字符串） |
| `plans` | `tutor_plan` + 打勾 | 路线，每站带 `why` 和 `status` |
| `notes` | `tutor_note` / 面板 | 笔记正文 + `source: model/panel` |

## 6. 写盘策略

```mermaid
flowchart LR
    W["writeArchive(obj)"] --> B["备份：bak4→bak5, bak3→bak4, …, 当前→bak1"]
    B --> T["写 archive.json.tmp"]
    T --> R["rename(tmp → archive.json)"]
    R --> OK["可见的新内容"]
    B -.->|"备份失败"| SKIP["忽略，继续主写入"]
```

为什么两步：`rename` 是原子的，断电时要么是旧文件、要么是新文件，不会出现半个 JSON。
为什么加备份：原子写防的是"写坏"，防不了"写错了"——误删、误清空、模型记错，只能靠上一版。

## 7. 前端的渲染路径

```mermaid
flowchart TB
    SUB["订阅插槽<br/>sidebar.panellist（图标）<br/>main（页面，key 必须相同）<br/>settings.section（设置页）"]
    SUB --> ST1["17 个 useState<br/>tab/loading/error/archive/config/selected/…"]
    ST1 --> TABS{"tab"}
    TABS -->|overview| O["统计 + 路线表"]
    TABS -->|queue/known| L["按领域分组 + 搜索"]
    TABS -->|notes| NT["markdown 渲染 / 源码切换"]
    TABS -->|tree| TR["canvas 3D"]
    TABS -->|settings| SE["8 项配置 + 存储位置"]
    TR --> RAF["requestAnimationFrame 循环<br/>投影 → 深度排序 → 绘制"]
```

**为什么知识树自己画**：宿主没有给插件开放静态文件（`/vendor/*` 只放行内置的两个），真 three.js 要么塞进包（90KB→800KB），要么走 CDN（离线废）。这里只需要"透视投影 + 深度排序 + 旋转"，两百行 canvas 就够。

## 8. 复习的流转

```mermaid
flowchart LR
    L["tutor_record 记下结论 + sessionId"] --> D{"verdict 是懂了/练成了？"}
    D -->|否| Q["留在待学清单，不提醒复习"]
    D -->|是| C["按 1/3/7/16/35 天算下次到期"]
    C --> NOW{"到点了？"}
    NOW -->|否| WAIT["不显示"]
    NOW -->|是| BADGE["面板标「该复习」，概览给「该复习 N 个」"]
    BADGE --> GO["点「去复习」"]
    GO --> HAS{"有 sessionId？"}
    HAS -->|有| JUMP["uiWorkspace.openSession(id) 跳回那轮"]
    HAS -->|没有| MISS["明确提示找不到，不开新会话"]
    JUMP --> DONE["复习完 tutor_record(reviewed:true)"]
    DONE --> NEXT["间隔往后推一档"]
```

**为什么用固定梯度而不是 SM-2**：用户只学几十个概念，间隔的绝对精度不重要，
"别忘了还有这回事"才重要；固定梯度可解释、可预测，不用让用户给自己打分。

## 9. 笔记归属：不靠模型自觉

```mermaid
sequenceDiagram
    participant UI as 面板
    participant SV as webServer
    participant ST as store
    participant SES as 会话控制器
    participant M as 模型

    UI->>SV: POST /tutor/api/note {action:'request', name:'缩进即语法'}
    SV->>ST: requestNote() → archive.pendingNote
    UI->>SES: sessions.using(id).binding.session.prompt('帮我整理成笔记')
    SES->>M: 一条用户消息
    M->>ST: tutor_note(concept:'AI agent 开发', markdown)
    ST->>ST: consumeNoteRequest() → '缩进即语法'
    ST->>ST: 按请求的概念写盘（纠正模型给的名字）
    ST-->>M: 笔记已存：记在「缩进即语法」下
```

**为什么让宿主管**：模型对"这一轮"的理解是会话级的，它在笔记里选 `concept` 时
倾向用整轮课的名字。在提示词里反复恳求不可靠；把"用户点的是哪一条"记成机器状态，
由宿主在写盘时纠正，才是确定性的。

## 10. 设计决策：每个都在挡一个具体问题

| # | 遇到的问题 | 做法 | 代价 |
|---|---|---|---|
| 1 | 教学是一整套态度，不是几个可选动作 | 做成 **preset**（人格 + 工具 + 提示词收窄），不是几个工具 | 换模式才能用；工具在普通会话里不可见 |
| 2 | 会话结束就失忆 | 本地 JSON + `tutor_recall` / `tutor_record` | 需要维护 schema；要处理并发写 |
| 3 | "为什么学这个"只在表里，讲解时不提 | 人格里定死：每站开讲先把它说一遍 | 人格变长，模型偶尔仍会漏 |
| 4 | 摸完底计划不变，等于白问 | `planMode`：按摸底裁剪 / 完整路线 | 多一个配置项，用户要理解两种模式 |
| 5 | 讲到一半面板是空的 | `tutor_plan` 顺手 `ensureTopic()` | 概念表会多出"听过不了解"的条目 |
| 6 | 重写计划把已完成状态抹掉 | `writePlan` 沿用同名站状态 + 按概念表回填 | 依赖名字匹配；名字不一致就漏 |
| 7 | 面板要读磁盘 | 宿主开 HTTP 接口 | 必须做访问校验，否则是安全洞 |
| 8 | 自定义接口没有宿主校验，市场给警告 | `admission` 调 `connection` 闸门，缺失时降级 | 跟宿主版本耦合（0.2.2/0.2.3 两种形状） |
| 9 | 配置存在"要搬走"的目录里 | 固定指针 `location.json` | 多一个文件；指针坏了退回默认 |
| 10 | 写坏档案不可恢复 | 原子写 + 5 份轮转备份 | 每次写多一次磁盘复制 |
| 11 | 面板拿不到对话，笔记写不出提问 | 两种来源：模型写 / 面板拼骨架，标来源 | 用户要理解"骨架"和"完整版"的区别 |
| 12 | 没有静态文件服务，3D 库引不进来 | 自绘 canvas，不引 three.js | 没有 three 的材质/光照，功能受限 |

## 11. 失败模式：坏了长什么样，怎么查

这张表是用来救命的——每个症状都真发生过。

| 症状 | 根因 | 查法 |
|---|---|---|
| 选择器里没有「学习模式」，但 `list_plugins` 显示 active | `tools.js` 少了 `inject: ['tools']` 或 `name`，整组 preset 被激活审计拒掉 | 用任务板开一张 `mode: learning-mode` 的卡跑一次，报错会原文吐出 |
| 面板打开是空白，控制台有 `X is not defined` | 客户端渲染时引用了不存在的变量 | 攒一个假 DOM 的渲染测试（`test/client.test.mjs`），它会在提交前抓到 |
| 接口返回 `{ok:true}` 但数据没变 | 读-改-写嵌套，外层旧对象覆盖了内层结果 | 看是否有函数内部又调了 `writeArchive` |
| 改了代码但界面没变 | 装的是打包副本，没重新打包 / 没重启 | 查 `node_modules/dsh-plugin-knowledge-tutor/package.json` 的版本号 |
| `npm publish` 成功但装不上 | 新包名首发只建了 `0.0.0-stage` 占位 | 查 `dist-tags.latest` 和 tarball 是否能下载 |
| 文档里的图渲染成一团 | mermaid 里用了未声明的 participant | `node scripts/check-diagrams.mjs` |
| 面板内容翻不动 | 根节点只有 `min-height`，没有滚动容器 | 看 `.kt-tutor` 有没有 `overflow-y:auto` |
| 写文件报 `EIO` / `EPERM` | 文件被别的程序（编辑器）占着 | 关掉占用者，或用 `.tmp` 写入 |
| 按钮点了没反应，控制台报 `X is not defined` | 大段替换代码时把函数删掉了（真发生过两次：`buildPrompt`） | 看控制台第一条 error，不要先怀疑 CSS |
| 按钮位置对、点了还是没反应 | 被右下角第三方浮层（宠物、朗读面板）盖住 | 点击坐标落在浮层上；把主操作移出屏幕右下角 |
| 客户端调服务抛 `cannot get property … without inject` | `ctx.get()` 返回追踪代理，直接调方法会丢 `this` | 先取 `service[Symbol.for('cordis.original')]` 再调 |
| 客户端发消息无效 | 用了宿主侧 `ctx.remote.commands`（客户端拿不到） | 客户端正门是 `ctx.sessions.using(id)…session.prompt()` |

## 12. 部署与发布链路

```mermaid
flowchart LR
    DEV["本地开发<br/>D:\\插件制造\\dsh-plugin-knowledge-tutor"] -->|"pnpm pack"| TGZ["*.tgz"]
    TGZ -->|"plugin_manager install_bundle file:"| PROF["profile/node_modules"]
    DEV -->|"git push"| GH["GitHub"]
    GH -->|"npm publish"| NPM["registry.npmjs.org"]
    NPM -->|"dsh plugin add 包名"| USER["用户机器"]
    GH -->|"PR 到 awesome-dsh-plugin"| CAT["市场目录 plugins.json"]
    CAT -->|"构建"| IDX["index.json（DSH 内置市场）"]
```

两条路互不影响：GitHub 装跟着 `main`（锁提交，更新要重装）；npm 装带版本号（`@latest` 一行更新）。
