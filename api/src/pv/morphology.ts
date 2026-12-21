// 모든 함수는 새 배열을 돌려준다. 영상 밖은 0으로 본다.
// 사각형 구조 요소는 가로·세로 1차원 패스로 나눠 처리한다(픽셀당 상수 시간).

/**
 * 길이 n인 한 줄(start에서 step 간격)에 반지름 r의 창을 적용한다.
 * 창 안의 1의 개수를 슬라이딩 방식으로 유지한다.
 * erode: 창이 영상 안에 다 들어 있고 전부 1일 때만 1. dilate: 창에 1이 하나라도 있으면 1.
 */
function passLine(src: Uint8Array, dst: Uint8Array, start: number, step: number, n: number, r: number, erode: boolean): void {
  const k = 2 * r + 1;
  let cnt = 0;
  const init = Math.min(r, n - 1);
  for (let i = 0; i <= init; i++) cnt += src[start + i * step];
  for (let x = 0; x < n; x++) {
    dst[start + x * step] = erode ? (cnt === k ? 1 : 0) : cnt > 0 ? 1 : 0;
    const rem = x - r;
    if (rem >= 0) cnt -= src[start + rem * step];
    const add = x + 1 + r;
    if (add < n) cnt += src[start + add * step];
  }
}

function rectFilter(m: Uint8Array, w: number, h: number, k: number, erode: boolean): Uint8Array {
  const r = (k - 1) >> 1;
  const tmp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);
  if (w === 0 || h === 0) return out;
  for (let y = 0; y < h; y++) passLine(m, tmp, y * w, 1, w, r, erode);
  for (let x = 0; x < w; x++) passLine(tmp, out, x, w, h, r, erode);
  return out;
}

function erode(m: Uint8Array, w: number, h: number, k: number): Uint8Array {
  return rectFilter(m, w, h, k, true);
}

export function dilate(m: Uint8Array, w: number, h: number, k: number): Uint8Array {
  return rectFilter(m, w, h, k, false);
}

export function close(m: Uint8Array, w: number, h: number, k: number): Uint8Array {
  return erode(dilate(m, w, h, k), w, h, k);
}

/** 전부 1인 2×2 블록에 속한 픽셀만 남긴다. */
export function open2x2(m: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 0; y + 1 < h; y++) {
    for (let x = 0; x + 1 < w; x++) {
      const i = y * w + x;
      if (m[i] && m[i + 1] && m[i + w] && m[i + w + 1]) {
        out[i] = 1;
        out[i + 1] = 1;
        out[i + w] = 1;
        out[i + w + 1] = 1;
      }
    }
  }
  return out;
}

/** 영상 가장자리에서 4-연결로 닿는 0을 제외한 나머지 0을 1로 채운다. */
export function fillHoles(m: Uint8Array, w: number, h: number): Uint8Array {
  const reached = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;
  const seed = (i: number) => {
    if (!m[i] && !reached[i]) {
      reached[i] = 1;
      queue[tail++] = i;
    }
  };
  for (let x = 0; x < w; x++) {
    seed(x);
    seed((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    seed(y * w);
    seed(y * w + w - 1);
  }
  while (head < tail) {
    const i = queue[head++];
    const x = i % w;
    const y = (i - x) / w;
    if (x > 0) seed(i - 1);
    if (x + 1 < w) seed(i + 1);
    if (y > 0) seed(i - w);
    if (y + 1 < h) seed(i + w);
  }
  const out = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) out[i] = m[i] || !reached[i] ? 1 : 0;
  return out;
}

/** 4-연결 1-덩어리 중 minPx 미만인 것을 지운다. 스택 기반(재귀 없음). */
export function removeSmallComponents(m: Uint8Array, w: number, h: number, minPx: number): Uint8Array {
  const out = Uint8Array.from(m);
  const visited = new Uint8Array(w * h);
  // 한 덩어리의 픽셀 목록을 겸하는 버퍼. 덩어리마다 0부터 다시 쓴다.
  const comp = new Int32Array(w * h);
  for (let s = 0; s < w * h; s++) {
    if (!m[s] || visited[s]) continue;
    let top = 0;
    comp[top++] = s;
    visited[s] = 1;
    let head = 0;
    while (head < top) {
      const i = comp[head++];
      const x = i % w;
      const y = (i - x) / w;
      if (x > 0 && m[i - 1] && !visited[i - 1]) { visited[i - 1] = 1; comp[top++] = i - 1; }
      if (x + 1 < w && m[i + 1] && !visited[i + 1]) { visited[i + 1] = 1; comp[top++] = i + 1; }
      if (y > 0 && m[i - w] && !visited[i - w]) { visited[i - w] = 1; comp[top++] = i - w; }
      if (y + 1 < h && m[i + w] && !visited[i + w]) { visited[i + w] = 1; comp[top++] = i + w; }
    }
    if (top < minPx) {
      for (let j = 0; j < top; j++) out[comp[j]] = 0;
    }
  }
  return out;
}

/** 열기(깎은 뒤 다시 키우기): k×k 사각형이 들어가지 않는 가는 띠와 작은 돌기를 지운다. */
export function open(m: Uint8Array, w: number, h: number, k: number): Uint8Array {
  return dilate(erode(m, w, h, k), w, h, k);
}
