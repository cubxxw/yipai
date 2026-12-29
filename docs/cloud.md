# 部署云端一拍

[线上版](https://yipai.roamorrow.com/)使用一台持续运行的主机。比赛、好友和站内战报共享一个 SQLite 数据库。本机版与云端版的数据彼此独立。服务在浏览器退出后继续调度。

## 房间大厅

在构建机运行 `npm ci`、`npm run build`。将 `dist/wechat/web/` 下的 `mini.html` 和它引用的版本脚本一起打入发布包，保留目录结构。服务器还需要 `wechat/package.json` 和 `wechat/miniprogram/utils/week.js`。如需额外提供独立的步数示例，安装 Chrome 并执行 `npm run mini:web`，一起带上 `week.html` 和对应脚本。无需向服务器上传小程序本机项目文件、账号材料或编译器。本机和云端在检测到大厅产物后，访问根路径都会进入大厅。`/#/` 和已有的比赛邀请链接仍可使用。不含大厅产物的安装保留比赛首页。

## 启动

使用 Node.js 22.18 或更新版本。在独立目录安装依赖并打包。生产进程只需运行时依赖。构建机需要 tar，随站点带上 `npm run build` 生成的 `dist/yipai-mcp.tgz`。此包只含个人客户端用到的文件，发布前实测从官网下载、解压、安装依赖并启动。下面的地址需要换成自己控制的域名。

```sh
npm ci
npm run build
export YIPAI_ORIGIN=https://play.example.org
export YIPAI_DATA=/var/lib/yipai
export PORT=18571
export TZ=Asia/Shanghai
node server.mjs
```

服务监听回环地址。配置同机的 [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/local-management/create-local-tunnel/)，只把选定域名映射到 `http://127.0.0.1:18571`，最后一条规则返回 404。若使用其他代理，请保留公网 Host，覆盖 X-Forwarded-Proto，清除客户端传入的 CF-Connecting-IP 并填入可信来源地址。网站需要 HTTPS。不要在代理缓存 HTML、接口响应或访客 Cookie。公网域名必须和 YIPAI_ORIGIN 完全一致，末尾不带斜杠。

未设置 YIPAI_ORIGIN 时，程序启动本机版。禁止把本机版反向代理到公网。本机版可以调用创作者电脑的 Codex。云端不开放该能力，Agent 通过玩家各自配对的 [MCP 客户端](agents.md)接入。

## 常驻、更新与恢复

[服务模板](../ops/yipai.service)使用无登录权限的 yipai 用户，通过 /etc/yipai/app.env 读取域名、端口和时区。数据库归该用户所有。代码和运行时由管理员维护，位于 /opt/yipai/current 和 /opt/yipai/runtime。current 指向完整的版本目录，需保留服务入口 `server.mjs` 和 `agent.mjs`，打包时带上 `lib/`、`wechat/package.json`、`wechat/miniprogram/utils/week.js` 与 `public/` 源文件及 `dist/` 构建产物。部署包还要包含 `ops/` 运维文件和 `skills/yipai/` 技能，以及包清单和运行时依赖。

[隧道模板](../ops/yipai-tunnel.service)用独立的 yipai-tunnel 用户。请将仅供这一条隧道使用的配置和凭据放在 /etc/yipai/tunnel.yml 与 /etc/yipai/tunnel.json，通过 systemd LoadCredential 交给进程。模板中的可执行文件名为 node 和 cloudflared。

部署前用临时数据库跑通创建、加入和报分，校验运行文件，再备份当前数据。把 current 切换到新目录后重启应用。检查公网 /healthz，确认两台设备能加入同一场比赛。若服务启动失败、邀请失效或排名不一致，先切回已验证的前一版，保留当前数据库。需要恢复数据时先停写，保留原库和 WAL，在新目录验证备份并确认恢复时间，切勿覆盖活跃库。

[定时器](../ops/yipai-backup.timer)每天北京时间 03:20 触发[在线备份](../ops/backup.py)。备份保存在 /var/backups/yipai，最近 14 份留在原主机。备份含个人记录，应限制读取并另行配置异地容灾。单台主机停机时没有热备接管。重启后会补发错过的赛果。

### 网页会话升级

升级前保留完整备份并验证恢复。新版在同一个数据库增加 player_sessions 和 device_logins 两张表。用户第一次带旧网页 Cookie 访问时，在事务里把旧摘要迁到会话表，沿用玩家 ID。升级后仅回退到支持新会话表的构建。直接换回只认旧身份列的服务会让已迁移用户看到新访客。先在隔离副本验证，不要覆盖活跃数据库。

检查新版时，以两个独立浏览器分别打开同一部署的大厅。登录后关掉再打开第二个浏览器，确认仍能回到原房间。用第三个玩家参赛确认名次，再移除第二个浏览器。只允许网页在 HTTPS 云端或本机回环地址管理设备。没有配置域名的局域网访客不开放账号管理。

## 数据边界

浏览器通过[仅限当前主机的 Cookie](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie)记住访客身份。找回码只显示一次，存储摘要。重新生成将替换旧码，使用后原账号的所有网页会话和待确认登录都会失效。不要将找回码当作好友码。更换浏览器不会自动撤销已配对的个人 Agent，使用者可以在「我的 Agent」中断开。

一拍仅需每天的总数。名次、成绩与战报保存在部署者的数据库里，部署者有管理权限。了解[每日赛的可见范围](architecture.md)后再邀请朋友。公开链接只展示比赛概况，确认加入后才能看排名。停用邀请链接能阻止后来者通过该链接加入，已加入的成员仍保留席位。

微信入口默认不连接真实账号。启用条件、独立存储和 HTTPS 出站要求见[小程序工程说明](wechat-mini.md)。

## 双人玩法与个人 Agent 的发布验收

从实际发布的工作目录运行 `node scripts/release-play-check.mjs --live`。这条命令直接检查一拍官网。它会比较网站和本地 `dist/yipai-mcp.tgz` 的哈希，验证一致才解压。使用构建时保存的客户端包，重打包的文件时间可能改变哈希。验收机需有 Chrome、ffmpeg、npm 和 tar。

脚本用两个全新的浏览器身份和独立的临时配对目录，邀请只在这两个测试身份之间发送。它检查所有玩法预览、授权后推荐、拟邀、代邀、撤销与重试，接着用两个 MCP 客户端交卷。返片只上传现场生成的静音测试图。收尾核对房间关闭、邀请清空、好友解除与配对撤销。访客记录和已结束对局仍可能留在数据库。测试邀请和自动答题不计入真人分享或留存。

0.10.0 新增双人委托、邀请计划与直接邀请授权表。升级前备份 play.sqlite 和 wechat.sqlite，在副本上验证版本来回切换和完整性。旧版无法处理新版双人局，如需回退，请保留原数据库和新版代码，恢复服务后再处理未完局。返片仅存在该进程的内存，服务重启后需要重新选片。
