"""Indie Corp 数值参考模拟器，方案 B：收入按日确认，成本约 1/3。只用于校准 PRD 第 6 章。"""
import random, copy, statistics, sys

AG = {  # eng ux gro res wage(day)
    'atlas': (9, 5, 2, 6, 40), 'mira': (4, 9, 4, 4, 38), 'blaze': (2, 4, 9, 5, 42),
    'juno': (2, 7, 5, 8, 27), 'lex': (3, 3, 2, 9, 27), 'pip': (4, 4, 4, 3, 14),
    'rex': (2, 3, 9, 6, 50), 'nova': (8, 5, 6, 4, 54), 'forge': (7, 2, 2, 9, 32),
}
IDX = {'ENG': 0, 'UX': 1, 'GRO': 2, 'RES': 3}
CONFLICT = {frozenset(p) for p in [('atlas', 'blaze'), ('blaze', 'lex'), ('rex', 'juno'), ('nova', 'lex'), ('mira', 'rex')]}
SYNERGY = {frozenset(p) for p in [('atlas', 'forge'), ('mira', 'juno'), ('blaze', 'nova'), ('juno', 'pip')]}
P = dict(
    cash0=4000, overhead=20, k_wait=3.0, k_acq=0.30, k_wom=0.02, k_cap=22,
    demand={1: 0, 2: 1.0, 3: 1.1, 4: 1.2, 5: 1.25}, noise=0.15, f3=10,
    s_mrr=13000, s_nps=55, s_team=6, b_mrr=3000, sc=40, sk=25, nb=20, nq=7, nr=0.25, gate=45, syn=1.03, synm=0.5,
)
TIERS = {9: (3.1, 1.4, 0.22, 1.15), 29: (1.0, 1.0, 0.08, 1.0), 79: (0.35, 0.7, 0.024, 0.8)}
SEATS = [(6000, 8), (3000, 6), (1000, 4)]
RULES = dict(chem=True, crisis=True, ultimatum=True)  # v1 规则：全部 False


def O(lead, **fx):
    return dict(lead=lead, fx=fx)


DEC = {
    1: [O('UX', nps=10, churn=(0.8, 30)), O('GRO', wait=80, nps=-3), O('ENG', nps=5, npsT=(3, 30))],
    4: [O('GRO', cash=-130, wait=80, mood=-3), O('UX', wait=60, nps=5), O('ENG', wait=30, npsT=(6, 14))],
    7: [O('GRO', price=9), O('UX', price=29), O('ENG', price=79)],
    10: [O('UX', nps=8, mood=-2), O('GRO', cashMRR=-0.1, churn=(0.6, 8)), O('ENG', npsT=(6, 10), churn=(0.85, 10))],
    13: [O('UX', grow=(1.2, 18)), O('GRO', cash=-500, grow=(1.5, 6)), O('ENG', churn=(0.8, 18), grow=(1.05, 18))],
    16: [O('GRO', cash=-330, users=25), O('UX', cash=-100, grow=(1.5, 14)), O('RES', mrr=900)],
    19: [O('GRO', cash=-270, churn=(0.5, 8)), O('ENG', npsT=(5, 12), mood=-5, grow=(1.05, 12)), O('UX', churn=(0.7, 12), nps=3)],
    22: [O('RES', nps=8, mood=-6, cash=-100), O('UX', cashMRR=-0.07, churn=(0.5, 8)), O('GRO', grow=(1.15, 8), churn=(1.3, 8))],
    25: [O('GRO', annual=0.04), O('UX', priceMul=1.3), O('ENG', grow=(1.3, 6), mood=-8)],
    28: [O('GRO', cash=-330, grow=(1.5, 3)), O('UX', churn=(0.6, 3), nps=5), O('RES', overheadMul=0.5, mood=-4)],
}
BASE_EVENT = {19: dict(churn=(1.4, 6), grow=(0.85, 6)), 22: dict(nps=-10)}
CRISIS = {
    'cash': [O('GRO', annual=0.06), O('RES', wageCut=0.8, mood=-15), O('ENG', layoff=1)],
    'outage': [O('ENG', cash=-200, nps=6), O('UX', cashMRR=-0.07, churn=(0.6, 6)), O('RES', nps=3, mood=-4)],
    'reviews': [O('UX', nps=10), O('ENG', npsT=(8, 8)), O('GRO', grow=(1.1, 6), nps=-5)],
    'bigdeal': [O('GRO', mrr=400, mood=-6, npsT=(-6, 10)), O('UX', nps=4), O('RES', mrr=200)],
}


