import './table-library.mjs';
import { existsSync, copyFileSync } from 'node:fs';
if (!existsSync('wechat/project.config.json'))
  copyFileSync(
    'wechat/project.config.example.json',
    'wechat/project.config.json',
  );
console.log(
  '用微信开发者工具导入 wechat，选择「测试号」和「不使用云服务」。测试号可同屏玩。联网房间需要配置一拍的 AppID 和请求域名。',
);
