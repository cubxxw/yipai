import { guide, guestGuide, privateGuide } from './play-guide.mjs';
import {
  links,
  structured,
  publicTools,
  localTools,
  personalTools,
  templates,
  resultLinks,
  errorText,
} from './agent-tools.mjs';

export function registerPlay(server, origin, call, connect) {
  const instructions = call ? privateGuide : guestGuide;
  server.registerResource(
    'play',
    'yipai://play/guide',
    {
      mimeType: 'application/json',
      description: '一拍玩法、人数、开局条件和下一局灵感。只含公开规则。',
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'application/json',
          text: JSON.stringify({
            instructions,
            games: links(guide(), origin).games,
          }),
        },
      ],
    }),
  );

  const tools = connect ? localTools : call ? personalTools : publicTools;
  for (const [action, definition] of tools) {
    server.registerTool('yipai_' + action, definition, async (args) => {
      try {
        const result =
          action === 'connect'
            ? await connect()
            : action === 'templates'
              ? templates()
              : call
                ? await call(action, args)
                : guide(args);
        const data = resultLinks(action, result, origin);
        return {
          structuredContent: structured(action, data),
          content: [{ type: 'text', text: JSON.stringify(data) }],
        };
      } catch (e) {
        return {
          isError: true,
          content: [{ type: 'text', text: errorText(e) }],
        };
      }
    });
  }
}
