# 开发与运行说明（Setup）

本文件说明 Issue #4「7天·动起来」工程的目录结构、本地校验、微信开发者工具与云开发配置、订阅消息与定时提醒配置，以及真机验证清单。口径见 [challenge.md](challenge.md)。

- 技术栈：微信原生小程序（WXML / WXSS / JS）+ 微信云开发（云函数 `challengeService`、`reminderService` + 云数据库 4 集合）。
- 不包含正式发布、付费服务开通、真实用户数据或任何密钥；示例与测试数据均为虚构。

## 1. 目录结构

```text
codex/
├── project.config.json           # 开发者工具配置（miniprogramRoot / cloudfunctionRoot / 占位 appid）
├── package.json                  # 仅本地校验与测试脚本，无第三方依赖
├── .gitignore                    # 忽略 project.private.config.json、node_modules 等
├── miniprogram/                  # 小程序端（4 页面，无 tabBar）
│   ├── app.{js,json,wxss}        # 云开发初始化 / 4 页路由 / 设计令牌（暖橙+活力蓝+白底）
│   ├── sitemap.json
│   ├── pages/
│   │   ├── home/                 # 挑战首页：规则/加入、双指标、7 天点亮进度、今日任务、提醒入口与兜底提示
│   │   ├── training/             # 每日训练页：动作清单、完成今日打卡、补卡确认
│   │   ├── progress/             # 进度页：双指标、7 天完成情况、打卡记录
│   │   └── complete/             # 完成页：挑战结果、重新开始挑战
│   └── utils/
│       ├── config.js             # cloudEnvId（留空）、subscribeTemplateId（留空）、版本号
│       ├── cloud.js              # wx.cloud.init 与 callFunction 封装（返回 {data,error} 不 reject）
│       ├── api.js                # 云函数动作封装
│       ├── subscribe.js          # 一次性订阅授权封装（同步调用栈）
│       └── format.js             # 日期、时间、状态文案格式化
├── cloudfunctions/
│   ├── challengeService/         # 核心云函数
│   │   ├── index.js              # cloud.init + getWXContext().OPENID + 统一 {ok,data|error}
│   │   ├── service.js            # 挑战进度、打卡、补卡、重开、订阅额度（身份隔离、幂等）
│   │   ├── lib/date.js           # UTC+8 日期工具
│   │   ├── lib/progress.js       # 双指标与 7 天状态（纯函数）
│   │   ├── lib/content.js        # 挑战只读配置默认内容（7 天课表）
│   │   └── package.json          # 依赖 wx-server-sdk
│   └── reminderService/          # 定时提醒云函数
│       ├── index.js              # 定时触发入口 + cloud.openapi.subscribeMessage.send
│       ├── service.js            # 18:00 预告 / 21:00 催办逻辑（配额、幂等、静默失败）
│       ├── lib/date.js           # UTC+8 日期工具（云函数独立部署，不能跨目录引用）
│       ├── config.json           # 定时触发器：0 0 18,21 * * * *
│       └── package.json          # 依赖 wx-server-sdk
├── database/
│   ├── collections.json          # 4 集合字段、安全规则（客户端直写拒绝）与索引
│   └── seeds/
│       ├── challenges.json       # 挑战配置种子（1 条）
│       └── challengeDays.json    # 7 天内容种子（7 条）
├── scripts/
│   └── check-project.js          # 静态检查（JSON、页面文件、WXML 标签/事件、JS 语法、云函数与集合配置、敏感信息）
├── tests/                        # node:test 单元与页面逻辑测试（含 mock 云数据库、页面支架、fixtures）
└── docs/
    ├── challenge.md              # Issue #4 口径与实现对照
    ├── setup.md                  # 本文件
    └── testing.md                # 测试记录与未验证清单
```

## 2. 本地校验与测试命令

要求 Node.js ≥ 18（本次在 Node v22.22.3、npm 12.2.1 上执行）。测试使用 Node 内置 `node:test`，**无需 `npm install`**（根 `package.json` 无依赖）。

```bash
npm run check      # 静态检查
npm test           # 全部自动化测试
npm run verify     # 静态检查 + 全部测试
```

预期输出见 [testing.md](testing.md)。

## 3. 微信开发者工具与小程序配置

1. 使用微信开发者工具「导入项目」，目录选择仓库根目录（`project.config.json` 已指定 `miniprogramRoot: miniprogram/`、`cloudfunctionRoot: cloudfunctions/`）。
2. `project.config.json` 中 `appid` 当前为 `touristappid` 占位，正式调试请替换为自己的小程序 AppID（不要把私有配置提交到仓库）。
3. 在开发者工具中开通云开发并创建环境。
4. 在 `miniprogram/utils/config.js` 填入 `cloudEnvId`（留空时使用开发者工具当前环境）与 `subscribeTemplateId`（见 §6）。

