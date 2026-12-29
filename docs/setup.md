# 开发与运行说明（Setup）

本文件说明工程结构、本地校验与测试命令、微信开发者工具与云开发配置方法、云函数接口与数据模型，以及第一版的设计偏差、已知问题和真机待验证清单。

- 技术栈：微信原生小程序（WXML / WXSS / JS，自定义 tabBar）+ 微信云开发（云函数 `workoutService` + 云数据库 `users` / `workouts`）。
- 不包含正式发布、付费服务开通、真实用户数据或任何密钥；示例数据与测试数据均为虚构。

## 1. 目录结构

```text
codex/
├── project.config.json           # 开发者工具配置（miniprogramRoot / cloudfunctionRoot / 占位 appid）
├── package.json                  # 仅本地校验与测试脚本，无第三方依赖
├── .gitignore                    # 忽略 project.private.config.json、node_modules 等
├── miniprogram/                  # 小程序端
│   ├── app.{js,json,wxss}        # 全局逻辑 / 路由与 tabBar / 设计令牌与通用样式
│   ├── sitemap.json
│   ├── custom-tab-bar/           # 自定义底部 tab 栏（5 项，记录 tab 带草稿红点）
│   ├── components/
│   │   ├── confirm-dialog/       # 二次确认弹窗（可选输入指定文字才可确认）
│   │   ├── info-sheet/           # 底部说明抽屉（动作说明 + 安全提醒行）
│   │   └── option-sheet/         # 单选 / 多选底部抽屉（个人中心设置）
│   ├── pages/
│   │   ├── onboarding/           # 首次引导：数据用途说明 + 目标选择
│   │   ├── home/                 # 首页：今日安排、本周打卡、近期记录
│   │   ├── plan/                 # 训练计划：目标筛选、计划卡、动作清单
│   │   ├── record/               # 训练记录：组输入、勾选、组间休息、草稿、保存
│   │   ├── stats/                # 进度统计：概览三格、趋势柱状图、历史列表
│   │   ├── history-detail/       # 历史详情：只读查看、编辑、删除
│   │   └── me/                   # 个人中心：目标/器械/休息时长/当前计划、数据管理
│   └── utils/
│       ├── config.js             # cloudEnvId（默认留空）、版本号
│       ├── cloud.js              # wx.cloud.init 与 callFunction 封装（返回 {data,error} 不 reject）
│       ├── api.js                # 云函数动作封装
│       ├── format.js             # 千分位、日期、时钟、休息倒计时等格式化
│       ├── stats.js              # 训练量汇总、本周概览、趋势桶、历史行
│       ├── plans.js              # 预设目标/器械/休息时长与 4 个预设计划
│       ├── draft.js              # 本地草稿读写、clientId 生成、按目标组数建草稿
│       ├── input.js              # 重量/次数输入清洗（记录页与历史详情编辑共用）
│       └── tabbar.js             # 自定义 tabBar 选中项与红点同步
├── cloudfunctions/
│   └── workoutService/
│       ├── index.js              # 云函数入口：cloud.init + getWXContext().OPENID + 统一 {ok,data|error}
│       ├── service.js            # 业务与数据访问（身份隔离、幂等保存、汇总重算）
│       ├── lib/validate.js       # 输入校验与清洗（不依赖 wx-server-sdk，可单独单测）
│       └── package.json          # 依赖 wx-server-sdk
├── database/
│   └── collections.json          # 集合、字段、安全规则（客户端直连全拒绝）与索引说明
├── scripts/
│   └── check-project.js          # 静态检查（JSON、页面文件、组件引用、WXML 标签/事件、JS 语法、敏感信息）
├── tests/                        # node:test 单元与页面逻辑测试（含 mock 云数据库与小程序 Page 支架）
└── docs/
    ├── setup.md                  # 本文件
    ├── testing.md                # 测试记录、验收场景对照与真机待验证清单
    ├── product.md / muse.md / workbuddy.md / collaboration.md
```

## 2. 本地校验与测试命令

要求 Node.js ≥ 18（本次在 Node **v22.23.4**、npm 10.9.9 上执行）。测试使用 Node 内置 `node:test`，**无需 `npm install`**（根 `package.json` 无依赖）。

