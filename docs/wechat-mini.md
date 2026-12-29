# 一拍 · 好友游戏房间

[打开大厅](https://yipai.roamorrow.com/mini.html)。先开房间再找朋友，或从「停在 3 秒」直接玩第一局。朋友加入同一个房间后，房主可以换游戏。加好友与进房分开。进房后，成员能看到彼此的昵称和对局表现。谁拿到有效链接或房间码都能进房，房主可换码，已加入的人不受影响。

## 两个客户端，一个大厅

- 入口是 `pages/hall/index`。Web 复用编译后的 WXML、WXSS 和 Page。网页用浏览器身份。原生联网版用独立的本机访客，换设备不会自动迁移。房间、好友和比赛共用一拍云端。原生联网需先注册小程序，把一拍 HTTPS 域名列入 request 合法域名，再填 `config.js` 的 `hallAppId`。这一步不读取微信运动。
- 未配置的测试号进入 `pages/table/index`。选择人数，把手机传给下一位，每人操作一次，最后一起揭晓。离开页面不留记录。复制联网地址可切到网页。游戏数据和计分函数由 `scripts/table-library.mjs` 从公共玩法库打包，修改公用规则后运行 `npm run mini:prepare`。
- `lib/parties.mjs` 管理成员、站内邀请、回合、提交和结算。服务端按开始时的玩法版本保存当局规则。计时、猜题、选数可直接读取兼容的已发布作品。房主可自己出题，已连接的个人 Agent 提交的私有猜题也可由本人选用。新交互类型需要相应的输入和裁判逻辑。
- 每日赛沿用 `lib/leagues.mjs`。玩家自愿加入，切换游戏不会取消已参加的每日赛。跟赛权限每人单独授予。好友与对局概况另行授权，Agent 不能借这个权限查看隐藏答案或报名参赛。

组队参考 [Nakama Parties](https://heroiclabs.com/docs/nakama/concepts/parties/)，一拍另外保留离线成员和历史。房间权限参考 [Colyseus Rooms](https://docs.colyseus.io/room)，当前回合异步提交即可，采用前台轮询和服务端事务。三人验收见 `test/parties.test.mjs` 和 `scripts/party-check.mjs`。

## 两个人玩

大厅的「加一关」「换机考」「返片」共用房间、成员和局号。双人局满员后不再接纳新成员。多人房可以继续原来的游戏。从换机考的结果页点「用这道题给朋友加一关」，能从原题里选出一个正确选项和一个干扰项再修改。客人点「我也出一题」会另开房间，朋友写的私题不会带过去。

题目由 [双人玩法](../lib/duo.mjs) 在服务器生成和判分。借鉴 [boardgame.io 的玩家视图](https://raw.githubusercontent.com/boardgameio/boardgame.io/main/src/core/player-view.ts)，给每个玩家单独组装回包。只向[本局授权的 Agent](agents.md#大厅的双人挑战)提供题面。两边都提交后才给对方看选择和依据。换机考只判对错，不奖励网速。双方都对或都错算平局。

返片先等两人进房，房主确认收件人再选片。[Immich 支持成员共享和公开链接](https://docs.immich.app/features/sharing/)。这里采用成员共享，每次读取都核对身份、房间、局号和片段。邀请链接无法直接下载。短片含原声和可能的文件元数据，对方可以另存，分享前须征得许可。小程序需要相册选取能力，浏览器使用本地文件选择器。推荐 H.264 MP4，最多 60 秒、8 MB。时间从 00:00 起，向下取整。选中同一秒也可揭晓。

短片只在单机服务内存暂存 30 分钟，服务器重启、有人退房、解散或换局会提前清除。结算后保留选秒记录。运行中的服务最多暂存 128 MB 视频，部署时只有两个 `hall/clip` 接口需要允许约 11.2 MB 的 JSON 请求。普通请求不变。没有跨实例媒体存储。

运行 `npm run mini:web` 后，`node scripts/duo-check.mjs` 用两个独立的浏览器身份和 FFmpeg 合成短片验收。服务权限见 [duo 测试](../test/duo.test.mjs)，MCP 客户端见 [platform 测试](../test/platform.test.mjs)。测试输入不代表真人对局或模型能力。

## 微信步数周报

微信运动是单独的双人玩法，正式启用需配置 `liveAppId` 和服务端凭据。示例不会写入房间记录。每天走得多的人赢一分。总步数不决定输赢。

## 四幅画和一个回来的理由

- 海港。先问哪天走得最多，点一次看上周。用户不必填名字、建房间或找好友。第一次使用可能出现微信隐私和运动授权。
- 步道。先回答哪天、多少步。点任意一天查看自己的数字。周报本身有用，愿意比再发邀请。
- 山路。朋友看得到日期和随卡片来的代号。双方各自授权，拿到卡片的人可以参赛，单张卡最多四位来客。只有两人看到彼此的比赛结果。发新卡用自己的邀请。
- 夜湖。先读比分，再看最接近的一天。反差必须能从记录算出来。胜者和步差写在一起。七天记录齐全后，只披露合计步差和最接近一天的差值，避免七个差值还原整周。
- 回访。两人都点这一周再比才生效。进来先看昨天拿分的人，更新到哪天、还差谁都写清楚。周一回来看整周。第一次约过的人不用再通过微信转发。

微信入口复用一拍的 Node 服务，微信记录单独存放。参考[微信官方示例](https://github.com/wechat-miniprogram/miniprogram-demo)的原生授权和页面生命周期。借鉴 [boardgame.io](https://github.com/boardgameio/boardgame.io) 由服务端裁决的做法。两人的异步步数无需轮流走棋，保留简单的日期和两份记录就能重算。Agent 可以帮用户整理战报，通用 Agent 令牌没有微信运动访问权。

## 构建与验收

安装依赖后，运行 `npm run build` 即可生成网页大厅。需要同时构建步数示例时运行 `npm run mini:web` 生成 `dist/wechat/web/`，其中 `mini.html` 是真实房间大厅，`week.html` 是独立的[步数示例](https://yipai.roamorrow.com/week.html)。HTML 和各自引用的版本脚本需一起部署。用 `node scripts/party-check.mjs` 在临时数据库跑三人接局、换玩法、好友和每日赛。用 `node scripts/mini-web-check.mjs` 检查步数示例，追加 `--live` 可检查线上返回大厅的路径。不能把本机配置、临时预览码、邀请链接或密钥打进发布包。

## 本机体验

在项目根目录用 Node 22.18 或更新版本运行 `npm ci` 和 `npm run mini:prepare`。已有的本机 AppID 原样保留。微信开发者工具导入 `wechat/`，选择工具内置的测试号，后端选不使用云服务。只上传 `miniprogram/`。开发者工具可直接打开 `pages/week/index` 单测周报，在该页点「先看示例」看虚构比分。

| 要查什么 | 命令或入口 |
| --- | --- |
| 模板、样式和脚本 | `npm run mini:build` 使用微信开发者工具附带的 wcc、wcsc 与 esbuild。可用 WECHAT_COMPILERS 指定目录，否则先查 macOS 安装路径，再使用锁定的 miniprogram-compiler 包里的二进制文件。小程序校验需要 Chrome |
| 离线交互 | `npm run mini:check` 覆盖桌面和四种手机宽度（320 / 375 / 390 / 430 像素）。产物位于 dist/wechat，打开 demo.html。渲染器复用编译后的视图树、样式和 Page，未模拟微信账号或网络授权 |
| 计分与权限 | `node --test test/wechat.test.mjs` 以虚构数据校验同周双视角、授权、回收、并发与日界线 |

## 运行边界

上海时间的周一到周日为同一周，初次比较上一个完整自然周。卡片在随后的两个自然周有效。服务按邀请固定日期重算，跨周不改题。一张卡可让四位朋友分别与发起人比较，点开不占位，成功接局才占位。已加入的人反复打开同一邀请仍是同一局。发起方可以停用所有有效邀请。重开不清空已经接受的名额。分享不自动向任何人发消息。

一方没有记录就暂不计分，零步是有效记录。平局没有人得分。今天不结算，未来日期单列。只在双方七天完整时显示总步差和最接近的一天，平手日不参与最小胜差筛选。比较对手可能通过差值推算该日及合计步数。小程序不会把第三位玩家的身份或比分带进分享卡片。已结束的周赛可以约本周，单方选择可以取消，双方同意才开局。任意一方打开时更新自己截至昨日的记录。

服务端的 `POST /api/wechat/week` 对应以下操作。每次使用新的微信登录凭证。客户端不能用自报步数代替授权数据。

| 操作 | 用途 |
| --- | --- |
| peek、home | 看邀请有效期与对手代号、取回自己的既有状态。无需读取微信运动 |
| sync、join、vote | 同步、接受邀请、同意续局。由服务端完成登录校验、解密、校验 AppID 与时间，一次事务写入 |
| cancel、revoke、enable | 撤回尚未被同意的再约，停用卡片，重新开启本周报的邀请 |
| issue、disconnect、erase | 发出或撤回个人 Agent 连接码，删除用于该微信账号的记录、授权和双人对局 |

点「管理我的数据」可单独授权个人 Agent。连接码 10 分钟内一次有效。Agent 领取后只能看上周与本周的双方比分、对手代号及昨日胜负，不能拿步数或代为参赛。有效期到本周之后的周一结束。调度与消息投递需要用户自己的 Agent 实际支持，见[接入约定](../skills/yipai/SKILL.md)。手动撤回马上生效。授权码和访问令牌只保存摘要。

## 真实微信联调

1. 用独立测试环境配置微信小程序 AppID、服务类目、隐私保护指引和 HTTPS request 合法域名。在 `wechat/miniprogram/config.js` 设置相同的 liveAppId 和服务地址。没有匹配值时保持离线模式。测试号、本机项目文件、密钥和微信身份材料不要提交。
2. 服务器用环境变量 YIPAI_WX_APPID 和 YIPAI_WX_SECRET 提供对应凭据。前端没有 AppSecret。原有 systemd 模板限制为本地网络，直接部署该模板无法请求微信。上线需在允许向 api.weixin.qq.com 发起 HTTPS 登录请求的受控运行环境部署，保持其他服务的隔离策略。生产只让受信任的 HTTPS 代理访问服务端口。不要记录请求正文、会话密钥、授权头或带密钥的请求地址。
3. 微信数据保存在 YIPAI_DATA 下单独的 wechat.sqlite，不进入现有 play.sqlite 备份。保留本周和前三周，访问时及每小时清理逾期记录。微信接口返回 31 天，只取相应比赛周已经结束的日期。首次授权后，用户再次进入小程序时才会更新步数。Agent 的定时任务只查已有记录。
4. 用两台已授权的手机验证不同网络下的接局、首次拒绝与恢复、再邀第三人、从旧卡跨周打开、满员和删除。确认旧卡失效、删除后双方都看不到对局。用测试 Agent 验证一次领取、只读、真实送达和撤销。完成之前不要将演示数据当作真人记录或提交发布。

依据为微信的[微信运动接口](https://developers.weixin.qq.com/miniprogram/dev/api/open-api/werun/wx.getWeRunData.html)、[小程序登录](https://developers.weixin.qq.com/miniprogram/dev/api/open-api/login/wx.login.html)、[服务端登录校验](https://developers.weixin.qq.com/miniprogram/dev/server/API/user-login/api_code2session.html)、[数据校验](https://developers.weixin.qq.com/miniprogram/dev/framework/open-ability/signature.html)和[隐私协议开发指引](https://developers.weixin.qq.com/miniprogram/dev/framework/user-privacy/PrivacyAuthorize.html)。

## 真人验证

请没看过这个产品的两个人试。同意前能否说清和谁比、比哪周、别人会看到什么。揭晓后能否在五秒内说对赢家和原因。记录打开邀请到出现比分的时间与中途退出位置。再看一周内，首次接局者有多少人让一位新朋友也拿到自己的比分。分母是首次接局且看过结果的去重人数。另看双方主动续约且次周回来的人数，排除 Agent 请求。没有真人样本时，以上指标都空着。

## 私聊邀请与公众号

[Signal](https://support.signal.org/hc/en-us/articles/360051086971-Group-Link-or-QR-code) 把二维码、可重置的链接和加入审批结合起来。[matrix.to](https://github.com/matrix-org/matrix.to/blob/main/README.md) 用片段定位对象，先预览再跳转。一拍的好友卡可收回，接收方只看到分享者的昵称及双方关系。卡片不直接建立好友关系，收回后服务端会重新校验尚未发出的申请。私密卡片和房间码不放到文章中。网页用浏览器身份，原生小程序用独立身份，不能把两个设备的昵称当作同一个人。

公众号只放 `/mini.html#play=number`，读者明确选牌才在同一事务里建房并落子。原生大厅的[微信转发](https://developers.weixin.qq.com/miniprogram/dev/reference/api/Page)只生成自己的好友卡或房主的邀请。测试号不启用联网大厅。浏览器可用 `node scripts/direct-check.mjs` 以两个临时身份验证，只有明确指定 `--live` 才会访问正式站。公开链接只含游戏名。好友卡或连接码所在的 URL 仅限本人指定的私聊。

### 接邀请时少点一次

[Lichess](https://github.com/lichess-org/lila/blob/master/ui/challenge/src/view.ts) 允许直接接受普通挑战，遇到附加规则则先看详情。一拍只在内置「别撞号」的有效邀请里给出三张牌。房主、规则、昵称和可见范围都在牌前。选一张就加入并出牌，也能先加入稍后再选。自定义游戏和已经揭晓的盲选局保留原来的加入步骤。

`join-number` 核对邀请、房间和局号，再在同一事务内更新昵称、加入、出牌。沿用 [boardgame.io](https://github.com/boardgameio/boardgame.io/blob/main/docs/documentation/secret-state.md) 按玩家返回可见信息的思路，预览只带公开选项和局号。换局要重新选，重试不能改牌。回归用 `node scripts/hall-round-check.mjs`。

房主单独等待时可以点「复制给 Muse」。把邀请语粘贴到自己的 Muse 私聊，确认收件人后交给 Muse Network 私发。网页只确认复制成功，送达要看对方的动态。链接保留井号后的房间码，不含手牌。回到同一个浏览器再点原邀请，可以继续本局。接受一拍好友后，双方的结果页都显示好友状态。「此前的对局」排除本局，「本房交手」包括刚结束的这局。
