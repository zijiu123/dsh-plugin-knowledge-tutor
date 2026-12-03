import { readFileSync, writeFileSync } from 'node:fs'
const must = (c, m) => { if (!c) { console.error('!! ' + m); process.exit(1) } }

// ── A. 人格：开讲前先摊路线 ──
let p = readFileSync('persona.md', 'utf8')
const anchor = '【怎么讲一个东西】'
must(p.includes(anchor), '人格锚点')
p = p.replace(anchor, `【开讲前先摊开路线】
要讲的东西超过一站时，先把路线记进 tutor_plan，然后在聊天里用一张表格给他看：
站号 | 要学什么 | 为什么要学（学完能拿来干嘛）
最多五六行，不要写成目录，也不要每站都说三句。
每讲完一站，回扣一句"这是第几站，下一站是 X，因为 Y"。
他问"我为什么要学这个"的时候，答案应该已经在那张表里——直接指回去，别再重新解释一遍。
只讲一个概念、一站就能说完的，不用建计划。

${anchor}`)
writeFileSync('persona.md', p, 'utf8')

// ── B. 客户端：概览页显示路线表 ──
let t = readFileSync('lib/client.js', 'utf8')
const rep = (from, to, tag) => { must(t.includes(from), tag); t = t.replace(from, to) }

// 样式
rep("      '.kt-loc{display:flex;gap:8px;margin-top:10px;align-items:center}',",
`      '.kt-plan{width:100%;border-collapse:collapse;margin-top:4px;font-size:12px}',
      '.kt-plan th{text-align:left;font-weight:600;color:var(--dsw-alias-label-tertiary,#8b93a1);padding:6px 10px;border-bottom:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.08))}',
      '.kt-plan td{padding:9px 10px;border-bottom:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.05));vertical-align:top;line-height:18px}',
      '.kt-plan tr:last-child td{border-bottom:0}',
      '.kt-plan .kt-step{width:34px;color:var(--dsw-alias-label-tertiary,#8b93a1);font-variant-numeric:tabular-nums}',
      '.kt-plan .kt-state-col{width:52px;text-align:right;color:var(--dsw-alias-label-tertiary,#8b93a1)}',
      '.kt-plan .kt-done{color:#2fb344}',
      '.kt-plan .kt-title{color:var(--dsw-alias-label-primary,#1a1d23);font-weight:500}',

      '.kt-loc{display:flex;gap:8px;margin-top:10px;align-items:center}',`, '计划表样式')

// Overview 接收 plan 并渲染表格
rep('    function Overview({ known, unknown, queue, total, recent, onOpen }) {',
    '    function Overview({ known, unknown, queue, total, recent, onOpen, plan }) {', 'Overview 签名')

rep(`        next.length > 0
          ? h('div', { style: { marginTop: '28px' } },
            h('h3', { className: 'kt-block-title' }, '接下来学'),`,
`        // 路线表：开讲前摊开的"走哪几站、每站为了什么"。放在"接下来学"上面，
        // 因为它回答的是"我为什么学这些"，比"下一步点哪个"更靠前。
        plan !== null && plan.steps.length > 0
          ? h('div', { style: { marginTop: '28px' } },
            h('h3', { className: 'kt-block-title' }, '学习路线：' + plan.concept),
            h('table', { className: 'kt-plan' },
              h('thead', null, h('tr', null,
                h('th', { className: 'kt-step' }, '#'),
                h('th', null, '要学什么'),
                h('th', null, '为什么要学'),
                h('th', { className: 'kt-state-col' }, '状态'))),
              h('tbody', null,
                plan.steps.map((step, index) => h('tr', { key: step.title },
                  h('td', { className: 'kt-step' }, String(index + 1)),
                  h('td', { className: 'kt-title' }, step.title),
                  h('td', null, step.why),
                  h('td', { className: 'kt-state-col' + (step.status === 'done' ? ' kt-done' : '') },
                    step.status === 'done' ? '✓' : '○'))))),
            )
          : null,

        next.length > 0
          ? h('div', { style: { marginTop: '28px' } },
            h('h3', { className: 'kt-block-title' }, '接下来学'),`, '路线表')

// Panel：算出最近更新的那份计划并传下去
rep('      /** 数据目录 = 配置路径去掉文件名。给设置页的输入框当当前值。 */',
`      /** 最近更新的那份学习计划（档案里可能有好几趟）。 */
      const plan = react.useMemo(() => {
        const plans = archive?.plans ?? {}
        let best = null
        for (const [concept, entry] of Object.entries(plans)) {
          if (!Array.isArray(entry?.steps) || entry.steps.length === 0) continue
          if (best === null || String(entry.updatedAt ?? '') > String(best.updatedAt ?? '')) {
            best = { concept, steps: entry.steps, updatedAt: entry.updatedAt }
          }
        }
        return best
      }, [archive])

      /** 数据目录 = 配置路径去掉文件名。给设置页的输入框当当前值。 */`, 'plan 计算')

rep("h(Overview, { ...split, onOpen: setSelected })",
    "h(Overview, { ...split, onOpen: setSelected, plan })", 'Overview 传参')

writeFileSync('lib/client.js', t, 'utf8')
console.log('人格 + 客户端已更新')
