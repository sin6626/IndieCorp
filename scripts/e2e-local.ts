/**
 * 本机端到端（R13）：用网页的 core 层打一局到结束，所有请求走真实 HTTP、SSE 和本机 uAgent 往返。
 *
 * 先在 services/agents 启动本地模拟编排服务：
 *   INDICORP_LOCAL_SIM_INFERENCE=1 uv run python -m indiecorp.main
 * 再在仓库根目录运行：
 *   node --experimental-eventsource scripts/e2e-local.ts
 *
 * 编排服务地址默认 http://127.0.0.1:8000，可用 INDICORP_E2E_API 改。按当前规则（v3）开局，人事摊牌先等离职信再按策略选，决策用引擎批量模拟的 expert 策略，
 * 每阶段私聊 1 次。通过条件：打到 D30、10 个固定决策日加危机日的资产全部到达且来源都是 local-sim、0 次「发言未送达」、
 * 结局后 20 秒内收到复盘官复盘且导出收录了这一章、导出的「团队变动」里每位员工都带人才市场给出的 agent1q 地址，否则以 1 退出。
 */

import { AgentFlows, Api, GameController, GameSession, Market, ROAST_ID, entryId, exportMarkdown, staffName, translate, vaultEntries } from '../apps/web/src/core/index.ts';
import type { AiEntry, Lang, MessageKey } from '../apps/web/src/core/index.ts';
import { STRATEGIES } from '../packages/engine/scripts/bots.ts';
import { OFFICIAL_STAFF } from '../packages/engine/src/index.ts';
import type { GameState } from '../packages/engine/src/index.ts';

const API = process.env.INDICORP_E2E_API ?? 'http://127.0.0.1:8000';
const LANG: Lang = 'zh';
const WAIT_MS = 90_000;
/** PRD 19 v2：结局后 20 秒内复盘到达。 */
const ROAST_MS = 20_000;
const TEAM = ['mira', 'blaze'];
const IDEA = {
  name: translate(LANG, 'content.presets.relayPost.name'),
  oneLiner: translate(LANG, 'content.presets.relayPost.oneLiner'),
  targetUsers: translate(LANG, 'content.presets.relayPost.targetUsers'),
};

if (typeof EventSource !== 'function') {
  console.error('需要 Node 的全局 EventSource：node --experimental-eventsource scripts/e2e-local.ts');
  process.exit(2);
}

const settled = (entry: AiEntry | undefined) => entry !== undefined && entry.status !== 'pending';
const describe = (entry: AiEntry) =>
  entry.status === 'arrived'
    ? `${entry.meta?.inferenceSource} ${entry.meta?.latencyMs}ms ${entry.requestId}`
    : `${entry.status}${entry.statusKey ? `（${translate(LANG, `content.status.${entry.statusKey}` as MessageKey)}）` : ''} ${entry.requestId ?? ''}`;

