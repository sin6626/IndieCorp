"""与 packages/engine/src/rng.ts 逐位一致的 mulberry32，供 export.py 注入 sim_b.G。"""


class Mulberry32:
    """只提供 sim_b.G 用到的 random() 和 uniform()，误用其他方法会直接报错。"""

    def __init__(self, seed):
        self.state = seed & 0xFFFFFFFF

    def random(self):
        a = (self.state + 0x6D2B79F5) & 0xFFFFFFFF
        self.state = a
        t = ((a ^ (a >> 15)) * (1 | a)) & 0xFFFFFFFF
        t = ((t + (((t ^ (t >> 7)) * (61 | t)) & 0xFFFFFFFF)) & 0xFFFFFFFF) ^ t
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296

    def uniform(self, a, b):
        # 与 CPython random.uniform 同一公式。
        return a + (b - a) * self.random()


if __name__ == '__main__':
    # 与 packages/engine/test/rng.test.ts 的期望值逐位一致。
    expected = {
        0: [0.26642920868471265, 0.0003297457005828619, 0.2232720274478197, 0.1462021479383111, 0.46732782293111086],
        1: [0.6270739405881613, 0.002735721180215478, 0.5274470399599522, 0.9810509674716741, 0.9683778982143849],
        2918374: [0.494576996890828, 0.814041861332953, 0.962026723427698, 0.7480195306707174, 0.598232583142817],
    }
    for seed, values in expected.items():
        rng = Mulberry32(seed)
        assert [rng.random() for _ in values] == values, seed
    print('mulberry32 与引擎逐位一致')
