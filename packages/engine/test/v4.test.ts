import assert from 'node:assert/strict';
import test from 'node:test';
import { STRATEGIES, playNew } from '../scripts/bots.ts';
import { eventCandidates } from '../src/events.ts';
import { applyAction, createGame, currentDecision, previewDecision } from '../src/game.ts';
import { replay } from '../src/log.ts';
import { DYNAMIC_DAYS, EVENT_POOL, FIXED_DECISIONS, RULE_FEATURES, eventCard } from '../src/tables.ts';
import type { EventId, GameState, Rules } from '../src/types.ts';
import { playScripted } from './play.ts';

const TEAMS = [
  ['mira', 'blaze'],
  ['atlas', 'juno'],
  ['rex', 'nova'],
  ['lex', 'pip'],
  ['forge', 'mira'],
] as const;

/** 每个关键决策日抽到的事件：取日志里每次拍板之前的那张决策卡。 */
function events(game: GameState): Map<number, EventId> {
  const found = new Map<number, EventId>();
  for (const [index, entry] of game.log.entries()) {
    if (entry.type !== 'decide') continue;
    const view = currentDecision(replay(game.seed, game.log.slice(0, index), game.rules))!;
    if (view.source.kind === 'fixed') found.set(entry.day, view.source.event);
  }
  return found;
}

const games = TEAMS.flatMap((team) => [0, 1, 2, 3].map((n) => playNew(n * 101 + team.length, 'v4', STRATEGIES.sensible(n), team)));

test('v4：D1 产品定位、D7 定价是固定锚点，其余 8 个决策日抽牌；同一局不重复', () => {
  assert.equal(games.length, 20);
  for (const game of games) {
    const drawn = events(game);
    assert.equal(drawn.get(1), 'positioning');
    assert.equal(drawn.get(7), 'pricing');
    const dynamic = DYNAMIC_DAYS.map((day) => drawn.get(day)).filter((event) => event !== undefined);
    assert.equal(new Set(dynamic).size, dynamic.length, `种子 ${game.seed} 抽到了重复事件 ${dynamic}`);
    assert.deepEqual(game.drawnEvents?.slice(0, dynamic.length), dynamic, 'drawnEvents 按抽牌顺序记录');
  }
});

test('v4：20 局（5 组开局阵容 × 4 个种子）的事件组合差异显著，员工专属和经营态势事件都会出现', () => {
  const sequences = new Set(games.map((game) => DYNAMIC_DAYS.map((day) => events(game).get(day)).join(',')));
  assert.ok(sequences.size >= 18, `只有 ${sequences.size} 种组合`);
  const seen = new Set(games.flatMap((game) => game.drawnEvents ?? []));
  assert.ok(seen.size >= 18, `24 张动态事件里只出现了 ${seen.size} 张`);
  const categories = new Set([...seen].map((event) => eventCard(event)!.category));
  assert.deepEqual([...categories].sort(), ['core', 'role', 'state']);
  for (const team of TEAMS) {
    const ownRoles = games.filter((game) => game.log.slice(0, 2).every((entry, index) => entry.type === 'hire' && entry.staffId === team[index]));
    const roles = new Set(ownRoles.flatMap((game) => (game.drawnEvents ?? []).map((event) => eventCard(event)!.triggerRole).filter(Boolean)));
    assert.ok(roles.size > 0, `${team.join('+')} 的 4 局没有抽到任何员工专属事件`);
  }
});