```bash
npm run check     # 工程静态检查（等价于 node scripts/check-project.js）
npm test          # 单元与页面逻辑测试（等价于 node --test "tests/*.test.js"）
npm run verify    # 先静态检查，再跑全部测试
```

注意：`tests/` 目录直接传给 `node --test` 在 Windows + Node 22 下会被当作模块解析而失败，因此脚本使用带引号的通配符 `"tests/*.test.js"`。

本次实际执行的命令与结果见 [测试记录](testing.md)。当前环境**未安装微信开发者工具**，因此未执行开发者工具编译、模拟器和真机运行，测试结论仅代表 Node 环境下的逻辑与静态检查结果。

## 3. 在微信开发者工具中打开

1. 安装微信开发者工具（稳定版），选择「导入项目」，目录选本仓库根目录（含 `project.config.json`）。
2. `project.config.json` 中 `appid` 目前是占位值 `touristappid`。游客模式可看界面，但**云开发需要真实 AppID 或测试号**：导入时使用自己的小程序 AppID / 测试号，或把 `project.config.json` 的 `appid` 改为自己的 AppID（不要提交 `project.private.config.json`）。
3. 打开后工具会按 `miniprogramRoot: "miniprogram/"` 与 `cloudfunctionRoot: "cloudfunctions/"` 识别小程序与云函数根目录。
4. 若工具栏「云开发」不可用，先确认 AppID 不是游客模式。

## 4. 云开发配置步骤

### 4.1 创建云环境并填写环境 ID

1. 在开发者工具点「云开发」→ 开通 → 新建环境（记下环境 ID）。
2. 编辑 `miniprogram/utils/config.js`：

```js
module.exports = {
  // 留空则使用开发者工具当前选择的云环境；多环境时填写具体环境 ID
  cloudEnvId: '',
  appVersion: '0.1.0'
};
```

- 本地开发建议留空（使用开发者工具当前环境），或填写自己的环境 ID；**环境 ID 是否算私密配置按团队约定处理，仓库默认留空**。
- `miniprogram/utils/cloud.js` 会在 `App.onLaunch` 调用 `wx.cloud.init({ traceUser: true, env? })`。

### 4.2 创建集合与权限

在云开发控制台 → 数据库，创建两个集合：`users`、`workouts`。然后按 `database/collections.json` 设置：

| 集合 | 用途 | 自定义安全规则（read / write） |
| --- | --- | --- |
| `users` | 用户资料，`_id` 即 openid | 全部拒绝：`{"read": false, "write": false}` |
| `workouts` | 训练记录，`_id = 'w_' + openid + '_' + clientId` | 全部拒绝：`{"read": false, "write": false}` |

为什么全部拒绝：客户端所有读写都走云函数 `workoutService`（服务端 SDK 不受安全规则限制），身份由 `cloud.getWXContext().OPENID` 判定；拒绝客户端直连可以从数据库层防止绕过校验读取他人数据。`database/collections.json` 只是说明与版本管理用，**控制台需要手工设置**（或在 CI/CLI 中按该文件配置，本仓库不包含私有环境配置）。

`workouts` 建议索引（`listWorkouts` 按 `owner` 过滤并按 `startedAt` 倒序）：

- 字段：`owner` 升序 + `startedAt` 降序；索引名示例 `owner_startedAt`。

### 4.3 部署云函数

1. 在开发者工具资源管理器中右键 `cloudfunctions/workoutService` → **上传并部署：云端安装依赖**（推荐，云端安装 `wx-server-sdk`）。
2. 若选择「所有文件」上传，需先在本机 `cloudfunctions/workoutService` 下 `npm install` 生成 `node_modules`（该目录与 `miniprogram_npm` 已在 `.gitignore` 中忽略，不提交）。
3. 部署完成后在云开发控制台 → 云函数确认 `workoutService` 存在，再编译小程序。

### 4.4 首次运行路径

