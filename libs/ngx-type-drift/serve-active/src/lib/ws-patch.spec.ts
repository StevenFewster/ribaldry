import { installWebSocketPatch } from './ws-patch';

class FakeWebSocket extends EventTarget {
  static readonly OPEN = 1;
  sent: unknown[] = [];
  constructor(public url: string) {
    super();
  }
  send(data: unknown) {
    this.sent.push(data);
  }
  receive(data: unknown) {
    this.dispatchEvent(new MessageEvent('message', { data }));
  }
}

describe('installWebSocketPatch', () => {
  const g = globalThis as unknown as { WebSocket: unknown };
  let original: unknown;

  beforeEach(() => {
    original = g.WebSocket;
    g.WebSocket = FakeWebSocket;
  });
  afterEach(() => {
    g.WebSocket = original;
  });

  it('checks outgoing and incoming messages and restores the native class', () => {
    const checkWs = vi.fn().mockResolvedValue([]);
    const restore = installWebSocketPatch({ checkWs });

    const Ws = g.WebSocket as typeof FakeWebSocket;
    expect(Ws).not.toBe(FakeWebSocket);
    const ws = new Ws('wss://echo.test/');
    expect(ws).toBeInstanceOf(FakeWebSocket);
    expect(Ws.OPEN).toBe(1);

    ws.send('{"a":1}');
    expect(ws.sent).toEqual(['{"a":1}']);
    ws.receive('{"b":2}');

    expect(checkWs).toHaveBeenNthCalledWith(1, 'out', 'wss://echo.test/', '{"a":1}');
    expect(checkWs).toHaveBeenNthCalledWith(2, 'in', 'wss://echo.test/', '{"b":2}');

    // Installing twice is a no-op.
    installWebSocketPatch({ checkWs })();
    expect(g.WebSocket).toBe(Ws);

    restore();
    expect(g.WebSocket).toBe(FakeWebSocket);
  });
});
