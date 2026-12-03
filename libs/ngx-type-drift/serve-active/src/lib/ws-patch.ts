import type { TypeDriftEngine } from './engine';

const PATCHED = Symbol.for('ngx-type-drift.ws');

type WsCtor = typeof WebSocket & { [PATCHED]?: { native: typeof WebSocket } };

/**
 * Wraps `globalThis.WebSocket` so outgoing `send()` payloads and incoming
 * `message` events are checked against the `ws` rules. Works for raw
 * sockets, rxjs `webSocket()` and any library built on the native class.
 *
 * Returns a function that restores the native constructor.
 */
export function installWebSocketPatch(engine: Pick<TypeDriftEngine, 'checkWs'>): () => void {
  const g = globalThis as { WebSocket?: WsCtor };
  const Current = g.WebSocket;
  if (!Current) return () => undefined;
  if (Current[PATCHED]) return () => undefined;

  const Native = Current;

  class TypeDriftWebSocket extends Native {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols);
      this.addEventListener('message', (ev: MessageEvent) => {
        void engine.checkWs('in', this.url, ev.data);
      });
    }

    override send(data: string | ArrayBufferLike | Blob | ArrayBufferView): void {
      void engine.checkWs('out', this.url, data);
      super.send(data);
    }
  }

  Object.defineProperty(TypeDriftWebSocket, PATCHED, { value: { native: Native } });
  Object.defineProperty(TypeDriftWebSocket, 'name', { value: 'WebSocket' });
  g.WebSocket = TypeDriftWebSocket as WsCtor;

  return () => {
    if (g.WebSocket === (TypeDriftWebSocket as WsCtor)) g.WebSocket = Native;
  };
}
