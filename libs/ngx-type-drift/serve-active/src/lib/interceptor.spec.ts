import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Injectable } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { DriftReport, TypeDriftRuntimeConfig } from '@ribaldry/ngx-type-drift';
import { TYPE_DRIFT_CONFIG_LOADER } from './engine';
import { provideTypeDrift, typeDriftInterceptors } from './provide';

const postSchema = {
  $ref: '#/definitions/Post',
  definitions: {
    Post: {
      type: 'object',
      properties: { id: { type: 'number' }, title: { type: 'string' } },
      required: ['id', 'title'],
      additionalProperties: false,
    },
  },
};
const newPostSchema = {
  type: 'object',
  properties: { title: { type: 'string' } },
  required: ['title'],
};

function runtime(partial: Partial<TypeDriftRuntimeConfig> = {}): TypeDriftRuntimeConfig {
  return {
    enabled: true,
    mode: 'errors',
    strict: false,
    reportToTerminal: false,
    http: [
      {
        url: '/posts/:id',
        method: 'GET',
        response: { type: 'Post', from: 'post.ts' },
      },
      {
        url: '/posts',
        method: 'POST',
        request: { type: 'NewPost', from: 'post.ts' },
        response: { type: 'Post', from: 'post.ts' },
      },
    ],
    ws: [],
    schemas: { 'post.ts#Post': postSchema, 'post.ts#NewPost': newPostSchema },
    schemaErrors: {},
    ...partial,
  };
}

@Injectable({ providedIn: 'root' })
class Recorder {
  reports: DriftReport[] = [];
}

/** Lets pending promise chains (config load → validate → dispatch) settle. */
const flush = () => new Promise((r) => setTimeout(r, 0));

function setup(cfg: TypeDriftRuntimeConfig | null, onDrift?: (r: DriftReport) => void) {
  const drifts: DriftReport[] = [];
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(withInterceptors([...typeDriftInterceptors])),
      provideHttpClientTesting(),
      provideTypeDrift({
        onDrift: onDrift ?? ((r) => drifts.push(r)),
        onCheck: (r) => TestBed.inject(Recorder).reports.push(r),
      }),
      { provide: TYPE_DRIFT_CONFIG_LOADER, useValue: () => Promise.resolve(cfg) },
    ],
  });
  return {
    http: TestBed.inject(HttpClient),
    ctrl: TestBed.inject(HttpTestingController),
    drifts,
    checks: TestBed.inject(Recorder).reports,
  };
}

describe('typeDriftInterceptor', () => {
  beforeEach(() => vi.spyOn(console, 'info').mockImplementation(() => undefined));
  afterEach(() => vi.restoreAllMocks());

  it('passes matching responses without reporting drift', async () => {
    const { http, ctrl, drifts, checks } = setup(runtime());
    let body: unknown;
    http.get('https://api.dev/posts/1').subscribe((b) => (body = b));
    ctrl.expectOne('https://api.dev/posts/1').flush({ id: 1, title: 'ok' });
    await flush();
    expect(body).toEqual({ id: 1, title: 'ok' });
    expect(drifts).toEqual([]);
    expect(checks).toEqual([expect.objectContaining({ ok: true, direction: 'response', type: 'Post' })]);
  });

  it('reports drift without altering the response', async () => {
    const { http, ctrl, drifts } = setup(runtime());
    let body: unknown;
    http.get('/posts/2').subscribe((b) => (body = b));
    ctrl.expectOne('/posts/2').flush({ id: '2' });
    await flush();
    expect(body).toEqual({ id: '2' });
    expect(drifts).toHaveLength(1);
    expect(drifts[0]).toMatchObject({ kind: 'http', method: 'GET', status: 200, ok: false, rule: '/posts/:id' });
    expect(drifts[0].errors!.map((e) => e.path).sort()).toEqual(['/id', '/title']);
  });

  it('checks request bodies on POST', async () => {
    const { http, ctrl, drifts } = setup(runtime());
    http.post('/posts', { title: 5 }).subscribe();
    ctrl.expectOne('/posts').flush({ id: 101, title: 'x' });
    await flush();
    expect(drifts).toEqual([expect.objectContaining({ direction: 'request', type: 'NewPost' })]);
  });

  it('ignores URLs and methods without a rule', async () => {
    const { http, ctrl, checks } = setup(runtime());
    http.get('/users/1').subscribe();
    http.delete('/posts/1').subscribe();
    ctrl.expectOne('/users/1').flush({ anything: true });
    ctrl.expectOne('/posts/1').flush({});
    await flush();
    expect(checks).toEqual([]);
  });

  it('only reports ok in boolean mode', async () => {
    const { http, ctrl, drifts } = setup(runtime({ mode: 'boolean' }));
    http.get('/posts/3').subscribe();
    ctrl.expectOne('/posts/3').flush({});
    await flush();
    expect(drifts[0].ok).toBe(false);
    expect(drifts[0].errors).toBeUndefined();
  });

  it('never breaks the app when the config is unavailable or the handler throws', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { http, ctrl } = setup(runtime(), () => {
      throw new Error('boom');
    });
    let body: unknown;
    http.get('/posts/4').subscribe((b) => (body = b));
    ctrl.expectOne('/posts/4').flush({});
    await flush();
    expect(body).toEqual({});
    expect(err).toHaveBeenCalledWith('[ngx-type-drift] onDrift/onCheck handler threw', expect.any(Error));
    warn.mockRestore();
  });

  it('falls back to console.error when no onDrift is given', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([...typeDriftInterceptors])),
        provideHttpClientTesting(),
        provideTypeDrift(),
        { provide: TYPE_DRIFT_CONFIG_LOADER, useValue: () => Promise.resolve(runtime()) },
      ],
    });
    TestBed.inject(HttpClient).get('/posts/5').subscribe();
    TestBed.inject(HttpTestingController).expectOne('/posts/5').flush({ id: 5 });
    await flush();
    expect(err).toHaveBeenCalledTimes(1);
    expect(err.mock.calls[0][0]).toContain('GET /posts/5: response body does not match Post (post.ts)');
    expect(err.mock.calls[0][0]).toContain('/title: missing required property "title"');
  });
});
