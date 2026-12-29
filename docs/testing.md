# 测试记录

- 日期：2026-12-29（第一版实现 + 同日 Muse 第二阶段走查修复后复跑）
- 分支：`feature/implementation`（第一版提交 `6dd6c27`，走查修复提交见 PR #2 后续 commit）
- 环境：Windows（Git Bash）、Node.js **v22.23.4**、npm 10.9.9；**本机未安装微信开发者工具**，无可用真实 AppID、云环境与测试账号。
- 测试范围：Node 环境下的自动化测试（云函数校验与业务逻辑、统计与格式化工具、草稿与输入清洗工具、七个页面的页面逻辑）以及工程静态检查。
- **未执行**：微信开发者工具编译、模拟器渲染、真机运行、真实微信登录、真实云数据库与云函数联调。本记录不把 Node 测试当作真机结果。

## 1. 结论摘要

| 项目 | 命令 | 结果 |
| --- | --- | --- |
| 工程静态检查 | `npm run check` | 通过：0 错误，0 警告（`{"json":17,"wxml":11,"wxss":12,"js":40,"components":9,"pages":7}`） |
| 自动化测试 | `npm test` | 13 个测试文件、**103 个用例全部通过**，0 失败，耗时约 1.1s |
| 一键校验 | `npm run verify` | 通过（静态检查 + 全部测试） |

## 2. 复现方式

```bash
# 仓库根目录，Node >= 18（本次 Node v22.23.4）
npm run check
npm test
npm run verify
```

无需 `npm install`（根 `package.json` 无第三方依赖；测试使用 Node 内置 `node:test` 与 `assert/strict`）。

静态检查实际输出（补齐文档后）：

```text
静态检查统计: {"json":17,"wxml":11,"wxss":12,"js":40,"components":9,"pages":7}

静态检查通过：0 错误，0 警告。
```

测试实际输出末尾：

```text
1..103
# tests 103
# suites 0
# pass 103
# fail 0
# cancelled 0
# skipped 0
# todo 0
```

各测试文件用例数：

| 测试文件 | 用例数 | 通过 |
| --- | --- | --- |
| `tests/validate.test.js` | 12 | 12 |
| `tests/service.test.js` | 11 | 11 |
| `tests/stats-format.test.js` | 13 | 13 |
| `tests/draft.test.js` | 5 | 5 |
| `tests/input.test.js` | 2 | 2 |
| `tests/record-page.test.js` | 18 | 18 |
| `tests/home-page.test.js` | 5 | 5 |
| `tests/history-detail-page.test.js` | 7 | 7 |
| `tests/plan-page.test.js` | 6 | 6 |
| `tests/stats-page.test.js` | 7 | 7 |
| `tests/me-page.test.js` | 7 | 7 |
| `tests/onboarding-page.test.js` | 5 | 5 |
| `tests/ui-review-fixes.test.js` | 5 | 5 |
| 合计 | **103** | **103** |

## 3. 自动化测试覆盖明细

### 3.1 `tests/validate.test.js`（云函数输入校验 `cloudfunctions/workoutService/lib/validate.js`）

- `validateClientId`：8–64 位字母数字/下划线/连字符、去空白；过短、过长、空格、`$`、非字符串拒绝。
- `validateExercises`：去空白；数字字符串转数值；`kg` 保留 2 位小数；丢弃全空未完成组；丢弃动作内多余字段（如 `bodyweight` 不落库）；重量 0–2000、次数 0–500 整数边界；已完成组必须同时有重量与次数且次数 ≥ 1；未完成组允许只填一项；最多 30 动作、每动作最多 30 组；动作名必填且 ≤ 40 字。
- `computeSummary`：仅统计已完成组；自重 0 kg 计组数、训练量为 0；未完成组只计总组数。
- `validateWorkoutPayload`：必填字段；`endedAt` 默认取当前时间；`durationMin` 四舍五入并夹紧到 1–600 分钟；`startedAt` 不早于 2020-01-01、不晚于 now+24h；`endedAt ≥ startedAt` 且 ≤ now+5min；至少 1 组已完成；返回对象不含 `owner` 等身份字段。
- `validateProfilePatch`：`goal`、`gear`（去重、至少一项）、`restSec`（60/90/120）、`currentPlanId`（trim / 空值转 `null` / 长度 ≤ 32）、`onboarded`（布尔）；空补丁与所有非法值均抛出 `INVALID_ARGUMENT`。

