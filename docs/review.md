# 健身训练小程序 · 第二阶段验收走查（代码审查版）

- 审查对象：PR #2，`feature/implementation` @ `6dd6c27`（78 文件，+8651 行）
- 设计基准：`design/README.md`（`feature/design-review` @ `d99c978`）；产品基准：`docs/product.md`
- 审查方式：只读代码审查 + 核对 `docs/testing.md` / `docs/setup.md` 自测记录。**本轮未做微信开发者工具编译、模拟器渲染、真机运行与真实云环境联调**（实现方亦自述未做），下文「通过」均指代码与逻辑层证据成立，不等同真机结果。
- 审查日期：2026-12-29

## 1. 结论摘要

**结论：有条件通过。代码层未发现 P0 缺陷；修复 2 项 P1 后，可进入开发者工具 + 真机验证；真机与云联调清单（§6）全部通过前，不建议合并到 `main` 作为可发布版本。**

依据概览：

- 实现方自测可信度较高：`docs/testing.md` 记录静态检查 0 错误、67 个 Node 用例全过，并诚实列出未验证清单；抽查源码与测试描述一致，未发现夸大。
- 安全模型成立：云函数只信任 `cloud.getWXContext().OPENID`，owner 校验、输入校验、确定性 `_id` 幂等、客户端直连全拒绝均在代码中落实（§4）。
- 设计令牌基本照抄：`miniprogram/app.wxss` 色值、字号层级、按钮/触控区尺寸与设计 §2–§3 一致；偏差多为设计允许的灵活项（§5 裁定）。
- 主要风险不在逻辑，而在**从未在真实环境运行过**：WXML/WXSS 渲染、自定义 tabBar、安全区、云函数部署、真实 OPENID 隔离、复合索引都未经验证。

合并前置条件：

1. 修复 P1-1（当前计划卡选中描边缺失）、P1-2（云函数读错误被吞导致覆盖风险）。
2. 开发者工具编译通过 + 云函数部署 + 集合/安全规则/索引按 `docs/setup.md` §4 配置完成。
3. §6 真机清单逐项走完并记录结果（尤其双账号隔离、保存失败重试、草稿恢复）。

## 2. 验收场景表

| # | 验收场景（docs/product.md） | 代码证据 | 判定 |
|---|---|---|---|
| 1 | 新用户选计划 → 完成训练 → 看历史 → 重进数据仍在 | `pages/onboarding` 数据用途+选目标；`pages/plan/plan.js` 使用计划写 `currentPlanId`；`pages/record/record.js` 保存走 `saveWorkout` 后跳统计；`pages/stats/stats.js` onShow 重新拉取；`service.js` 资料/记录落云数据库。`tests/service.test.js`、`record-page.test.js`、`home-page.test.js` 覆盖逻辑 | **有条件通过**（逻辑层）；真实云端持久化与重进恢复需真机验证 |
| 2 | 中途退出后恢复草稿 | `utils/draft.js` 本地存储 `training_draft_v1`；`record.js` 输入/勾选/onHide 多处 `saveDraftNow()`；恢复条 + 放弃二次确认（`record.wxml`）；首页继续/放弃。`draft.test.js`、`record-page.test.js`、`home-page.test.js` 覆盖 | **有条件通过**；真机本地存储与 onShow/onHide 时序需验证 |
| 3 | 网络失败重试不重复创建 | `record.js` 保存中 `saving` 守卫防重复点击；失败保留输入+行内重试条，重试复用草稿同一 `clientId`；`service.js` `_id = w_<openid>_<clientId>`，已存在返回 `duplicate:true` 不覆盖。`record-page.test.js`、`service.test.js` 覆盖 | **有条件通过**；真实云函数超时（已落库但响应丢失）场景需联调验证；另见 P1-2 |
| 4 | 改/删历史后统计更新 | `history-detail` 编辑→`updateWorkout` 服务端重算 doneSets/volume；删除二次确认（文案含对象与后果）；统计页 onShow 重拉重算（`utils/stats.js`）。`history-detail-page.test.js`、`service.test.js`、`stats-format.test.js` 覆盖 | **有条件通过**；统计与详情联动 UI 需真机走查 |
| 5 | 两用户数据隔离 | `cloudfunctions/workoutService/index.js` 只取 `getWXContext().OPENID`；`service.js` 全部按 id 读写校验 `doc.owner === openid`，跨用户返回 `NOT_FOUND`；`listWorkouts`/`deleteAllWorkouts` 按 owner 过滤；`database/collections.json` 两集合 `read/write:false`。`service.test.js` 隔离用例覆盖 | **有条件通过**（逻辑与规则配置）；真实双账号 + 控制台规则生效需真机验证 |
| 6 | 无计划/无历史/请求失败有下一步 | 首页无计划空卡→「选择计划」；统计整页空状态→「去开始第一次训练」，范围无数据局部空状态；各页 loading 骨架/error 重试分支齐全（home/plan/stats/me/history-detail wxml 抽查一致）；记录页空状态→回首页 | **通过**（代码层）；渲染视觉待真机确认 |

