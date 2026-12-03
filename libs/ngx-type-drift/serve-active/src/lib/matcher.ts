import type { HttpMethod, HttpRule, UrlPattern } from '@ribaldry/ngx-type-drift';

const regexCache = new Map<string, RegExp>();

function escapeRegex(s: string): string {
  return s.replace(/[.+^${}()|[\]\\]/g, '\\$&');
}

/** Converts a glob such as `/api/users/:id/**` into an anchored RegExp. */
export function globToRegExp(glob: string): RegExp {
  let out = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        // `**/` also matches zero segments.
        if (glob[i + 2] === '/') {
          out += '(?:.*/)?';
          i += 2;
        } else {
          out += '.*';
          i += 1;
        }
      } else {
        out += '[^/]*';
      }
    } else if (c === '?') {
      out += '\\?';
    } else if (c === ':' && /[A-Za-z_]/.test(glob[i + 1] ?? '')) {
      while (/\w/.test(glob[i + 1] ?? '')) i++;
      out += '[^/?#]+';
    } else {
      out += escapeRegex(c);
    }
  }
  return new RegExp(`^${out}$`);
}

function compile(pattern: UrlPattern): RegExp {
  const key = typeof pattern === 'string' ? `g:${pattern}` : `r:${pattern.flags ?? ''}:${pattern.regex}`;
  let re = regexCache.get(key);
  if (!re) {
    re = typeof pattern === 'string' ? globToRegExp(pattern) : new RegExp(pattern.regex, pattern.flags);
    regexCache.set(key, re);
  }
  return re;
}

/**
 * Tests a URL against a pattern.
 *
 * Glob patterns ignore the query string unless they contain `?`, and patterns
 * starting with `/` are also tested against the URL's path alone.
 */
export function urlMatches(pattern: UrlPattern, url: string): boolean {
  const re = compile(pattern);
  if (typeof pattern !== 'string') return re.test(url);

  const keepQuery = pattern.includes('?');
  const target = keepQuery ? url : url.split(/[?#]/)[0];
  if (re.test(target)) return true;

  if (pattern.startsWith('/')) {
    const path = toPath(target);
    if (path !== target && re.test(path)) return true;
  }
  return false;
}

function toPath(url: string): string {
  const m = /^[a-z][a-z0-9+.-]*:\/\/[^/]*(\/.*)?$/i.exec(url);
  if (m) return m[1] ?? '/';
  return url;
}

export function methodMatches(rule: Pick<HttpRule, 'method'>, method: string): boolean {
  const m = rule.method;
  if (m === undefined || m === '*') return true;
  const upper = method.toUpperCase() as HttpMethod;
  return Array.isArray(m) ? m.some((x) => x.toUpperCase() === upper) : m.toUpperCase() === upper;
}

export function patternLabel(pattern: UrlPattern): string {
  return typeof pattern === 'string' ? pattern : `/${pattern.regex}/${pattern.flags ?? ''}`;
}

/** Returns true when every key in `match` equals the corresponding top-level property of `value`. */
export function discriminatorMatches(
  match: Record<string, unknown> | undefined,
  value: unknown,
): boolean {
  if (!match) return true;
  if (value === null || typeof value !== 'object') return false;
  const obj = value as Record<string, unknown>;
  return Object.entries(match).every(([k, v]) => obj[k] === v);
}
