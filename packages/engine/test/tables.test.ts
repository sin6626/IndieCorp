import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  BASE_EVENTS,
  CONFLICTS,
  CRISES,
  CRISIS_RULES,
  FIXED_DECISIONS,
  MOOD,
  OFFICIAL_STAFF,
  PRICE_TIERS,
  STAFFING,
  SYNERGIES,
} from '../src/tables.ts';
import type { CrisisId, Effect, PriceTier, RoleId } from '../src/types.ts';

// 期望值直接从冻结的 PRD.md 解析，不在测试里手抄第二份数据。
const prd = readFileSync(new URL('../../../PRD.md', import.meta.url), 'utf8');

function section(heading: string): string {
  const start = prd.indexOf(`\n### ${heading}`);
  assert.ok(start >= 0, `PRD 缺少 ${heading} 节`);
  const end = prd.indexOf('\n### ', start + 1);
  return prd.slice(start, end < 0 ? undefined : end);
}

function rows(text: string, firstCell: RegExp): string[][] {
  return text
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .map((line) => line.slice(1, -1).split('|').map((cell) => cell.trim()))
    .filter((cells) => firstCell.test(cells[0] ?? ''));
}

const num = (text: string) => Number(text.replaceAll(',', ''));

/** 把 PRD 效果写法解析成引擎的效果列表；不认识的写法直接让测试失败。 */
function parseEffects(text: string): Effect[] {
  const effects: Effect[] = [];
  for (const part of text.split('；').map((piece) => piece.trim())) {
    let m: RegExpMatchArray | null;
    if ((m = part.match(/^口碑 ([+-][\d.]+)$/))) effects.push({ kind: 'nps', delta: num(m[1]!) });
    else if ((m = part.match(/^口碑目标 ([+-][\d.]+)，(\d+) 天$/))) effects.push({ kind: 'npsTarget', delta: num(m[1]!), days: num(m[2]!) });
    else if ((m = part.match(/^流失 ×([\d.]+)，(\d+) 天$/))) effects.push({ kind: 'churn', m: num(m[1]!), days: num(m[2]!) });
    else if ((m = part.match(/^获客 ×([\d.]+)，(\d+) 天$/))) effects.push({ kind: 'acquisition', m: num(m[1]!), days: num(m[2]!) });
    else if ((m = part.match(/^候补 \+(\d+)$/))) effects.push({ kind: 'waitlist', count: num(m[1]!) });
    else if ((m = part.match(/^现金 -\$([\d,]+)$/))) effects.push({ kind: 'cash', amount: -num(m[1]!) });
    else if ((m = part.match(/^现金 -([\d.]+) × MRR$/))) effects.push({ kind: 'cashTimesMrr', k: -num(m[1]!) });
    else if ((m = part.match(/^心情 ([+-]\d+)$/))) effects.push({ kind: 'mood', delta: num(m[1]!) });
    else if ((m = part.match(/^付费用户 \+(\d+)$/))) effects.push({ kind: 'paidUsers', count: num(m[1]!) });
    else if ((m = part.match(/^MRR \+\$([\d,]+)$/))) effects.push({ kind: 'mrr', amount: num(m[1]!) });
    else if ((m = part.match(/^年付回款 (\d+)%$/))) effects.push({ kind: 'annualPrepay', p: num(m[1]!) / 100 });
    else if ((m = part.match(/^新用户单价 `\$(\d+)`$/))) effects.push({ kind: 'price', tier: num(m[1]!) as PriceTier });
    else if ((m = part.match(/^候补按 ([\d.]+)% × s 转化为付费用户$/))) {
      const price = effects.at(-1);
      assert.ok(price?.kind === 'price', '候补转化率必须跟在定价后面');
      assert.equal(PRICE_TIERS[price.tier].conversion, num(m[1]!) / 100);
    } else if ((m = part.match(/^新用户单价 ×\(1 \+ ([\d.]+) × s\)$/))) effects.push({ kind: 'priceRaise', m: 1 + num(m[1]!) });
    else if ((m = part.match(/^开销倍率改为 ([\d.]+)，持续到终局$/))) effects.push({ kind: 'overhead', m: num(m[1]!) });
    else if ((m = part.match(/^当前在职员工日费率永久 ×([\d.]+)$/))) effects.push({ kind: 'wageCut', m: num(m[1]!) });
    else if (part === 'CEO 选 1 名员工离职，免遣散费') effects.push({ kind: 'layoff' });
    else if ((m = part.match(/^其余员工心情 -(\d+)。在职仅 1 人时此选项不可选$/))) assert.equal(MOOD.fired, num(m[1]!));
    else assert.fail(`无法解析的效果写法：${part}`);
  }
  return effects;
}

const staffRows = rows(section('7.2 官方员工档案'), /^`\w+`$/);
const roleByName = new Map<string, RoleId>(staffRows.map((cells, index) => [cells[2]!, OFFICIAL_STAFF[index]!.role]));

test('PRD 7.2：9 名官方员工的 id、顺序、4 项属性和日费率', () => {
  assert.equal(staffRows.length, 9);
  assert.equal(OFFICIAL_STAFF.length, 9);
  staffRows.forEach((cells, index) => {
    const profile = OFFICIAL_STAFF[index]!;
    assert.equal(profile.id, cells[0]!.replaceAll('`', ''));
    assert.deepEqual(profile.attrs, { ENG: num(cells[3]!), UX: num(cells[4]!), GRO: num(cells[5]!), RES: num(cells[6]!) });
    assert.equal(profile.dailyRate, num(cells[7]!.replaceAll('`', '').replace('$', '')));
    assert.equal(profile.external, false);
  });
  assert.equal(new Set(OFFICIAL_STAFF.map((profile) => profile.role)).size, 9, '9 个岗位互不相同');
});

