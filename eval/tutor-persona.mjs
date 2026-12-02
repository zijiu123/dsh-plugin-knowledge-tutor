/**
 * ══════════════════════════════════════════════════════════════════════════
 * 这个文件：把人格正文吐成一行 JSON，给评测脚本用
 * ══════════════════════════════════════════════════════════════════════════
 *
 * ▍它为什么会存在
 * 评测脚本（run_eval.py）要用线上那份人格去跑模型。人格的真源是项目根目录的
 * persona.md —— 也就是宿主运行时真正读的那一份。这个脚本只做一件小事：
 * 把 persona.md 读出来，输出成一行 JSON 字符串，Python 那边 json.loads 就能用。
 *
 * ▍为什么不干脆在 Python 里直接读文件
 * 因为"用什么编码、怎么处理换行"这类细节两边容易做得不一样。统一由 Node 读、
 * 统一输出 JSON，Python 只负责解析，就不会出现"评测跑的是另一份字节"这种事。
 *
 * ▍为什么一定要读 persona.md 而不是自己抄一份
 * 抄一份就会慢慢漂移。你改了 persona.md、忘了改副本，评测跑的还是旧人格——
 * 表面上在测，实际测的是别的东西。这种坑比明显报错难查得多。
 *
 * ▍怎么用
 *     node eval/tutor-persona.mjs
 * 输出形如 "你是用户的学习向导。…"（带引号的 JSON 字符串）
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// import.meta.url = 本文件的地址；dirname 得到 eval/；再退一级是项目根
const root = join(dirname(fileURLToPath(import.meta.url)), '..')

const persona = readFileSync(join(root, 'persona.md'), 'utf8').trim()
if (persona === '') throw new Error('persona.md 是空的')

// 输出 JSON 字符串（引号、换行都会被正确转义），Python 直接 json.loads
process.stdout.write(JSON.stringify(persona))
