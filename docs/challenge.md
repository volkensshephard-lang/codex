# Issue #4 定稿口径与实现对照

来源：GitHub Issue #4《[实现] 7天新手挑战：加入即开赛/补卡3次不计连续/提醒尽力而为》（陈总 2026-12-30 定稿）；陈总已确认放弃并删除早期五页「训练记录」v1 方案，仅保留 7 天新手挑战，并定稿三项 P1 修复（事务/原子更新防并发覆盖、重开日志 ID 含周期标识、提醒发送前占位与分页扫描）。

## 1. 定稿口径

| 口径 | 实现位置 | 说明 |
| --- | --- | --- |
| 加入即开赛，7 自然日，UTC+8 零点切分 | `challengeService/service.js` `joinChallenge`；`lib/date.js` | 首次加入记录 `startDate = 当日(UTC+8)`、`endDate = startDate + 6`；所有「今天」均由服务端按 UTC+8 计算，不信任客户端日期 |
| 补卡上限 3 次/周期，补卡不计连续天数 | `service.js` `makeup`；`lib/progress.js` `currentStreak` / `completedDays` | `makeupLimit = 3`；补卡只写入 `makeupDates`，`currentStreak` 仅遍历 `checkinDates`，补卡日不参与且会打断连续 |
| 双指标：累计完成天数 + 连续天数 | `progress.js` `completedDays` / `currentStreak` / `bestStreak` | 首页、进度页、完成页展示「累计完成天数 / 当前连续天数 / 最长连续天数」 |
| 提醒尽力而为：一次性订阅，18:00 预告 / 21:00 催办，交互中续订额度，额度耗尽静默 + 页内兜底 | `reminderService/*`、`service.js` `recordSubscribe`、`pages/*` | 定时触发器 `0 0 18,21 * * * *`；仅对「进行中、今日未打卡、今日未提醒、剩余额度 > 0」用户发送；失败静默；额度 0 时首页/训练页用 `remindFallback` 展示兜底提示 |
| 数据：Challenge/ChallengeDay 只读配置；UserProgress（checkinDates/makeupDates 拆分）/WorkoutLog 仅云函数写，客户端直写拒绝 | `database/collections.json`、`database/seeds/`、`challengeService/service.js` | `challenges` / `challengeDays` 客户端只读（`write:false`）；`userProgress` / `workoutLogs` 客户端读写全拒绝（`read:false, write:false`）；全部读写经云函数并只使用 `cloud.getWXContext().OPENID` |
| 页面：挑战首页 / 每日训练页 / 进度页 / 完成页 | `miniprogram/app.json`、`miniprogram/pages/*` | 4 页面、无 tabBar |
| 视觉：暖橙 #FF6B35 + 活力蓝 #0055FF + 白底 | `miniprogram/app.wxss`、各页 wxss | 主按钮暖橙底深色字（对比度约 6.1:1），连续指标活力蓝 `#0055FF`，白卡片 + `#F5F6F8` 页底 |
| 文案：「7天·动起来」、slogan「每天动一点，七天点亮运动新习惯」、按钮 6–8 字 | `lib/content.js`、四页 WXML/JS | 标题、slogan、全部按钮文案统一 6–8 字（`tests/ui-rules.test.js` 有断言） |
| 不做：登录注册 / 排行榜 / 裂变 / 视频课 / 支付 / 饮食 | — | 未实现上述模块 |

## 2. 关键业务规则

### 2.1 日期与周期

- 所有日期为 UTC+8 的 `YYYY-MM-DD`，由 `dateStr(ms)` 以「时间戳 + 8 小时取 UTC 字段」得到，不依赖云函数运行环境时区。
- `startDate` = 加入当天（UTC+8）；`endDate = startDate + 6`。
- 第 `n` 天 = `startDate + (n - 1)`；`todayIndex = diffDays(startDate, today) + 1`，超出 1–7 为 `null`。
- `status` 惰性刷新：累计完成 ≥ 7 → `completed`；`today > endDate` → `expired`；否则 `active`。

### 2.2 打卡与补卡

- 打卡只能打「今天」；写入 `workoutLogs`，`_id = w_<challengeId>_<cycleId>_<openid>_d<dayIndex>`（按周期+天唯一）。
- 补卡只能补「严格早于今天」的漏签天；不能补今天、不能补未来、不能补已打卡的天。
- 补卡上限 3 次/周期，第 4 次返回 `MAKEUP_LIMIT_REACHED`。
- 重复打卡 / 重复补卡返回 `ok` 且 `duplicate: true`，不新增记录、不重复计数、不重复消耗补卡次数。
- 补卡计入 `completedDays`，不计入 `currentStreak`，且会打断连续；`bestStreak` 也只统计真实打卡。

### 2.3 重新开始

- 仅 `completed` / `expired` 的挑战允许重新开始：`cycleSeq + 1` 生成新 `cycleId`，以今天为新 `startDate` 开启新周期；旧周期 `workoutLogs` 保留作历史并按 `cycleId` 过滤，不参与新周期统计。
- 进行中的挑战调用 `restartChallenge` 返回 `duplicate: true`，不会重置；`joinChallenge` 对已有进度（含完成/过期）也直接返回现状，不自动重开。

