import { sports } from '../public/shared/competition.mjs';
import { requireOK as ok } from '../public/shared/rules.mjs';

export function agentSports(leagues, quick) {
  return (agent, action, b) => {
    const { uid } = agent;
    const social = leagues.social(uid, agent);
    switch (action) {
      case 'sync':
        return leagues.auto.sync(agent, b);
      case 'ack':
        return leagues.auto.ack(agent, b);
      case 'arena': {
        const { live, clock, archive } = leagues.home(uid, agent);
        return {
          me: uid,
          clock,
          sports,
          competitions: live,
          archive,
          social,
          ...(social
            ? {
                friends: leagues.friends(uid),
                ...quick(uid),
                untracked: leagues
                  .home(uid)
                  .live.filter((x) => !x.tracking)
                  .map(({ id, spec, count }) => ({
                    id,
                    title: spec.title,
                    count,
                    open: '#/race/' + id,
                  })),
              }
            : {}),
          reports: leagues.reporter.list(uid, agent).filter((x) => !x.seen),
        };
      }
      case 'start': {
        ok(social, '请在战报页开启好友与游戏授权', 403);
        const { id } = leagues.create(uid, { mode: 'wins', ...b }, agent);
        return {
          id,
          open: '#/race/' + id,
          action:
            '请本人打开比赛确认邀请与本场委托。两人起赛，按比赛时区比七天。',
        };
      }
      case 'standings':
        return leagues.detail(b.id, uid, agent);
      case 'log':
        return leagues.record(uid, b, agent);
      case 'schedule': {
        const m = leagues.requireSeat(b.id, uid, agent, true);
        ok(!leagues.find(b.id).closed, '比赛已结束');
        return leagues.reporter.schedule(m, b);
      }
      case 'brief':
        return leagues.reporter.annotate(agent, b);
      case 'reports':
        return {
          clock: leagues.clock(),
          items: leagues.reporter
            .list(uid, agent)
            .filter((x) => !b.id || b.id === x.contest),
        };
      default:
        ok(false, '没有这项 Agent 操作', 404);
    }
  };
}