### 3.2 `tests/service.test.js`（云函数业务逻辑 `cloudfunctions/workoutService/service.js`，使用内存 mock 数据库 `tests/helpers/db-mock.js`）

- 缺少 openid 时创建服务抛出 `UNAUTHENTICATED`。
- `getProfile` / `updateProfile`：未建档返回 `null`；首次写入合并默认值（goal 增肌、gear `['健身房']`、restSec 90、currentPlanId `null`、onboarded false）并写 `owner`；增量更新保留未改字段与 `createdAt`、刷新 `updatedAt`；非法补丁拒绝。
- `saveWorkout`：服务端写入 `owner = openid`，忽略客户端传入的 `owner` / `openid` / `_openid` / `_id` / `volume` / `doneSets`（均以服务端计算结果为准）；`_id = w_<openid>_<clientId>`；同 `clientId` 重复提交（含不同内容的第 2 次、第 3 次）返回 `duplicate: true` 且只保留 1 条原记录；非法载荷不写入任何文档。
- 身份隔离：两个用户同 `clientId` 生成不同文档；`listWorkouts` 只返回本人记录且按 `startedAt` 倒序；跨用户 `getWorkout` / `updateWorkout` / `deleteWorkout` 全部返回 `NOT_FOUND` 且原记录未被修改；`deleteAllWorkouts` 只删本人记录。
- `updateWorkout`：重算 `doneSets` / `setCount` / `volume` 与 `updatedAt`，保留 `planId` / `startedAt` 等原字段；至少保留 1 组已完成；非法 id 与不存在 id 的错误码正确。
- `getDoc` 读错误区分（review P1-2）：模拟读取抛超时异常时，`saveWorkout` / `getWorkout` / `updateWorkout` / `deleteWorkout` / `updateProfile` 均抛 `INTERNAL`；已有记录与已有资料不被覆盖；读取恢复后同 `clientId` 重试命中 `duplicate: true`；真正不存在（mock 的 `document not exists`）仍按 `null` 返回 `NOT_FOUND` / `profile: null`；集合不存在错误（`collection not exists`）不被误判为文档不存在。
- `handleAction`：8 个动作分发与 `UNKNOWN_ACTION`。

### 3.3 `tests/stats-format.test.js`（`miniprogram/utils/format.js` 与 `miniprogram/utils/stats.js`）

- `formatNumber`（千分位、四舍五入、负数、非法输入兜底）、`formatClock`、`formatRestClock`、`formatDuration`、`formatDateCN/Short/Full`、`formatWeekday`、`historyDateLabel`（今天/昨天/同年/跨年）、`greeting` 时段边界。
- `startOfDay` / `addDays` / `startOfWeek`（周一为一周首日，周日 23:59 仍属本周）。
- `summarizeExercises`（仅已完成组、自重 0 kg、四舍五入、空值）、`workoutVolume`（优先已存 `volume`，否则按组算）。
- `buildOverview`：本周次数与训练量只统计本周一 00:00 起；打卡圆点 `done` / `today` 标记；连续周数含本周；本周未练从上周起算；空数据全 0。
- `buildTrend`：近 7 天按天 7 桶（标签、值、柱高百分比、`valueText`、`hot` 规则、文字摘要）；近 30 天 5 天 × 6 桶聚合、桶边界左闭右开、范围外记录不计入、千分位摘要；空数据摘要「近 7 天训练 0 次，总训练量 0 kg」；0 值柱高度为 0（修复后回归用例）。
- `buildHistoryRow`：日期标签、计划名缺省「训练」、`doneSets` 缺失时按动作组回算、`metaText`（组数 · 时长）、`volumeText`。

