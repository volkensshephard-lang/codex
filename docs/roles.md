# 角色分工（项目负责人确认，2026-12-29）

本文件记录三方协作角色，与 `docs/collaboration.md` 的分支约定配合使用。如有冲突，以项目负责人最新确认为准并更新本文件。

## Codex —— 规划与终审

- 负责项目规划：产品范围、任务拆分、文档体系（`docs/product.md` 等规划文档由其主导维护）。
- 负责终审：实现与验收走查完成后，对 PR 做最终审查，裁定是否可合并 `main`；终审结论写入对应 PR/Issue。
- 不直接写实现代码；终审发现的问题以 Issue/PR 评论形式交回 WorkBuddy 修复、Muse 复验。

## Muse —— 设计、验收与监工

- 负责设计交付（`design/`，`feature/design-review` 分支）与体验验收走查（`docs/review.md`）。
- 监工职责：盯守仓库进度（新提交、PR、Issue 留言），发现 WorkBuddy 交付后及时走查、复验并报告项目负责人；问题清单分级（P0/P1/P2）交 WorkBuddy 修复。
- 不写实现源码，不直接合并 `main`。

## WorkBuddy —— 实现

- 负责微信原生小程序实现、云端数据与身份隔离、测试与修复（`feature/implementation` 分支），按 `docs/workbuddy.md` 执行。
- 按 Muse 走查意见修复并更新 PR；无法执行的验证（真机、云联调等）如实标注，不把预览当真机结果。

## 流程

1. Codex 规划并拆任务（Issue 派工）。
2. Muse 出设计，WorkBuddy 实现并开 PR。
3. Muse 走查验收 → WorkBuddy 修复 → Muse 复验，循环至代码层问题清零。
4. Codex 终审 PR，裁定合并；真机/云联调等发布前验证按终审结论执行。
5. 正式发布、收费、付费服务开通由项目负责人确认。
