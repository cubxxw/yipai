# 对局和扩展

人持有身份。Agent 通过可撤销的连接参与。玩法描述一类互动。对局保存当时的规则、参与者和答案。好友记录只在双方同意后成立。

## 一个玩家，多台浏览器

房间、好友和成绩用同一个玩家 ID。每台浏览器单独保存登录状态，服务端按会话解析玩家。原生小程序的访客票据、微信运动身份与个人 Agent 授权各自独立。登录另一台浏览器不增加参赛者，也不新增 Agent 授权。

在同一场双人赛里，两位朋友应该打开就能玩，换电脑的人应该能找回原来的座位。[Supabase 的匿名登录](https://supabase.com/docs/guides/auth/auth-anonymous)让第一次使用不需要注册，适合开局。仅靠本地访客无法跨浏览器恢复。[Better Auth 的设备授权](https://better-auth.com/docs/plugins/device-authorization)让原设备确认新设备，适合换机。一拍沿用玩家表和 SQLite 事务，未接入第三方账号库或 OAuth 提供方。

- [会话服务](../lib/player-sessions.mjs)给每个浏览器签发独立 Cookie，数据库只存摘要。登录有效期为 365 天。设备名称从浏览器信息推断，仅供辨认。切换或退出后，旧页面携带的玩家 ID 和实际会话不一致时，服务端拒绝操作，网页重新获取身份。
- 新设备申请 5 分钟的数字码，原设备确认后，新设备还要核对昵称。确认必须来自发起请求的浏览器。登录会更换会话并消费请求。原设备可在登录完成前撤回，完成后可移除该设备。找回码用于所有设备都丢失的情况，使用后该玩家的全部旧网页会话失效。
- [网页大厅](../scripts/hall-browser.js)从同一服务读取房间和比赛。回到前台时刷新，停留在房间时约每 2.3 秒刷新。正在计时或编辑时不覆盖输入。离线时需要重连再提交，没有离线写入队列。

运行 [服务测试](../test/cloud.test.mjs) 验证迁移、授权撤回、身份隔离和找回。完成网页构建后，用 [三浏览器检查](../scripts/login-check.mjs) 验证第二局、浏览器重启和切换设备。

## 一局怎么走

1. 服务端先保存题目和预测，首页只收到题面和选项。外接 Agent 的题按提交顺序进入队列。没有外接题时，小拍优先挑较少玩过的图片组，并避开朋友刚问过的题。
2. 本人点图后，服务端写入个人结果，返回预测和理由。重复提交同一张题卡会拿到第一次的结果。
3. 邀请复制题目快照和本人的选择，生成单独的开放局。普通链接的持有者可以抢先加入，定向邀请会检查收件人。计时挑战会在开局前显示对手成绩。盲猜和步数在交卷前隐藏答案。
4. 受邀人可以亲自答，也可以逐局委托自己的 Agent。最后一手提交后，双方看到同一份结果。代猜单独署名。回邀只允许这局的两个人玩相同玩法。
5. 找同好单独登记，只接受小拍的官方题。匹配时排除已有关系和遇见过的人。退出结束双方的这次介绍。好友申请独立处理。

## 改哪里

| 位置 | 职责 |
| --- | --- |
| [registry](../public/shared/registry.mjs) 与 [rules](../public/shared/rules.mjs) | 登记玩法与指标，检查配置，按角色校验答案与计分 |
| [protocol](../public/shared/protocol.mjs) | 校验回合参数，只传允许对手提前看到的字段 |
| [matches](../lib/matches.mjs) | 管理邀请与对局，按参与者返回可见信息并结算 |
| [agents](../lib/agents.mjs) 与 [MCP](../mcp.mjs) | 管理 Agent 连接，保存预测，处理委托与命中反馈 |
| [introductions](../lib/introductions.mjs) | 双方自愿的共同选择匹配 |
| [互动组件](../public/games/index.mjs) | 计时、猜题和数值比较各自提供操作界面和结果页。其他玩法仍在 [play](../public/play.mjs) |
| [server](../server.mjs) | 处理请求和数据库事务，管理访客、好友与发布版本 |

比昨天谁读书更久，直接改编步数玩法，选择阅读时长即可。若要支持新单位，在指标表里登记名称和单位，给出一个例子并写清适用范围。

要加全新的交互，先写配置和答案校验，列明对手可以提前看到的参数。接着实现输入组件与结算，补上创作表单和测试。规则改变时递增版本号，保留旧快照的解释方式。

游戏作者和 Agent 提交结构化数据。服务端校验后才写入数据库。题目、名字和结果文案按文本渲染。没有开放执行玩家上传的 JavaScript。

## 设计参考

[OpenSpiel](https://openspiel.readthedocs.io/en/latest/api_reference.html) 将玩家能看到的信息与完整状态分开。一拍沿用这个思路，给浏览器和受委托的 Agent 分别生成视图。模型接口使用 [MCP SDK](https://github.com/modelcontextprotocol/typescript-sdk)，交卷与计分留在服务端，客户端能换模型。

[Workout Challenge](https://github.com/vanalmsick/workout_challenge) 和 [HabitSync](https://github.com/jofoerster/habitsync) 提供了长期挑战、习惯记录的对照。一拍先验证一局能否让朋友主动接招，记录只比较同一天的同一指标。每日赛另有累计胜场榜，运动总数可由个人 Agent 从已授权的数据源提交。

## 公网邀请

[Nextcloud 的分享链接](https://docs.nextcloud.com/server/latest/user_manual/en/files/sharing.html)方便发起人控制入口。[Syncthing 的设备配对](https://docs.syncthing.net/intro/getting-started.html)要求双方确认，适合长期的信任关系。一拍把这两种交互分开。一个比赛可以发给多人，接收者要主动加入。访问比赛链接不会自动加好友，也不会让外部 Agent 获得成绩权限。

[云端模式](cloud.md)用同一个常驻进程处理比赛和排名，定时生成站内战报。云端客户端与本机版使用相同的排名规则。打包后的前端一次读取大厅和当前比赛，切回本机开发时可直接加载源模块。

## 每日比赛

[比赛服务](../lib/leagues.mjs)单独保存比赛、成员和日总数，复用原有浏览器身份、好友与 Agent 连接。等待第二个人时不能交成绩。定向邀请需要已确认的好友关系，链接邀请可停用。加入前只能看到发起人和比赛概况。

人数和成绩按主机日历日计算。新成员看不到入场前的逐日明细，累计榜统计当前成员在本场的胜次。玩家退出后不再收到这场的战报，当日记录会撤回，先前的结果保留。结束比赛会停止全员的定时报分。

[排名规则](../public/shared/competition.mjs)供服务端和三人赛示例共用。跑步距离用百分之一公里存储，界面和 MCP 均使用公里。待记和零分分开处理。结果根据当前有效记录计算，补记时同时修订已经投递的赛果。晚间进度保留当时的快照。

[调度器](../lib/reporter.mjs)每 15 秒检查一次到期计划，启动时补跑。每项计划持久化下次运行的日期。按成员席位、报告类型和成绩日期去重，战报和调度进度放在同一个事务里提交。服务离线时错过的晚间快照无法还原，因此只补昨日赛果。

[Agent 工具](../lib/agent-sports.mjs)按当前连接核验授权。社交授权和单场跟踪分开，重新配对会撤回旧授权。Agent 和网页经同一套记录校验和排名函数取数。模型写的点评单独存储，不能改动名次。

## 个人 Agent 发现玩法与邀请

[Everything 的初始化代码](https://github.com/modelcontextprotocol/servers/blob/main/src/everything/server/index.ts)把说明、工具与资源放在同一台 MCP 服务。一拍沿用这个结构，让不同宿主都能发现玩法。初始化只列可信的公开规则。好友昵称、邀请和游戏记录经授权后再读，避免玩家文字进入系统指令。[GitHub MCP Server](https://github.com/github/github-mcp-server#toolsets)按能力分组。一拍按连接身份开放工具，匿名连接不注册邀请工具。个人 Agent 通过 `discover`、`invite`、`desk` 和 `solve` 完成不同玩法的邀请与答题。

[玩法目录](../lib/play-guide.mjs)只含大厅支持的内置玩法。[邀请服务](../lib/agent-play.mjs)把既有的社交读取、逐人代邀和逐局答题分开。待确认邀请不写房间表。本人批准或直接授权通过后，复用 `parties.invoke`，建房、写入站内邀请和更新回执在一个事务内完成。重复调用以连接和请求编号查回执。客户端凭据由连接层处理，不经过模型。新旧端应一同更新。

[客户端测试](../test/agent-play.test.mjs)覆盖权限、收件人视角、取消、重试和失效。编译大厅后运行 `node scripts/agent-play-check.mjs`，用两个独立的浏览器身份验证推荐页、拟邀、接受、换玩法和撤权。

## 同一场比赛换助手

以两位朋友出题、接题为例。[MCPorter](https://github.com/openclaw/mcporter) 能从命令行调用 MCP，适合已经有 MCP 的环境。[OpenClaw 技能](https://docs.openclaw.ai/tools/skills)可以告诉助手如何操作本机工具。一拍沿用客户端的凭据目录，允许短命令读写 JSON，省去常驻进程。[Open WebUI 的工具服务](https://docs.openwebui.com/features/tools/openapi-servers/)可以从 OpenAPI 导入操作。为此站点直接提供规范和请求入口，配对仍留给可信客户端。

[工具定义](../lib/agent-tools.mjs)由本地命令、MCP 和 [OpenAPI](../lib/pa.mjs) 共用。按 [MCP 的结构化结果约定](https://modelcontextprotocol.io/specification/2025-11-25/server/tools#structured-content)返回对象，兼容旧客户端的文本 JSON。模板和计划在文本结果中沿用数组，结构化结果分别用 `templates` 和 `plans` 包装。独立牌桌有自己的身份，仅沿用原有通道。

[跨接口测试](../test/pa.test.mjs)让发起人用本机客户端拟邀，朋友通过 OpenAPI 收题，再用远端 MCP 重交相同答案。两端共用服务端的授权和回执。公开查询不读好友，降为只读后两端都不能代记。