1. 编译后进入首页 `onShow` 调 `getProfile`：`profile` 为空或 `onboarded !== true` 时 `wx.reLaunch` 到 `pages/onboarding/onboarding`。
2. 首次引导：说明数据用途 → 选择训练目标 → `updateProfile({goal, onboarded:true})` → 进入「计划」页。
3. 计划页选一个预设计划「使用此计划」→ `updateProfile({currentPlanId})` → 首页今日安排同步。
4. 首页「开始训练」生成草稿（`wx.setStorageSync('training_draft_v1', draft)`）并跳到「记录」页。
5. 记录页填写重量/次数并勾选完成（至少 1 组）→「保存训练」→ `saveWorkout` → 清草稿、toast「已保存，统计已更新」、跳「统计」页。

## 5. 云函数接口（workoutService）

调用方式：`wx.cloud.callFunction({ name: 'workoutService', data: { action, payload } })`。

请求：`event = { action: string, payload?: object }`；响应：`{ ok: true, data: {...} }` 或 `{ ok: false, error: { code, message } }`。错误码：`INVALID_ARGUMENT`（输入不合法）、`NOT_FOUND`（记录不存在或非本人）、`UNAUTHENTICATED`（未取得微信身份，非客户端可伪造）、`UNKNOWN_ACTION`、`INTERNAL`。

| action | payload | data | 说明 |
| --- | --- | --- | --- |
| `getProfile` | 无 | `{ profile }`（未建资料为 `null`） | 读 `users/{openid}` |
| `updateProfile` | `{ goal?, gear?, restSec?, currentPlanId?, onboarded? }` 至少一项 | `{ profile }` | 首次写入合并默认值；`gear` 去重且非空 |
| `listWorkouts` | 无 | `{ workouts: [...] }` | 仅本人记录，`startedAt` 倒序，最多 200 条 |
| `getWorkout` | `{ id }` | `{ workout }` | 校验 `doc.owner === openid` |
| `saveWorkout` | `{ clientId, planId, planName, startedAt, endedAt?, exercises }` | `{ workout, duplicate }` | 确定 `_id` 幂等；已完成组至少 1 组 |
| `updateWorkout` | `{ id, exercises }` | `{ workout }` | 重算 `doneSets / setCount / volume`，至少保留 1 组已完成 |
| `deleteWorkout` | `{ id }` | `{ id }` | 校验归属后删除 |
| `deleteAllWorkouts` | 无 | `{ removed }` | 仅删除本人全部记录 |

### 数据模型

- `users`：`_id`/`owner` = openid；`goal` ∈ {增肌, 减脂, 基础体能}；`gear` ⊆ {健身房, 哑铃, 自重} 且非空；`restSec` ∈ {60, 90, 120}（默认 90）；`currentPlanId`（默认 `null`）；`onboarded`（默认 `false`）；`createdAt`、`updatedAt`。
- `workouts`：`_id = 'w_' + openid + '_' + clientId`；`owner`（服务端从 `OPENID` 写入）；`clientId`（`^[A-Za-z0-9_-]{8,64}$`）；`planId`、`planName`；`startedAt`（≥ 2020-01-01 且 ≤ now+24h）、`endedAt`（默认 now，≥ startedAt 且 ≤ now+5min）；`durationMin` = 1–600（四舍五入分钟，夹紧）；`exercises` = `[{name, target, tip, sets: [{kg, reps, done}]}]`（最多 30 动作、每动作 30 组；`kg` 0–2000，保留 2 位小数；`reps` 0–500 整数；`done` 为真时必须有 `kg` 且 `reps ≥ 1`；全空且未完成的组被丢弃）；`doneSets`、`setCount`、`volume`（训练量 = Σ 已完成组的 `kg × reps`，四舍五入到整数，自重 0 kg 计组数不增训练量）；`createdAt`、`updatedAt`。
- 幂等：同一用户同一 `clientId` 重复提交落到同一文档，已存在时返回 `duplicate: true` 与原记录，不覆盖、不新增。重试使用同一 `clientId`（草稿中持久化）。

## 6. 页面与状态清单

