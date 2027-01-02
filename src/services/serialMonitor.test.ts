import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { monitorSerialPort, MonitorUsbReset, type MonitorCommands } from './serialMonitor';

const assertReset = { dataTerminalReady: false, requestToSend: true };
const releaseReset = { dataTerminalReady: false, requestToSend: false };

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

function monitorFixture(allowReconnect = false) {
  let input!: ReadableStreamDefaultController<Uint8Array>;
  const cancel = vi.fn();
  const write = vi.fn<(bytes: Uint8Array) => Promise<void>>().mockResolvedValue(undefined);
  const readable = new ReadableStream<Uint8Array>({
    start(controller) { input = controller; },
    cancel,
  });
  const writable = new WritableStream<Uint8Array>({ write: bytes => write(bytes) });
  const port = Object.assign(new EventTarget(), {
    readable, writable,
    connected: true,
    onconnect: null,
    ondisconnect: null,
    forget: vi.fn(async () => {}),
    getInfo: () => ({}),
    getSignals: vi.fn<SerialPort['getSignals']>(),
    setSignals: vi.fn<SerialPort['setSignals']>().mockResolvedValue(undefined),
    open: vi.fn<SerialPort['open']>().mockResolvedValue(undefined),
    close: vi.fn(async () => {
      if (readable.locked || writable.locked) throw new Error('Serial streams still locked');
    }),
  }) satisfies SerialPort;
  const controller = new AbortController();
  const onData = vi.fn<(bytes: Uint8Array) => void>();
  const onReady = vi.fn<(commands: MonitorCommands) => void>();
  const serial = new EventTarget();
  const waiting = vi.fn();
  const usbReset = new MonitorUsbReset(port, serial, () => allowReconnect, waiting);
  const reconnect = (returned: SerialPort) => serial.dispatchEvent(Object.assign(new Event('connect'), { port: returned }));
  const start = () => monitorSerialPort(port, { baudRate: 115200, signal: controller.signal, onReady, onData, usbReset });
  async function listen() {
    const done = start();
    await vi.advanceTimersByTimeAsync(100);
    expect(onReady).toHaveBeenCalledOnce();
    return { commands: onReady.mock.calls[0][0], done };
  }
  return { port, input, cancel, write, onData, onReady, start, listen, stop: () => controller.abort(), usbReset, waiting, reconnect };
}