### 2.4 提醒（尽力而为）

- `reminderService` 由云函数定时触发器每日 `18:00`、`21:00`（UTC+8）各触发一次，按触发小时决定发送 `preview`（预告）或 `urge`（催办）。
- 按 `_id` 升序 `skip/limit` 分页扫描 `userProgress` 中 `status = active` 的用户（默认每页 100 条），依次排除：周期外、今日已打卡/已补卡、当日已发送同类型提醒、额度 ≤ 0。
- **发送前占位**：使用条件原子更新（`where` + `_.neq` / `_.gt` / `_.nin` / `_.inc`）先写入 `lastPreviewDate` / `lastUrgeDate` 并扣减 `remindQuota`，仅当 `stats.updated === 1` 才发送；重复或并发触发只有一次占位成功。
- 发送失败：不抛错、不中断其他用户；回滚幂等标记，`43101`/拒绝类错误把 `remindQuota` 清零，其余错误归还 1 次额度；均写入 `remindLastError`。
- 页内兜底：`progress.remindFallback = active && 今日未打卡 && remindQuota <= 0`，首页展示「今日提醒未送达」提示卡。
- 额度来源：客户端在点击「开启每日提醒」或「完成今日打卡」时同步调用 `wx.requestSubscribeMessage`（一次性订阅），授权成功后调用 `recordSubscribe` 登记 +1 额度。

## 3. 云函数接口（`challengeService`）

统一返回 `{ ok: true, data }` 或 `{ ok: false, error: { code, message } }`。

| action | 入参 | 说明 |
| --- | --- | --- |
| `getChallenge` | — | 返回挑战配置与 7 天内容 |
| `getProgress` | — | 未加入返回 `{joined:false, challenge, days, progress:null, logs:[]}`；已加入返回完整视图（双指标、7 天状态、记录、提醒额度与兜底标记） |
| `joinChallenge` | — | 加入即开赛；幂等 |
| `checkin` | `{dayIndex?}`（可选，仅校验） | 今日打卡；幂等 |
| `makeup` | `{dayIndex}` | 补卡；上限 3 次；幂等 |
| `restartChallenge` | — | 重新开始挑战（仅完成/过期）；幂等 |
| `recordSubscribe` | `{count?}`（1–3，默认 1） | 记录一次订阅授权额度（封顶 30） |

错误码：`UNAUTHENTICATED`、`NOT_JOINED`、`CHALLENGE_ENDED`、`CHALLENGE_FINISHED`、`DAY_NOT_AVAILABLE`、`MAKEUP_NOT_ALLOWED`、`MAKEUP_LIMIT_REACHED`、`INVALID_ARGUMENT`、`UNKNOWN_ACTION`、`INTERNAL`。

## 4. 验收口径对照

| 验收项 | 自动化证据（`docs/testing.md`） |
| --- | --- |
| 重复开赛幂等 | `tests/service.test.js`：`joinChallenge` 同/次日重复调用不新增不重置；`restartChallenge` 进行中幂等 |
| 重复打卡幂等 | `tests/service.test.js`：`checkin` 重复返回 `duplicate:true`，日志仅 1 条；`makeup` 重复不重复消耗次数 |
| 跨日补卡口径一致 | `tests/service.test.js`：UTC+8 零点前后日期切换、12-30 漏签 12-31 补卡；`tests/date.test.js` 零点切分；`tests/reminder.test.js` 跨日幂等标记 |
| 统计与记录一致 | `tests/service.test.js`、`tests/progress-logic.test.js`、`tests/progress-page.test.js`：`completedDays === logs.length`、`logCount === completedDays` |
| `npm run check` 0 错误 | 静态检查实际输出 0 错误 0 警告 |
| P1-1 并发写覆盖 | `tests/service.test.js`、`tests/reminder.test.js`、`tests/helpers/db-mock.js`：事务冲突重试 + 局部 `update` + 提醒条件原子更新 |
| P1-2 重开日志防冲突 | `tests/service.test.js`：新旧周期日志 `_id` 含不同 `cycleId`，共存且互不覆盖 |
| P1-3 提醒幂等与分页 | `tests/reminder.test.js`：发送前落库证据、并发触发仅发一次、`pageSize:2` 分页扫描 |
| 新增逻辑有测试 | 10 个测试文件、83 个用例全部通过（日期/进度/服务/提醒/四页页面逻辑/UI 规则/云调用） |

## 5. 未在本地验证（需真实环境）

- 微信开发者工具编译、WXML/WXSS 渲染与交互。
- 真实云环境：集合创建、安全规则生效、索引、种子导入、云函数部署（`wx-server-sdk` 安装）。
- 真实微信身份与云函数 `OPENID` 隔离（当前用 mock 覆盖）。
- 真实订阅消息模板申请与下发（模板审核、字段映射、`cloud.openapi.subscribeMessage.send` 返回码）；微信侧一次性订阅额度不受本仓库 `remindQuota` 完全控制，仅作尽力而为估算。
- 定时触发器的真实触发与重复投递（当前以同一时间戳重复调用模拟幂等）。
- 真实云数据库事务与原子条件更新在并发下的行为（本地已用内存 mock 验证冲突重试与幂等占位，真实云端并发仍需实测）。