| 页面 | 路径 | 状态与交互 |
| --- | --- | --- |
| 首次引导 onboarding | `pages/onboarding/onboarding` | step1 三条数据用途说明 + 安全提示；step2 目标单选 → `onboarded:true` → 计划页；已引导直接回首页 |
| 首页 home | `pages/home/home` | 加载骨架 / 错误重试 / 就绪；今日安排卡（无计划空状态「选择计划」；有草稿「训练进行中 + 继续训练 + 放弃本次训练」二次确认；有计划「开始训练」）；本周 7 日打卡条；近期记录 3 条可点进详情 |
| 训练计划 plan | `pages/plan/plan` | 加载骨架 / 错误重试；目标 chips 筛选；计划卡（当前计划 2rpx 荧光绿描边 + 「当前计划」标签）；展开动作清单 → 说明抽屉（带安全提醒）；「使用此计划」确认弹窗说明历史保留；首次/计划页安全提示文案 |
| 训练记录 record | `pages/record/record` | 空状态「暂无进行中的训练」+ 回首页；草稿恢复条（「已恢复上次未保存的记录」+「放弃草稿」二次确认）；标题 + 已用时长；动作卡（重量/次数输入、输入聚焦时 2rpx 荧光绿描边、完成勾选、组间休息倒计时条 + 跳过、+ 加一组、删除本动作二次确认）；底部常驻汇总与保存按钮（保存中禁用「保存中…」、0 组轻提示、保存失败行内重试条、同 clientId 幂等）；「结束」确认后存草稿回首页 |
| 进度统计 stats | `pages/stats/stats` | 加载骨架 / 错误重试；整页空状态「还没有训练记录」；概览三格；近 7 天 / 近 30 天 chips；柱状图 + 文字摘要；所选范围无数据时图表区局部空状态；历史列表可点进详情；返回满 200 条时提示「仅显示最近 200 条记录」；连续 onShow 只采纳最后一次请求结果 |
| 历史详情 history-detail | `pages/history-detail/history-detail` | 加载骨架 / 缺失态 / 错误重试；只读组列表与训练量；编辑记录（组 kg/reps 输入，与记录页共用即时清洗与聚焦描边 → `updateWorkout` → 刷新展示）；删除记录二次确认（弹窗含对象与后果）→ 返回统计页 |
| 个人中心 me | `pages/me/me` | 加载骨架 / 错误重试；目标、器械条件（多选至少一项）、默认休息时长、当前计划设置并持久化（`updateProfile`）；导出数据置灰「即将推出」；删除全部记录双重确认（弹窗 + 输入「删除」）；数据用途说明抽屉；版本号 |

组件与通用状态：`confirm-dialog`（危险/主按钮、可选 `requireInput` 输入校验）、`info-sheet`（拖拽条、标题、正文、固定安全提醒）、`option-sheet`（单选/多选）、自定义 tabBar（选中态 + 记录 tab 草稿红点）、骨架屏 1.2s 呼吸动画、空状态、行内错误提示、toast。

### 本地草稿

- 存储键：`training_draft_v1`（`wx.setStorageSync`）。
- 结构：`{ clientId, planId, planName, startedAt, exercises: [{ name, target, tip, bodyweight, sets: [{kg, reps, done}] }] }`。
- 读写：`miniprogram/utils/draft.js`；读取失败或字段缺失返回 `null`。只有本地草稿，不上云；保存成功后清除。
- 进入记录页：从首页「开始训练」置 `globalData.freshDraft=true`（不显示恢复条）；其他进入方式显示恢复条；从后台回前台（`App.onShow` 置 `backgroundResume`）不误弹恢复条。
- 组间休息：默认取 `profile.restSec`（读取失败保持 90 秒）；完成一组后开始倒计时，可跳过，结束 toast「休息结束，可以开始下一组」并轻震动（无声音）。

## 7. 安全与文案

- 身份：只使用 `cloud.getWXContext().OPENID`；`workoutService` 不读取客户端传入的 `owner`/`openid`/`_openid` 作为身份；所有按 `id` 的读写都校验 `doc.owner === openid`，否则返回 `NOT_FOUND`。
- 读取错误区分（review P1-2）：`getDoc` 仅在云数据库明确返回「文档不存在」时当作 `null`；超时、网络、集合不存在等其他读取异常一律抛 `INTERNAL` 返回客户端重试，避免把读失败误判为不存在后 `set()` 覆盖已有记录/资料，或把服务故障误报为 `NOT_FOUND`。
- 输入校验全部在云函数 `lib/validate.js` 执行；客户端校验（含 `utils/input.js` 即时字符清洗）只用于即时反馈。
- 动作说明统一带固定安全提醒：「如出现疼痛、头晕等不适，请立即停止；本说明为一般健身提示，不构成医疗建议。」
- 计划页与首次引导出现：「预设计划为一般健身安排，请根据自身情况调整强度；身体不适时请休息，必要时咨询专业人士。」
- 不包含诊断、治疗、康复方案、效果保证类表述；不提交任何密钥、真实用户数据或云环境私密配置。

