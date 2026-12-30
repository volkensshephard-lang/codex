# 测试记录

- 日期：2026-12-30
- 分支：`feature/implementation`（基于 `6c07f25`，Issue #4 实现 + P1 修复）
- 环境：Linux 沙箱（Ubuntu 22.04）、Node.js **v22.22.3**、npm 12.2.1；**无微信开发者工具、无真实 AppID、无云环境与测试账号**。
- 测试范围：Node 环境下的自动化测试（UTC+8 日期、双指标进度逻辑、云函数服务与幂等、提醒服务、4 个页面逻辑、云调用封装、UI/文案/配置规则）与工程静态检查。
- **未执行**：微信开发者工具编译与渲染、真机运行、真实微信登录与 OPENID、真实云数据库/云函数联调、真实订阅消息发送与定时触发器触发（详见 §6）。本记录不把 Node 测试当作真机结果。

## 1. 结论摘要

| 项目 | 命令 | 结果 |
| --- | --- | --- |
| 工程静态检查 | `npm run check` | 通过：0 错误，0 警告（`{"json":16,"wxml":4,"wxss":5,"js":32,"pages":4}`） |
| 自动化测试 | `npm test` | 10 个测试文件、**83 个用例全部通过**，0 失败（约 0.2s） |
| 一键校验 | `npm run verify` | 通过（静态检查 + 全部测试） |

## 2. 复现方式

```bash
# 仓库根目录，Node >= 18
npm run check
npm test
npm run verify
```

无需 `npm install`（根 `package.json` 无第三方依赖；测试使用 `node:test` + `assert/strict`）。

静态检查实际输出：

```text
静态检查统计: {"json":16,"wxml":4,"wxss":5,"js":32,"pages":4}

静态检查通过：0 错误，0 警告。
```

测试实际输出末尾：

```text
1..83
# tests 83
# suites 0
# pass 83
# fail 0
# cancelled 0
# skipped 0
# todo 0
```

各测试文件用例数：

| 测试文件 | 用例数 | 通过 |
| --- | --- | --- |
| `tests/date.test.js` | 4 | 4 |
| `tests/progress-logic.test.js` | 6 | 6 |
| `tests/service.test.js` | 18 | 18 |
| `tests/reminder.test.js` | 13 | 13 |
| `tests/home-page.test.js` | 10 | 10 |
| `tests/training-page.test.js` | 8 | 8 |
| `tests/progress-page.test.js` | 6 | 6 |
| `tests/complete-page.test.js` | 6 | 6 |
| `tests/cloud.test.js` | 5 | 5 |
| `tests/ui-rules.test.js` | 7 | 7 |
| 合计 | **83** | **83** |

## 3. 自动化测试覆盖明细

### 3.1 `tests/date.test.js`（`cloudfunctions/challengeService/lib/date.js`、`miniprogram/utils/format.js`）

- UTC+8 零点切分：15:59:59Z 仍属当天，16:00:00Z 进入次日；跨年边界。
- `addDays` / `diffDays` / `parseDate`：跨月、跨年、闰年、负数、非法输入。
- `hourOf`：18:00 / 21:00 判断基础（10:00Z → 18 点，13:00Z → 21 点）。
- 页面格式化：`formatDateTime`（UTC+8）、`formatDateCN`、状态与结果文案。

### 3.2 `tests/progress-logic.test.js`（`cloudfunctions/challengeService/lib/progress.js`）

- `completedDays`：真实打卡 + 补卡按日期去重计入累计。
- `currentStreak`：补卡不计连续且打断连续；今日未打卡允许从昨天起算。
- `bestStreak`：只统计真实打卡的最长连续。
- `dayStates`：7 天窗口内 done / makeup / today / missed / upcoming；`isToday` 标记。
- `statusFor`：累计 7 天 → completed；超过 endDate（次日起）→ expired；endDate 当天仍 active。

### 3.3 `tests/service.test.js`（`cloudfunctions/challengeService/service.js` + 内存 mock 数据库）