## 3. 问题清单

### P0（阻断合并/发布）

无代码层 P0。合并门槛为 §1 的真机与云联调验证，属于验证缺口而非已确认缺陷，故不计 P0，但**未完成前不得视为可发布**。

### P1（合并前应修复）

**P1-1 当前计划卡选中描边未实现（设计必须照抄项缺失）**
- 页面/文件：`miniprogram/pages/plan/plan.wxml:42` 使用类名 `plan-card-sel`，但 `miniprogram/pages/plan/plan.wxss` 全文无该类定义（抽查确认仅 wxml 一处引用）。
- 期望：设计 §2.5/§4.2/§6 必须照抄——当前计划卡荧光绿描边 + 「当前计划」标签，选中态不只靠颜色。
- 实际：只有标签，描边样式不存在，选中卡与普通卡边框无区别。
- 修法：`plan.wxss` 补 `.plan-card-sel { border-color: #9BE816; }`（卡片已有 1rpx 描边；如需更醒目可用 2rpx，注意布局抖动）。

**P1-2 云函数 `getDoc` 吞掉全部读错误，存在覆盖与误判风险**
- 文件：`cloudfunctions/workoutService/service.js` 的 `getDoc()` 对任何异常返回 `null`。
- 期望：区分「文档不存在」与「读取失败」；读取失败应报错让客户端重试，而不是当作不存在继续写。
- 实际后果：① `saveWorkout` 读已有记录失败时误判不存在，随后 `doc(id).set()` **覆盖**已有记录，幂等保护失效（重试内容不同时会改掉原记录）；② `updateProfile` 首次建档误判会以默认值+补丁覆盖已有资料；③ `getWorkout/updateWorkout/deleteWorkout` 把服务故障误报为 `NOT_FOUND`，误导排查。
- 修法：仅对云数据库「文档不存在」错误码返回 `null`，其余异常抛出 `INTERNAL`；补一条 mock 读失败的测试用例。

### P2（可合并后迭代，建议记录在案）

**P2-1 输入框聚焦描边缺失**
- 文件：`miniprogram/pages/record/record.wxml` 两个 input 无 `focus-class`，`record.wxss` `.set-input` 无聚焦样式。
- 期望：设计 §3.4 聚焦时 2rpx `--accent` 描边。实际：无聚焦反馈。健身房强光下定位当前输入框更困难，建议补 `focus-class`。

**P2-2 平板支撑等计时动作仍用「次数」录入**
- 文件：`miniprogram/utils/plans.js` p4 平板支撑目标「3 组 × 30 秒」，记录页统一 kg/次两列。
- 实际：用户只能把秒数填进「次」或填 1 次，数据语义含混。第一版可接受，但建议目标文案改为「3 组 × 30 秒（次数填秒数）」或后续支持计时型动作。

**P2-3 统计/历史静默截断 200 条**
- 文件：`service.js` `listWorkouts` `limit(200)`，统计与历史均基于此列表。
- 实际：超过 200 条后概览/趋势/连续周数会算错且无任何提示（`docs/setup.md` 已自述）。第一版可接受；建议至少在历史列表底部加「仅显示最近 200 条」提示，分页列入后续。

