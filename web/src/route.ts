export type Route =
  | { name: 'new' }
  | { name: 'analysis'; id: string }
  | { name: 'report'; id: string }
  | { name: 'history' }
  | { name: 'batches' }
  | { name: 'batch'; id: string };

/** location.hash를 화면으로 바꾼다. 알 수 없는 주소는 새 분석 화면. */
export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, '').replace(/\?.*$/, '');
  if (path === '/history') return { name: 'history' };
  if (path === '/batches') return { name: 'batches' };
  let m = /^\/a\/([^/]+)\/report$/.exec(path);
  if (m) return { name: 'report', id: decodeURIComponent(m[1]) };
  m = /^\/b\/([^/]+)$/.exec(path);
  if (m) return { name: 'batch', id: decodeURIComponent(m[1]) };
  m = /^\/a\/([^/]+)$/.exec(path);
  if (m) return { name: 'analysis', id: decodeURIComponent(m[1]) };
  return { name: 'new' };
}

export function analysisHash(id: string): string {
  return `#/a/${encodeURIComponent(id)}`;
}

export function batchHash(id: string): string {
  return `#/b/${encodeURIComponent(id)}`;
}