- 身份校验：缺 openid 抛 `UNAUTHENTICATED`；缺 db 抛 `INTERNAL`。
- `getChallenge` / `getProgress`：未加入返回挑战配置与 7 天内容、不创建进度文档。
- `joinChallenge`：加入即开赛（startDate=当天 UTC+8，endDate=+6 天，active）；同日/次日重复加入不重置、不新增文档。
- `checkin`：写入 `workoutLogs`（`owner` 来自服务端 openid、`_id` 按天唯一、`date` 为 UTC+8 当天、`isMakeup:false`），更新双指标；重复打卡 `duplicate:true` 且仅 1 条日志；非法/不匹配 dayIndex 拒绝（`DAY_NOT_AVAILABLE`）；未加入拒绝（`NOT_JOINED`）。
- 双指标口径：补卡第 3 天后 `completedDays` 4、`currentStreak` 1、`bestStreak` 2；补卡记录 `isMakeup:true`、`date` 为目标日；重复补同一天 `duplicate:true` 不重复消耗；不能补今天/未来；补已打卡天返回 duplicate；非法 dayIndex 拒绝。
- 补卡上限：补满 3 次后第 4 次 `MAKEUP_LIMIT_REACHED`；上限用完后仍可正常打卡。
- 跨越 UTC+8 零点：23:59 仍属当天、00:01 进入次日；手机 dayIndex 校验；12-30 未打卡、12-31 零点后补 12-30 的卡 → 累计 1、连续 0。
- 完成与结算：连续 7 天打卡 → completed、双指标 7；完成后 checkin/makeup 抛 `CHALLENGE_FINISHED`；漏第 6 天后第 7 天打卡再补第 6 天 → 累计 7、completed、连续 1。
- 周期结束：超过 endDate `getProgress` 刷新为 expired、`todayIndex:null`、漏签天为 missed；checkin/makeup 抛 `CHALLENGE_ENDED`；再次加入不自动重开；显式 `restartChallenge` 开启新周期并生成新 `cycleId`。
- `restartChallenge`：进行中调用返回 duplicate 不重置；完成后调用开启新周期（`cycleSeq+1`、新 `cycleId`）、保留旧周期日志作历史；紧接再次调用不二次重置；不影响其他用户数据。
- **P1-1 并发事务**：`beforeCommit` 钩子制造真实事务冲突与自动重试，验证「打卡 + 订阅额度」并发两侧写入都不丢失、并发重复打卡只产生 1 条日志（`workoutLogs` 仅 1 条、`completedDays=1`）。
- **P1-2 周期隔离**：重开后旧/新周期同一 `dayIndex` 的日志 `_id` 不同且共存，新周期 `getProgress` 只返回当前 `cycleId` 的记录。
- `recordSubscribe`：未加入拒绝；默认 +1、count 1–3 累加、非法值拒绝（0/4/1.5/字符串/null）、封顶 30。
- 身份隔离：两个 openid 的进度与日志互不可见、互不影响，文档 `_id` 各自独立。
- 统计与记录一致：打卡 + 补卡 + 重复提交后 `completedDays === logs.length === checkinDates + makeupDates 去重数`。
- 读写失败：读取超时/集合不存在均抛 `INTERNAL` 而非误判为文档不存在；写入失败抛 `INTERNAL`。
- `handleAction`：动作分发与未知动作 `UNKNOWN_ACTION`。

### 3.4 `tests/reminder.test.js`（`cloudfunctions/reminderService/service.js`）

- `buildMessage`：预告 18:00（`pages/home/home`、`第X天训练已就绪`）与催办 21:00（`pages/training/training?dayIndex=X`、`今天还没打卡哦`）；dayIndex 夹紧 1–7。
- `isExhausted`：43101 / 43107 / 拒绝文案识别。
- 18:00：只给进行中且今日未打卡用户发送；写 `lastPreviewDate`、扣减额度；同一时间重复执行幂等。
- 21:00：独立于预告计数，写 `lastUrgeDate`，扣减额度；重复执行幂等。
- 跳过规则：今日已打卡/已补卡、completed/expired、开始前/结束后、额度 0 均跳过。
- 失败静默：43101 时额度清零、记录 `remindLastError`、不抛错、其他用户继续发送；网络错误保留额度；`send` 返回 errCode 非 0 视为失败。
- 非 18/21 点不执行；未配置模板 ID 全部跳过且不报错。
- 跨日幂等标记：昨天 `lastPreviewDate` 不阻止今天发送；今天已发送则跳过。
- 额度耗尽：额度 0 时 21:00 不再发送，由页面 `remindFallback` 兜底。
- **P1-3 发送前落库**：`send` 执行时读取 `userProgress`，断言 `lastPreviewDate` 已写入且 `remindQuota` 已扣减；第一次仍在 `send` 中时并发触发第二次，只有一次占用与发送。
- **P1-3 扫描分页**：`pageSize:2` 分批扫描 6 条 active 记录，5 条符合条件全部发送、1 条已打卡跳过，无截断。
- **P1-1/P1-3 跨云函数并发**：提醒原子占用额度与 `challengeService` 打卡事务并发，`checkinDates` 与 `remindQuota` 均不丢失。