test('v4 抽牌规则：员工专属事件只在对应岗位在职时出现；阶段窗口和定价前的限制；兜底不重复', () => {
  for (const game of games) {
    for (const [index, entry] of game.log.entries()) {
      if (entry.type !== 'decide') continue;
      const before = replay(game.seed, game.log.slice(0, index), game.rules);
      const view = currentDecision(before)!;
      if (view.source.kind !== 'fixed' || !DYNAMIC_DAYS.includes(view.day)) continue;
      const card = eventCard(view.source.event)!;
      assert.equal(view.category, card.category);
      assert.equal(view.triggerRole, card.triggerRole);
      if (card.triggerRole) assert.ok(before.staff.some((employee) => employee.profile.role === card.triggerRole), `${card.event} 没有对应岗位`);
    }
  }
  const atDay4 = new Set(games.map((game) => events(game).get(4)));
  for (const event of atDay4) {
    const card = eventCard(event!)!;
    assert.ok(card.window[0] <= 4, `${event} 不该出现在 D4`);
    assert.ok(!card.options.some((option) => option.effects.some((effect) => ['mrr', 'paidUsers', 'priceRaise'].includes(effect.kind))), `${event} 要定价后才能结算`);
  }
  assert.equal(eventCard('acquireRival')!.window[0], 16, '收购不会在早期出现');
  assert.deepEqual(eventCard('finale')!.window, [28, 28]);

  // 事件池抽空：窗口里没有可抽的牌时，在没出现过的经典核心事件里兜底。
  const exhausted = createGame(1, 'v4');
  exhausted.drawnEvents = EVENT_POOL.filter((card) => card.event !== 'complaints').map((card) => card.event);
  exhausted.price = 29;
  assert.deepEqual(
    eventCandidates(exhausted, 28).map((card) => card.event),
    ['complaints'],
  );
});

test('v4 决策卡视图：类别和触发岗位；D1、v1~v3 是经典核心事件，突发危机没有这两个字段', () => {
  const game = games.find((item) => (item.drawnEvents ?? []).some((event) => eventCard(event)!.category === 'role'))!;
  const roleDay = [...events(game)].find(([, event]) => eventCard(event)?.category === 'role')!;
  const index = game.log.findIndex((entry) => entry.type === 'decide' && entry.day === roleDay[0]);
  const view = currentDecision(replay(game.seed, game.log.slice(0, index), 'v4'))!;
  assert.equal(view.category, 'role');
  assert.equal(view.triggerRole, eventCard(roleDay[1])!.triggerRole);

  for (const rules of ['v1', 'v2', 'v3', 'v4'] as Rules[]) {
    let state = createGame(5, rules);
    for (const staffId of ['mira', 'blaze']) state = applyAction(state, { type: 'hire', staffId });
    const first = currentDecision(state)!;
    assert.deepEqual([first.source, first.category, first.triggerRole], [{ kind: 'fixed', event: 'positioning' }, 'core', null], rules);
    assert.equal('drawnEvents' in state, rules === 'v4', 'v1~v3 的状态里没有 drawnEvents，旧存档的 JSON 不变');
  }
  const crisis = games
    .flatMap((item) => item.log.flatMap((entry, i) => (entry.type === 'decideCrisis' ? [currentDecision(replay(item.seed, item.log.slice(0, i), 'v4'))!] : [])))
    .at(0);
  assert.ok(crisis, '20 局里至少有 1 次突发危机');
  assert.equal('category' in crisis, false);
});

test('v4 冲击跟着事件走：抽到竞品突袭的那天才有流失、获客冲击；没抽到时 D19 没有冲击', () => {
  const shockOn = (game: GameState, day: number) => {
    const index = game.log.findIndex((entry) => entry.day === day);
    // Lex 在职时冲击减半：流失倍率 1.4 变 1.2。
    return replay(game.seed, game.log.slice(0, index), 'v4').modifiers.some((modifier) => modifier.kind === 'churn' && modifier.value > 1.1 && modifier.until === day + 5);
  };
  const competitor = games.flatMap((game) => [...events(game)].filter(([, event]) => event === 'competitor').map(([day]) => ({ game, day })));
  assert.ok(competitor.length > 0);
  for (const { game, day } of competitor) assert.ok(shockOn(game, day), `种子 ${game.seed} D${day}`);
  const quiet = games.filter((game) => events(game).get(19) !== 'competitor');
  assert.ok(quiet.length > 0);
  for (const game of quiet) assert.ok(!shockOn(game, 19), `种子 ${game.seed} D19 不该有竞品冲击`);
});

