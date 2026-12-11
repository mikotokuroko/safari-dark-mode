import {expect, it, vi} from 'vitest';
import {sendTabMessage} from '../src/shared/webextension';

vi.mock('../src/background/storage', () => ({initializeSettings: vi.fn()}));
vi.mock('../src/shared/webextension', () => ({sendTabMessage: vi.fn()}));

it('looks up the top-frame page status on demand and handles unavailable content', async () => {
  type RuntimeListener = Parameters<typeof chrome.runtime.onMessage.addListener>[0];
  const addListener = vi.fn<(listener: RuntimeListener) => void>();
  vi.stubGlobal('chrome', {runtime: {onMessage: {addListener}, onInstalled: {addListener: vi.fn()}}});
  try {
    await import('../src/background/index');
    const listener = addListener.mock.calls[0]?.[0];
    expect(listener).toBeTypeOf('function');
    const getStatus = (): Promise<unknown> =>
      new Promise((resolve) => {
        listener?.({type: 'get-page-state', tabId: 7}, {}, resolve);
      });

    const state = {hostname: 'example.com', status: 'native-dark'};
    vi.mocked(sendTabMessage).mockResolvedValueOnce(state);
    await expect(getStatus()).resolves.toEqual(state);
    expect(sendTabMessage).toHaveBeenLastCalledWith(7, {type: 'read-page-state'}, {frameId: 0});

    vi.mocked(sendTabMessage).mockRejectedValueOnce(new Error('Missing content script'));
    await expect(getStatus()).resolves.toBeUndefined();
  } finally {
    vi.unstubAllGlobals();
  }
});
