// UI extensions return a cleanup function when they own pointer or document listeners.
// Result renderers interpolate only escaped names and validated scalar values.
import { isGuess } from '../shared/registry.mjs';
import { renderDial, clockResult } from './clock.mjs';
import { renderGuess, guessResult } from './guess.mjs';
import { renderSteps, stepsResult } from './steps.mjs';

const games = {
  clock: {
    play: ({ root, game, finish, targetMs }) =>
      renderDial(root, game, finish, targetMs),
    receipt: ({ game, ordered, nick, shared }) =>
      clockResult(game, ordered, nick, shared),
  },
  know: {
    play: ({ root, game, params, finish, opponent }) =>
      renderGuess(root, game, params, finish, opponent),
    receipt: ({ room, uid, nick, shared }) =>
      guessResult(room, uid, nick, shared),
  },
  steps: {
    play: ({ root, game, params, finish, opponent, previous }) =>
      renderSteps(root, game, params, finish, opponent, previous),
    receipt: ({ game, room, ordered, nick, shared }) =>
      stepsResult(game, ordered, nick, shared, room.params.day),
  },
};
export function interaction(game) {
  if (game.kind === 'know' && !isGuess(game)) return null; // v1 simultaneous guessing
  return games[game.kind] ?? null;
}