## 8. 设计偏差、已知问题与待办

**设计对齐说明（对照 `design/README.md` 与 `docs/muse.md`）**

- 五页信息层级、设计令牌（颜色、字号、间距、圆角、触控区 ≥ 88rpx、主/次按钮 96rpx、tab 栏 112rpx + 安全区）、安全文案与确认弹窗「对象 + 后果」要点均按设计说明实现。
- 新增独立页面 `history-detail` 承载 design §4.4 要求的历史详情、编辑与删除（原型未单独给出页面，按同一套令牌实现）。
- 历史列表次信息按原型 `prototype.html` 显示「已完成组数 · 时长」（design 文档 §4.4 文字写作「动作数」，原型与实现为组数）。
- 统计页在「有记录但所选范围无数据」时显示图表区局部空状态（design §4.4-5），概览与历史仍显示。
- 自重动作（俯卧撑、徒手深蹲、靠墙俯卧撑、平板支撑）重量默认预填 `0` 并显示「自重」标签，可修改（design §3.4）。
- 自定义 tabBar 图标使用字形字符（⌂ ▦ ✎ ▥ ◉）而非 PNG 资源文件（design §6 允许灵活调整图标具体图形；Muse 走查裁定有条件接受，仍需真机确认不缺字、不变形）。
- 组间休息结束采用 toast + 轻震动，未播放声音（design §6 允许灵活调整提醒方式）。
- 导出数据按设计「第一版可置灰标注即将推出」处理为禁用按钮，未实现导出。
- 未实现步进器（− / + 按钮，design §3.4 列为辅助、长按连续步进为灵活项）；本次以数字键盘直接输入为主（Muse 走查裁定有条件接受，真机确认改重量是否顺手）。
- 当前计划卡荧光绿描边：`plan.wxml` 的 `plan-card-sel` 已在 `plan.wxss` 定义 `border: 2rpx solid #9BE816`，与「当前计划」标签同时出现（review P1-1）。
- 输入聚焦描边：记录页与历史详情编辑输入框通过 `bindfocus`/`bindblur` 维护 `focusKey`，聚焦时加 2rpx `#9BE816` 描边（review P2-1）。WXML 没有 `:focus` 伪类，也不使用未经确认的原生 `focus-class` 属性；真机需确认聚焦/失焦切换与输入法弹出时的表现。
- 平板支撑（p4）目标文案改为「3 组 × 30 秒（次数填秒数）」，动作说明补充「次数一列填写实际支撑秒数」，避免把秒数填进「次」的语义含混（review P2-2）。
- 统计页历史列表底部：当云函数返回满 200 条时显示「仅显示最近 200 条记录，更早的记录暂不计入上方统计」，不再静默截断（review P2-3）。
- 历史详情编辑输入复用 `utils/input.js` 与记录页同一套即时字符清洗，并对非 `kg`/`reps` 字段忽略输入（review P2-4）。
- 统计页加载增加请求序号：连续 `onShow`（如历史详情删改后返回）时只采纳最后一次请求结果，避免旧响应覆盖新数据。
- 趋势图 0 值柱保留 `stats.wxss` `.bar-col` 的 6rpx 基线高度（review P2-5）：0 值柱仍显示很短一段底座，柱顶数值仅对正值显示；是否完全贴齐基线交设计确认，若要求绝对 0 高可去掉 `.bar-col` 的 `min-height`。

**已知问题 / 限制**