## 4. 云开发数据库配置

按 `database/collections.json` 在云开发控制台创建以下 4 个集合，并设置权限：

| 集合 | 用途 | 客户端权限（read / write） |
| --- | --- | --- |
| `challenges` | 挑战只读配置 | `true` / `false` |
| `challengeDays` | 7 天内容只读配置 | `true` / `false` |
| `userProgress` | 用户进度（`_id = u_<openid>`） | `false` / `false`（客户端直连全拒绝） |
| `workoutLogs` | 打卡记录（`_id = w_<challengeId>_<openid>_d<dayIndex>`） | `false` / `false`（客户端直连全拒绝） |

导入种子数据：控制台 → 数据库 → 对应集合 → 导入 `database/seeds/challenges.json` 到 `challenges`、`database/seeds/challengeDays.json` 到 `challengeDays`（JSON 数组格式）。未导入时 `challengeService` 会回退到 `cloudfunctions/challengeService/lib/content.js` 的内置默认内容，功能可用，但建议导入以符合「只读配置」约定。

索引（按 `database/collections.json` 的 `indexes` 说明创建）：

- `challengeDays`：`challengeId` 升序 + `dayIndex` 升序。
- `userProgress`：`status` 升序（提醒任务按 `status=active` 扫描）。
- `workoutLogs`：`owner` 升序 + `challengeId` 升序 + `completedAt` 降序。

## 5. 云函数部署

两个云函数均为普通云函数（`wx-server-sdk`），需要分别部署：

1. **challengeService**：右键 `cloudfunctions/challengeService` → 「上传并部署：云端安装依赖」。
2. **reminderService**：右键 `cloudfunctions/reminderService` → 「上传并部署：云端安装依赖」，然后右键该云函数 → 「上传触发器」（`config.json` 中触发器 `dailyReminder`，cron `0 0 18,21 * * * *`，时区为 UTC+8，即每天 18:00 与 21:00 各触发一次）。
   - 定时触发器仅支持单个触发器；本方案用 1 个触发器在 18 点和 21 点各触发一次，函数内按触发小时区分预告/催办。
   - 若使用新版云开发「云函数 V2」形态，定时触发器可能不受支持；请改用支持定时触发器的普通云函数，或在控制台按界面指引配置。
3. **reminderService 环境变量**（云函数配置 → 环境变量）：
   - `SUBSCRIBE_TEMPLATE_ID`：一次性订阅消息模板 ID（必填，未填时提醒逻辑静默跳过，不报错）。
   - `MINIPROGRAM_STATE`：`developer` / `trial` / `formal`，默认 `formal`；用体验版测试时改为 `trial`（否则消息不会送达）。
4. `wx-server-sdk` 版本：两个 `package.json` 当前声明为 `latest`，本仓库环境未安装依赖、未验证具体版本；部署时请以云开发控制台实际安装成功的版本为准，并在锁版本后回填（建议固定为实际验证版本并记录到本文件）。
5. 云函数超时时间建议保持默认或 ≥ 20 秒（提醒函数需逐个用户发送）。

## 6. 订阅消息（提醒尽力而为）

1. 在微信公众平台（mp.weixin.qq.com）→ 功能 → 订阅消息，按小程序类目申请**一次性订阅**模板（健身/运动打卡相关场景；长期订阅仅向政务民生、医疗、交通、金融、教育等线下公共服务开放，健身类目不可用）。
2. 记录模板 ID：
   - 小程序端：填入 `miniprogram/utils/config.js` 的 `subscribeTemplateId`。
   - 云函数端：填入 `reminderService` 环境变量 `SUBSCRIBE_TEMPLATE_ID`。
3. 模板字段映射：`reminderService/service.js` 的 `buildMessage` 默认使用三个字段
   - `thing1`：7天·动起来
   - `thing2`：预告为「第X天训练已就绪」，催办为「今天还没打卡哦」
   - `time3`：18:00 / 21:00

   若申请到的模板字段名不同（如 `thing2`/`time3` 改为其他 key），请同步修改 `buildMessage` 的字段名与内容格式（`thing` 类型一般限制 20 字以内）。
4. 交互中续订：小程序在用户点击「开启每日提醒」（首页）或「完成今日打卡」（每日训练页）时，在点击事件的**同步调用栈**中调用 `wx.requestSubscribeMessage`；授权成功后调用 `recordSubscribe` 给 `remindQuota + 1`。微信侧一次性订阅是「授权一次可发一条」，本仓库的 `remindQuota` 只是尽力而为的本地额度估算，不代表微信侧精确余额。
5. 规则限制：不允许诱导或强制用户勾选「总是保持以上选择」；提醒不可保证必达，额度耗尽时提醒函数静默跳过，页面通过 `remindFallback` 显示兜底提示，引导用户手动打卡或续订。

