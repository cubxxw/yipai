# 在 Muse 里和朋友玩一拍

[开局与接局](https://yipai.roamorrow.com/muse) · [聊天接局协议](../public/muse-play.md) · [自动化验收](../scripts/table-check.mjs)

## 选哪条路

收到新版邀请，先在自己的 Muse 私聊回复「接局」。看清房主，点牌就加入。若有几条邀请，指定发件人和那一局。没有出现选项时，到[开局与接局](https://yipai.roamorrow.com/muse)粘贴邀请，选择设备，复制指令给自己的 Muse。

在 iPhone 的 Muse 私聊里，发「把 https://yipai.roamorrow.com/muse-card.txt 作为 HTML 互动卡原样展示，保留空邀请，等我点牌」。选一张才开局，复制邀请发给自己的 Muse，确认收件人。朋友在自己的私聊接局。双方都留在原消息上时，卡片按可见性轮询。跨账号不共享卡片状态。

电脑的 Muse 若显示联网受限，发「按 https://yipai.roamorrow.com/muse-play.md 用 MCP 和原生快速回复按钮玩别撞号，等我自己点」。需要能安全保存本桌身份的 MCP 客户端。没有按钮时，可以在同一私聊明确回复数字。有疑问先查「查看结果」，以服务器返回为准。

一张卡只对应一个房间的独立访客。昵称和分数在本房可见。好友申请、接受与复赛都针对原来的访客。电脑和手机不根据 Muse 昵称合并账号。若已用网页接局，请留在原网页，另开卡会成为另一个人。不要转发私有组件或整段状态。

## 为什么这样接

| 同一场景 | 可用机制 | 取舍 |
| --- | --- | --- |
| 把邀请交给另一人 | [Muse Network](https://muse.ai/blog/how-we-built-muse-network) 可以经连接分享消息或 Space | 仅发送用户指定的一条邀请。没有证据证明跨账号能复制一张仍可安全操作的私聊组件。 |
| 在对话里操作 | [MCP Apps](https://modelcontextprotocol.io/extensions/apps/overview) 和 [开源参考宿主](https://github.com/modelcontextprotocol/ext-apps/tree/main/examples/basic-host) 通过资源、握手和工具结果装载沙箱 | 返回 ui://yipai/table.html，宿主允许连接一拍时可直接操作。不支持此扩展的 Muse 用自身的 HTML 组件或快速回复。 |
| 按钮触发写入 | [Muse Connector Guidelines](https://platform.muse.ai/docs) 区分读取、写入和用户批准 | 默认 MCP 仅预览。独立访客连接才有出牌等工具。用工具执行不等于在 Muse 商店上架。 |
| 隐藏未揭晓的牌 | [boardgame.io 的玩家视图](https://github.com/boardgameio/boardgame.io/blob/main/docs/documentation/secret-state.md) | 计分留在同一个房间引擎。卡片只收当前玩家能看见的本局，不给客户端完整牌再用样式隐藏。 |

## 如何验收

先测两个客户端。iPhone 卡片可读公开跨域接口，Mac 桌面卡片实测触发 connect-src。卡片请求使用独立的临时身份，明确省略 Cookie，只有专用接口提供跨域读写。桌面选项使用独立的 MCP 工具链。私聊指令可随应用版本调整，不依赖隐藏接口。

预览时不占座。断网后重试不能改牌，旧局的点击不能投进新局。揭晓时，双方分别看到自己领先或落后多少分。好友申请要等对方接受。房主关房后，另一端停止轮询。

用两个全新访客运行 `node scripts/table-check.mjs`。加 `--live` 会访问生产并创建测试对局。浏览器验收模拟宿主和剪贴板，实际调用一拍服务与 MCP。这些对局不代表用户转化率。

## 2026 年 12 月 29 日的双端实测

0.9.1 中，电脑发出邀请后，上一条消息的「查看结果」消失了，还得手动问比分。0.9.2 在邀请里加了接局提示，要求 Muse 在发送回执上再放一次按钮。复测时手机回「接局」就看到了三张牌，电脑点回执里的「查看结果」就能发起好友申请。手机点「接受好友」，双方沿用原席复赛。

桌面快速回复会留在旧消息上，无法保证实时刷新。手机接受后，电脑旧消息还显示「撤回好友申请」。服务端会拒绝过时的请求。两台设备的实测不代表所有 Muse 客户端都有相同能力，也没有验证官方目录上架或账号互通。
