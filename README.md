# 知识平权导师 · Learning Mode

问一个你完全不懂的词，它先搞清楚你懂什么，再用大白话一层层讲，讲不清就画图，最后给你一个五分钟能做完的小动作——**你没懂的东西会被记下来，下次会话还在。**

这是 DeepSeek Harness 的一个 agent preset（模式）+ 一个面板。装上之后新建会话的选择器里会多一项「学习模式」；选了它，这套人格和工具才存在。

## 它解决什么

你在网上问「什么是闭包」，拿到的是一篇解释。你真正不懂的是它开头那个「作用域」——但没人告诉你该先补什么，只能继续问，问到第二十轮才摸到门。

这个模式干三件事：

1. **先判断你站在哪一层**。没接触过就先给全貌，接触过相近的就讲差异，懂这个领域就直接讲概念。
2. **按固定顺序讲**：为什么会有它 → 解决什么问题 → 由哪几块组成 → 从最底层那块开始。
3. **把没懂的东西记下来**：`tutor_record` 写进本地档案，下次 `tutor_recall` 读出来接着讲。

## 现在的状态

| 能力 | 状态 |
|---|---|
| 模式出现在选择器里 | ✅ |
| 三个工具（读档 / 写档 / 探活） | ✅ |
| 档案跨会话 | ✅ |
| 提示词收窄（挡掉标准模式的残影） | ✅ 系统消息里只剩人格 |
| 人格热更新（改 `persona.md` 不重启） | ✅ |
| 左栏面板：概览 / 还没学会 / 已掌握 / 设置 | ✅ |
| 点概念看详情、就地改结论 | ✅ |
| 设置里七个开关真的生效 | ✅ 写 `config.json`，下一轮讲解就按它 |
| 自己渲染 mermaid（不依赖宿主那个绘图插件） | ⚠️ 代码就绪，**出图效果未验证** |

| 搜索筛选（名字 + 备注） | ✅ |
| 删除可撤销（8 秒窗口） | ✅ |
| 导出 JSON / 清空档案 | ✅ |
| 存储位置可自定义（固定指针 + 搬家） | ✅ |
| 待学项自动分类（关键词猜测） | ✅ |
| 开讲前摊开学习路线（每站带"为什么要学"） | ✅ |
| 学习路线（开讲前摊开，每站带"为什么学"） | ✅ 可折叠多份 |
| 笔记（导师整理 / 面板骨架，可预览、导出 .md） | ✅ |
| 知识树（三层 3D 结构，拖拽旋转，学会的节点发光） | ✅ |
| 自动化测试 | ✅ 55 条 |

## 结构

```
cordis.patch.yml   模式声明：挂哪些插件 + 人格兜底句
persona.md         人格正文（真源）。改它不用重启，下一句生效
lib/
  store.js         档案与配置的读写（唯一入口，别处不许再抄）
  tools.js         三个工具：tutor_recall / tutor_record / tutor_ping
  prompt.js        提示词收窄 + 把人格和配置拼起来
  index.js         宿主路由：/tutor/api/{archive,concept,config,meta}
  client.js        面板（React）+ mermaid 渲染 + 知识树（canvas 3D）
docs/
  ARCHITECTURE.md  给维护者：分层、数据、一节课的时序、关键决策
test/              55 条测试，零依赖
experiments/       Vue + TS 版的界面尝试（能跑，但不用，见里面 README）
eval/              离线评测台：同一批概念跑两版人格，比谁讲得好
```

## 装与用

```bash
# 从 npm 装（推荐：带版本号，更新一行命令）
dsh plugin --profile <你的profile> add dsh-plugin-knowledge-tutor

# 或者从 GitHub 装（跟着 main 分支，想尝鲜用）
dsh plugin --profile <你的profile> add github:zijiu123/dsh-plugin-knowledge-tutor
```

装完**重启一次 DSH**（preset 声明是开机合成的）。

之后：新建会话 → 选「学习模式」；左栏点书本图标 → 打开面板。

### 怎么更新

```bash
# npm 装的
dsh plugin --profile <你的profile> add dsh-plugin-knowledge-tutor@latest

# GitHub 装的（会锁提交，所以要删了重装；或钉版本号）
dsh plugin --profile <你的profile> remove dsh-plugin-knowledge-tutor
dsh plugin --profile <你的profile> add github:zijiu123/dsh-plugin-knowledge-tutor#v0.3.4
```