### 3.4 `tests/draft.test.js`（`miniprogram/utils/draft.js`，mock `wx` 本地存储）

- `parseTargetSets`：解析「N 组」，0 组、11 组、无数字、空值均回退 3 组。
- `newClientId`：满足 `^[A-Za-z0-9_-]{8,64}$`、以 `c` 开头、200 次生成无重复。
- `createDraft`：按计划动作与目标组数生成（p1 为 4/4/3/3 组）；空白组字段；自重计划 p4 三个动作全部预填 `kg:'0'` 且 `bodyweight:true`；p3 仅俯卧撑为自重。
- `saveDraft` / `getDraft` / `clearDraft`：保存后可恢复、读取返回独立副本、清除后为空；缺 `clientId` 或 `planId`、字符串或 `null` 等损坏数据按无草稿处理；存储读写抛异常时不崩溃并返回 `null` / `false`。

### 3.5 `tests/record-page.test.js`（训练记录页 `miniprogram/pages/record/record.*`，使用页面支架 `tests/helpers/page-harness.js` mock `wx` / `getApp` / `setData`，替换 `api` 调用并关闭真实定时器）

- 无草稿：空状态「暂无进行中的训练」，可回首页。
- 从首页「开始训练」（`freshDraft=true`）：按草稿渲染 4 个动作与组数、目标提示、隐藏恢复条、读取默认休息时长 120 秒、消耗 `freshDraft` 标记。
- 已有草稿再次进入：显示恢复条；放弃草稿需二次确认，取消不清除，确认后清空草稿与本地存储并 toast「已放弃本次训练」。
- 后台回前台不误弹恢复条；切回本页显示恢复条。
- 输入清洗（`45.678abc` → `45.67`，`12a` → `12`）、汇总实时更新、勾选完成写入草稿并启动休息计时（`2:00`）、取消勾选汇总回落。
- 勾选前校验：缺重量、缺次数、次数为 0 均不勾选并 toast 对应提示；填全后可勾选，训练量正确。
- 自重动作：预填 0 kg、提示含「自重动作重量填 0」、可勾选、`doneSets=1` 且训练量 0。
- 组间休息：倒计时结束隐藏并 toast「休息结束，可以开始下一组」+ 轻震动；「跳过」立即关闭并清空结束时间。
- 加一组与 30 组上限；删除本动作确认弹窗文案含对象与后果；取消不删除；确认后 action 与草稿同步；删除靠前动作时休息计时索引前移。
- 删除最后一个动作：清空草稿并回到空状态。
- 保存成功：提交载荷字段正确（`clientId` 与草稿一致、`kg`/`reps` 数值、空值为 `null`、`endedAt ≥ startedAt`）；成功后清草稿、`saving=false`、toast「已保存，统计已更新」、跳转统计页。
- 保存中重复点击（`onSave` 连续调用 + `onRetrySave`）只调用一次保存。
- 保存失败：保留输入与草稿、`saveError=true`、toast 服务端错误；失败后继续修改再点重试仍使用**同一 `clientId`**，成功后清草稿跳统计页。
- 保存前本地校验：0 组完成提示「至少完成一组再保存」；已完成组缺重量提示且不提交。
- 结束本次训练：二次确认后保存草稿回首页；重新进入恢复全部输入与汇总。
- 动作说明抽屉：动作名与提示原文；`onHide` 重新落盘草稿并停止计时。
- 输入框聚焦态（review P2-1）：每个输入框生成唯一 `kgKey`/`repsKey`；`onSetFocus` 记录当前焦点键、切换焦点更新、`onSetBlur` 清除、空事件不报错。

### 3.6 `tests/home-page.test.js`（首页 `miniprogram/pages/home/home.*`）