## 7. 页面与交互

| 页面 | 路径 | 内容 |
| --- | --- | --- |
| 挑战首页 | `pages/home/home` | 未加入：规则说明 + 「立即加入挑战」；已加入：双指标（累计完成/连续打卡）、7 天点亮进度、今日任务、提醒状态与兜底提示、「开始今日训练 / 查看今日训练 / 查看挑战结果」、「开启每日提醒」、「查看挑战进度」 |
| 每日训练页 | `pages/training/training?dayIndex=N` | 当天动作清单（组数×次数/秒数、动作提示）、今日打卡、漏签日补卡（二次确认，提示「补卡计入累计完成天数，不计入连续天数」与剩余次数）、各状态只读展示 |
| 进度页 | `pages/progress/progress` | 双指标、周期与补卡已用次数、7 天完成情况（点击某天进入每日训练页）、打卡记录列表（打卡/补卡标识） |
| 完成页 | `pages/complete/complete` | 挑战达成/未完成/进行中状态、累计与连续数据、7 天点亮结果、「重新开始挑战」（二次确认后开启新周期）、「返回挑战首页」 |

## 8. 已知限制与设计说明

- **提醒尽力而为**：一次性订阅数量有限、发送失败或用户拒收均不影响主流程；本地额度估算与微信侧实际额度可能有偏差；未接入公众号/短信等额外触达。
- **只读配置**：挑战内容以数据库为准，数据库为空时回退 `lib/content.js`；修改课表后无需改代码，重新 `getProgress` 即可生效。
- **重新开始**：生成新的 `cycleSeq` / `cycleId` 开启新周期；旧周期 `workoutLogs` 保留作历史，按 `cycleId` 过滤，不参与新周期统计，且日志 `_id` 含周期标识防止跨周期冲突。
- **完成判定**：累计完成达到 7 天即 `completed`（补卡计入累计）；周期结束仍不足 7 天为 `expired`。
- **并发安全（P1-1）**：`challengeService` 的加入/打卡/补卡/重开/订阅额度全部在 `db.runTransaction` 事务内完成单记录读写，进度只做局部 `update`（不整文档 `set`），避免与提醒写入互相覆盖；`reminderService` 用 `where().update()` + `_.inc` / `_.neq` 条件原子更新。事务要求 `wx-server-sdk ≥ 1.7.0`，云函数入口已初始化 `cloud.database({ throwOnNotFound: false })`。
- **提醒幂等与分页（P1-3）**：发送前先原子占用 `lastPreviewDate` / `lastUrgeDate` 并扣减 `remindQuota`，占用成功才发送；失败时回滚标记与额度（额度类错误直接置 0）。扫描按 `_id` 升序 `skip/limit` 分页（默认每页 100 条），避免单次查询截断。
- **无 tabBar**：4 页面通过按钮跳转，页面入口为 `pages/home/home`。

## 9. 真机手工验证清单（需真实环境执行）

1. 开发者工具导入编译通过，首页展示「7天·动起来」与 slogan。
2. 首次进入未加入状态，点「立即加入挑战」→ 状态变为进行中，第 1 天为今天（UTC+8），重复点击不产生第二条进度（云数据库 `userProgress` 仅 1 条 `u_<openid>`）。
3. 进入每日训练页，完成「完成今日打卡」→ 进度页累计 1 天、连续 1 天，`workoutLogs` 新增 1 条 `isMakeup:false` 记录；重复点击提示「今天已经打过卡」，记录仍为 1 条。
4. 次日（或修改测试数据模拟跨日）查看：昨天漏签时进入昨天页面显示补卡按钮，确认后 `makeupDates` 增加、累计 +1、连续不加且被打断。
5. 连续补卡至 3 次后，第 4 次提示「补卡次数已用完」，无法提交。
6. 「开启每日提醒」授权后 `remindQuota` 增加；`reminderService` 在 18:00 / 21:00 触发时收到服务通知；同一时段重复触发不重复发送；拒收/额度 0 时首页显示兜底提示且不报错。
7. 累计 7 天后完成页显示「挑战达成」与统计；点「重新开始挑战」确认后开启新周期（`cycleSeq + 1`、`cycleId` 变化），进度页仅显示新周期记录。
8. 两个微信账号验证：各自的进度与记录互不可见；云数据库控制台确认 `userProgress`/`workoutLogs` 客户端直连被拒绝。
9. 超时/断网场景：加载失败显示重试按钮；打卡失败可重试且不会产生重复记录。
