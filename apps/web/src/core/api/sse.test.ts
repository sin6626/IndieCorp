import assert from 'node:assert/strict';
import test from 'node:test';
import { FakeEventSource } from '../game/testing.ts';
import { REOPEN_DELAY_MS, openEventStream } from './sse.ts';
import type { ServerEvent } from './types.ts';

test('解析事件；不合契约的丢掉；连接彻底关闭后新建连接，断开与恢复都回报', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const sources: FakeEventSource[] = [];
  const events: ServerEvent[] = [];
  const states: string[] = [];
  const stop = openEventStream('/events?token=x', (url) => sources[sources.push(new FakeEventSource(url)) - 1]!, {
    onEvent: (event) => events.push(event),
    onDown: () => states.push('down'),
    onUp: () => states.push('up'),
  });

  sources[0]!.emit('open');
  sources[0]!.emit('system.status', { status: 'ok', officialAgents: 'on' }, '7');
  sources[0]!.emit('request.acked', { requestId: 'req-1', ackAt: '2026-12-14T13:00:00Z' }, '8');
  sources[0]!.emit('request.acked', { requestId: 'req-1' }, '9');
  assert.deepEqual(
    events.map((event) => [event.event, event.id]),
    [
      ['system.status', null],
      ['request.acked', 8],
    ],
  );

  // 原生 EventSource 重连中（CONNECTING）：自己不新建连接，它会带 Last-Event-ID 重连。
  sources[0]!.readyState = 0;
  sources[0]!.emit('error');
  t.mock.timers.tick(REOPEN_DELAY_MS);
  assert.equal(sources.length, 1);

  sources[0]!.readyState = 2;
  sources[0]!.emit('error');
  t.mock.timers.tick(REOPEN_DELAY_MS);
  assert.equal(sources.length, 2);
  sources[1]!.emit('open');
  assert.deepEqual(states, ['up', 'down', 'down', 'up']);

  stop();
  assert.ok(sources[1]!.closed);
  sources[1]!.emit('error');
  t.mock.timers.tick(REOPEN_DELAY_MS);
  assert.equal(sources.length, 2);
});
