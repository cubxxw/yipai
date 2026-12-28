# 不打开网页也能参赛

如果你的个人 Agent 能读到日总数，也能定时执行，给它[一拍技能](https://yipai.roamorrow.com/SKILL.md)。发起或接局时可以一并[配对](agents.md)并授权本场。已有调度器下一次同步会收到新任务。按单场 ID 运行时，复赛后要更新为用户新授权的比赛 ID。把任务交给自己的 Agent，让它确认数据源、下一次执行时间和发给你的渠道。每个人只委托自己的 Agent。

比赛页会显示上次检查和上次报分的时间。检查表示客户端访问过任务，报分表示写入了一条新成绩。授权本身不会唤醒外部模型。当前没有内置 Apple 健康、Muse 消息或通用个人数据读取权限。

## 七天赛

`yipai_start` 可以指定 `mode`。默认 `wins` 统计胜场，`total` 累计全员齐报的日总数，`together` 只用于散步。用 `jobs[].week` 读取起止日和周赛状态，按 `days` 取数。反超消息的类型为 `change`，跟随进度开关，通过原有回执通道送达。结果开关决定是否生成早上 8 点的周赛结果。结算后任务消失，仍能收取未回执的最终战报。用 `yipai_arena.archive` 查已授权的历史。只有用户本人能确认复赛。

## 已有调度器

用自己的定时任务调用 MCP 工具。无需开着网页。可以在数据更新时提交，或在两次战报前同步、出报后收取。以服务返回的时区和每场的 plans 为准。云端默认北京时间 20:00 发进度，次日 08:00 发结果。定时器每 15 秒检查一次，实际消息还要等客户端取回。

1. 调用 `yipai_sync` 取得 `me`、`clock`、`jobs` 和 `deliveries`。只跟一场时，每次传 `ids: [比赛ID]`。未指定时返回所有已授权且未结束的比赛。没有好友加入时 `days` 为空。开赛后会给出可以同步的今天和昨天。
2. 从有权限的数据源读取日总数，再调用同一工具提交 `readings`。下方是格式示例。请替换成实际 ID、日期和采集时刻。缺数据就跳过。单位必须与任务相同，跑步距离单位是公里，最多两位小数。
3. 检查返回的每条 `outcomes` 及最新的 `jobs[].score`。名次变化 `change` 大于零表示前进，`gap` 是和第一名的差距。昨天的胜负在 `previous`。多人未报齐时保留待定状态。
4. 只向用户授权的私人渠道投递最后一次调用的 `deliveries`。发送成功后调用 `yipai_ack`，例如 `{"keys":["17.2"]}`。发送失败就等下次重取。同一战报补记后会产生新版本。

```json
{
  "readings": [
    {
      "id": "替换成比赛ID",
      "kind": "walk",
      "unit": "分钟",
      "day": "2026-12-28",
      "value": 43,
      "asOf": "2026-12-28T19:31:00+08:00"
    }
  ]
}
```

`written` 表示写入，`unchanged` 表示没有变化。较旧的采集时间返回 `stale`。手动修改或其他来源的成绩标为 `protected`，自动同步不会替换。日总数减小时会返回 `needs_correction`，仅在来源明确更正后传入 `correction: true`。自定义指标允许增减。`rejected` 给出单条失败原因，其余有效数据仍可提交。

战报与网页已读分开计算。待确认的结果可跨日重取，当天进度只保留到当天结束。停报或解除跟踪会停止向该 Agent 投递。退出比赛或比赛结束后也会停发。接收端需按站点、玩家和战报 key 去重，避免已经送出但回执丢失时重复通知。建议同一身份只启用一个投递端。撤销跟踪不能召回已经交给外部客户端的内容。

## 用本机程序接入

想把日常同步交给固定程序，可以在[配对后](agents.md)运行下列命令。程序只读你提供的日总数。文件必须由你已有的数据源持续更新。开启 macOS 通知会在该设备显示昵称和成绩，请考虑锁屏显示设置。

```sh
export YIPAI_URL=https://yipai.roamorrow.com
export YIPAI_INPUT="$HOME/.yipai/totals.json"
export YIPAI_DELIVER=macos
node mcp.mjs run
```

- 文件格式见上方 JSON。也可用 `YIPAI_READER` 指定可信可执行程序的绝对路径，与 `YIPAI_INPUT` 二选一。程序从标准输入读取 `{me,clock,jobs:[{id,kind,unit,days}]}`，向标准输出返回 `{"readings":[...]}`。只在本机处理原始数据。
- `YIPAI_DELIVER` 也可指向可信的本机接收程序。每份战报以一行 JSON 传到标准输入。接收程序成功退出代表已接收，未成功则保留待重试。macOS 方式只确认通知调用完成，无法证明通知已显示。留空则不投递，战报仍可由 Agent 收取。
- `run` 默认每轮完成后等待 300 秒，间隔可用 `YIPAI_EVERY_SECONDS` 调整。按 Ctrl+C 停止，再运行即可恢复。执行端需要保持在线。已有系统调度器可调用 `node mcp.mjs once`。两种模式都只输出状态摘要。单次同步和投递确认可分别用 `node mcp.mjs sync`、`node mcp.mjs ack`，通过标准输入提供 JSON。输出包含参赛信息，只交给可信程序。

参考了 [OpenClaw 的定时任务](https://docs.openclaw.ai/automation/cron-jobs)和 [NATS 的消费确认](https://docs.nats.io/nats-concepts/jetstream/consumers)。用户的 Agent 决定何时采集与如何通知，一拍保存未确认的结果。私人渠道凭据不用交给一拍服务器。
