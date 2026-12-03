import { JsonPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import {
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { TYPE_DRIFT_ACTIVE, type DriftReport } from '@ribaldry/ngx-type-drift/serve';
import type { Observable } from 'rxjs';
import { DriftLog, type ReporterMode } from './drift-log';
import { HOSTED_DEMO } from './hosted';
import { SNIPPETS } from './snippets';
import type { ChatMessage } from './models/chat';
import type { NewPost, Post } from './models/post';
import type { Todo } from './models/todo';
import type { User } from './models/user';

const API = 'https://jsonplaceholder.typicode.com';
const WS_URL = 'wss://echo.websocket.org/';

interface Scenario {
  id: string;
  label: string;
  method: 'GET' | 'POST' | 'WS';
  url: string;
  type: string;
  expect: 'pass' | 'drift';
  note: string;
  run: () => Observable<unknown> | void;
}

interface ScenarioState {
  startedAt: number;
  response?: unknown;
  error?: string;
  /** For WebSocket scenarios: the JSON sent, used to tell the two chat cards apart. */
  sent?: string;
}

@Component({
  selector: 'app-root',
  imports: [JsonPipe],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  private readonly http = inject(HttpClient);
  protected readonly log = inject(DriftLog);
  protected readonly active = TYPE_DRIFT_ACTIVE;
  protected readonly hosted = HOSTED_DEMO;
  protected readonly snippets = SNIPPETS;

  private socket?: WebSocket;
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');

  protected readonly scenarios: Scenario[] = [
    {
      id: 'get-post',
      label: 'Fetch a post',
      method: 'GET',
      url: `${API}/posts/1`,
      type: 'Post',
      expect: 'pass',
      note: 'The interface matches the API exactly.',
      run: () => this.http.get<Post>(`${API}/posts/1`),
    },
    {
      id: 'list-posts',
      label: 'List posts',
      method: 'GET',
      url: `${API}/posts`,
      type: 'Post[]',
      expect: 'pass',
      note: 'Array types use the Post[] syntax in the rule.',
      run: () => this.http.get<Post[]>(`${API}/posts`),
    },
    {
      id: 'get-user',
      label: 'Fetch a user',
      method: 'GET',
      url: `${API}/users/1`,
      type: 'User',
      expect: 'pass',
      note: 'Nested Address, Company and geo objects are all checked.',
      run: () => this.http.get<User>(`${API}/users/1`),
    },
    {
      id: 'create-post',
      label: 'Create a post',
      method: 'POST',
      url: `${API}/posts`,
      type: 'NewPost → Post',
      expect: 'pass',
      note: 'Checks both the request body and the response body.',
      run: () =>
        this.http.post<Post>(`${API}/posts`, {
          userId: 1,
          title: 'Type drift',
          body: 'Request and response are both checked.',
        } satisfies NewPost),
    },
    {
      id: 'get-todo',
      label: 'Fetch a todo',
      method: 'GET',
      url: `${API}/todos/1`,
      type: 'Todo',
      expect: 'drift',
      note: 'Deliberately wrong interface: completed is typed as a string, and it declares a dueDate the API never sends.',
      run: () => this.http.get<Todo>(`${API}/todos/1`),
    },
    {
      id: 'ws-good',
      label: 'Send a chat message',
      method: 'WS',
      url: WS_URL,
      type: 'ChatMessage',
      expect: 'pass',
      note: 'Outgoing message and its echo both match.',
      run: () => this.send('ws-good', { kind: 'chat', user: 'ada', text: 'hello', sentAt: Date.now() } satisfies ChatMessage),
    },
    {
      id: 'ws-bad',
      label: 'Send a bad chat message',
      method: 'WS',
      url: WS_URL,
      type: 'ChatMessage',
      expect: 'drift',
      note: 'user is a number and sentAt is missing, so the outgoing message and its echo both drift.',
      run: () => this.send('ws-bad', { kind: 'chat', user: 42, text: 'oops' }),
    },
  ];

  protected readonly state = signal<Record<string, ScenarioState>>({});

  /** Reports for a scenario since it was last run. */
  protected readonly results = computed(() => {
    const out: Record<string, DriftReport[]> = {};
    const state = this.state();
    for (const s of this.scenarios) {
      const st = state[s.id];
      out[s.id] = st
        ? this.log
            .reports()
            .filter(
              (r) =>
                r.timestamp >= st.startedAt &&
                r.url === s.url &&
                (s.method === 'WS'
                  ? r.kind === 'ws' && JSON.stringify(r.payload) === st.sent
                  : r.method === s.method),
            )
            .reverse()
        : [];
    }
    return out;
  });

  protected readonly current = computed(() => this.log.queue()[0] ?? null);

  constructor() {
    // Open or close the native <dialog> as the drift queue changes.
    effect(() => {
      const dlg = this.dialog()?.nativeElement;
      if (!dlg) return;
      if (this.current() && !dlg.open) dlg.showModal();
      if (!this.current() && dlg.open) dlg.close();
    });
    inject(DestroyRef).onDestroy(() => this.socket?.close());
  }

  protected setMode(mode: ReporterMode): void {
    this.log.mode.set(mode);
  }

  protected run(s: Scenario): void {
    this.state.update((st) => ({ ...st, [s.id]: { startedAt: Date.now() } }));
    const result = s.run();
    result?.subscribe({
      next: (response) => this.patch(s.id, { response }),
      error: (e: unknown) => this.patch(s.id, { error: e instanceof Error ? e.message : String(e) }),
    });
  }

  protected runAll(): void {
    for (const s of this.scenarios) this.run(s);
  }

  protected status(id: string): 'idle' | 'pending' | 'pass' | 'drift' {
    if (!this.state()[id]) return 'idle';
    const r = this.results()[id];
    if (!r.length) return 'pending';
    return r.some((x) => !x.ok) ? 'drift' : 'pass';
  }

  protected dismiss(): void {
    this.log.dismiss();
  }

  private patch(id: string, patch: Partial<ScenarioState>): void {
    this.state.update((st) => ({ ...st, [id]: { ...st[id], ...patch } }));
  }

  /** Payloads waiting for their echo, mapped to the scenario that sent them. */
  private readonly awaitingEcho = new Map<string, string>();

  private send(id: string, message: object): void {
    const payload = JSON.stringify(message);
    this.patch(id, { sent: payload });
    this.awaitingEcho.set(payload, id);
    const ws = this.connect();
    if (ws.readyState === WebSocket.OPEN) ws.send(payload);
    else ws.addEventListener('open', () => ws.send(payload), { once: true });
  }

  private connect(): WebSocket {
    if (this.socket && this.socket.readyState <= WebSocket.OPEN) return this.socket;
    const ws = new WebSocket(WS_URL);
    ws.addEventListener('message', (ev: MessageEvent) => {
      const id = typeof ev.data === 'string' ? this.awaitingEcho.get(ev.data) : undefined;
      if (!id) return; // e.g. the echo server's greeting
      this.awaitingEcho.delete(ev.data);
      this.patch(id, { response: JSON.parse(ev.data) });
    });
    ws.addEventListener('error', () => {
      for (const id of new Set(this.awaitingEcho.values())) this.patch(id, { error: 'WebSocket connection failed' });
      this.awaitingEcho.clear();
    });
    this.socket = ws;
    return ws;
  }
}