- 无当前计划：`todayPlan=null`、无草稿、打卡条仍 7 天、近期记录为空（状态驱动「选择计划」空卡）。
- 有计划 + 近期记录 + 草稿：今日安排摘要、草稿卡片文案数据、`draftDoneSets`、本周打卡、近期记录映射（今天、组数、千分位训练量）；点击近期记录跳转历史详情。
- 继续训练置 `freshDraft=false`；放弃草稿二次确认并清理草稿。
- 开始训练：生成草稿、置 `freshDraft=true`、跳记录页；已有草稿时不覆盖原 `clientId` 与已填内容。
- 加载失败错误态 → 重新加载恢复；未完成引导跳转首次引导页。

### 3.7 `tests/history-detail-page.test.js`（历史详情 `miniprogram/pages/history-detail/history-detail.*`）

- 加载成功：只读动作组行（`60 kg × 10 次` 等）、训练量 `1,080 kg`、删除确认文案含日期与训练量及「不可恢复」。
- 缺少 id → 缺失态；`NOT_FOUND` → 缺失态；网络错误 → 错误态，重试后恢复。
- 编辑：进入编辑态；取消不提交；保存提交数值型 `kg`/`reps` 载荷（空值 `null`），成功后退出编辑、刷新展示与训练量、toast「已修改，统计已更新」。
- 编辑保存失败：保留编辑态、`saving=false`、toast 错误。
- 删除：需确认；取消不删除；确认后调用 `deleteWorkout`、toast「已删除，统计已更新」、返回上一页；若本页是栈底页面则回到统计页。
- 编辑输入即时清洗与聚焦态（review P2-4、P2-1）：`7a0..555` → `70.55`、`1x2y345` → `123`、未知字段返回空串；清洗后的值写入编辑模型并按数值提交（`70.55`、`8`）；`editExercises` 带 `kgKey`/`repsKey`，`onEditFocus`/`onEditBlur` 维护 `focusKey`，取消编辑清空。

### 3.8 `tests/input.test.js`（`miniprogram/utils/input.js`）

- `sanitizeInput('kg', …)`：只保留数字与一个小数点，整数最多 4 位、小数最多 2 位；去多样例（`60.567` → `60.56`、`60..5` → `60.5`、`60kg` → `60`）；`null`/`undefined` 返回空串。
- `sanitizeInput('reps', …)`：只保留数字并限制 3 位；负数符号被剔除（`-5` → `5`）；未知字段与空字段返回空串。

### 3.9 `tests/plan-page.test.js`（训练计划页 `miniprogram/pages/plan/plan.*`）

- 未完成引导（`profile` 为空）→ `reLaunch` 首次引导页。
- 按目标加载计划：goal 增肌显示 p1/p2；p1 为当前计划（`isCurrent: true`）、动作数 4、预览文本、展开字段、动作清单；p2 非当前、动作数 3。
- 切换目标筛选（减脂 → 仅 p3）；展开/收起动作；动作说明抽屉（名称 + 提示）与无效索引不弹抽屉；切换目标后展开状态重置。
- 「使用此计划」：先弹确认（标题含计划名、正文含「历史训练记录会保留」）；取消不调用接口；确认只提交 `{ currentPlanId }`，成功后当前计划标记转移、toast「已切换到「…」」；失败/请求中场景：防重复提交（`switching` 守卫仅 1 次调用）、失败保留原计划并提示、关闭确认框。

### 3.10 `tests/stats-page.test.js`（进度统计页 `miniprogram/pages/stats/stats.*`）

- 加载后渲染：概览三格数值与 `formatNumber` 一致（对照 `buildOverview` 计算）；7 天 7 柱；摘要「近 7 天训练 2 次，总训练量 2,400 kg」；历史行日期/计划名/「组数 · 时长」/训练量；`historyLimited=false`；点历史跳详情。
- 切近 30 天：6 柱、摘要「近 30 天训练 2 次，总训练量 2,400 kg」；重复点同范围无副作用。
- 无记录：`history=[]`、`bars=[]`、`historyLimited=false`；「去开始第一次训练」`switchTab` 到计划页。
- 所选范围无数据（40 天前记录）：`trendEmpty=true`、摘要为 0、概览与历史保留；切 30 天仍为空态。
- 统计同步：每次 `onShow` 重新拉取；模拟删除一条 / 修改训练量后 `history` 行与摘要同步变化。
- 加载失败错误态 → 重试恢复。
- 200 条上限提示：200 条时 `historyLimited=true`，199 条时为 `false`。
- 连续 `onShow` 竞态：只采纳最后一次请求，较早响应晚到不覆盖新结果（修复后回归）。

