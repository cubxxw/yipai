# 一拍的视觉与交互设计

## 下一步，轮到谁？

房主点了 5，看到「1 / 1 已玩」，容易以为这局结束了。其实还没有朋友进房。等小北进了房，「1 / 2 已玩」才有用，旁边写「等小北选牌」。两个人都出完牌后，即使小北退出，结果仍是两个人的。这里用参加本局的人数，避免出现「2 / 1 已玩」。

### 图标与反馈

[Lucide](https://lucide.dev/contribute/icons/design-principles) 用网格统一线宽，允许根据视觉重心调整形状。一拍的锁、时钟和回转箭头沿用圆角线条，旁边保留说明。锁说明谁能看到牌，时钟说明在等谁，回转箭头只给能开下一局的房主。三张牌的纸色、星角和边框完全相同，按下才突出选中的一张。

[Carbon](https://www.carbondesignsystem.com/building-blocks/core/components/button/guidelines) 用主按钮引导动作。朋友进房前，突出「挑战朋友」。平局后，房主优先看到「再来一局」，接局者只需等房主开局。借鉴 [React Aria](https://react-aria.adobe.com/Button) 的提交状态，网络慢时保留所选牌，重试沿用原请求标识。复制成功只写「已复制」，不推断朋友是否收到。

### 结算与分差

[Radix Progress](https://github.com/radix-ui/primitives/blob/main/packages/react/progress/src/progress.tsx) 要求进度有有效分母。房间人数随时会变，揭晓后就收起进度。参考 [boardgame.io](https://github.com/boardgameio/boardgame.io/blob/main/docs/documentation/secret-state.md) 按玩家决定可见内容，服务端在揭晓前只返回自己的牌。迟到的人加入前会看到「从下一局开始」。

双人数字局里，自己固定在左，得分在上，选牌在下。撞号时写清两人选了什么、各得几分，去掉容易被读成分数的名次。和同一位朋友在本房玩完第二局「别撞号」才显示战绩。按服务端名次统计双方可见的已结束对局，含刚结束的这局。不计多人局和自定义游戏。

### 验收

先运行 `node scripts/hall-build.mjs`，再用 `node scripts/hall-round-check.mjs` [复测出牌和复赛](../scripts/hall-round-check.mjs)。用独立浏览器身份在 320 × 568、390 × 844、1280 × 800 下检查 12 个状态。选牌和主按钮要完整留在首屏，页面不能横向溢出。可见按钮的点击区至少 44 × 44 CSS 像素，这是产品标准。[WCAG 2.2 AA 的目标尺寸条款](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)规定的最小尺寸为 24 × 24 CSS 像素，满足间距等条件时有例外。

2026-12-29 对照 0.8.0 与本机改版，各 36 个画面。主操作超出首屏从 2 个降到 0 个。12 个双人结果里，自己的分数在左从 6 个增至 12 个。单人等待显示「1 / 1 已玩」从 3 个降到 0 个。

真人试玩待测。随机给第一次玩的朋友看一个版本，五秒后收起画面，问谁赢了、差几分、下一步谁操作。逐题记录答对人数和总人数，再让对方实际操作，记录第一次点错的位置。复赛率用完成首局的双人房作分母，其中原来两人都在下一局出了牌的房间作分子。事先约定观察时长，排除测试房。没有样本时留空。

## 大厅的八项设计取舍


适用范围为 0.7.0 的大厅、房间、设备管理与同屏玩。以新玩家第一次开局、老玩家接着玩和对手看到落败结果为同一组场景。八个方向分别调研，按玩家能否看清下一步、看懂胜负、顺利复赛来取舍。

| 维度 | 一手参考与取舍 | 在一拍怎么用 |
| --- | --- | --- |
| 色彩 | [Radix 的交互色阶](https://www.radix-ui.com/colors/docs/palette-composition/understanding-the-scale)便于固定按压与选中语义。[Material 色彩方案](https://github.com/material-foundation/material-color-utilities/blob/main/typescript/scheme/scheme_fidelity.ts)能随主色变化，比赛身份需要跨主题稳定。 | 夜蓝底，暖黄标主操作和「你」，落后时也保留。停止计时用珊瑚色。所有未选答案同色，胜负和名次用文字、数字表达。 |
| 图形 | [MUI 图像列表](https://mui.com/material-ui/react-image-list/#title-bar-below-image-standard)允许图题分离。[Dawn 的横幅遮罩](https://github.com/Shopify/dawn/blob/main/assets/section-image-banner.css)便于控制图文反差。 | 复用灯塔、星形和弧线。手机图题分开，桌面只压暗插画底部。每日赛左侧用小图标与深色渐变，露出右侧跑者和列车。箭头表示整卡进入。 |
| 边框和分组 | [Radix 卡片源码](https://github.com/radix-ui/themes/blob/main/packages/radix-ui-themes/src/components/_internal/base-card.css)将轮廓与内容分离。[Carbon Tile](https://carbondesignsystem.com/building-blocks/core/components/tile/guidelines/)区分整卡点击与卡内操作。 | 游戏卡统一亮边，主键有 3px 底沿。静态成绩与设备列表只围一圈，行间用分隔线。个人成绩有左标线。双人数字局并排显示分数和选数。 |
| 极简布局 | [Carbon 网格](https://carbondesignsystem.com/elements/2x-grid/overview/)适合扩展桌面，[WeUI 单元格](https://github.com/Tencent/weui/blob/master/src/style/base/variable/weui-cell.less)照顾窄屏。 | 手机单局一排三张，每日赛两列。820px 起每日赛四列，主体最宽 1104px。320px 留 16px 页边。成绩比分先于选择详情。 |
| 渐进展示 | [GOV.UK Details](https://design-system.service.gov.uk/components/details/)适合次要信息，[React Aria Disclosure](https://react-aria.adobe.com/Disclosure)说明如何让外层控制展开状态。 | 回访时保留主入口、全部待处理邀请和最近一个其他房间。更早的房间多点一次展开。刷新保留展开状态，按钮固定在标题行。 |
| 按压 | [React Aria usePress](https://react-aria.adobe.com/usePress)区分输入方式，[Material Web Ripple](https://github.com/material-components/material-web/blob/main/ripple/internal/ripple.ts)处理触点与滚动取消。 | 主键下沉 2px，Web 从触点泛光，滚动即取消。空格松开才执行，回车长按不重复。计时键直接响应，提交中的重复操作无效。 |
| 动画 | [Motion](https://motion.dev/docs/animate)可主动控制播放与取消。[AutoAnimate](https://auto-animate.formkit.com/)适合稳定列表，一拍 Web 重建页面时会出现大量无关的节点变动。 | 使用[原生动画](https://developer.mozilla.org/en-US/docs/Web/API/Web_Animations_API/Using_the_Web_Animations_API)，切页 160ms。同一位参与者、同一房间与局号从未揭晓转为揭晓才播放，成绩同时出现。计时中无节拍，刷新旧成绩无重播。 |
| 三维层次 | [Vanilla Tilt](https://github.com/micku7zu/vanilla-tilt.js/blob/master/src/vanilla-tilt.js)逐帧更新倾角，[Svelte 卡片反光实现](https://github.com/simeydotme/pokemon-cards-css/blob/main/src/lib/components/Card.svelte)把反光和旋转分开。 | 仅鼠标悬停单局卡使用 900px 透视，上下最多 3°、左右 4°。每日赛与题面固定。触屏不读陀螺仪。减少动态时关闭倾斜、位移、触点泛光和揭晓运动。 |

### 如何复查

- 在装有微信开发者工具的机器运行 `npm run mini:web`，保留生成页面和同一版脚本。微信共用样式与按下态，跟手透视、触点光效、键盘与转场由 Web 适配层提供。
- `node scripts/hall-motion-check.mjs` 用隔离的临时数据库和两个浏览器上下文，交换最后提交方，核对胜负、平局、刷新和减少动态。另用八个历史房间和三个邀请的界面样本核对展开状态、焦点与邀请可达性。
- `node scripts/party-check.mjs` 检查三人、计时、自定义题、比赛日榜与回访。`node scripts/login-check.mjs` 检查两人比赛、设备授权、重开浏览器、撤销与找回。禁止将邀请凭证、登录材料或真实运动数据录入示例。
