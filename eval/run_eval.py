#!/usr/bin/env python3
"""
══════════════════════════════════════════════════════════════════════════
这个文件：导师 prompt 的离线评测台
══════════════════════════════════════════════════════════════════════════

▍它为什么会存在
改人格是件很没底的事。你改了两句话，然后开个会话试一次——它讲得好像顺了，
但你怎么知道是改对了，还是这次这个题目恰好合它胃口？

这个脚本解决的就是这个：同一批概念，跑两版人格，输出放在两个目录里并排看。
不用赌感觉，直接对比。

▍它为什么不进插件
它要跑几十次模型调用、要写文件、要联网。这些东西放进插件里只会让插件变慢变脆。
它是"实验室"的东西，跟产品运行时无关。

▍它为什么从 cordis.patch.yml 里抽人格，而不是另存一份
人格是产品本体。如果评测时用的是 prompts/tutor.md 里另一份副本，
那份副本会慢慢跟线上的版本不一致——你测的就不是线上那个了。
所以这里通过 eval/tutor-persona.mjs（一个几行的 Node 脚本）把 YAML 里
`prefix: |-` 那一段原样抽出来，保证测的就是线上那一份。

▍怎么用
    set DEEPSEEK_API_KEY=sk-...
    python eval/run_eval.py v1        # 跑第一版
    # 改 persona.md 之后
    python eval/run_eval.py v2        # 跑第二版
    然后并排看 eval/out/v1 和 eval/out/v2

▍验收标准（比代码重要）
不是"看起来好一些"，而是：你能指出 v2 具体修掉了 v1 的哪个毛病，
以及是哪几条 case 暴露的。说不出，就是没变好。
"""

from __future__ import annotations

# 这三个都是标准库，不用装
import json
import os
import pathlib
import subprocess
import sys

# __file__ 是"这个脚本自己"的路径。resolve() 把它变成绝对路径，
# .parent 拿到它所在的目录（也就是 eval/），再 .parent 得到项目根目录。
# 为什么不用相对路径 "./eval"：那样会依赖"你从哪个目录运行脚本"，
# 换个目录就崩。
HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
OUT = HERE / "out"


# 可能的 node 路径，按顺序试。
# DSH 的桌面版自带一个 node，优先用它——不依赖用户机器上装没装 node。
NODE_CANDIDATES = [
    os.environ.get("DSH_NODE"),
    os.path.expanduser("~/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node.exe"),
    "node",  # 最后退回 PATH 里的 node
]


def find_node() -> str:
    """找到一个能用的 node 可执行文件；一个都没有就报错退出。"""
    for candidate in NODE_CANDIDATES:
        if not candidate:
            continue
        # 如果给的是路径（带分隔符），就得确认它真的存在；只写了 "node" 就交给系统去找
        if os.path.sep in candidate and not os.path.exists(candidate):
            continue
        return candidate
    raise SystemExit("找不到 node。设置 DSH_NODE 指向 node 可执行文件。")


def load_persona() -> str:
    """
    从 cordis.patch.yml 抽出人格正文。

    做法是起一个 node 子进程跑 tutor-persona.mjs，读它的标准输出（一段 JSON 字符串）。
    为什么绕这一圈：Python 标准库没有 YAML 解析器，而 node 那边我们只要按缩进
    把 `prefix: |-` 那个块取出来就行，不需要真的解析 YAML。
    """
    result = subprocess.run(
        [find_node(), str(HERE / "tutor-persona.mjs")],
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=True,  # 子进程返回非 0 就抛异常
    )
    return json.loads(result.stdout)


def run(tag: str) -> pathlib.Path:
    """跑一整轮：把 cases.json 里每个概念都问一遍，结果写进 eval/out/<tag>/。"""
    # 放在函数里 import：没装 openai 时能给出更清楚的报错，而不是一上来就崩
    try:
        from openai import OpenAI
    except ImportError:
        raise SystemExit("缺 openai 库：pip install openai")

    key = os.environ.get("DEEPSEEK_API_KEY")
    if not key:
        raise SystemExit("缺 DEEPSEEK_API_KEY 环境变量")

    client = OpenAI(api_key=key, base_url="https://api.deepseek.com")
    persona = load_persona()
    cases = json.loads((HERE / "cases.json").read_text(encoding="utf-8"))

    out = OUT / tag
    out.mkdir(parents=True, exist_ok=True)
    # 把这次用的人格也存一份：将来回头看结果时，能知道当时训的是哪版
    (out / "_persona.md").write_text(persona, encoding="utf-8")

    for index, case in enumerate(cases):
        # 每条 case 都是"我想学 X。我：<他自述的水平>"
        # 重点是第二句——人格里要求先摸底，这里直接把水平给它，等于跳过摸底，
        # 专门考验"它会不会因此就讲得合适"。
        response = client.chat.completions.create(
            model="deepseek-chat",
            messages=[
                {"role": "system", "content": persona},
                {"role": "user", "content": f"我想学：{case['concept']}。我：{case['level']}"},
            ],
        )
        text = response.choices[0].message.content or ""
        # 文件名带序号，方便按顺序对照
        name = f"{index:02d}-{case['concept']}.md"
        (out / name).write_text(text, encoding="utf-8")
        print(f"  {name}  {len(text)} 字")

    return out


if __name__ == "__main__":
    # 命令行第一个参数就是标签（v1 / v2 / 随便什么名字），不给默认 v1
    tag = sys.argv[1] if len(sys.argv) > 1 else "v1"
    print(f"跑 {tag} …")
    path = run(tag)
    print(f"输出到 {path}")
    print("下一步：改人格，换个 tag 再跑一次，然后并排看两个目录。")
