import sim_b as sim
class LazyGrief(sim.Base):
    """压口碑：定价 $9，不扩招，选立即口碑最低或流失最差、获客最猛的选项。"""
    def choose(s, g, opts, sp):
        def sc(i):
            fx = opts[i]['fx']
            if 'price' in fx: return {9: 3, 29: 1, 79: 0}[fx['price']]
            v = -fx.get('nps', 0) - 2 * fx.get('npsT', (0, 0))[0]
            if 'churn' in fx and fx['churn'][0] > 1: v += 5
            if 'grow' in fx: v += 30 * (fx['grow'][0] - 1)
            return v + s.rng.random()
        return max(range(len(opts)), key=sc)
    def ultimatum(s, g, k): g.emp[k]['wage'] *= 1.3; g.emp[k]['mood'] = 70
