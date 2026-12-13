"""导出参考模拟器对局的操作日志和逐日快照，供 packages/engine/scripts/parity.ts 用引擎重放对拍。

    python3 -B -I tools/reference-sim/export.py --rules v1 --strategy sensible --seeds 300

对局随机数注入与引擎逐位一致的 mulberry32；机器人自己的随机数不动，仍是 random.Random(seed * 7 + 1)，与 rep_b.py 相同。
快照字段的口径与 packages/engine/src/settle.ts 的 takeSnapshot 一致，跑道保留模拟器的 999，由 parity.ts 映射为空值。
"""
import argparse
import json
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sim_b as sim
from rng import Mulberry32

STRATEGIES = {'random': sim.Rand, 'passive': sim.Passive, 'sensible': sim.Sensible}


class HireBlocked(Exception):
    """PRD 6.7 要求现金不少于签约费。sim_b 的随机策略不检查，导出时遇到就结束当天的 manage。"""


class ChatLog(dict):
    """Sensible.manage 先写 g.chats[阶段] 再给心情最低的员工 +3，写入的那一刻按同一规则认出私聊对象。"""

    def __init__(self, game):
        super().__init__()
        self.game = game

    def __setitem__(self, stage, count):
        g = self.game
        g.record('chatAnswered', staffId=min(g.emp, key=lambda k: g.emp[k]['mood']))
        super().__setitem__(stage, count)


class Recorded(sim.G):
    def __init__(s, seed, team):
        s.entries = []
        super().__init__(seed, team, rng=Mulberry32(seed))
        s.chats = ChatLog(s)
        s.ledger = 0.0
        s.settled = False
        s.charged_burn = None

    def record(s, type, day=None, **fields):
        s.entries.append(dict(seq=len(s.entries), day=s.day if day is None else day, type=type, **fields))

    def hire(s, n, free=False):
        if not free and s.cash < sim.AG[n][4]:
            raise HireBlocked
        s.record('hire', staffId=n)
        super().hire(n, free)

    def decide(s, opts, choose):
        kind = 'decide' if s.day in sim.DEC else 'decideCrisis'

        def recorded(g, options, speakers):
            index = choose(g, options, speakers)
            s.record(kind, option='ABC'[index])
            return index

        super().decide(opts, recorded)

    def apply(s, fx, scale=1.0):
        # 模拟器自动裁心情最低的员工，引擎从日志读裁员对象。
        if 'layoff' in fx and len(s.emp) > 1:
            s.record('layoff', staffId=min(s.emp, key=lambda k: s.emp[k]['mood']))
        super().apply(fx, scale)

    def end_day(s, day):
        """日终推进排在当天全部人事摊牌之前；记下摊牌前的日支出，即第 6 步实际扣掉的金额。"""
        if not s.settled:
            s.settled = True
            s.charged_burn = s.burn()
            s.record('endDay', day=day)


def guarded_manage(manage):
    def run(g):
        try:
            manage(g)
        except HireBlocked:
            pass
    return run


def recorded_ultimatum(ultimatum):
    def run(g, k):
        g.end_day(g.day)
        was_mediated = k in g.mediated
        ultimatum(g, k)
        choice = 'release' if k not in g.emp else 'mediate' if k in g.mediated and not was_mediated else 'raise'
        g.record('ultimatum', staffId=k, choice=choice)
    return run


def snapshot(g, day):
    flow = (g.cash - sim.P['cash0']) - g.ledger
    g.ledger += flow
    return dict(
        day=day,
        stage=(day - 1) // 6 + 1,
        cash=g.cash,
        mrr=g.mrr,
        nps=g.nps,
        morale=math.floor(sum(e['mood'] for e in g.emp.values()) / len(g.emp) + 0.5) if g.emp else 0,
        headcount=len(g.emp),
        onlineHeadcount=len(g.emp),
        paidUsers=g.users,
        dailyIncome=g.income(),
        dailyBurn=g.charged_burn,
        netCashFlow=flow,
        runwayDays=g.runway(),
        profitable=g.profitable(),
    )


def play(strategy, seed, team=('mira', 'blaze')):
    policy = STRATEGIES[strategy](random.Random(seed * 7 + 1))
    policy.manage = guarded_manage(policy.manage)
    policy.ultimatum = recorded_ultimatum(policy.ultimatum)
    g = Recorded(seed, team)
    snapshots = []
    while g.day <= 30 and not g.end:
        day = g.day
        g.settled = False
        g.tick(policy)
        g.end_day(day)
        snapshots.append(snapshot(g, day))
    return dict(seed=seed, log=g.entries, snapshots=snapshots, grade=g.grade())


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--rules', choices=['v1', 'v2', 'v3'], required=True)
    parser.add_argument('--strategy', choices=sorted(STRATEGIES), required=True)
    parser.add_argument('--seeds', type=int, default=300)
    args = parser.parse_args()
    if args.rules != 'v3':
        sim.RULES.update(chem=False, crisis=False, ultimatum=False)
    games = [play(args.strategy, seed) for seed in range(args.seeds)]
    json.dump(dict(rules=args.rules, strategy=args.strategy, games=games), sys.stdout)


if __name__ == '__main__':
    main()