### 3.5 页面逻辑测试（`tests/helpers/page-harness.js` + `tests/helpers/fixtures.js`，mock wx 与 api）

- `home-page.test.js`（10）：加载渲染（标题/slogan/双指标/7 天点阵/周期/提醒额度）、未加入规则态、进行中未打卡/已打卡/已完成/已结束的主按钮与状态文案、错误态与重试、加入成功/失败与防重复、主按钮与进度页跳转、开启每日提醒（同步栈请求、授权成功 recordSubscribe + 刷新 + toast、拒绝提示）、未配置模板不请求。
- `training-page.test.js`（8）：默认今天（checkin 模式、动作 targetText、日期与补卡次数）、指定漏签日（makeup 模式）、补卡次数用完禁用、已打卡/已补卡/未开始/挑战结束状态、完成打卡（传 dayIndex、同步续订、toast、刷新为已打卡）、重复打卡与失败重试、submitting 守卫、补卡二次确认（取消不提交、确认提交并刷新、重复与失败）、未加入与返回首页、错误重试。
- `progress-page.test.js`（6）：双指标/周期/7 天行/记录列表与统计一致、漏签日可补卡标记仅进行中、完成/结束切换结果入口、点击某天跳转、主按钮与返回、未加入、错误重试。
- `complete-page.test.js`（6）：达成/进行中/未完成/未加入文案与按钮状态、重新开始二次确认（取消、确认调用并回首页、失败提示、进行中不触发、restarting 守卫）、返回首页、错误重试。

### 3.6 `tests/cloud.test.js`（`miniprogram/utils/cloud.js` / `api.js` / `subscribe.js`）

- 无云环境返回 `NO_CLOUD`；成功/业务错误/未知结果分别映射；`fail` 文案映射 `CLOUD_CONFIG` / `NETWORK`。
- api 动作与 payload 映射到 `challengeService`（getChallenge/getProgress/joinChallenge/checkin/makeup/restartChallenge/recordSubscribe）。
- 订阅封装：未配置模板直接回调 false；授权 accept/reject/fail 的正确回调；模板 ID 传递。

### 3.7 `tests/ui-rules.test.js`（页面/配置/文案规则）

- `app.json` 恰好 4 个页面、无 tabBar、导航栏白底黑字。
- `app.wxss` 含 `#FF6B35` / `#0055FF` / `#FFFFFF` 且主按钮背景为暖橙、连续指标为活力蓝。
- 挑战标题「7天·动起来」、slogan「每天动一点，七天点亮运动新习惯」在内容源与页面中被引用。
- 四页按钮文案全部 6–8 字（逐条断言长度与存在性）。
- 提醒触发器为 `0 0 18,21 * * * *`，模板 ID 走 `process.env.SUBSCRIBE_TEMPLATE_ID`。
- 四集合权限：`challenges`/`challengeDays` 可读不可写；`userProgress`/`workoutLogs` 读写全拒绝；`UserProgress` 含 `checkinDates`/`makeupDates`；`WorkoutLog` 含 `isMakeup`/`dayIndex`。
- 种子数据：1 个挑战（7 天、补卡上限 3）+ 7 天内容（每天 ≥3 个动作，字段齐全）。

## 4. Issue #4 验收场景对照

| 验收场景 | 自动化证据 | 状态 |
| --- | --- | --- |
| 重复开赛幂等 | `service.test.js`（joinChallenge 同日/次日重复、restartChallenge 进行中幂等）；`home-page.test.js`（submitting 守卫） | 逻辑层通过；**真实云端待验证** |
| 重复打卡幂等 | `service.test.js`（checkin duplicate、日志仅 1 条；makeup duplicate 不重复扣次数；并发重复打卡只 1 条日志）；`training-page.test.js`（重复点击守卫、duplicate 提示） | 逻辑层与 mock 并发通过；**真实云端并发待验证** |
| P1-1 并发写覆盖 | `tests/helpers/db-mock.js` 事务冲突重试；`service.test.js`（打卡+订阅额度并发、并发重复打卡）；`reminder.test.js`（提醒原子占用与打卡事务并发） | 逻辑层通过；**真实云数据库事务待验证** |
| P1-2 重开日志防冲突 | `service.test.js`（P1-2 周期标识、新旧周期日志 ID 不同且共存） | 逻辑层通过；**真实云端待验证** |
| P1-3 提醒幂等与分页 | `reminder.test.js`（发送前落库证据、并发触发仅发一次、pageSize:2 分页扫描） | 逻辑层通过；**真实触发器/消息下发待验证** |
| 跨日补卡口径一致 | `service.test.js`（UTC+8 零点前后、次日补前日卡）；`date.test.js`；`reminder.test.js`（跨日幂等标记） | 逻辑层通过；**真机跨日待验证** |
| 统计与记录一致 | `service.test.js`（completedDays === logs.length）；`progress-logic.test.js`；`progress-page.test.js`（logCount === completedDays） | 逻辑层通过 |
| 提醒尽力而为（18:00/21:00、续订、静默、页内兜底） | `reminder.test.js`（13 用例）；`home-page.test.js`（订阅授权/拒绝/未配置、兜底提示）；`service.test.js`（recordSubscribe） | 逻辑层通过；**真实订阅消息与定时触发器待云端验证** |
| `npm run check` 0 错误 | 本记录 §1 实际输出 0 错误 0 警告 | 通过 |
| 新增逻辑有测试 | 10 个测试文件 83 个用例全部通过 | 通过 |

