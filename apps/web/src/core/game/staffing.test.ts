import assert from 'node:assert/strict';
import test from 'node:test';
import { fireRule, hireSpec } from './staffing.ts';
import { EXTERNAL, newGame } from './testing.ts';

test('人才市场的一条换成雇佣参数：官方员工只给 id，外部员工给地址加岗位', () => {
  assert.deepEqual(hireSpec({ id: 'blaze', address: 'agent1qblaze', official: true, hireable: true }), { staffId: 'blaze' });
  const external = { id: EXTERNAL, address: EXTERNAL, official: false, hireable: true, status: 'available', lastReplyAt: null, name: 'Scout', role: 'growth', persona: 'A growth scout.', author: null, authorLink: null, verifiedAt: '2026-12-14T07:00:00Z', ackCapable: true } as const;
  assert.deepEqual(hireSpec(external), { staffId: EXTERNAL, role: 'growth' });
});

test('解雇按钮：v1 不开放；决策中不可点；营业中遣散费 3 倍日费率，现金不够不可解雇', () => {
  const v1 = newGame();
  v1.controller.act({ type: 'decide', option: 'A' });
  assert.equal(fireRule(v1.controller.getSnapshot().state, 'mira').allowed, false);
  v1.controller.dispose();

  const { controller } = newGame({}, 7, 'v2');
  assert.equal(fireRule(controller.getSnapshot().state, 'mira').allowed, false, '决策卡打开时不可解雇');
  controller.act({ type: 'decide', option: 'A' });
  const state = controller.getSnapshot().state;
  const rate = state.staff.find((employee) => employee.profile.id === 'mira')!.dailyRate;
  assert.deepEqual(fireRule(state, 'mira'), { allowed: true, severance: rate * 3, needsReplacement: false, reason: null });
  assert.deepEqual(fireRule({ ...state, cash: rate * 3 - 1 }, 'mira').reason, 'content.hints.cannotAffordSeverance');
  controller.dispose();
});