### 3.11 `tests/me-page.test.js`（个人中心 `miniprogram/pages/me/me.*`）

- 资料摘要：目标、器械（`健身房 / 哑铃`）、休息时长（`90 秒`）、当前计划（`增肌入门 · 三分化`）、版本号。
- 无器械 → 「未设置」、无计划 → 「未选择」；未引导 → `reLaunch` 引导页。
- 设置持久化：目标单选（选项与当前选中）；器械多选（空选 toast「至少选择一项器械条件」不关闭抽屉；多选保存并刷新 `gearText`）；休息时长单选（60/90/120，保存后 `120 秒`）；每次只提交对应字段；成功后关闭抽屉并 toast「已保存」。
- 保存失败：提示错误、界面保持原值、抽屉不关闭。
- 删除全部：一次确认 → 二次确认（WXML 中第二步 `require-input` + `input-token="删除"`，由 `confirm-dialog` 输入匹配后才触发 `confirm`）；取消不清除；`onConfirmWipe2` 期间 `wiping` 防重复；成功 toast「全部记录已删除」；失败 toast 并复位。
- 数据用途说明抽屉、去计划页、加载失败重试。

### 3.12 `tests/onboarding-page.test.js`（首次引导 `miniprogram/pages/onboarding/onboarding.*`）

- 已引导用户：`onLoad` 后直接 `switchTab` 首页，停留第一步。
- 未引导：读取并预选已有目标；第一步「知道了」进入第二步；选择目标后提交 `{ goal, onboarded: true }`，成功后跳计划页。
- 未选目标提交：toast「先选择一个训练目标」，不调用云函数。
- 提交期间防重复（`submitting` 守卫仅 1 次调用）；失败 toast 并停留第二步、复位 `submitting`。
- 读取资料失败静默忽略，不影响引导流程。

### 3.13 `tests/ui-review-fixes.test.js`（Muse 走查 P1/P2 界面回归断言，读取源文件）

- P1-1：`plan.wxml` 使用 `plan-card-sel` 且 `plan.wxss` 定义含 `#9BE816` 的描边。
- P2-1：记录页与历史详情输入框具备 `set-input-focus` / `edit-input-focus`、`bindfocus`/`bindblur` 绑定，WXSS 定义 `2rpx solid #9BE816`。
- P2-2：平板支撑目标含「次数填秒数」、提示含秒数，`parseTargetSets` 仍解析为 3 组。
- P2-3：统计页 WXML/JS 含 200 条上限提示与 `history.length >= 200` 判断。

## 4. 验收场景对照