class G:
    def __init__(s, seed, team, rng=None):
        s.rng = random.Random(seed) if rng is None else rng
        s.day = 1; s.cash = P['cash0']; s.mrr = 0.0; s.users = 0.0; s.wait = 0.0; s.nps = 50.0
        s.price = None; s.newPrice = None; s.tier = None; s.seats = 2; s.emp = {}; s.gone = set(); s.mods = []
        s.overheadMul = 1.0; s.prepaid = 0.0
        s.crises = 0; s.lastCrisis = -9; s.mediated = set(); s.end = None; s.chats = {}
        s.log = []; s.unlock = {}; s.pending = None; s.seen = set()
        for a in team: s.hire(a, free=True)

    def wages(s): return sum(e['wage'] for e in s.emp.values())
    def burn(s): return s.wages() + P['overhead'] * s.overheadMul
    def income(s): return s.mrr * (1 - s.prepaid) / 30
    def runway(s):
        net = s.burn() - s.income()
        return s.cash / net if net > 0 else 999
    def profitable(s): return s.mrr / 30 >= s.burn()
    def eff(s, n): return 0.6 + 0.4 * s.emp[n]['mood'] / 100
    def mod(s, kind):
        m = 1.0 + sum(v - 1 for k, v, until in s.mods if k == kind and s.day <= until)
        lo, hi = {'grow': (0.5, 1.6), 'churn': (0.4, 2.0)}.get(kind, (0.5, 2.0))
        return max(lo, min(hi, m))
    def addmod(s, kind, v, days): s.mods.append((kind, v, s.day + days - 1))

    def power(s):
        T = [0.0] * 4
        for n in s.emp:
            boost = P['syn'] if RULES['chem'] and any(frozenset((n, o)) in SYNERGY for o in s.emp if o != n) else 1.0
            for i in range(4): T[i] += AG[n][i] * s.eff(n) * boost
        return T

    def hire(s, n, free=False):
        s.emp[n] = dict(wage=AG[n][4], mood=70.0)
        if not free: s.cash -= AG[n][4]

    def leave(s, n, sev, hit):
        if sev: s.cash -= 3 * s.emp[n]['wage']
        del s.emp[n]; s.gone.add(n)
        for e in s.emp.values(): e['mood'] -= hit

    def speakers(s, opts):
        pairs = sorted(((-AG[n][IDX[o['lead']]], i, list(s.emp).index(n), n) for i, o in enumerate(opts) for n in s.emp))
        out, used = {}, set()
        for _, i, _, n in pairs:
            if i in out or n in used or len(out) >= 3: continue
            out[i] = n; used.add(n)
        return out

    def apply(s, fx, scale=1.0):
        pos = lambda x: x * scale if x > 0 else x
        for k, v in fx.items():
            if k == 'cash': s.cash += v
            elif k == 'cashMRR': s.cash += v * s.mrr
            elif k == 'nps':
                d = pos(v) if v > 0 else v * (0.5 if 'forge' in s.emp else 1)
                s.nps = max(0, min(100, s.nps + d))
            elif k == 'npsT': s.addmod('npsT', pos(v[0]), v[1])
            elif k == 'mood':
                for e in s.emp.values(): e['mood'] = max(0, min(100, e['mood'] + v))
            elif k == 'grow': s.addmod('grow', 1 + pos(v[0] - 1), v[1])
            elif k == 'churn': s.addmod('churn', 1 - (1 - v[0]) * scale if v[0] < 1 else v[0], v[1])
            elif k == 'wait': s.wait += pos(v)
            elif k == 'users':
                u = pos(v); s.users += u; s.mrr += u * s.newPrice
            elif k == 'mrr':
                m = pos(v) * (1.5 if 'rex' in s.emp else 1); s.mrr += m; s.users += m / s.newPrice
            elif k == 'price':
                s.price = s.newPrice = s.tier = v
                u = s.wait * TIERS[v][2] * scale; s.users += u; s.mrr += u * v
            elif k == 'priceMul': s.newPrice = s.price * (1 + (v - 1) * scale)
            elif k == 'annual':
                p = v * scale
                s.cash += s.mrr * 12 * 0.8 * p; s.mrr *= (1 - 0.2 * p); s.prepaid = min(0.9, s.prepaid + p)
            elif k == 'overheadMul': s.overheadMul = v
            elif k == 'wageCut':
                for e in s.emp.values(): e['wage'] *= v
            elif k == 'layoff':
                if len(s.emp) > 1:
                    n = min(s.emp, key=lambda x: s.emp[x]['mood']); s.leave(n, False, 8)

    def decide(s, opts, choose):
        sp = s.speakers(opts)
        i = choose(s, opts, sp)
        adv = sp.get(i)
        scale = max(0.5, min(1.3, AG[adv][IDX[opts[i]['lead']]] / 7)) if adv else 0.6
        s.apply(opts[i]['fx'], scale)
        for j, n in sp.items():
            if n not in s.emp: continue
            if j == i: s.emp[n]['mood'] += 6
            else:
                s.emp[n]['mood'] -= 11 if RULES['chem'] and adv and frozenset((n, adv)) in CONFLICT else 7
        s.log.append((s.day, i))

    def tick(s, policy):
        d = s.day; stage = (d - 1) // 6 + 1
        if d in BASE_EVENT:
            fx = dict(BASE_EVENT[d])
            if 'lex' in s.emp:
                fx = {k: ((1 + (v[0] - 1) * 0.5, v[1]) if isinstance(v, tuple) else v * 0.5) for k, v in fx.items()}
            s.apply(fx)
        if d in DEC: s.decide(DEC[d], policy.choose)
        elif s.pending:
            if s.pending == 'outage': s.apply({'nps': -8})
            s.decide(CRISIS[s.pending], policy.choose); s.pending = None
        policy.manage(s)
        T = s.power(); n = len(s.emp)
        noise = 1 + s.rng.uniform(-P['noise'], P['noise'])
        if s.price is None:
            s.wait += P['k_wait'] * T[2] * s.mod('grow') * noise
        else:
            el, cm, _, wm = TIERS[s.tier]
            gate = 0.6 if s.tier == 79 and s.nps < P['gate'] else 1.0
            new = T[2] * P['k_acq'] * P['demand'][stage] * (0.5 + s.nps / 100) * s.mod('grow') * el * gate * noise
            wom = s.users * P['k_wom'] * wm * max(0, (s.nps - 40) / 60)
            churn = s.users * (0.003 + 0.02 * max(0, 55 - s.nps) / 55) * cm * s.mod('churn')
            arpu = s.mrr / s.users if s.users else s.newPrice
            s.users += new + wom - churn
            s.mrr = max(0.0, s.mrr + (new + wom) * s.newPrice - churn * arpu)
        s.cash += s.income() - s.burn()
        Q = sum((AG[k][0] + AG[k][1]) / 2 * s.eff(k) for k in s.emp) / n
        cap = sum((AG[k][3] + AG[k][1]) / 2 * s.eff(k) for k in s.emp) * P['k_cap']
        strain = min(P['sc'], max(0, s.users / cap - 1) * P['sk']) * (0.5 if 'forge' in s.emp else 1)
        target = P['nb'] + P['nq'] * Q - strain + sum(v for k, v, u in s.mods if k == 'npsT' and d <= u)
        s.nps = max(0, min(100, s.nps + (target - s.nps) * P['nr']))
        rw = s.runway()
        for k, e in s.emp.items():
            e['mood'] += (62 - e['mood']) * 0.06
            for o in s.emp:
                if o == k: continue
                if RULES['chem'] and frozenset((k, o)) in SYNERGY: e['mood'] += P['synm']
                if RULES['chem'] and frozenset((k, o)) in CONFLICT: e['mood'] -= 1.5
                if o == 'pip': e['mood'] += 0.6
            if rw < 7: e['mood'] -= 2
            e['mood'] = max(0, min(100, e['mood']))
        for th, seats in SEATS:
            if s.mrr >= th and s.seats < seats:
                for k2 in [4, 6, 8]:
                    if s.seats < k2 <= seats: s.unlock[k2] = d
                s.seats = seats
                for e in s.emp.values(): e['mood'] = min(100, e['mood'] + 8)
                break
        # 失败检查先于人事摊牌
        if s.cash <= 0: s.end = 'F1'; return
        if not s.emp: s.end = 'F2'; return
        if s.nps < P['f3']: s.end = 'F3'; return
        if RULES['ultimatum'] and d < 30:
            for k in sorted([k for k in s.emp if s.emp[k]['mood'] < 20], key=lambda k: s.emp[k]['mood']):
                policy.ultimatum(s, k)
            if not s.emp: s.end = 'F2'; return
        nd = d + 1
        if RULES['crisis'] and s.crises < 2 and nd not in DEC and nd - s.lastCrisis >= 3 and nd <= 30:
            c = None
            if s.runway() <= 5: c = 'cash'
            elif s.users > cap * 1.3 and s.rng.random() < 0.35: c = 'outage'
            elif s.nps < 30: c = 'reviews'
            elif 'rex' in s.emp and s.mrr >= 3000 and 'bigdeal' not in s.seen and s.rng.random() < 0.25: c = 'bigdeal'
            if c: s.pending = c; s.crises += 1; s.lastCrisis = nd; s.seen.add(c)
        s.day += 1

    def grade(s):
        if s.end: return s.end
        prof = s.profitable()
        if s.mrr >= P['s_mrr'] and s.nps >= P['s_nps'] and len(s.emp) >= P['s_team'] and prof: return 'S'
        if s.mrr >= 10000 and prof: return 'A'
        if s.mrr >= P['b_mrr'] and prof: return 'B'
        return 'C'


