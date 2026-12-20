import { beforeEach, describe, expect, it, vi } from 'vitest';

const blob = vi.hoisted(() => ({ put: vi.fn(), get: vi.fn(), del: vi.fn() }));
const sqlFn = vi.hoisted(() => vi.fn());

vi.mock('@vercel/blob', async (orig) => ({
  ...(await orig<typeof import('@vercel/blob')>()),
  put: blob.put,
  get: blob.get,
  del: blob.del,
}));
vi.mock('@neondatabase/serverless', () => ({ neon: () => sqlFn }));

const { NeonBlobAnalysesRepository, ImageNotFoundError } = await import('./analyses.repository.js');

const row = {
  address: '주소',
  buildings: [],
  geo: { zoom: 19, originX: 0, originY: 0, width: 1, height: 1, mPerPx: 1 },
  state: { sensitivity: 0, globalOffset: [0, 0] as [number, number], offsets: {}, excludedIds: [] },
  result: {
    params: { blueMinusRed: 8, greenMinusRed: 8, brightnessMin: 210, brightnessMax: 420, minBlobM2: 4, shadowBrightnessMax: 190 },
    results: [],
    totals: { denominatorM2: 0, moduleAreaM2: 0, arrayAreaM2: 0, ratioModule: null, ratioArray: null },
  },
};

describe('NeonBlobAnalysesRepository', () => {
  beforeEach(() => {
    blob.put.mockReset().mockResolvedValue({});
    blob.get.mockReset();
    blob.del.mockReset().mockResolvedValue(undefined);
    sqlFn.mockReset();
  });

  it('stores image and mask privately, then inserts the row', async () => {
    sqlFn.mockResolvedValue([{ created_at: new Date('2026-12-20T00:00:00Z') }]);
    const repo = new NeonBlobAnalysesRepository('postgresql://x', 'tok');
    const out = await repo.create(row, Buffer.from('j'), Buffer.from('m'));
    expect(out.imagePath).toBe(`imagery/${out.id}.jpg`);
    expect(out.createdAt).toBe('2026-12-20T00:00:00.000Z');
    expect(blob.put).toHaveBeenCalledWith(`imagery/${out.id}.jpg`, Buffer.from('j'),
      expect.objectContaining({ access: 'private', token: 'tok', contentType: 'image/jpeg', addRandomSuffix: false }));
    expect(blob.put).toHaveBeenCalledWith(`imagery/${out.id}-mask.png`, Buffer.from('m'),
      expect.objectContaining({ access: 'private', token: 'tok', contentType: 'image/png' }));
    expect(blob.del).not.toHaveBeenCalled();
  });

  it('deletes uploaded blobs and rethrows when the insert fails', async () => {
    const boom = new Error('db down');
    sqlFn.mockRejectedValue(boom);
    const repo = new NeonBlobAnalysesRepository('postgresql://x', 'tok');
    await expect(repo.create(row, Buffer.from('j'), Buffer.from('m'))).rejects.toBe(boom);
    const [paths, opts] = blob.del.mock.calls[0]!;
    expect(paths).toHaveLength(2);
    expect(paths[0]).toMatch(/^imagery\/.+\.jpg$/);
    expect(paths[1]).toMatch(/^imagery\/.+-mask\.png$/);
    expect(opts).toEqual({ token: 'tok' });
  });

  it('maps a missing blob to ImageNotFoundError', async () => {
    blob.get.mockResolvedValue(null);
    const repo = new NeonBlobAnalysesRepository('postgresql://x', 'tok');
    await expect(repo.getMask('id')).rejects.toBeInstanceOf(ImageNotFoundError);
    expect(blob.get).toHaveBeenCalledWith('imagery/id-mask.png', expect.objectContaining({ access: 'private', token: 'tok' }));
  });

  it('reads a private blob into a Buffer', async () => {
    blob.get.mockResolvedValue({ statusCode: 200, stream: new Response('abc').body });
    const repo = new NeonBlobAnalysesRepository('postgresql://x', 'tok');
    expect((await repo.getImage('imagery/x.jpg')).toString()).toBe('abc');
  });
});
