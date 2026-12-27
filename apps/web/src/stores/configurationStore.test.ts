// Saves of a pump: one at a time, each based on the answer to the one before, and a refused
// save shows what the other person made of it.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useConfigurationStore, type ConfigurationData } from './configurationStore';

const calls: Array<{ method: string; body: Record<string, unknown> | null }> = [];
let answer: (method: string, body: Record<string, unknown> | null) => { status: number; json: unknown };

beforeEach(() => {
  calls.length = 0;
  vi.stubGlobal('fetch', async (_url: string, init: { method: string; body?: string }) => {
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ method: init.method, body });
    await new Promise(r => setTimeout(r, 5));
    const { status, json } = answer(init.method, body);
    return new Response(JSON.stringify(json), { status });
  });
  useConfigurationStore.setState({ config: { id: 'p1', speedRpm: 1750 } as ConfigurationData, error: null });
});

describe('saving a pump', () => {
  it('bases each save on the answer to the one before it', async () => {
    answer = (_m, body) => ({ status: 200, json: { id: 'p1', speedRpm: body!.speed_rpm } });
    const { updateConfiguration } = useConfigurationStore.getState();
    await Promise.all([updateConfiguration('p1', { speed_rpm: 1700 }), updateConfiguration('p1', { speed_rpm: 1600 })]);
    expect(calls.map(c => c.body)).toEqual([
      { speed_rpm: 1700, based_on: { speed_rpm: 1750 } },
      { speed_rpm: 1600, based_on: { speed_rpm: 1700 } },
    ]);
    expect(useConfigurationStore.getState()).toMatchObject({ saving: false, config: { speedRpm: 1600 } });
  });

  it('shows the other person’s value when the save is refused, and can save again', async () => {
    answer = method => method === 'PUT'
      ? { status: 409, json: { error: 'someone else changed the speed', code: 'EDIT_CONFLICT' } }
      : { status: 200, json: { id: 'p1', speedRpm: 1180 } };
    await useConfigurationStore.getState().updateConfiguration('p1', { speed_rpm: 1700 });
    expect(calls.map(c => c.method)).toEqual(['PUT', 'GET']);
    expect(useConfigurationStore.getState().config?.speedRpm).toBe(1180);

    answer = (_m, body) => ({ status: 200, json: { id: 'p1', speedRpm: body!.speed_rpm } });
    await useConfigurationStore.getState().updateConfiguration('p1', { speed_rpm: 1700 });
    expect(calls[2].body).toEqual({ speed_rpm: 1700, based_on: { speed_rpm: 1180 } });
  });
});