def run(policy, seed, team=('mira', 'blaze')):
    g = G(seed, team)
    while g.day <= 30 and not g.end: g.tick(policy)
    return g


def value(n): e, u, gr, r, w = AG[n]; return (gr * 1.6 + u + e * 0.8 + r * 0.6) / (w ** 0.5)


def cost_of(g, fx): return -fx.get('cash', 0) - fx.get('cashMRR', 0) * g.mrr


class Base:
    def __init__(s, rng): s.rng = rng
    def manage(s, g): pass
    def ultimatum(s, g, k):
        if k not in g.mediated: g.mediated.add(k); g.emp[k]['mood'] += 20
        elif g.runway() > 10: g.emp[k]['wage'] *= 1.3; g.emp[k]['mood'] = 70
        else: g.leave(k, False, 5)


class Sensible(Base):
    def choose(s, g, opts, sp):
        rw = g.runway()
        def sc(i):
            fx = opts[i]['fx']; adv = sp.get(i)
            v = AG[adv][IDX[opts[i]['lead']]] if adv else 3
            if cost_of(g, fx) > 0 and rw < 10: v -= 4
            if 'layoff' in fx or 'wageCut' in fx: v -= 3
            return v + s.rng.uniform(-1.5, 1.5)
        return max(range(len(opts)), key=sc)
    def manage(s, g):
        while len(g.emp) < g.seats:
            pool = [n for n in AG if n not in g.emp and n not in g.gone]
            if not pool: break
            n = max(pool, key=lambda n: value(n) + s.rng.uniform(-0.3, 0.3))
            net = g.burn() + AG[n][4] - g.income()
            if net > 0 and (g.cash - AG[n][4]) / net < 10: break
            g.hire(n)
        low = min(g.emp, key=lambda k: g.emp[k]['mood'], default=None)
        st = (g.day - 1) // 6
        if low and g.chats.get(st, 0) < 3 and g.emp[low]['mood'] < 50:
            g.chats[st] = g.chats.get(st, 0) + 1; g.emp[low]['mood'] += 3