describe('serial monitor', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it.each([true, false])('handles stream EOF before a USB notification, disconnect event = %s', async disconnected => {
    const m = monitorFixture(true);
    const { done } = await m.listen();
    m.input.error(new DOMException('Lost connection', 'NetworkError'));
    await vi.advanceTimersByTimeAsync(20);
    if (disconnected) {
      expect(m.usbReset.disconnected(m.port)).toBe(true);
      m.port.open.mockRejectedValueOnce(new DOMException('Cannot open', 'NetworkError'));
      m.reconnect(m.port);
    }
    await vi.advanceTimersByTimeAsync(200);
    expect(await done).toBe(disconnected ? 'failed' : 'ended');
    expect(m.port.open).toHaveBeenCalledTimes(disconnected ? 2 : 1);
    expect(m.port.setSignals).toHaveBeenCalledTimes(2);
  });

  it('resumes only after the same USB port returns, without a second reset or replay', async () => {
    const m = monitorFixture(true);
    const other = monitorFixture();
    const { commands, done } = await m.listen();
    await commands.write(Uint8Array.of(4));
    const reset = commands.reset();
    await vi.advanceTimersByTimeAsync(100);
    await reset;
    expect(m.usbReset.disconnected(other.port)).toBe(false);
    expect(m.usbReset.disconnected(m.port)).toBe(true);
    expect(m.waiting).toHaveBeenCalledOnce();
    m.reconnect(other.port);
    await vi.advanceTimersByTimeAsync(200);
    expect(m.port.open).toHaveBeenCalledOnce();
    expect(other.port.open).not.toHaveBeenCalled();
    const resumed = monitorFixture();
    m.port.readable = resumed.port.readable;
    m.port.writable = resumed.port.writable;
    m.reconnect(m.port);
    await vi.advanceTimersByTimeAsync(0);
    expect(m.onReady).toHaveBeenCalledTimes(2);
    expect(m.port.open).toHaveBeenCalledTimes(2);
    expect(m.port.setSignals).toHaveBeenCalledTimes(4);
    await expect(commands.write(Uint8Array.of(2))).rejects.toThrow();
    expect(m.write).toHaveBeenCalledOnce();
    expect(resumed.write).not.toHaveBeenCalled();
    resumed.input.enqueue(Uint8Array.of(7));
    resumed.input.close();
    expect(await done).toBe('ended');
    expect(m.onData).toHaveBeenCalledWith(Uint8Array.of(7));
    expect(m.usbReset.disconnected(m.port)).toBe(false);
  });

  it.each(['stop', 'timeout', 'failedClose', 'stalledOpen'])('bounds USB recovery during %s', async mode => {
    const m = monitorFixture(true);
    const { done } = await m.listen();
    const stalled = deferred();
    if (mode === 'failedClose') m.port.close.mockRejectedValueOnce(new Error('close failed'));
    if (mode === 'stalledOpen') m.port.open.mockReturnValueOnce(stalled.promise);
    expect(m.usbReset.disconnected(m.port)).toBe(true);
    await vi.advanceTimersByTimeAsync(20);
    if (mode === 'stop') m.stop();
    if (mode === 'stalledOpen') m.reconnect(m.port);
    await vi.advanceTimersByTimeAsync(6100);
    expect(await done).toBe(mode === 'timeout' ? 'ended' : mode === 'stop' ? 'stopped' : 'closeFailed');
    m.reconnect(m.port);
    stalled.resolve();
    await vi.advanceTimersByTimeAsync(100);
    expect(m.port.open).toHaveBeenCalledTimes(mode === 'stalledOpen' ? 2 : 1);
    expect(m.port.close).toHaveBeenCalledTimes(mode === 'stalledOpen' ? 2 : 1);
    expect(m.port.setSignals).toHaveBeenCalledTimes(2);
    expect(m.onReady).toHaveBeenCalledOnce();
  });

  it.each(['disabled', 'late', 'write'])('does not reconnect after %s', async mode => {
    const m = monitorFixture(mode !== 'disabled');
    const { commands, done } = await m.listen();
    if (mode === 'late') await vi.advanceTimersByTimeAsync(2500);
    if (mode === 'write') await commands.write(Uint8Array.of(3));
    expect(m.usbReset.disconnected(m.port)).toBe(false);
    m.input.close();
    expect(await done).toBe('ended');
    expect(m.port.open).toHaveBeenCalledOnce();
  });

  it('preserves split ANSI sequences and binary data in both directions without framing', async () => {
    const m = monitorFixture();
    const { commands, done } = await m.listen();
    expect(m.port.open).toHaveBeenCalledWith(expect.objectContaining({ baudRate: 115200 }));
    const bytes = Uint8Array.of(0x1b, 0x5b, 0x33, 0x31, 0x6d, 0, 0xff, 0xc0, 0xdb, 3, 13, 10);
    m.input.enqueue(bytes.slice(0, 2));
    m.input.enqueue(bytes.slice(2));
    await commands.write(bytes.slice());
    m.input.close();
    expect(await done).toBe('ended');
    expect(m.onData.mock.calls.flatMap(([chunk]) => [...chunk])).toEqual([...bytes]);
    expect(m.write.mock.calls).toEqual([[bytes]]);
    expect(m.port.close).toHaveBeenCalledOnce();
    await expect(commands.write(bytes)).rejects.toThrow();
  });

  it.each(['InvalidStateError', 'NetworkError'])('leaves the existing owner alone on %s', async name => {
    const m = monitorFixture();
    m.port.open.mockRejectedValueOnce(new DOMException('In use', name));
    expect(await m.start()).toBe('busy');
    expect(m.port.setSignals).not.toHaveBeenCalled();
    expect(m.cancel).not.toHaveBeenCalled();
    expect(m.port.close).not.toHaveBeenCalled();
    expect(m.port.readable.locked || m.port.writable.locked).toBe(false);
  });

  it('reports a generic USB open failure without claiming the port is busy or closing it', async () => {
    const m = monitorFixture();
    m.port.open.mockRejectedValueOnce(new DOMException('Failed to open serial port.', 'NetworkError'));
    expect(await m.start()).toBe('failed');
    expect(m.port.close).not.toHaveBeenCalled();
    expect(m.port.setSignals).not.toHaveBeenCalled();
  });

  it('skips opening when already stopped', async () => {
    const m = monitorFixture();
    m.stop();
    expect(await m.start()).toBe('stopped');
    expect(m.port.open).not.toHaveBeenCalled();
    expect(m.port.close).not.toHaveBeenCalled();
  });

  it('closes a late successful open without resetting or starting a stopped session', async () => {
    const m = monitorFixture();
    const opening = deferred();
    m.port.open.mockReturnValueOnce(opening.promise);
    const done = m.start();
    m.stop();
    expect(m.port.close).not.toHaveBeenCalled();
    opening.resolve();
    expect(await done).toBe('stopped');
    expect(m.port.setSignals).not.toHaveBeenCalled();
    expect(m.onReady).not.toHaveBeenCalled();
    expect(m.port.close).toHaveBeenCalledOnce();
  });

  it('finishes the reset pulse even when stopped during startup', async () => {
    const m = monitorFixture();
    const done = m.start();
    await vi.advanceTimersByTimeAsync(50);
    expect(m.port.setSignals.mock.calls).toEqual([[assertReset]]);
    m.stop();
    await vi.advanceTimersByTimeAsync(50);
    expect(await done).toBe('stopped');
    expect(m.port.setSignals.mock.calls).toEqual([[assertReset], [releaseReset]]);
    expect(m.onReady).not.toHaveBeenCalled();
    expect(m.cancel).toHaveBeenCalledOnce();
    expect(m.port.close).toHaveBeenCalledOnce();
  });

  it('cancels and unlocks the reader if the writer cannot be acquired', async () => {
    const m = monitorFixture();
    vi.spyOn(m.port.writable, 'getWriter').mockImplementationOnce(() => { throw new TypeError('Unavailable'); });
    expect(await m.start()).toBe('failed');
    expect(m.cancel).toHaveBeenCalledOnce();
    expect(m.port.close).toHaveBeenCalledOnce();
    expect(m.port.setSignals).not.toHaveBeenCalled();
  });

  it('releases both lines and the streams when the initial reset fails', async () => {
    const m = monitorFixture();
    m.port.setSignals.mockRejectedValueOnce(new Error('Reset failed'));
    expect(await m.start()).toBe('failed');
    expect(m.port.setSignals.mock.calls).toEqual([[assertReset], [releaseReset]]);
    expect(m.onReady).not.toHaveBeenCalled();
    expect(m.cancel).toHaveBeenCalledOnce();
    expect(m.port.close).toHaveBeenCalledOnce();
  });

  it('allows a reset retry after a rejected command and releases both lines before closing', async () => {
    const m = monitorFixture();
    const { commands, done } = await m.listen();
    m.port.setSignals.mockClear().mockRejectedValueOnce(new Error('Reset failed'));
    await expect(commands.reset()).rejects.toThrow('Reset failed');
    const retry = commands.reset();
    m.stop();
    await vi.advanceTimersByTimeAsync(100);
    await retry;
    expect(await done).toBe('stopped');
    expect(m.port.setSignals.mock.calls).toEqual([[assertReset], [releaseReset], [assertReset], [releaseReset]]);
    expect(m.port.setSignals.mock.invocationCallOrder.at(-1)).toBeLessThan(m.port.close.mock.invocationCallOrder[0]);
    expect(m.port.close).toHaveBeenCalledOnce();
  });

  it('drains a pending write on Stop, rejecting concurrent and stale commands', async () => {
    const m = monitorFixture();
    const { commands, done } = await m.listen();
    const sending = deferred();
    m.write.mockReturnValueOnce(sending.promise);
    const pending = commands.write(Uint8Array.of(1));
    await expect(commands.write(Uint8Array.of(2))).rejects.toThrow();
    await expect(commands.reset()).rejects.toThrow();
    m.input.enqueue(Uint8Array.of(4));
    m.stop();
    await vi.advanceTimersByTimeAsync(0);
    expect(m.onData).not.toHaveBeenCalled();
    expect(m.cancel).toHaveBeenCalledOnce();
    expect(m.port.close).not.toHaveBeenCalled();
    sending.resolve();
    await pending;
    expect(await done).toBe('stopped');
    await expect(commands.write(Uint8Array.of(3))).rejects.toThrow();
    await expect(commands.reset()).rejects.toThrow();
    expect(m.write.mock.calls).toEqual([[Uint8Array.of(1)]]);
    expect(m.port.close).toHaveBeenCalledOnce();
  });

  it('propagates a failed write and releases the streams after unplug without retrying', async () => {
    const m = monitorFixture();
    const { commands, done } = await m.listen();
    const disconnected = new DOMException('Disconnected', 'NetworkError');
    m.write.mockRejectedValueOnce(disconnected);
    await expect(commands.write(Uint8Array.of(1))).rejects.toBe(disconnected);
    m.input.error(disconnected);
    expect(await done).toBe('ended');
    expect(m.port.open).toHaveBeenCalledOnce();
    expect(m.port.close).toHaveBeenCalledOnce();
    await expect(commands.write(Uint8Array.of(3))).rejects.toThrow();
    expect(m.write).toHaveBeenCalledOnce();
  });

  it.each(['write', 'close'])('bounds shutdown when a driver leaves %s pending', async operation => {
    const m = monitorFixture();
    const stalled = deferred();
    const { commands, done } = await m.listen();
    let pending: Promise<void> | undefined;
    if (operation === 'write') {
      m.write.mockReturnValueOnce(stalled.promise);
      pending = commands.write(Uint8Array.of(1));
    } else {
      m.port.close.mockReturnValueOnce(stalled.promise);
    }
    m.stop();
    await vi.advanceTimersByTimeAsync(3100);
    expect(await done).toBe('closeFailed');
    expect(m.port.readable.locked || m.port.writable.locked).toBe(false);
    expect(m.port.close).toHaveBeenCalledOnce();
    await expect(commands.reset()).rejects.toThrow();
    stalled.resolve();
    await pending;
  });

  it('reports a close failure after Stop with both streams unlocked', async () => {
    const m = monitorFixture();
    m.port.close.mockRejectedValueOnce(new Error('Close failed'));
    const { done } = await m.listen();
    m.stop();
    expect(await done).toBe('closeFailed');
    expect(m.port.close).toHaveBeenCalledOnce();
    expect(m.port.readable.locked).toBe(false);
    expect(m.port.writable.locked).toBe(false);
  });
});