**P2-4 历史详情编辑输入无前端过滤**
- 文件：`pages/history-detail` 编辑态（实现方 `docs/setup.md` §8 自述）。
- 实际：非法字符依赖云函数校验报错，与记录页的即时清洗体验不一致。建议复用记录页清洗逻辑。

**P2-5 趋势图 0 值柱留 6rpx 底座**
- 文件：`pages/stats/stats.wxss` `.bar-col { min-height: 6rpx }`。
- 实际：值为 0 的日期仍有一小截柱体。实现方已修复 4% 柱高问题，此底座可理解为基线，但与「0 值柱高为 0」的测试口径视觉上不完全一致。接受与否请设计确认；若保留，建议在柱顶数值 0 的配合下保留（当前有数值标注，可接受）。

**P2-6 计划/统计/个人中心/引导页缺页面级自动化测试**
- 证据：`docs/testing.md` §6 自述；tests 仅覆盖记录/首页/历史详情页面逻辑。
- 实际：换计划确认、删除全部双重确认、设置持久化等关键交互只有云函数层与静态检查证据。真机清单（§6）须重点覆盖，长期建议补页面测试。

## 4. 安全与数据审查

| 检查项 | 证据 | 结论 |
|---|---|---|
| 身份只信任 OPENID | `workoutService/index.js`：`openid: ctx.OPENID`；`service.js` 不读 payload 身份字段，`validate.js` 返回对象不含 owner | 通过 |
| owner 校验 | get/update/delete 均 `doc.owner !== openid → NOT_FOUND`；list/deleteAll 按 owner 过滤；users 文档 `_id = openid` | 通过 |
| 输入校验 | `lib/validate.js`：clientId 格式、动作/组数上限、kg/reps 范围、已完成组完整性、时间范围、profile 枚举与去重；服务端重算 doneSets/volume，不信任客户端汇总 | 通过 |
| 幂等 | 确定性 `_id` + 已存在返回 duplicate 不覆盖；客户端重试复用 clientId + 保存中禁用 | 通过（P1-2 修复后更完整） |
| 客户端直连拒绝 | `database/collections.json` 两集合 `read/write:false`，setup 文档说明需控制台手工设置 | 配置正确；**控制台是否已设置需联调确认** |
| 密钥/真实数据 | 抽查源码与配置：`utils/config.js` cloudEnvId 留空，appid 为占位 `touristappid`（setup 自述），未见密钥、令牌、真实用户数据 | 通过 |
| 安全文案 | 动作说明抽屉固定安全提醒；计划页/引导页含设计 §7 原文；未见诊断/康复/效果保证表述 | 通过 |

## 5. 设计偏差裁定

对照 `docs/setup.md` §8 自述偏差与抽查发现，逐项裁定：

| 偏差 | 裁定 | 理由 |
|---|---|---|
| tabBar 字形图标（⌂ ▦ ✎ ▥ ◉）代替 PNG | **有条件接受** | 设计 §6 允许图标图形灵活（线性、48rpx、单色）；`custom-tab-bar/index.wxss` 尺寸 48rpx、选中变色+字重 600、记录红点 16rpx `--warn` 均合规。条件：真机确认各机型字形不缺字、不变形，否则换 PNG/SVG 图标 |
| 历史列表次信息「组数 · 时长」（设计文字写「动作数」） | **接受** | 与原型一致，组数对训练量更有解释力；设计文档后续修订时同步文字 |
| 统计范围无数据局部空状态 | **接受**（实为补齐设计 §4.4-5） | 概览与历史保留，符合设计 |
| 自重动作预填 0 +「自重」标签 | **接受** | 设计 §3.4 原文要求 |
| 新增 history-detail 独立页 | **接受** | 设计 §4.4 要求详情/编辑/删除，原型未给页面；实现沿用同一令牌，状态分支齐全 |
| 组间休息 toast + 震动、无声音 | **接受** | 设计 §6 灵活项 |
| 导出数据置灰「即将推出」 | **接受** | 设计 §4.5/§6 灵活项 |
| 未实现步进器（−/+） | **有条件接受** | 设计 §3.4 列为辅助、仅长按为灵活项，严格说属缺项；数字键盘直输可完成任务。条件：真机验证组间改重量是否顺手，不顺手则下一版补步进器 |
| 当前计划卡描边缺失（P1-1） | **需改** | 设计必须照抄项，且类名已写、只差样式，修复成本极低 |
| 输入框聚焦描边缺失（P2-1） | **需改**（可随 P1 一并） | 设计 §3.4 明确规格 |

