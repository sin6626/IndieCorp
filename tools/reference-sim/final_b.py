import os, sys, random, statistics
from collections import Counter, defaultdict
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sim_b as sim, rep_b
from grief import LazyGrief
print('== 完整规则（v3 起）')
rep_b.rep('random', sim.Rand, 2000)
rep_b.rep('passive', sim.Passive, 1000)
rep_b.rep('sensible', sim.Sensible, 1000)
rep_b.rep('reckless', sim.Reckless, 1000)
rep_b.rep('expert', sim.Expert, 100)
# 10K 但不盈利
cnt = Counter()
for seed in range(2000):
    g = sim.run(sim.Rand(random.Random(seed * 7 + 1)), seed)
    if not g.end and g.mrr >= 10000 and not g.profitable(): cnt['rand10Kloss'] += 1
for seed in range(1000):
    g = sim.run(sim.Sensible(random.Random(seed * 7 + 1)), seed)
    if not g.end and g.mrr >= 10000 and not g.profitable(): cnt['sens10Kloss'] += 1
    cnt[('crises', g.crises)] += 1
print('MRR>=10K 但亏损：随机', cnt['rand10Kloss'] / 20, '% 理性', cnt['sens10Kloss'] / 10, '%', '| 理性危机数', {k[1]: v / 10 for k, v in cnt.items() if isinstance(k, tuple)})
# 选项平衡
acc = defaultdict(list)
for seed in range(2000):
    g = sim.run(sim.Rand(random.Random(seed * 3 + 2)), seed)
    for d, i in g.log:
        if d in sim.DEC: acc[(d, i)].append(0 if g.end else g.mrr)
rat = {d: max(statistics.mean(acc[(d, i)]) for i in range(3)) / min(statistics.mean(acc[(d, i)]) for i in range(3)) for d in sim.DEC}
print('选项平衡比值', {d: round(r, 2) for d, r in rat.items()})
# F3
f = sum(sim.run(LazyGrief(random.Random(s)), s, ('blaze', 'rex')).grade() == 'F3' for s in range(200))
g = sim.run(LazyGrief(random.Random(0)), 0, ('blaze', 'rex'))
print('F3 懒散压口碑策略 Blaze+Rex:', f / 2, '% ; seed0 结局', g.grade(), 'day', g.day, 'log', g.log)
print('== 开局组合（理性 400 局）')
for t in [('atlas', 'blaze'), ('blaze', 'juno'), ('lex', 'forge')]:
    rep_b.rep('sensible', sim.Sensible, 400, t)
print('== v1/v2 规则（无化学反应、危机、人事摊牌）')
sim.RULES.update(chem=False, crisis=False, ultimatum=False)
rep_b.rep('random', sim.Rand, 1000)
rep_b.rep('passive', sim.Passive, 500)
rep_b.rep('sensible', sim.Sensible, 1000)
rep_b.rep('expert', sim.Expert, 60)
