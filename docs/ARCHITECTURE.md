# 架构

> 一个把「问一句、答一段」变成「先摸底、讲清楚、记下来」的 DSH 模式 + 面板。
> 本文是当前实现的唯一权威描述；`docs/前端设计.md` 是早期设计稿，保留作历史。

## 全景

```mermaid
flowchart TB
    subgraph 浏览器
        P[面板 client.js<br/>5 个页签 + 详情抽屉 + 图渲染]
    end

    subgraph 宿主进程
        R[index.js<br/>/tutor/api/*]
        S[store.js<br/>唯一读写入口]
        F[archive.json / config.json<br/>notes/*.md]
    end

    subgraph 会话进程（选了「学习模式」才有）
        PERS[persona.md<br/>人格正文]
        PR[prompt.js<br/>收窄提示词]
        T[tools.js<br/>5 个工具]
    end

    P -->|fetch| R
    R --> S
    S --> F
    PR -->|读| PERS
    PR -->|拼| T
    T --> S
    PERS -.热更新.-> PR
```

关键一点：**面板和会话是两条独立的链路**。面板读磁盘上的档案，会话里的人品和工具在另一个进程里，两者只通过 `archive.json` 交汇。所以关掉会话，面板还在；换个会话，档案还在。

## 一节课的完整时序

```mermaid
sequenceDiagram
    participant U as 用户
    participant M as 模型（学习模式）
    participant T as 工具
    participant A as 档案 archive.json
    participant P as 面板（浏览器）

    U->>M: 我想学 Python
    M->>T: tutor_recall
    T->>A: 读档案
    A-->>T: 空
    T-->>M: 没有记录，从头摸底
    Note over M,U: 摸底：一句"这跟你有什么关系" + 两三问
    U-->>M: 写过 JS/C，环境装过
    M->>T: tutor_plan（5 站，每站带"为什么学"）
    T->>A: 写计划 + 建一条「听过不了解」
    T-->>M: 已记 5 站
    M->>U: 摊开路线表
    loop 每一站
        M->>U: 讲一块（先给名词，紧跟大白话）
        U-->>M: 提问 / 卡住
        M->>T: tutor_record
        T->>A: 改结论 + 打勾 + 新前置入队
        T-->>M: 已记录
    end
    U->>M: 帮我记个笔记
    M->>T: tutor_note
    T->>A: 存笔记
    T-->>M: 已存
    U->>P: 打开面板
    P->>A: GET /tutor/api/archive
    A-->>P: 路线 / 笔记 / 待学
```

## 四层

| 层 | 文件 | 职责 | 什么时候加载 |
|---|---|---|---|
| **数据** | `lib/store.js` | 档案与配置的唯一读写入口；原子写、5 份轮转备份、搬家、关键词分类、计划状态对齐 | 被另外三层 import |
| **宿主** | `lib/index.js` | HTTP 接口（面板用）、信任围栏、打开目录 | 开机一次，全局 |
| **预设** | `lib/tools.js` · `lib/prompt.js` · `persona.md` · `cordis.patch.yml` | 只在「学习模式」会话里存在：工具、提示词收窄、人格 | 每次新建学习模式会话 |
| **前端** | `lib/client.js` | 面板：导航栏、五个页签、抽屉、mermaid 渲染、markdown 渲染 | 浏览器加载插件时 |

**为什么分这么细**：前三层里任何一层做错，另外两层都验不出来。宿主接口坏了，工具照样能用；工具坏了，面板照样能看档案。分开之后，每层可以单独测（见「测试」）。

## 数据模型

`$DSH_HOME/tutor/archive.json`（可用「设置 → 存储位置」搬到别处，指针在 `location.json`）：