| 验收场景（`docs/product.md`） | 自动化证据 | 状态 |
| --- | --- | --- |
| 新用户选计划、完成训练、查看历史，重新进入后数据仍存在 | `onboarding-page.test.js`（引导→计划）；`plan-page.test.js`（用计划确认与持久化）；`service.test.js`（资料、保存、列表、幂等）；`record-page.test.js`（填写→保存→跳统计）；`home-page.test.js`、`stats-page.test.js`（今日安排/近期记录/统计）；`history-detail-page.test.js`（详情核对） | 逻辑层已验证；**真机 + 真实云端持久化待验证** |
| 中途退出后恢复草稿 | `record-page.test.js`（onHide 落盘、结束保存草稿、再次进入恢复输入与汇总、放弃确认）；`home-page.test.js`（继续训练/放弃） | 逻辑层已验证；**真机本地存储与页面切换待验证** |
| 网络失败后重试不会重复创建记录 | `record-page.test.js`（失败保留输入、重试同一 `clientId`）；`service.test.js`（同 `clientId` 重复提交 `duplicate:true` 仅 1 条文档；读失败不覆盖） | 逻辑层已验证；**真实云函数超时/重试待验证** |
| 修改或删除一条历史记录后，统计正确更新 | `service.test.js`（`updateWorkout` 重算、`deleteWorkout`）；`stats-format.test.js`（概览/趋势重算）；`history-detail-page.test.js`（编辑/删除交互）；`stats-page.test.js`（重进同步与请求竞态） | 逻辑层已验证；**统计页与详情页联动 UI 待真机走查** |
| 两个测试用户无法读取或修改彼此的训练记录 | `service.test.js` 身份隔离用例（跨用户 get/update/delete 均 `NOT_FOUND`、`deleteAll` 仅删本人）；`database/collections.json` 客户端直连全拒绝 | 业务逻辑与规则已配置；**真实微信登录与云数据库权限待真机验证** |
| 无计划、无历史及请求失败时均有清晰的下一步操作 | `home-page.test.js`、`plan-page.test.js`、`stats-page.test.js`、`me-page.test.js`、`history-detail-page.test.js`、`onboarding-page.test.js`、记录页空状态用例；`buildTrend` 空数据用例；静态检查确认各页 WXML 状态分支完整 | 七页状态分支均有页面逻辑测试；**页面渲染视觉待真机走查** |

## 5. 测试过程中发现并修复的问题

1. **统计柱状图 0 值柱高错误**：`buildTrend` 在 `max > 0` 时对所有柱取 `Math.max(4, …)`，导致值为 0 的日期也出现 4% 柱高。已改为仅 `value > 0` 时取最小 4%，并保留 7 天/30 天用例断言 0 值柱高为 0。
2. **历史详情编辑载荷类型不一致**：编辑保存时 `kg`/`reps` 以字符串提交，与记录页数值型不一致；已统一转为数值或 `null`（云函数仍兼容字符串解析）。
3. **统计页缺少「所选范围无数据」局部空状态**：对照 `design/README.md` §4.4-5 补充 `trendEmpty` 状态与局部空状态视图；已有记录但近 7/30 天无数据时仍显示概览与历史。
4. **测试命令在 Windows + Node 22 下失败**：`node --test tests/` 被解析为模块路径；`package.json` 的 `test` / `verify` 改为 `node --test "tests/*.test.js"`。
5. **测试用例自身修正**：草稿存储异常用例原先只替换 `getStorageSync`，未覆盖 `setStorageSync`/`removeStorageSync`，已补全 mock；历史详情用例对 `durationMin` 字段的断言改为页面实际提供的 `metaText`。
6. **统计页请求竞态（编写页面测试时发现）**：连续 `onShow` 时旧请求晚到会覆盖新结果，已通过 `loadSeq` 请求序号丢弃过期响应，并补页面测试。
7. **Muse 走查修复（详见 §7）**：P1-1 计划卡描边、P1-2 `getDoc` 吞读错误、P2-1 输入聚焦描边、P2-2 平板支撑文案、P2-3 200 条上限提示、P2-4 历史编辑输入清洗、P2-6 补齐计划/统计/个人中心/引导页页面测试。

## 6. 未执行 / 需真机或开发者工具验证的清单

以下项目**没有**在当前环境执行，不能视为已验证：

