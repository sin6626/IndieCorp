import { applyAction, createGame, currentDecision, derived } from '../src/index.ts';
import type { GameState, Rules } from '../src/index.ts';
import { OFFICIAL_STAFF } from '../src/tables.ts';

/** 确定性的脚本玩家：决策按日期轮换选项，有空工位且现金够就按表格顺序雇人，每阶段私聊心情最低的员工一次。 */
export function playScripted(seed: number, rules: Rules, team: readonly string[] = ['mira', 'blaze']): GameState {
  let state = createGame(seed, rules);
  for (const staffId of team) state = applyAction(state, { type: 'hire', staffId });
  while (state.phase !== 'over') {
    if (state.phase === 'decision') {
      const decision = currentDecision(state);
      if (!decision) throw new Error('决策阶段缺少决策');
      if (decision.awaitingLayoffTarget) {
        state = applyAction(state, { type: 'layoff', staffId: state.staff[0]!.profile.id });
        continue;
      }
      const choices = decision.options.filter((option) => !option.disabled);
      const option = choices[(state.day + seed) % choices.length]!.id;
      state = applyAction(state, { type: decision.source.kind === 'fixed' ? 'decide' : 'decideCrisis', option });
    } else if (state.phase === 'ultimatum') {
      state = applyAction(state, { type: 'ultimatum', staffId: state.ultimatumQueue[0]!, choice: 'raise' });
    } else {
      for (const profile of OFFICIAL_STAFF) {
        const employed = state.staff.some((e) => e.profile.id === profile.id) || state.departed.includes(profile.id);
        if (employed || state.staff.length >= state.seatCap || state.cash < profile.dailyRate + 500) continue;
        state = applyAction(state, { type: 'hire', staffId: profile.id });
      }
      if (derived(state).chatsLeft > 0 && state.day % 2 === 0) {
        const lowest = [...state.staff].sort((a, b) => a.mood - b.mood)[0]!;
        state = applyAction(state, { type: 'chatAnswered', staffId: lowest.profile.id });
      }
      state = applyAction(state, { type: 'endDay' });
    }
  }
  return state;
}

/** 开局后停在 D1 决策阶段的对局。 */
export function founded(rules: Rules, team: readonly string[] = ['mira', 'blaze'], seed = 0): GameState {
  let state = createGame(seed, rules);
  for (const staffId of team) state = applyAction(state, { type: 'hire', staffId });
  return state;
}

/** D1 选完 A 之后的营业阶段。 */
export function opened(rules: Rules, team: readonly string[] = ['mira', 'blaze'], seed = 0): GameState {
  return applyAction(founded(rules, team, seed), { type: 'decide', option: 'A' });
}