令牌核对（抽查）：`app.wxss` 色值与设计 §2.2 十一令牌逐一一致；字号层级 56/40/34/30/26/24 与 §2.3 一致，最小 24rpx；页面边距/卡片内边距 32rpx、卡片间距 24rpx、卡片圆角 24rpx、按钮高 96rpx 全圆角；文字按钮热区 ≥88rpx、勾选区 88×88rpx、列表行 ≥104rpx、chip 本体 56rpx + 上下 16rpx 热区 = 88rpx；层叠关系弹窗 z1000 > 抽屉 z900/901 > tabBar z200 > 保存栏 z150，无遮挡冲突。保存栏位于 tab 栏上方并预留页面底部空间，安全区用 `env(safe-area-inset-bottom)`（真机待验）。

## 6. 真机待验清单

以下均未验证，合并/发布前须在开发者工具 + 真机逐项执行并记录（步骤可参照 `docs/setup.md` §9）：

1. 开发者工具导入编译无报错；五页 + 引导 + 历史详情渲染与原型对照（间距、字号、对比度、触控区）。
2. 自定义 tabBar：字形图标各机型显示、选中态、记录草稿红点出现/消失、安全区底部不遮挡保存栏与弹窗。
3. 云开发全链路：真实 AppID、环境创建、集合与安全规则（直连拒绝实测）、`owner+startedAt` 索引、云函数部署与 `wx.cloud.callFunction` 错误映射。
4. 双微信账号隔离端到端：互不可见、不可读写对方记录。
5. 主流程：首次引导→选计划→开始训练→保存→统计更新→杀进程重进数据仍在。
6. 草稿：训练中切页/杀进程后恢复输入与汇总；放弃二次确认；后台回前台不误弹恢复条。
7. 保存失败：断网保存→重试条→恢复网络重试→云数据库核对仅一条记录。
8. 组间休息：倒计时走时（含前后台切换）、跳过、结束提示与震动；个人中心改默认时长后生效。
9. 历史编辑/删除后统计同步；删除全部双重确认（输入「删除」）后清零；设置项重进持久化。
10. 数字键盘类型、输入居中与光标、完成勾选热区、小屏机型可读性。

## 7. 复验方式

P1 修复后：WorkBuddy 在 `feature/implementation` 提交并在 PR #2 说明，Muse 复查 diff 与新增测试；真机清单由项目负责人在开发者工具/真机执行后回填结果，再决定合并 `main`。

## 8. 复验记录（2026-12-29，提交 6c07f25）

复验对象：`feature/implementation` @ `6c07f25`（PR #2 head），对照 §3 问题清单逐项核查代码证据。实现方自报 `npm run check` 0 错误、13 个测试文件 103 个用例全过（`docs/testing.md` §1–§2 记录与抽查一致）；**真机、开发者工具、真实云联调仍未做**，下文「已修复」均为代码与逻辑层判定。