```json
{
  "version": 1,
  "concepts": {
    "缩进即语法": {
      "verdict": "懂了",
      "note": "他自己发现示例里 temp 没赋值",
      "domain": "编程",
      "updatedAt": "2026-12-03T08:00:00.000Z"
    }
  },
  "queue": ["Python 的 for 循环（for x in ... 的写法）"],
  "plans": {
    "Python 入门（有 JS/C 基础）": {
      "steps": [
        { "title": "缩进即语法", "why": "一眼看懂层级，不靠猜", "status": "done" },
        { "title": "for 循环", "why": "对一批数据反复做事的地基", "status": "todo" }
      ],
      "updatedAt": "2026-12-03T08:00:00.000Z"
    }
  },
  "notes": {
    "Python 入门（有 JS/C 基础）": {
      "markdown": "# ...",
      "source": "model",
      "updatedAt": "2026-12-03T09:00:00.000Z"
    }
  }
}
```

| 字段 | 谁写 | 说明 |
|---|---|---|
| `concepts[].verdict` | `tutor_record` / 面板 | 懂了 / 没懂 / 练成了 / 听过不了解 |
| `concepts[].domain` | 同上 | 面板按它分组；没有就是「未分类」 |
| `queue[]` | `tutor_record` 的 `next` | 待学清单，纯字符串 |
| `plans[].steps[].status` | `tutor_plan` + `tutor_record` 自动打勾 | 站名和概念名互相包含就算同一站 |
| `notes[].source` | 工具 / 面板 | `model` 导师整理（含提问）/ `panel` 面板骨架 |

**写盘规则**：先写 `.tmp` 再 `rename`（原子），写之前把旧文件轮转成 `.bak1..5`。所以最坏情况是丢掉最近一次改动，不会丢整份档案。

## 接口

两层：先过宿主的 `connection` 闸门（`requestRejection` / `admit`，未通过直接 401/403），
再走自己的 Host / Origin / `sec-fetch-site` 围栏。宿主服务缺失或抛错时退回围栏并记日志。

| 路径 | 方法 | 作用 |
|---|---|---|
| `/tutor/api/archive` | GET | 档案 + 路径 + 带领域的待学项 |
| `/tutor/api/concept` | POST | set / forget / delete / queue-add / queue-remove / plan-clear |
| `/tutor/api/note` | POST | generate（面板骨架）/ export（落 .md）/ delete |
| `/tutor/api/config` | GET·POST | 配置读写 |
| `/tutor/api/classify` | POST | 给没领域的概念按关键词补一次 |
| `/tutor/api/location` | POST | 搬家：换数据目录 |
| `/tutor/api/reset` | POST | 清空档案 |
| `/tutor/api/reveal` | POST | 在文件管理器里打开目录（只认两个已知路径） |

## 工具

| 工具 | 什么时候调 | 干什么 |
|---|---|---|
| `tutor_recall` | 讲解之前 | 读档案：懂了的、没懂的、待学 |
| `tutor_plan` | 摊路线时 | 记下路线，每站带「为什么学」；顺手建一条「听过不了解」主题 |
| `tutor_record` | 开讲时 / 收到结论时 | 写结论、领域、新前置；给计划打勾 |
| `tutor_note` | 用户说"记个笔记" | 存一份笔记（含课堂提问） |
| `tutor_ping` | 只在排查时 | 探活，报路径和条数 |

## 面板

左栏一个入口 → 主区域整页。

| 页签 | 内容 |
|---|---|
| 概览 | 已掌握 / 还没学会 / 完成度、最近 7 天、学习路线（可折叠多份） |
| 还没学会 | 按领域分组的列表 + 搜索 |
| 已掌握 | 同上 |
| 笔记 | 每个主题一份，预览/源码切换、复制、导出 .md、打开目录 |
| 知识树 | 三层 3D 结构（领域 → 主题 → 站），可拖、可缩放、点节点看详情；学会的节点发光 |
| 设置 | 八项配置、存储位置、导出、清空 |

点任意一条概念 → 右侧抽屉：结论、领域（可手改）、卡点、时间、改结论、移出清单、删除（8 秒撤销）、去学它。

## 配置

`$DSH_HOME/tutor/config.json`，改完**下一轮讲解就生效**（不用新开会话）。

| 项 | 取值 | 影响 |
|---|---|---|
| `tone` | calm / warm | 语气 |
| `metaphor` | onDemand / often | 比喻密度 |
| `depth` | oneLayer / twoLayer | 一条消息推进几层 |
| `quiz` | offer / never | 讲完是否提议出题 |
| `planMode` | adaptive / full | 路线按摸底裁剪，还是给完整一份 |
| `recallFirst` | bool | 讲之前是否读档 |
| `askBeforeActing` | bool | 动手前是否先问 |
| `autoRecord` | bool | 是否允许自动写档案 |

