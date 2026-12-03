import { discriminatorMatches, globToRegExp, methodMatches, urlMatches } from './matcher';

describe('globToRegExp', () => {
  it('treats * as a single segment and ** as any depth', () => {
    expect(globToRegExp('/a/*').test('/a/b')).toBe(true);
    expect(globToRegExp('/a/*').test('/a/b/c')).toBe(false);
    expect(globToRegExp('/a/**').test('/a/b/c')).toBe(true);
    expect(globToRegExp('**/posts').test('https://x.dev/api/posts')).toBe(true);
    expect(globToRegExp('**/posts').test('posts')).toBe(true);
  });

  it('supports :param segments and escapes regex characters', () => {
    expect(globToRegExp('/users/:id').test('/users/42')).toBe(true);
    expect(globToRegExp('/users/:id').test('/users/42/posts')).toBe(false);
    expect(globToRegExp('/file.json').test('/fileXjson')).toBe(false);
  });

  it('does not treat a URL scheme or port as a param', () => {
    expect(globToRegExp('http://localhost:3000/x').test('http://localhost:3000/x')).toBe(true);
  });
});

describe('urlMatches', () => {
  it('ignores the query string unless the pattern has one', () => {
    expect(urlMatches('/posts', '/posts?userId=1')).toBe(true);
    expect(urlMatches('/posts?userId=*', '/posts?userId=1')).toBe(true);
  });

  it('matches path patterns against absolute URLs', () => {
    expect(urlMatches('/posts/:id', 'https://jsonplaceholder.typicode.com/posts/1')).toBe(true);
    expect(urlMatches('/todos/:id', 'https://jsonplaceholder.typicode.com/posts/1')).toBe(false);
  });

  it('matches full-URL globs', () => {
    expect(urlMatches('https://jsonplaceholder.typicode.com/**', 'https://jsonplaceholder.typicode.com/a/b')).toBe(true);
    expect(urlMatches('https://other.dev/**', 'https://jsonplaceholder.typicode.com/a')).toBe(false);
  });

  it('supports regex patterns', () => {
    expect(urlMatches({ regex: '/posts/\\d+$' }, 'https://x/posts/12')).toBe(true);
    expect(urlMatches({ regex: '/POSTS', flags: 'i' }, '/posts')).toBe(true);
  });
});

describe('methodMatches', () => {
  it('handles undefined, *, single and list', () => {
    expect(methodMatches({}, 'GET')).toBe(true);
    expect(methodMatches({ method: '*' }, 'DELETE')).toBe(true);
    expect(methodMatches({ method: 'POST' }, 'post')).toBe(true);
    expect(methodMatches({ method: ['PUT', 'PATCH'] }, 'PATCH')).toBe(true);
    expect(methodMatches({ method: ['PUT', 'PATCH'] }, 'GET')).toBe(false);
  });
});

describe('discriminatorMatches', () => {
  it('compares top-level properties', () => {
    expect(discriminatorMatches(undefined, 1)).toBe(true);
    expect(discriminatorMatches({ kind: 'chat' }, { kind: 'chat', x: 1 })).toBe(true);
    expect(discriminatorMatches({ kind: 'chat' }, { kind: 'ping' })).toBe(false);
    expect(discriminatorMatches({ kind: 'chat' }, 'chat')).toBe(false);
  });
});