test('v4 确定性：完整操作日志重放逐字段相等；同一种子同一阵容两次抽牌相同；预判和到那天的决策卡一致', () => {
  for (const game of games) assert.deepEqual(replay(game.seed, game.log, 'v4'), game);
  const again = TEAMS.flatMap((team) => [0, 1, 2, 3].map((n) => playNew(n * 101 + team.length, 'v4', STRATEGIES.sensible(n), team)));
  assert.deepEqual(
    again.map((game) => game.drawnEvents),
    games.map((game) => game.drawnEvents),
  );

  let matched = 0;
  for (const game of games) {
    const index = game.log.findIndex((entry) => entry.type === 'decide' && entry.day === 1);
    const opened = replay(game.seed, game.log.slice(0, index + 1), 'v4');
    const preview = previewDecision(opened, 4)!;
    const before = JSON.stringify(opened);
    previewDecision(opened, 4);
    assert.equal(JSON.stringify(opened), before, '预判不改原状态');
    const arrived = game.log.findIndex((entry) => entry.day === 4 && entry.type === 'decide');
    const actual = currentDecision(replay(game.seed, game.log.slice(0, arrived), 'v4'))!;
    if (JSON.stringify(preview.source) === JSON.stringify(actual.source)) {
      matched += 1;
      assert.deepEqual(
        preview.options.map((option) => option.speaker),
        actual.options.map((option) => option.speaker),
      );
    }
  }
  assert.ok(matched >= 16, `D1 之后预判 D4 只对了 ${matched}/20 局（D2、D3 没有招人，只有指标跨过门槛时才会变）`);
  assert.equal(previewDecision(games[0]!, 5), null, '不是关键决策日');
});

test('v4 平衡：300 局理性策略和 300 局随机策略的结局分布与 v3 的验收门同档', () => {
  const share = (rules: Rules, strategy: 'sensible' | 'random') => {
    const codes = Array.from({ length: 300 }, (_, seed) => playNew(seed, rules, STRATEGIES[strategy](seed)).ending!.code);
    const pct = (test: (code: string) => boolean) => (100 * codes.filter(test).length) / codes.length;
    return { aPlus: pct((code) => code === 'A' || code === 'S'), bankrupt: pct((code) => code === 'F1'), f3: pct((code) => code === 'F3') };
  };
  const sensible = share('v4', 'sensible');
  assert.ok(sensible.aPlus >= 35 && sensible.aPlus <= 80, `理性策略 A 级及以上 ${sensible.aPlus}%`);
  assert.ok(sensible.bankrupt <= 5 && sensible.f3 <= 2, `理性策略破产 ${sensible.bankrupt}%，F3 ${sensible.f3}%`);
  const random = share('v4', 'random');
  assert.ok(random.aPlus >= 3 && random.aPlus <= 25, `随机策略 A 级及以上 ${random.aPlus}%`);
  assert.ok(random.bankrupt <= 15, `随机策略破产 ${random.bankrupt}%`);
});

test('v1~v3 行为不变：同一脚本玩家的终局与动态事件无关；v4 的每日扰动与 v3 用同一条随机数流', () => {
  for (const rules of ['v1', 'v2', 'v3'] as Rules[]) {
    assert.equal(RULE_FEATURES[rules].dynamicEvents, false);
    const game = playScripted(7, rules);
    assert.deepEqual(
      [...events(game).values()],
      FIXED_DECISIONS.map((decision) => decision.event),
    );
  }
  const v3 = applyAction(applyAction(applyAction(createGame(9, 'v3'), { type: 'hire', staffId: 'mira' }), { type: 'hire', staffId: 'blaze' }), { type: 'decide', option: 'A' });
  const v4 = applyAction(applyAction(applyAction(createGame(9, 'v4'), { type: 'hire', staffId: 'mira' }), { type: 'hire', staffId: 'blaze' }), { type: 'decide', option: 'A' });
  assert.equal(applyAction(v4, { type: 'endDay' }).rng, applyAction(v3, { type: 'endDay' }).rng, '抽牌不消耗对局的 rng');
});