配置不写进人格：人格是「怎么讲」，配置是「这一轮怎么讲」。装配提示词时把配置拼成一段接在人格末尾，升级人格不会覆盖用户设置。

## 几条关键决策

**为什么档案是 JSON 不是数据库**：这个量级（几十到几百条）用数据库是负担——要迁移、要备份、要处置并发。JSON 加原子写就够，而且用户能直接打开看。

**为什么写前留 5 份备份**：`.tmp + rename` 只防「写出半个文件」，防不了「写对了但内容错了」（误删、误清空、模型记错）。后者才是真实事故。

**为什么笔记分两种来源**：面板拿不到对话内容——"用户问过什么"只在会话里。所以导师写的（含提问）和面板拼的（骨架）分开，界面上标清来源，不让用户误以为骨架漏了东西。

**为什么配置和人格分开**：人格是开发者的判断（怎么讲才对），配置是用户的偏好（这一轮想怎么讲）。混在一起，升级人格就会覆盖用户设置。

**为什么路线表默认展开最新一份**：换过话题后旧路线仍然有用（可能没学完），但全展开会淹没页面。默认展开最近的那份，其余折叠成一行，点标题展开。

**为什么知识树不用 three.js**：宿主没有对我们暴露静态文件（`/api/.../vendor/three.js` 回 401），我们的包也没有静态路由。真 three.js 只有两条路——塞进包（90KB → 800KB，每次加载都拖）或走 CDN（网络一断就白屏）。这棵树真正需要的只有「透视投影 + 深度排序 + 旋转」三件事，两百行 canvas 就够，而且永远不会因为网络挂掉。

**为什么不用 Vue**：宿主插槽只吃 React，Vue 得塞进壳里，等于两套运行时、多一个构建步骤、多 120KB，而且构建产物一旦在宿主里不执行，连控制台都拿不到。尝试留在 `experiments/`。

## 版本演进

| 版本 | 关键变化 |
|---|---|
| 0.1.0 | 模式可用：工具、档案、提示词收窄、面板第一版 |
| 0.1.1 | 修 `plan-clear` 被读-改-写覆盖；路线可折叠；结束路线给提示 |
| 0.2.0 | 笔记：`tutor_note` + 面板「笔记」页 |
| 0.2.1 | 笔记预览/源码切换（自带 markdown 渲染）、导出 .md、打开目录 |
| 0.2.2 | 修面板不能滚动（根节点改成滚动容器） |
| 0.3.0 | 知识树：三层 3D 结构、拖拽旋转、节点发光、点选详情 |

## 测试与发布

```bash
npm test               # 55 条：存储 / 工具 / 插件声明 / 接口 / 面板渲染
npm run eval:behavior  # 读真实会话，按人格规则检查结构
npm run check          # 上面两个一起
```

- CI：`.github/workflows/test.yml`，推上去自动跑（Ubuntu + Node 22）
- 发布：GitHub 公开仓库；市场收录走 awesome-dsh-plugin 的 PR（一个 YAML）

## 文档地图

| 文件 | 说什么 |
|---|---|
| `README.md` | 给用户：这插件干什么、怎么装、有什么限制 |
| `docs/ARCHITECTURE.md` | 本文：给维护者，分层、数据、决策 |
| `persona.md` | 人格正文（真源），改了立即生效 |
| `docs/注释约定.md` | 代码注释怎么写（为什么存在 / 解决什么 / 踩过什么坑） |
| `docs/前端设计.md` | 早期设计稿，保留作历史 |
| `CHANGELOG.md` | 每个版本改了什么 |
| `eval/judge.md` | 给评委模型的评分表（评"讲得好不好"） |
| `docs/video-script.md` | 介绍视频的口播稿、分镜、录制清单 |
| `docs/intro.html` | 可点击的构想时间线 + 架构图（单文件，离线可开） |
