# 测试记录

- 日期：2026-12-29
- 分支：`feature/implementation`（基于 `main` / `feature/design-review` 的 `d99c978`）
- 环境：Windows（Git Bash）、Node.js **v22.23.4**、npm 10.9.9；**本机未安装微信开发者工具**，无可用真实 AppID、云环境与测试账号。
- 测试范围：Node 环境下的自动化测试（云函数校验与业务逻辑、统计与格式化工具、草稿工具、记录页/首页/历史详情页的页面逻辑）以及工程静态检查。
- **未执行**：微信开发者工具编译、模拟器渲染、真机运行、真实微信登录、真实云数据库与云函数联调。本记录不把 Node 测试当作真机结果。

## 1. 结论摘要

| 项目 | 命令 | 结果 |
| --- | --- | --- |
| 工程静态检查 | `npm run check` | 通过：0 错误，0 警告（`{"json":17,"wxml":11,"wxss":12,"js":33,"components":9,"pages":7}`） |
| 自动化测试 | `npm test` | 7 个测试文件、**67 个用例全部通过**，0 失败，耗时约 1.05s |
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
静态检查统计: {"json":17,"wxml":11,"wxss":12,"js":33,"components":9,"pages":7}

静态检查通过：0 错误，0 警告。
```

测试实际输出末尾：

```text
1..67
# tests 67
# suites 0
# pass 67
# fail 0
# cancelled 0
# skipped 0
# todo 0
```

各测试文件用例数：

| 测试文件 | 用例数 | 通过 |
| --- | --- | --- |
| `tests/validate.test.js` | 12 | 12 |
| `tests/service.test.js` | 9 | 9 |
| `tests/stats-format.test.js` | 13 | 13 |
| `tests/draft.test.js` | 5 | 5 |
| `tests/record-page.test.js` | 17 | 17 |
| `tests/home-page.test.js` | 5 | 5 |
| `tests/history-detail-page.test.js` | 6 | 6 |
| 合计 | **67** | **67** |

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

## 4. 验收场景对照

| 验收场景（`docs/product.md`） | 自动化证据 | 状态 |
| --- | --- | --- |
| 新用户选计划、完成训练、查看历史，重新进入后数据仍存在 | `service.test.js`（资料、保存、列表、幂等）；`record-page.test.js`（填写→保存→跳统计）；`home-page.test.js`（今日安排/近期记录）；`history-detail-page.test.js`（详情核对） | 逻辑层已验证；**真机 + 真实云端持久化待验证** |
| 中途退出后恢复草稿 | `record-page.test.js`（onHide 落盘、结束保存草稿、再次进入恢复输入与汇总、放弃确认）；`home-page.test.js`（继续训练/放弃） | 逻辑层已验证；**真机本地存储与页面切换待验证** |
| 网络失败后重试不会重复创建记录 | `record-page.test.js`（失败保留输入、重试同一 `clientId`）；`service.test.js`（同 `clientId` 重复提交 `duplicate:true` 仅 1 条文档） | 逻辑层已验证；**真实云函数超时/重试待验证** |
| 修改或删除一条历史记录后，统计正确更新 | `service.test.js`（`updateWorkout` 重算、`deleteWorkout`）；`stats-format.test.js`（概览/趋势重算）；`history-detail-page.test.js`（编辑/删除交互） | 逻辑层已验证；**统计页与详情页联动 UI 待真机走查** |
| 两个测试用户无法读取或修改彼此的训练记录 | `service.test.js` 身份隔离用例（跨用户 get/update/delete 均 `NOT_FOUND`、`deleteAll` 仅删本人）；`database/collections.json` 客户端直连全拒绝 | 业务逻辑与规则已配置；**真实微信登录与云数据库权限待真机验证** |
| 无计划、无历史及请求失败时均有清晰的下一步操作 | `home-page.test.js`（无计划/错误重试/未引导跳转）；记录页空状态用例；`buildTrend` 空数据用例；静态检查确认各页 wxml 状态分支与事件绑定完整 | 部分状态有页面逻辑测试；**页面渲染视觉与其余页面（计划/统计/我的）三态待真机走查** |

## 5. 测试过程中发现并修复的问题

1. **统计柱状图 0 值柱高错误**：`buildTrend` 在 `max > 0` 时对所有柱取 `Math.max(4, …)`，导致值为 0 的日期也出现 4% 柱高。已改为仅 `value > 0` 时取最小 4%，并保留 7 天/30 天用例断言 0 值柱高为 0。
2. **历史详情编辑载荷类型不一致**：编辑保存时 `kg`/`reps` 以字符串提交，与记录页数值型不一致；已统一转为数值或 `null`（云函数仍兼容字符串解析）。
3. **统计页缺少「所选范围无数据」局部空状态**：对照 `design/README.md` §4.4-5 补充 `trendEmpty` 状态与局部空状态视图；已有记录但近 7/30 天无数据时仍显示概览与历史。
4. **测试命令在 Windows + Node 22 下失败**：`node --test tests/` 被解析为模块路径；`package.json` 的 `test` / `verify` 改为 `node --test "tests/*.test.js"`。
5. **测试用例自身修正**：草稿存储异常用例原先只替换 `getStorageSync`，未覆盖 `setStorageSync`/`removeStorageSync`，已补全 mock；历史详情用例对 `durationMin` 字段的断言改为页面实际提供的 `metaText`。

## 6. 未执行 / 需真机或开发者工具验证的清单

以下项目**没有**在当前环境执行，不能视为已验证：

- 微信开发者工具编译、WXML/WXSS 实际渲染、自定义组件样式与 `addGlobalClass` 生效情况。
- 自定义 tabBar 字形图标在不同机型上的显示效果与红点位置；安全区（`env(safe-area-inset-bottom)`）在全面屏机型上的底部保存栏/弹窗位置。
- 云函数 `workoutService` 的真实部署（`wx-server-sdk` 安装、`cloud.init`、`DYNAMIC_CURRENT_ENV`）、`wx.cloud.callFunction` 真实调用与错误映射。
- 微信登录身份：真实 `OPENID` 获取；两个微信账号之间的数据隔离端到端验证；控制台安全规则（`read:false/write:false`）是否阻止客户端直连。
- 真实云数据库的 `where + orderBy + limit` 复合索引需求与创建索引后的表现。
- 数字键盘（`type="digit"` / `type="number"`）、输入框内光标与居中、完成组勾选、组间倒计时在前后台切换时的真实走时、`wx.vibrateShort` 表现。
- 页面返回/切换时 `onShow`/`onHide` 生命周期顺序（尤其草稿恢复条与 `backgroundResume` 标记）。
- 计划页「使用此计划」、首次引导、个人中心各设置项、删除全部记录双重确认的页面级交互（仅做了云函数层校验与静态检查，未写页面级自动化测试）。
- 设计走查：五页视觉与 `design/prototype.html` 对齐、对比度、字体层级与触控区，待 Muse 按 `docs/review.md` 验收。

真机手工验证步骤见 `docs/setup.md` §9。
