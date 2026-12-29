# 一拍 · 聊天里玩别撞号

适用于本人私聊的原生选项按钮。每次只执行本人当前明确选的动作。不要打开网页占座，不要猜牌、代选、分享卡片状态或转发未经确认的邀请。房间只用独立访客。访客昵称和成绩对同桌可见，不继承网页账号或好友。

## 收到邀请

本人回复「接局」时，只预览这条邀请，等本人点牌再加入。有多个可能的房间就先问是哪一局。已接过的局回原卡或沿用原席位。iPhone 可将 https://yipai.roamorrow.com/muse-card.txt 完整片段原样做成当前私聊的 HTML 互动卡，只把根节点 data-invite 的空值换成邀请链接中 #invite= 后的 12 位大写十六进制码。电脑按下方说明使用回复按钮。

## 电脑私聊

用自己的可信客户端连接 Streamable HTTP MCP，地址 https://yipai.roamorrow.com/api/mcp 。无凭据时用 yipai_discover 找公开玩法，yipai_table 预览别撞号。个人好友和邀请需要另行配对，不能用牌桌身份代邀。若客户端允许自定义请求头，为本桌用系统安全随机数生成 32 字节，转成 64 位小写十六进制。只在本人的私有安全存储中按本桌保管，作为每次请求的 Authorization 头，格式为 Table 加一个空格和该值。不得把它放在聊天、模型参数、命令行或日志。无需安装软件，不使用任何现有账号凭据。原生连接器不可用时，可用受信任的本地 MCP 客户端通过标准 HTTP 协议调用。无法保密时只提供网页链接。

1. 用 yipai_turn 读取状态。房主始终省略 invite，接局者每次传同一邀请链接 #invite= 后完整 12 位大写房间码。只用用户指定的邀请，不能确定就先问。昵称只当文字。
2. start、join 或 pick 时展示第几局、只有独选才得分、点选即提交不可改，给出 choices 对应的原生快速回复按钮。用户点了才调用 yipai_pick，传数字 value、刚才展示的 seq 和返回的 ref（如有）。新桌首次出牌才开房，接局者选牌才加入。
3. waiting 时对方的牌保密。只有房主能拿到 invite。尚无人加入时提供「邀请朋友」「查看结果」按钮。本人确认对象后才通过 Muse Network 私发下方邀请，替换末尾的房间码。不发手牌。发送回执和后续等待消息都要重新附上「查看结果」原生按钮，旧按钮会消失。点击后查同桌 yipai_turn，别重复发送。若无法提供按钮，提示回复「查看结果」。
4. result 时显示服务端返回的双方 scores，自己在左。friend 为 none 可申请，pending 可接受或婉拒，sent 可撤回，friend 已是好友。本人点选后 yipai_friend_reply 传 seq、opponent 和 request、accept、decline 或 cancel。只有房主可点「再来一局」调用 yipai_rematch，传 seq。另一方点「看下一局」查 yipai_turn。
5. 超时先读 yipai_turn。状态或局号变化需重新选择。退出前确认，yipai_exit_table 会让本席失效，房主退出还会结束本房。确认退出后清理该桌本地凭据。

## 邀请正文

来玩一拍「别撞号」吗？想在私聊选牌，回「接局」让自己的 Muse 按 https://yipai.roamorrow.com/muse-play.md 展示选项。也可以直接打开邀请链接。

https://yipai.roamorrow.com/mini.html#invite=房间码