- 微信开发者工具编译、WXML/WXSS 实际渲染、自定义组件样式与 `addGlobalClass` 生效情况。
- 自定义 tabBar 字形图标在不同机型上的显示效果与红点位置；安全区（`env(safe-area-inset-bottom)`）在全面屏机型上的底部保存栏/弹窗位置。
- 云函数 `workoutService` 的真实部署（`wx-server-sdk` 安装、`cloud.init`、`DYNAMIC_CURRENT_ENV`）、`wx.cloud.callFunction` 真实调用与错误映射。
- 微信登录身份：真实 `OPENID` 获取；两个微信账号之间的数据隔离端到端验证；控制台安全规则（`read:false/write:false`）是否阻止客户端直连。
- 真实云数据库的 `where + orderBy + limit` 复合索引需求与创建索引后的表现。
- 数字键盘（`type="digit"` / `type="number"`）、输入框内光标与居中、完成组勾选、输入聚焦/失焦时 2rpx 荧光绿描边的实际渲染与是否影响输入、组间倒计时在前后台切换时的真实走时、`wx.vibrateShort` 表现。
- 页面返回/切换时 `onShow`/`onHide` 生命周期顺序（尤其草稿恢复条与 `backgroundResume` 标记）。
- 计划页「使用此计划」、首次引导、个人中心各设置项、删除全部记录双重确认的**真机交互与视觉**（页面逻辑已有自动化测试，见 §3.9–§3.12；但抽屉/弹窗、require-input 输入校验组件行为、真机生命周期未验证）。
- 设计走查：五页视觉与 `design/prototype.html` 对齐、对比度、字体层级与触控区，以及当前计划卡 2rpx 荧光绿描边；待 Muse 复验（`docs/review.md`）。
- 真机云环境：`getDoc` 读失败的真实错误码/文案是否被正确识别为「文档不存在」或 `INTERNAL`（当前仅用 mock 覆盖，真实 `wx-server-sdk` 的错误结构与文案需部署后核对）。

真机手工验证步骤见 `docs/setup.md` §9。

## 7. Muse 第二阶段走查问题修复对照（PR #2）

| 编号 | 问题 | 处理 | 证据 |
| --- | --- | --- | --- |
| P1-1 | 当前计划卡选中描边缺失 | `plan.wxss` 补 `.plan-card-sel { border: 2rpx solid #9BE816; }` | `plan-page.test.js`、`ui-review-fixes.test.js` |
| P1-2 | 云函数 `getDoc` 吞掉全部读错误 | 仅当错误文案/码明确为「文档不存在」返回 `null`，其他异常抛 `INTERNAL`；集合不存在不误判 | `service.test.js` 两条 getDoc 读失败用例 |
| P2-1 | 输入框聚焦描边缺失 | 记录页与历史详情用 `bindfocus`/`bindblur` + `focusKey` 切换 2rpx `#9BE816` 描边（未使用未经确认的原生属性） | `record-page.test.js`、`history-detail-page.test.js`、`ui-review-fixes.test.js` |
| P2-2 | 平板支撑计时动作用「次数」语义含混 | 目标改为「3 组 × 30 秒（次数填秒数）」，提示补充说明；组数解析仍为 3 | `ui-review-fixes.test.js`、`draft.test.js` |
| P2-3 | 统计/历史静默截断 200 条 | 历史列表底部在满 200 条时提示「仅显示最近 200 条记录…」 | `stats-page.test.js`（200/199 条）、`ui-review-fixes.test.js` |
| P2-4 | 历史详情编辑输入无前端过滤 | 抽出 `utils/input.js`，记录页与历史详情共用即时清洗 | `input.test.js`、`history-detail-page.test.js` |
| P2-5 | 趋势图 0 值柱保留 6rpx 基线 | **保留**并在 `docs/setup.md` §8 说明，等设计确认是否接受 | — |
| P2-6 | 计划/统计/个人中心/引导页缺页面级测试 | 新增 4 个页面测试文件（25 个用例） | `plan-page.test.js`、`stats-page.test.js`、`me-page.test.js`、`onboarding-page.test.js` |
| 额外 | 统计页连续 `onShow` 请求竞态 | `stats.load()` 加请求序号，丢弃过期响应 | `stats-page.test.js` 竞态用例 |
| 真机清单 | `review.md` §6 共 10 项 | 当前环境仍无开发者工具/真机/云环境，**未执行**，待项目负责人按 `docs/setup.md` §9 逐项回填 | `docs/testing.md` §6 |
