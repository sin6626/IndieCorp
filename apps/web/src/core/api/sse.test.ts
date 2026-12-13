import assert from 'node:assert/strict';
import test from 'node:test';
import { FakeEventSource } from '../game/testing.ts';
import { REOPEN_DELAY_MS, SESSION_EVENTS, closeOnPageHide, openEventStream } from './sse.ts';
import type { ServerEvent } from './types.ts';

test('解析事件；不合契约的丢掉；连接彻底关闭后新建连接，断开与恢复都回报', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const sources: FakeEventSource[] = [];
  const events: ServerEvent[] = [];
  const states: string[] = [];
  const stop = openEventStream('/events?token=x', (url) => sources[sources.push(new FakeEventSource(url)) - 1]!, SESSION_EVENTS, {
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

test('离开页面时关掉事件流；从往返缓存恢复时用同一组监听器重连；关闭后不再重连', () => {
  const sources: FakeEventSource[] = [];
  let page: ((shown: boolean) => void) | null = null;
  const open = closeOnPageHide((url) => sources[sources.push(new FakeEventSource(url)) - 1]!, {
    subscribe(listener) {
      page = listener;
      return () => (page = null);
    },
  });
  const received: string[] = [];
  const stream = open('/events?token=x');
  stream.addEventListener('request.acked', (event) => received.push(event.data));

  page!(false);
  assert.ok(sources[0]!.closed);
  page!(true);
  assert.equal(sources.length, 2);
  sources[1]!.emit('request.acked', { requestId: 'req-1' });
  assert.deepEqual(received, ['{"requestId":"req-1"}']);
  assert.equal(stream.readyState, 1);

  stream.close();
  assert.ok(sources[1]!.closed);
  assert.equal(page, null);
});