## 5. 测试过程中发现并修复的问题

1. **`dayStates`「未到」与「错过」判定方向写反**：初版用 `diffDays(date, today) > 0` 判断 upcoming，导致今天之后的日期全部被判为 `missed`（未到日期被当成漏签、补卡候选）。测试 `progress-logic.test.js` 暴露后改为 `diffDays(today, date) > 0`，回归通过。
2. **测试用 wx 云调用 mock 写法错误**：`wx.cloud.callFunction` mock 未调用 `opts.success/fail` 导致 Promise 挂起；已修正为回调式 mock（测试代码问题，非产品代码问题）。
3. **页面按钮文案断言位置修正**：`确认提交补卡`、`查看当天训练` 等文案由页面 JS 动态拼接而非写在 WXML，规则测试改为在对应 JS 文件断言，仍保证 6–8 字。
4. **测试期望值修正**：`remind.test.js` 中 `scanned` 按 `status=active` 查询结果应为 6 条（原误写 8 条），已修正。
5. **P1 三项修复**：①事务替代整文档 `set`（冲突自动重试 + 局部 `update`）；②日志 `_id` 增加 `cycleId`，重开保留历史并按周期过滤；③提醒发送前条件原子占位 + 失败回滚 + 分页扫描。配套升级内存 mock 支持事务/原子操作符/skip-limit，并新增 6 个专项用例。

## 6. 未执行 / 需真机或真实云环境验证的清单

以下项目**没有**在当前环境执行，不能视为已验证：

- 微信开发者工具编译、WXML/WXSS 渲染、四页跳转与交互。
- 云开发：4 个集合创建、安全规则（客户端直读/直写是否真正被拒绝）、索引、种子数据导入。
- 云函数 `challengeService` / `reminderService` 部署（`wx-server-sdk` 安装、`cloud.init`、`DYNAMIC_CURRENT_ENV`）、`wx.cloud.callFunction` 真实调用、错误映射。
- 真实微信身份 `OPENID` 与两账号数据隔离。
- 订阅消息：模板申请与审核、字段映射（`thing1`/`thing2`/`time3`）、`cloud.openapi.subscribeMessage.send` 真实返回码（43101 等）、一次性订阅额度与 `remindQuota` 的一致性、`process.env.SUBSCRIBE_TEMPLATE_ID` 读取。
- `reminderService` 定时触发器真实触发（`0 0 18,21 * * * *`，UTC+8）、微信重复投递场景、`MINIPROGRAM_STATE` 与体验版/正式版接收差异。
- 真机 18:00 / 21:00 服务通知到达与点击跳转、语音/横幅提醒（未使用）。
- 真实云数据库事务（`db.runTransaction` 在 `wx-server-sdk` 下的快照隔离与冲突重试）与 `where().update()` 原子条件更新行为：本地已用内存 mock 验证并发逻辑，真实云端并发仍需实测。
- 安全区、字体、触控区 88rpx、对比度等在真实机型上的呈现。
- 微信小程序的订阅消息授权弹窗（`wx.requestSubscribeMessage`）真机行为与「总是保持以上选择」后的回调。

真机验证步骤见 [setup.md](setup.md) §9。

## 7. 已知限制

- 提醒为「尽力而为」：发送失败静默、额度耗尽静默，不保证每日提醒必达。
- 本地 `remindQuota` 为估算值，可能与微信侧实际订阅额度不一致。
- 重新开始挑战生成新 `cycleId` 开启新周期；旧周期日志保留在数据库中作历史，但不计入新周期统计。
- 补卡后的连续天数为 0 起算的真实打卡连续，不包含补卡日。
- 挑战只读配置在数据库为空时回退到 `lib/content.js` 默认 7 天内容。