class Passive(Base):
    def choose(s, g, opts, sp):
        def sc(i):
            fx = opts[i]['fx']
            if 'price' in fx: return {29: 3, 9: 1, 79: 2}[fx['price']]
            return -cost_of(g, fx) + fx.get('nps', 0) * 10 + s.rng.random()
        return max(range(len(opts)), key=sc)


class Reckless(Base):
    def choose(s, g, opts, sp):
        def sc(i):
            fx = opts[i]['fx']
            if 'price' in fx: return {29: 2, 9: 3, 79: 1}[fx['price']]
            return cost_of(g, fx) + (fx.get('grow', (1, 0))[0] - 1) * 1700 + s.rng.random()
        return max(range(len(opts)), key=sc)
    def manage(s, g):
        while len(g.emp) < g.seats:
            pool = [n for n in AG if n not in g.emp and n not in g.gone]
            if not pool: break
            g.hire(max(pool, key=lambda n: AG[n][4]))
    def ultimatum(s, g, k): g.emp[k]['wage'] *= 1.3; g.emp[k]['mood'] = 70


class Rand(Base):
    def choose(s, g, opts, sp): return s.rng.randrange(len(opts))
    def manage(s, g):
        while len(g.emp) < g.seats and s.rng.random() < 0.5:
            pool = [n for n in AG if n not in g.emp and n not in g.gone]
            if not pool: break
            g.hire(s.rng.choice(pool))
    def ultimatum(s, g, k):
        c = s.rng.randrange(3)
        if c == 0: g.emp[k]['wage'] *= 1.3; g.emp[k]['mood'] = 70
        elif c == 1 and k not in g.mediated: g.mediated.add(k); g.emp[k]['mood'] += 20
        else: g.leave(k, False, 5)


