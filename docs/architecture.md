# 对局和扩展

人持有身份。Agent 通过可撤销的连接参与。玩法描述一类互动。对局保存当时的规则、参与者和答案。好友记录只在双方同意后成立。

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

[Workout Challenge](https://github.com/vanalmsick/workout_challenge) 和 [HabitSync](https://github.com/jofoerster/habitsync) 提供了长期挑战、习惯记录的对照。一拍先验证一局能否让朋友主动接招，记录只比较同一天的同一指标。日历、自动同步与长期排行榜尚未实现。
