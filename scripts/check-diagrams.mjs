/**
 * 检查文档里的 mermaid 图有没有结构性错误。
 *
 * 为什么需要这个：昨天架构文档里的时序图画了个 `U->>P`，但 `P` 没在
 * participant 里声明——mermaid 遇到这种情况直接报错，整张图变成一团。
 * 而文档在 GitHub 上渲染、在面板里也渲染，肉眼不刷新根本发现不了。
 *
 * 这里不渲染（渲染要浏览器），只查最容易出错的三件事：
 *   1. 时序图里每条消息的两端都声明过 participant
 *   2. loop / alt / opt / par / rect 跟 end 配对
 *   3. 流程图里每条边的两端都是已声明的节点
 *
 * 用法：node scripts/check-diagrams.mjs [目录]
 */

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

/** 递归找 .md 文件（跳过 node_modules / .git）。 */
function findMarkdown(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git') continue
    const full = join(dir, name)
    let stat
    try {
      stat = statSync(full)
    } catch {
      continue
    }
    if (stat.isDirectory()) findMarkdown(full, out)
    else if (name.endsWith('.md')) out.push(full)
  }
  return out
}

/** 抽出所有 ```mermaid 代码块，带上起始行号。 */
function extractDiagrams(text) {
  const lines = text.split('\n')
  const blocks = []
  let current = null
  lines.forEach((line, index) => {
    if (current === null && /^\s*```mermaid\s*$/.test(line)) {
      current = { start: index + 1, body: [] }
      return
    }
    if (current !== null && /^\s*```\s*$/.test(line)) {
      blocks.push(current)
      current = null
      return
    }
    if (current !== null) current.body.push(line)
  })
  return blocks
}

const OPEN_BLOCKS = /^(loop|alt|opt|par|critical|break|rect)\b/

/** 检查一个图块，返回问题列表。 */
function checkDiagram(block) {
  const problems = []
  const body = block.body
  const first = (body.find((line) => line.trim() !== '') ?? '').trim()

  if (/^sequenceDiagram/.test(first)) {
    const declared = new Set()
    for (const line of body) {
      const match = /^\s*(?:participant|actor)\s+([A-Za-z_][\w]*)/.exec(line)
      if (match !== null) declared.add(match[1])
    }
    let depth = 0
    body.forEach((line, index) => {
      const where = line.trim()
      if (OPEN_BLOCKS.test(where)) depth += 1
      if (/^end\s*$/.test(where)) depth -= 1
      if (depth < 0) {
        problems.push(`第 ${block.start + index + 1} 行：多了一个 end`)
        depth = 0
      }

      // 消息：A->>B: 内容 / A-->>B: 内容
      const message = /^\s*([A-Za-z_][\w]*)\s*(?:->>|-->>|->|-->)\s*([A-Za-z_][\w]*)\s*:/.exec(line)
      if (message !== null) {
        for (const name of [message[1], message[2]]) {
          if (!declared.has(name)) {
            problems.push(`第 ${block.start + index + 1} 行：${name} 没在 participant 里声明`)
          }
        }
      }
    })
    if (depth !== 0) problems.push(`块没闭合：还差 ${depth} 个 end`)
    return problems
  }

  if (/^(flowchart|graph)\b/.test(first)) {
    const declared = new Set()
    // 节点声明：id[文本] / id(文本) / id{文本} / id[/文本/]
    for (const line of body) {
      for (const match of line.matchAll(/([A-Za-z_][\w]*)\s*(?:\[[^\]]*\]|\([^)]*\)|\{[^}]*\})/g)) {
        declared.add(match[1])
      }
    }
    body.forEach((line, index) => {
      const trimmed = line.trim()
      if (trimmed === '' || /^(subgraph|end|style|classDef|class|click|direction)\b/.test(trimmed)) return
      // 边：A --> B / A -->|标签| B / A -.-> B
      const edge = /^([A-Za-z_][\w]*)\s*-[->.=]*\|?[^|]*\|?->\s*([A-Za-z_][\w]*)/.exec(trimmed)
      if (edge === null) return
      for (const name of [edge[1], edge[2]]) {
        if (!declared.has(name)) {
          problems.push(`第 ${block.start + index + 1} 行：${name} 没声明成节点`)
        }
      }
    })
  }

  return problems
}

const root = process.argv[2] ?? '.'
let total = 0
let bad = 0

for (const file of findMarkdown(root)) {
  const text = readFileSync(file, 'utf8')
  for (const block of extractDiagrams(text)) {
    total += 1
    const problems = checkDiagram(block)
    if (problems.length === 0) continue
    bad += 1
    console.log(`\n✗ ${file}（第 ${block.start} 行起的图）`)
    for (const problem of problems) console.log('   - ' + problem)
  }
}

console.log(`\n检查了 ${total} 张图，${bad === 0 ? '全部通过' : bad + ' 张有问题'}`)
process.exitCode = bad === 0 ? 0 : 1