async function waitFor(what: string, done: () => boolean): Promise<void> {
  const deadline = Date.now() + WAIT_MS;
  while (!done()) {
    if (Date.now() > deadline) throw new Error(`等待超时：${what}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** 有空工位且雇完后现金还够 12 天日费率时，按官方档案顺序扩招。 */
function hire(controller: GameController): void {
  for (const profile of OFFICIAL_STAFF) {
    const { state } = controller.getSnapshot();
    if (state.staff.length >= state.seatCap) return;
    if (state.staff.some((employee) => employee.profile.id === profile.id) || state.departed.includes(profile.id)) continue;
    if (state.cash < profile.dailyRate * 12) continue;
    controller.act({ type: 'hire', staffId: profile.id });
    console.log(`  D${state.day} 雇佣 ${staffName(profile.id)}`);
  }
}

const lowestMood = (state: GameState) => [...state.staff].filter((employee) => !employee.offline).sort((a, b) => a.mood - b.mood)[0];

async function main(): Promise<number> {
  const api = new Api({ base: API, fetch: (input, init) => fetch(input, init) });
  const session = new GameSession({ api, openEvents: (url) => new EventSource(url) });
  const flows = new AgentFlows({ session, lang: () => LANG, idea: IDEA });
  let controller: GameController | null = null;
  try {
    const market = await new Market(api).load();
    if (market.status !== 'ready') throw new Error(`人才市场读取失败，确认编排服务已在 ${API} 启动`);
    console.log(`人才市场：${Object.values(market.agents).map((agent) => `${agent.id} ${agent.address.slice(0, 10)}…${agent.address.slice(-4)}`).join('，')}`);

    // 首次面试时签发会话。
    flows.interview('atlas', translate(LANG, 'content.interview.firstWeek', { product: IDEA.name }));
    await waitFor('面试回答', () => settled(flows.getSnapshot().interviews[0]));
    console.log(`面试 Atlas：${describe(flows.getSnapshot().interviews[0]!)}`);

    const { seed, sessionId } = await session.start();
    if (sessionId === null) throw new Error(`签发会话失败（${session.getSnapshot().statusKey}），确认编排服务已在 ${API} 启动`);
    console.log(`开局：会话 ${sessionId}，种子 ${seed}，阵容 ${TEAM.map((id) => staffName(id)).join(' + ')}`);

    const game = GameController.create({ seed, sessionId, idea: IDEA, team: TEAM }, { scheduler: { now: () => Date.now(), setInterval: () => null, clearInterval: () => {} } });
    controller = game;
    flows.attach(game);
    const bot = STRATEGIES.expert(seed);
    const entry = (id: string) => game.getSnapshot().texts.find((item) => item.id === id);
    let chattedStage = 0;

    while (game.getSnapshot().state.phase !== 'over') {
      const { state, decision, derived, ultimatum } = game.getSnapshot();
      if (ultimatum) {
        const letterId = entryId.resignation(state.day, ultimatum.staffId);
        await waitFor(`D${state.day} ${ultimatum.staffId} 的离职信`, () => settled(entry(letterId)));
        const choice = bot.ultimatum(state, ultimatum.staffId);
        game.resolveUltimatum(choice);
        console.log(`D${state.day} 人事摊牌 ${staffName(ultimatum.staffId)}：${choice}，离职信 ${describe(entry(letterId)!)}`);
        continue;
      }
      if (decision?.awaitingLayoffTarget) {
        const target = lowestMood(state)!.profile.id;
        game.act({ type: 'layoff', staffId: target });
        console.log(`  协商裁员 ${staffName(target)}`);
        continue;
      }
      if (decision) {
        const speakers = decision.options.filter((option) => option.speaker !== null);
        await waitFor(`D${decision.day} 立场`, () => speakers.every((option) => settled(entry(`stance:${decision.day}:${option.id}`))));
        const option = bot.choose(state, decision);
        game.act({ type: decision.source.kind === 'fixed' ? 'decide' : 'decideCrisis', option });
        console.log(`D${decision.day} 决策，拍板 ${option}`);
        for (const speaker of speakers) console.log(`  立场 ${staffName(speaker.speaker!)}→${speaker.id}：${describe(entry(`stance:${decision.day}:${speaker.id}`)!)}`);
        continue;
      }
      hire(game);
      const low = lowestMood(state);
      if (derived.stage > chattedStage && low) {
        chattedStage = derived.stage;
        const chatId = flows.chat(low.profile.id, '现在你最担心的一件事是什么？');
        if (chatId) {
          await waitFor('私聊答复', () => settled(entry(chatId)));
          console.log(`  D${state.day} 私聊 ${staffName(low.profile.id)}：${describe(entry(chatId)!)}，本阶段剩余 ${game.getSnapshot().derived.chatsLeft}/3`);
        }
      }
      game.act({ type: 'endDay' });
    }

    const { state } = game.getSnapshot();
    const endedAt = Date.now();
    console.log(`结局（${state.rules}）：${state.ending?.code} · ${translate(LANG, `content.endings.${state.ending!.code}.name` as MessageKey)}，D${state.day}，MRR $${Math.round(state.mrr)}`);
    await waitFor('复盘官复盘', () => settled(entry(ROAST_ID)));
    const roastMs = Date.now() - endedAt;
    const roast = entry(ROAST_ID)!;
    console.log(`复盘官：结局后 ${roastMs}ms 到达，${describe(roast)}\n${roast.text ?? ''}`);
    await waitFor('全部资产', () => game.getSnapshot().texts.every(settled));

    const { texts } = game.getSnapshot();
    const assets = vaultEntries(texts).filter((item) => item.kind === 'asset');
    for (const asset of assets) {
      const type = asset.request?.kind === 'asset' ? asset.request.assetType : '?';
      console.log(`资产 D${asset.day} ${type} ← ${staffName(asset.agentId)}：${describe(asset)}${asset.structureIncomplete ? '（结构不完整）' : ''}`);
    }
    const all = [...flows.getSnapshot().interviews, ...texts];
    const undelivered = all.filter((item) => item.statusKey === 'agent.undelivered').length;
    const failed = all.filter((item) => item.status === 'failed').length;
    const localSim = assets.filter((item) => item.status === 'arrived' && item.meta?.inferenceSource === 'local-sim').length;
    const counts = new Map<string, number>();
    for (const item of all) counts.set(item.kind, (counts.get(item.kind) ?? 0) + 1);
    const kinds = [...counts].map(([kind, count]) => `${kind} ${count}`);
    const exported = exportMarkdown(game.getSnapshot(), LANG, new Date(), market.agents);
    const lines = exported.content.split('\n');
    const chapters = lines.filter((line) => line.startsWith('## '));
    const teamStart = lines.indexOf(`## ${translate(LANG, 'content.export.team')}`);
    const team = lines.slice(teamStart + 1, lines.findIndex((line, index) => index > teamStart && line.startsWith('## '))).filter((line) => line.startsWith('- '));
    const roastHeading = `## ${translate(LANG, 'content.export.roast')}`;
    const roastOk = roast.status === 'arrived' && roastMs <= ROAST_MS && chapters.includes(roastHeading) && exported.content.includes(`${roastHeading}\n\n${roast.text}`);
    const teamOk =
      team.every((line) => / · agent1q[a-z0-9]{58}$/.test(line)) && state.staff.every((employee) => team.some((line) => line.includes(` · ${staffName(employee.profile.id)} · agent1q`)));

    console.log(`\n请求：${kinds.join('，')}`);
    console.log(`资产 ${assets.length} 份，来源 local-sim ${localSim} 份；发言未送达 ${undelivered} 次；失败 ${failed} 次`);
    console.log(`导出 ${exported.filename}：${chapters.join(' / ')}，${exported.content.length} 字符`);
    console.log(`团队变动：\n${team.join('\n')}`);
    console.log(`复盘章节：${roastOk ? '已收录' : '缺失'}，用时 ${roastMs}ms（上限 ${ROAST_MS}ms）`);
    const ok = state.day === 30 && state.history.length === 30 && assets.length >= 10 && localSim === assets.length && undelivered === 0 && failed === 0 && roastOk && teamOk;
    console.log(ok ? '\n通过' : '\n未通过');
    return ok ? 0 : 1;
  } finally {
    flows.dispose();
    controller?.dispose();
    session.dispose();
  }
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error);
    process.exit(1);
  },
);
