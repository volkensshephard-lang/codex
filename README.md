# 7天·动起来 健身新手挑战小程序（Issue #4）

微信原生小程序 + 云开发的 7 天新手挑战：加入即开赛，连续 7 个自然日，每天完成一份轻量训练并打卡，用「累计完成天数 + 连续打卡天数」双指标记录进步。

> 当前仓库按 **Issue #4《[实现] 7天新手挑战：加入即开赛/补卡3次不计连续/提醒尽力而为》** 的定稿口径实现。
> `docs/product.md`、`docs/muse.md`、`docs/workbuddy.md` 为早期五页「训练记录」方案的历史规划文档；本轮实现以 Issue #4 为准，详见 [docs/challenge.md](docs/challenge.md)。

## 定稿口径

- **加入即开赛**：7 个自然日，UTC+8 零点切分；重复开赛幂等。
- **补卡**：每周期最多 3 次，补卡计入累计完成天数、不计入连续天数；重复打卡/重复补卡幂等。
- **提醒尽力而为**：一次性订阅消息，18:00 预告 / 21:00 催办；交互中续订额度，额度耗尽静默 + 页内兜底提示。
- **4 个页面**：挑战首页 / 每日训练页 / 进度页 / 完成页。
- **视觉**：暖橙 `#FF6B35` + 活力蓝 `#0055FF` + 白底 `#FFFFFF`。
- **文案**：「7天·动起来」，slogan「每天动一点，七天点亮运动新习惯」，按钮 6–8 字。
- **不做**：登录注册、排行榜、裂变、视频课、支付、饮食。

## 快速开始

```bash
npm run check    # 工程静态检查（0 错误 0 警告）
npm test         # 自动化测试（node:test，无需 npm install）
npm run verify   # 静态检查 + 全部测试
```

微信开发者工具打开方式、云环境与集合配置、云函数部署与订阅消息模板配置见 [docs/setup.md](docs/setup.md)。

## 目录

```text
miniprogram/            小程序端：4 页面 + 云函数调用 / 订阅封装 / 格式化工具
cloudfunctions/
  challengeService/     挑战配置、进度、打卡、补卡、重开、订阅额度
  reminderService/      每日 18:00 预告 / 21:00 催办定时云函数
database/               集合、权限、索引说明与挑战种子数据
scripts/check-project.js 工程静态检查
tests/                  Node 单元与页面逻辑测试
docs/                   口径、运行说明与测试记录
```

## 文档

- [Issue #4 定稿口径与实现对照](docs/challenge.md)
- [开发与运行说明（Setup）](docs/setup.md)
- [测试记录](docs/testing.md)
- [协作与交付流程](docs/collaboration.md)