def finish(h, pol):
    while h.day <= 30 and not h.end: h.tick(pol)


class Expert(Sensible):
    def choose(s, g, opts, sp):
        best, bi = -1e18, 0
        for i in range(len(opts)):
            tot = 0
            for r in range(4):
                h = copy.deepcopy(g); h.rng = random.Random(s.rng.random())
                adv = sp.get(i)
                scale = max(0.5, min(1.3, AG[adv][IDX[opts[i]['lead']]] / 7)) if adv else 0.6
                h.apply(opts[i]['fx'], scale)
                d = h.day; saved = DEC.pop(d, None); h.pending = None
                pol = Sensible(random.Random(r))
                h.tick(pol)
                if saved is not None: DEC[d] = saved
                finish(h, pol)
                if h.end: sc = -20000 + h.day * 500
                else: sc = h.mrr + (3000 if h.profitable() else 0) + 0.3 * min(h.cash, 1500)
                tot += sc
            if tot > best: best, bi = tot, i
        return bi


def trace(cls, seed=1, team=('mira', 'blaze')):
    g = G(seed, team); pol = cls(random.Random(seed))
    while g.day <= 30 and not g.end:
        d = g.day; g.tick(pol)
        print(f"D{d:2d} cash {g.cash:6.0f} mrr {g.mrr:6.0f} inc/d {g.income():4.0f} burn {g.burn():4.0f} nps {g.nps:3.0f} "
              f"mood {statistics.mean(e['mood'] for e in g.emp.values()) if g.emp else 0:3.0f} team {len(g.emp)} rw {min(g.runway(), 99):3.0f}")
    print(g.grade())


if __name__ == '__main__':
    trace({'s': Sensible, 'p': Passive, 'r': Reckless, 'x': Expert, 'n': Rand}[sys.argv[1]], int(sys.argv[2]) if len(sys.argv) > 2 else 1)