| 编号 | 判定 | 修复证据（文件 + 代码） |
|---|---|---|
| P1-1 计划卡选中描边 | **已修复** | `miniprogram/pages/plan/plan.wxss` 新增 `.plan-card-sel { border: 2rpx solid #9BE816; }`，注释标明设计 §2.5/§4.2 必须项且保留「当前计划」标签，选中态不只靠颜色。注：选中卡描边 2rpx、普通卡 1rpx，切换选中时有 1rpx 级布局位移，真机确认可接受即可 |
| P1-2 `getDoc` 吞读错误 | **已修复**（残余风险见下） | `cloudfunctions/workoutService/service.js` 新增 `isDocNotFound()`：仅错误码 `DOCUMENT_NOT_FOUND`/`DATABASE_DOCUMENT_NOT_EXIST` 或文案匹配 `document.*(does not exist\|not exist)` 时返回 `null`，集合不存在明确排除，其余异常抛 `INTERNAL`「数据读取失败，请稍后重试」。`service.test.js` 新增读失败用例：save/get/update/delete/updateProfile 读超时均抛 INTERNAL 且不覆盖已有记录/资料，恢复后同 clientId 重试命中 `duplicate:true`。残余风险：真实 `wx-server-sdk` 的「文档不存在」错误码/文案若与 mock 不一致，首次保存/建档会被误判为 INTERNAL 而报错（失败模式安全——不覆盖数据，但功能不可用）；实现方已在 testing.md 列为云联调核对项，部署后须实测一次新用户首次保存 |
| P2-1 输入聚焦描边 | **已修复** | `record.wxml` 两类 input 绑定 `bindfocus="onSetFocus"`/`bindblur` 并按 `focusKey` 切换类名；`record.wxss` `.set-input-focus { border: 2rpx solid #9BE816; }`，输入框 `box-sizing:border-box` 不引起布局抖动；`record.js` focus/blur 维护 `focusKey`，失焦清除 |
| P2-2 平板支撑秒数语义 | **已修复** | `miniprogram/utils/plans.js` p4 目标文案改为「3 组 × 30 秒（次数填秒数）」，动作说明同步注明「记录时『次数』一列填写实际支撑秒数」。计时型动作的正式支持仍属后续迭代 |
| P2-3 200 条静默截断 | **已修复**（提示层面） | `stats.js` 以 `history.length >= 200` 置 `historyLimited`；`stats.wxml` 历史列表底部显示「仅显示最近 200 条记录，更早的记录暂不计入上方统计。」；`stats-page.test.js` 覆盖 200/199 边界。分页本身仍未实现，属已知后续项，不再是静默截断 |
| P2-4 历史编辑前端过滤 | **已修复** | 清洗逻辑抽为共享 `miniprogram/utils/input.js` 的 `sanitizeInput`（kg 保留一位小数点后 2 位、reps 整数等），记录页与 `history-detail.js` 编辑态共用同一函数，体验一致 |
| P2-5 0 值柱 6rpx 底座 | **保留，设计裁定：接受** | `stats.wxss` `.bar-col { min-height: 6rpx }` 未改。裁定理由：6rpx 底座在视觉上等同坐标基线而非数据柱，且柱顶有数值标注（0 值显示 0），不会误读为有训练量；与「0 值柱高为 0」的计算口径不冲突，属渲染层基线。条件：数值标注不得移除；设计文档下次修订时把基线写进 §4.4 规格，消除口径歧义 |
| P2-6 四页缺页面测试 | **已修复** | 新增 `plan-page.test.js`(6)、`stats-page.test.js`(7)、`me-page.test.js`(7)、`onboarding-page.test.js`(5) 共 25 用例，另有 `ui-review-fixes.test.js`(5) 覆盖本轮 UI 修复；总计 13 文件 103 用例 |

修复引入新问题抽查：未发现。聚焦描边与计划卡描边均不改变布局尺寸（border-box / 1rpx 级位移）；`isDocNotFound` 的失败模式偏安全（宁可报错不覆盖）；共享 `sanitizeInput` 未改变记录页原有清洗规则。唯一需联调确认的是 P1-2 的真实错误文案匹配（见上表）。

### 更新后结论

**代码层问题清零：P1 × 2、P2 中 5 项已修复，P2-5 经设计裁定接受保留。满足进入开发者工具 + 真机验证的条件。**

合并 `main` 前置还差（均为验证项，非代码缺陷）：

1. 开发者工具编译通过，云函数部署，集合/安全规则/索引按 `docs/setup.md` §4 配置；
2. 云联调实测：新用户首次保存/建档（验证 `isDocNotFound` 与真实错误文案匹配）、双账号隔离、直连拒绝生效；
3. §6 真机清单 10 项逐项走完并记录（字形 tab 图标、草稿恢复、保存失败重试、删除同步统计为重点）。

以上全部通过后可合并 `main`；在此之前维持「不作为可发布版合并」的结论。