- 当前环境无微信开发者工具与真机，**未执行编译、模拟器、真机与真实云环境联调**；相关验证见 `docs/testing.md` 的待验证清单。
- 记录页的恢复条在「同一页面实例切走再切回」时也会显示（符合「再次进入时出现草稿恢复条」），从后台回前台不会显示；该行为依赖 `App.onShow` 置位 `backgroundResume`。
- 历史详情删除后延迟 400ms 返回；编辑保存失败保留编辑态并 toast 提示。
- 统计列表一次最多取 200 条（云函数 `limit(200)`），超过后只显示最近 200 条并在列表底部提示；第一版未分页，更早记录暂不计入概览与趋势。
- 计划页、统计页、个人中心、首次引导、记录页、首页、历史详情已有 Node 页面逻辑测试；但聚焦描边视觉效果、抽屉/弹窗动画、安全区、自定义 tabBar 字形图标等仍依赖真机走查。
- 云函数未包含定时任务、导出、消息推送等未在范围内的能力。

## 9. 真机 / 开发者工具手工验证步骤

1. **首次使用与主流程**：清缓存后进入 → 首次引导 → 选目标 → 计划页选「使用此计划」→ 首页显示今日安排 → 开始训练 → 填 1 组并勾选 → 保存 → 统计页出现 1 条历史与概览数字 → 杀掉小程序重进，历史仍在。
2. **草稿恢复**：训练中填几组后切到首页（或点「结束」）→ 首页显示「训练进行中」→ 继续训练 → 记录页数据与恢复条出现 → 放弃草稿二次确认后草稿清空、tab 红点消失。
3. **保存失败重试**：在开发者工具将网络设为离线（或临时改错云函数名）→ 保存 → 出现「保存失败，输入已保留」重试条 → 恢复网络点重试 → 只生成一条记录（可在云数据库 `workouts` 核对）。
4. **组间休息**：勾选一组 → 卡片顶部出现倒计时（默认 90 秒，可在「我的」改为 60/120 后回到记录页验证）；倒计时结束提示；跳过立即关闭。
5. **历史修改与删除**：统计页点历史 → 详情 → 编辑一组重量/次数（输入非法字符应被即时剔除，聚焦有 2rpx 荧光绿描边）保存 → 展示与统计更新 → 删除记录二次确认 → 返回统计，概览与列表同步变化（快速返回时不应被旧请求覆盖）。
6. **个人中心**：修改目标 / 器械多选（至少一项）/ 休息时长 / 当前计划 → 杀掉小程序重进设置仍在；删除全部记录需弹窗 + 输入「删除」→ 统计清零。
7. **双用户隔离**：换另一个微信账号（或开发者工具的测试账号）打开同一云环境 → 看不到第一个账号的训练记录与资料，也无法通过接口读写他人记录（可结合 `tests/service.test.js` 的隔离用例核对逻辑）。
8. **计划卡描边与聚焦描边**：计划页当前计划卡应显示 2rpx 荧光绿描边 + 「当前计划」标签，与普通卡边框明显不同；记录页/历史详情编辑输入框聚焦时出现 2rpx 荧光绿描边，失焦消失，输入法弹起不遮挡当前输入框。
9. **云函数读失败保护**：可在云开发控制台临时把 `workouts` 集合权限或网络调至异常（或断开网络）后保存/查看，应提示失败并允许重试，而不是静默覆盖已有记录（逻辑证据见 `tests/service.test.js` 的 getDoc 用例）。

## 10. 常见问题排查

| 现象 | 可能原因与处理 |
| --- | --- |
| toast / 页面提示「云环境未配置，请检查 utils/config.js」 | `wx.cloud.init` 失败；确认已开通云开发且 AppID 不是游客模式，必要时在 `utils/config.js` 填写环境 ID |
| 提示「云函数未部署，请先部署 workoutService」 | 右键 `cloudfunctions/workoutService` 上传并部署（云端安装依赖），确认云环境选中一致 |
| `collection not exists` / 保存失败 | 未创建 `users`、`workouts` 集合；按 §4.2 创建 |
| 所有云函数调用都报权限/网络错误 | 检查 `database/collections.json` 对应的安全规则是否已设置、云函数是否有权限访问数据库；确认没有误把客户端 `owner` 传给接口 |
| 列表/统计加载失败 | 页面显示错误态 + 「重新加载」；检查网络与云函数日志（云开发控制台 → 云函数 → 日志） |
| 自定义 tabBar 不显示或红点不更新 | 确认 `app.json` 中 `tabBar.custom=true`、`custom-tab-bar/` 存在，页面 `onShow` 调用了 `tabbar.syncTabBar`（静态检查会验证结构） |