## 八个设置项

存在 `$DSH_HOME/tutor/config.json`，改完**下一轮讲解就生效**，不用新开会话。

| 项 | 取值 | 影响 |
|---|---|---|
| 语气 | 平和 / 温和 | 说话的温度，不影响内容 |
| 比喻 | 卡住才用 / 常举例 | 比喻的密度 |
| 推进层数 | 一层 / 两层 | 一条消息讲多少 |
| 出题 | 可以提议 / 不要 | 讲完要不要提议做两道题 |
| 学习路线 | 按摸底裁剪 / 完整 | 跳过他已经会的，还是给完整一份 |
| 先读档 | 开 / 关 | 讲之前是否查档案 |
| 动手前先问 | 开 / 关 | 「我来还是你自己来」 |
| 自动记档 | 开 / 关 | 是否允许它自己写档案 |

配置不写进人格文件：人格是「怎么讲」，配置是「这一轮怎么讲」。装配时把配置拼成一段接在人格末尾，这样升级人格不会覆盖用户设置。

## 数据

```
$DSH_HOME/tutor/archive.json   学习档案（概念、结论、备注、领域、待学清单）
$DSH_HOME/tutor/config.json    设置
```

都是纯本地 JSON，不上传。删掉就等于重置。

四条接口（都只允许本机页面调用，带信任围栏）：

| 路径 | 方法 | 作用 |
|---|---|---|
| `/tutor/api/archive` | GET | 读档案 |
| `/tutor/api/concept` | POST | 改一条：set / forget / delete / queue-remove / queue-add |
| `/tutor/api/config` | GET·POST | 读写配置 |
| `/tutor/api/meta` | GET | 取值枚举 |

## 测试

改完任何东西，跑这一条就够：

```bash
npm run check   # = 代码测试 + 人格结构回归
```

- **代码测试**（41 条，`node:test`，零依赖）：存储、工具、插件声明、面板渲染。
- **人格结构回归**（`eval/behavior.mjs`）：不调模型，读真实会话日志，检查有没有先摸底、
  计划站名是不是名词、一条消息多长、有没有回扣路线。有不合格项时退出码非零。
  ⚠️ 它要解 zstd，**需要 Node 22.15+**（DSH 自带的 Node 是 24，没问题）；用老 Node 跑会
  打印提示并跳过，不影响代码测试。

想评审"讲得清不清楚"（不是结构，是内容），见 [eval/judge.md](eval/judge.md) 里的评分表。


```bash
npm test        # node:test，25 条，不装任何测试依赖
```

三层都覆盖：`store`（读写 / 配置合并 / 搬家）、`tools`（注册 / 字段 / 必填校验）、
`client`（假 DOM + 假 React 把面板真渲染一遍，断言界面上出现了什么）。

client 那层最值钱：它不是"函数被调用了"这种断言，而是真把组件树跑一遍。
今天靠它抓到一个 `busy` 未定义的错误——那个错误会让设置页白屏。

## 已知限制

1. **右侧工作区放不了。** 那是 dock 系统，`sidebarRightTabs.register` 只让宿主"知道有这种标签"，显示还得靠某个动作插进布局（`browser-view` 是靠"打开浏览器"插的）。我们只有左栏 + 主区域。
2. **领域靠模型判断。** 现在 `domain` 在工具参数里是必填的，但模型判错的情况还会有——详情抽屉里可以手改。
3. **老数据没有领域**，全部归「未分类」。
4. **没有跨设备同步。**
5. **Vue 版界面没跑起来**（构建产物在宿主里没执行），已回退到 React，尝试留在 `experiments/`。

## 想改它

先读 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)——分层、数据模型、一节课的时序、以及几条关键决策的原因都在那儿。改之前跑：

```bash
npm run check
```

## 还没做

- 点概念直接「去学它」（跳到学习模式并带上上下文）
- CI（现在只有本地 `npm test`）
- 发布准备：`repository` / `author` 字段、demo 录屏、GitHub
- 图渲染的真机确认

## License

MIT
