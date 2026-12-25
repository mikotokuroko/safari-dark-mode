import {expect, it, vi} from 'vitest';
import {sendRuntimeMessage} from '../src/shared/webextension';

vi.mock('../src/content/upstream-config', () => ({getDetectorHint: vi.fn()}));

const enableEngine = vi.hoisted(() => vi.fn());
vi.mock('../src/content/engine', () => ({enableEngine, disableEngine: vi.fn()}));
vi.mock('../src/shared/webextension', () => ({
  sendRuntimeMessage: vi.fn(async () => ({enabled: true})),
}));

it('starts before the body exists, applies settings once, and supplies status on demand', async () => {
  const body = document.body;
  body.remove();
  type RuntimeListener = Parameters<typeof chrome.runtime.onMessage.addListener>[0];
  const addListener = vi.fn<(listener: RuntimeListener) => void>();
  vi.stubGlobal('chrome', {runtime: {onMessage: {addListener}}});
  try {
    await import('../src/content/index');
    await vi.waitFor(() => {
      expect(enableEngine).toHaveBeenCalled();
    });
    expect(document.getElementById('safari-dark-mode-preload')).toBeNull();
    expect(enableEngine).toHaveBeenCalledTimes(1);
    expect(sendRuntimeMessage).toHaveBeenCalledExactlyOnceWith({type: 'get-settings'});

    const listener = addListener.mock.calls[0]?.[0];
    const reply = vi.fn();
    listener?.({type: 'settings-changed', settings: {enabled: true, siteModes: {'other.example': 'off'}}}, {}, reply);
    expect(enableEngine).toHaveBeenCalledTimes(1);

    listener?.({type: 'settings-changed', settings: {enabled: true, brightness: 90}}, {}, reply);
    expect(enableEngine).toHaveBeenCalledTimes(2);

    listener?.({type: 'read-page-state'}, {}, reply);
    expect(reply).toHaveBeenLastCalledWith({hostname: location.hostname, status: 'darkened'});
  } finally {
    document.documentElement.append(body);
    vi.unstubAllGlobals();
  }
});