test('PRD 7.3：化学反应按岗位的 5 组冲突和 4 组协同', () => {
  const names = [...roleByName.keys()];
  const parsePair = (combo: string): [RoleId, RoleId] => {
    for (const a of names) for (const b of names) if ([`${a}与${b}`, `${a}与 ${b}`].includes(combo)) return [roleByName.get(a)!, roleByName.get(b)!];
    return assert.fail(`无法拆分组合：${combo}`);
  };
  const chemistry = rows(section('7.3 化学反应组合（v3）'), /^(冲突|协同)$/);
  assert.deepEqual(chemistry.filter((cells) => cells[0] === '冲突').map((cells) => parsePair(cells[1]!)), CONFLICTS);
  assert.deepEqual(chemistry.filter((cells) => cells[0] === '协同').map((cells) => parsePair(cells[1]!)), SYNERGIES);
});

test('PRD 6.3：三档定价的价格弹性、价格流失系数、候补转化率和传播系数', () => {
  const tiers = rows(section('6.3 日终结算'), /^`\$\d+`\/月$/);
  assert.equal(tiers.length, 3);
  for (const cells of tiers) {
    const tier = num(cells[0]!.replace(/[`$]|\/月/g, '')) as PriceTier;
    assert.deepEqual(PRICE_TIERS[tier], {
      elasticity: num(cells[1]!),
      churnFactor: num(cells[2]!),
      conversion: num(cells[3]!.replace('%', '')) / 100,
      referral: num(cells[4]!),
    });
  }
});

test('PRD 6.5：10 个固定关键决策日、30 个选项的主导属性和效果', () => {
  const decisionRows = rows(section('6.5 固定关键决策日平衡表'), /^D\d+$/);
  assert.equal(decisionRows.length, 30);
  assert.deepEqual(
    FIXED_DECISIONS.map((decision) => decision.day),
    [1, 4, 7, 10, 13, 16, 19, 22, 25, 28],
  );
  decisionRows.forEach((cells, index) => {
    const decision = FIXED_DECISIONS[Math.floor(index / 3)]!;
    const option = decision.options[index % 3]!;
    assert.equal(`D${decision.day}`, cells[0]);
    assert.equal(option.id, cells[2]![0]);
    assert.equal(option.lead, cells[3]);
    assert.deepEqual(option.effects, parseEffects(cells[4]!), `${cells[0]} ${cells[2]}`);
  });
});

test('PRD 6.5：D19、D22 基础事件冲击', () => {
  const bullets = [...section('6.5 固定关键决策日平衡表').matchAll(/^- D(\d+) [^：]+：(.+?)。/gm)];
  assert.equal(bullets.length, 2);
  for (const [, day, effects] of bullets) assert.deepEqual(BASE_EVENTS[num(day!)], parseEffects(effects!));
});

const crisisIds: Record<string, CrisisId> = { 现金告急: 'cashCrunch', 服务宕机: 'outage', 差评风暴: 'reviewStorm', 大客户来电: 'bigDeal' };

test('PRD 6.6：4 种突发危机的检查顺序、基础冲击、12 个选项', () => {
  const crisisSection = section('6.6 突发危机日（v3）');
  const triggers = rows(crisisSection, /^\d$/);
  assert.deepEqual(
    triggers.map((cells) => crisisIds[cells[1]!]),
    Object.keys(CRISES),
  );
  assert.deepEqual(
    triggers.map((cells) => cells[3]),
    ['无', `口碑 ${CRISIS_RULES.outageShock}`, '无', '无'],
  );
  const optionRows = rows(crisisSection, /^(现金告急|服务宕机|差评风暴|大客户来电)$/);
  assert.equal(optionRows.length, 12);
  for (const cells of optionRows) {
    const options = CRISES[crisisIds[cells[0]!]!];
    const option = options.find((candidate) => candidate.id === cells[1]![0])!;
    assert.equal(option.lead, cells[2]);
    assert.deepEqual(option.effects, parseEffects(cells[3]!), `${cells[0]} ${cells[1]}`);
  }
});

test('PRD 6.6 触发条件与 6.7 工位阈值', () => {
  const triggers = rows(section('6.6 突发危机日（v3）'), /^\d$/).map((cells) => cells[2]);
  assert.equal(triggers[0], `日终跑道不超过 ${CRISIS_RULES.cashRunwayDays} 天`);
  assert.equal(triggers[1], `付费用户大于服务容量 C 的 ${CRISIS_RULES.outageOverload} 倍，并且随机数小于 ${CRISIS_RULES.outageChance}`);
  assert.equal(triggers[2], `口碑低于 ${CRISIS_RULES.reviewsNps}`);
  assert.equal(triggers[3], `Rex 在职、MRR 不低于 \`$3,000\`、本局还没出现过大客户来电，并且随机数小于 ${CRISIS_RULES.bigDealChance}`);
  assert.equal(CRISIS_RULES.bigDealMrr, 3000);

  const seats = section('6.7 雇佣、解雇与工位').match(/日终 MRR 不低于 `\$([\d,]+)`、`\$([\d,]+)`、`\$([\d,]+)` 时，工位上限分别升到 (\d+)、(\d+)、(\d+)/);
  assert.ok(seats);
  const [, m1, m2, m3, s1, s2, s3] = seats.map(String);
  assert.deepEqual(
    [...STAFFING.seatTiers].reverse(),
    [
      { mrr: num(m1!), seats: num(s1!) },
      { mrr: num(m2!), seats: num(s2!) },
      { mrr: num(m3!), seats: num(s3!) },
    ],
  );
});
