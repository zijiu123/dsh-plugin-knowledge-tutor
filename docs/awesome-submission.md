# 投给 awesome-dsh-plugin 的条目（照官方 contributing.md 写）
#
# 用法：把这个文件的内容，以
#   data/plugins/zijiu123__dsh-plugin-knowledge-tutor.yml
# 为路径，提交一个 PR 到 https://github.com/awesome-dsh-plugin/awesome-dsh-plugin
#
# 三个约束（都核对过）：
#   1. 文件名必须等于 url 推出的 slug：owner__repo.yml
#   2. 仓库要创建满 1 天 —— 本仓库 2026-12-03 建，所以最早 2026-12-04 才能投
#   3. YAML 里不要写注释 —— 官方明说"注释也会被当成数据"，所以这份说明放在 .md 侧
#
# 字段说明：
#   url         仓库地址，照 GitHub 上显示的写
#   name        列表里显示的链接文字，新投稿一律写 owner/repo
#   category    取值见官方列表；选最接近的，维护者会帮你改准确，不会因此打回
#   description.en  必填、单行、以句号结尾、只说功能、不带营销词
#   description.zh  可选，不写维护者会补
url: https://github.com/zijiu123/dsh-plugin-knowledge-tutor
name: zijiu123/dsh-plugin-knowledge-tutor
category: tools
description:
  en: Adds a learning-mode agent preset that probes what you already know before teaching, opens each lesson with a roadmap table that states why every step matters, keeps a local archive of concepts you still do not understand, and ships a panel with a 3D knowledge tree and per-topic notes.
  zh: 新增「学习模式」预设：教学前先摸底，每堂课先摊开一张写明每步为什么要学的路线表，把还没弄懂的概念记进本地档案；另带一个面板，含 3D 知识树和按主题生成的笔记。
