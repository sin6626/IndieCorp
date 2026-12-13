import sys, random, statistics
from collections import Counter
sys.path.insert(0, '.')
import sim_b as sim
def rep(name, cls, N, team=('mira', 'blaze'), quiet=False):
    c = Counter(); m = []; un = {4: [], 6: [], 8: []}; prof = 0; mrr10 = 0
    for seed in range(N):
        g = sim.run(cls(random.Random(seed * 7 + 1)), seed, team)
        gr = g.grade(); c[gr] += 1; m.append(g.mrr if not g.end else 0)
        if not g.end and g.mrr >= 10000: mrr10 += 1
        for k, v in g.unlock.items(): un[k].append(v)
    pct = ' '.join(f"{k}:{100*v/N:.1f}" for k, v in sorted(c.items()))
    aplus = 100 * (c['A'] + c['S']) / N
    F = 100 * sum(v for k, v in c.items() if k.startswith('F')) / N
    if not quiet:
        print(f"{name:9s} {team} N={N} | {pct} | A+ {aplus:.1f} F {F:.1f} | MRR>=10K {100*mrr10/N:.1f} | med {statistics.median(m):.0f} | unlock " +
              str({k: (statistics.median(v), round(100 * len(v) / N)) for k, v in un.items() if v}))
    return aplus, F, c
if __name__ == '__main__':
    N = int(sys.argv[1]) if len(sys.argv) > 1 else 400
    rep('random', sim.Rand, N); rep('passive', sim.Passive, N); rep('sensible', sim.Sensible, N)
    rep('reckless', sim.Reckless, N); rep('expert', sim.Expert, 40)
