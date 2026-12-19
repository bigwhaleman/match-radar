# 寻缘雷达 · MatchRadar V5

免费公开相亲帖双向匹配 · 多维数据再检索 · 八城分片检索 · 市场分位与补录平台

## 在线访问

- **完整版主站（从简平台，含全栈 AI 检索与共享池）**：[https://match-radar.congjianai.com](https://match-radar.congjianai.com)
- **GitHub Pages 静态镜像（15,223 条八城分片公开库）**：[https://bigwhaleman.github.io/match-radar/](https://bigwhaleman.github.io/match-radar/)

> **全栈能力说明**：GitHub Pages 镜像完整支持 8 城市分片检索、双向筛选、市场分位与 What-If 模拟等纯前端能力；涉及 `/api/*` 小城 AI 定制检索与 SQLite 共享池的功能请访问主站 [https://match-radar.congjianai.com](https://match-radar.congjianai.com)。

## 版本与同步信息

- 同步来源：从简平台线上最新运行版本（`slug: match-radar`，修订号 `rev 100222`，平台发布日期 `2026-12-09`）
- 同步日期：2026-12-19
- 历史说明：原 V2 自动抓取脚本保留于 `scripts/`，已停用对 V5 分片快照的定时覆盖以保护全量八城分片数据。

## 目录结构

- `public/`：V5 静态前端与 8 城市脱敏分片数据（`public/data/cities/*.json`）
- `server/`：平台后端接口源码（`server/api.mjs`）
- `scripts/`：历史公开帖采集脚本留档
