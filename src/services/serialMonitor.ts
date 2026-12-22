// Own the selected Web Serial port only for the lifetime of a monitor session.
// No bootloader handshake, packet framing or firmware upload occurs in this mode.
export interface MonitorCommands {
  write(bytes: Uint8Array): Promise<void>;
  reset(): Promise<void>;
}

export interface MonitorRequest {
  baudRate: number;
  signal: AbortSignal;
  onData(bytes: Uint8Array): void;
  onReady(commands: MonitorCommands): void;
}

export type MonitorExit = 'stopped' | 'busy' | 'failed' | 'ended' | 'closeFailed';

// A generic Web Serial NetworkError alone cannot establish that another app owns the port.
export function reportsBusyPort(message?: string): boolean {
  return /\b(?:busy|in use|already (?:been )?open(?:ed)?)\b/i.test(message ?? '');
}

// A wedged driver must not keep the UI locked after Stop. Retire the selection
// if we cannot establish that writes finished and the port was released.
async function finishCleanup(operation: Promise<unknown>): Promise<boolean> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation.then(() => true, () => false),
      new Promise<boolean>(resolve => { timeout = setTimeout(() => resolve(false), 3000); }),
    ]);
  } finally {
    clearTimeout(timeout);
  }
}

async function resetToApplication(port: SerialPort) {
  // Keep GPIO0 released. Finish both reset edges even if Stop is pressed midway.
  try {
    await port.setSignals({ dataTerminalReady: false, requestToSend: true });
    await new Promise(resolve => setTimeout(resolve, 100));
  } finally {
    await port.setSignals({ dataTerminalReady: false, requestToSend: false });
  }
}

export async function monitorSerialPort(port: SerialPort, request: MonitorRequest): Promise<MonitorExit> {
  const { signal, baudRate, onData, onReady } = request;
  if (signal.aborted) return 'stopped';
  try {
    await port.open({ baudRate, bufferSize: 65536 });
  } catch (error) {
    // A failed open never grants ownership. Do not close another session's port.
    if (signal.aborted) return 'stopped';
    if (error instanceof Error && (error.name === 'NetworkError' || error.name === 'InvalidStateError')
      && reportsBusyPort(error.message)) return 'busy';
    return 'failed';
  }

  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let writer: WritableStreamDefaultWriter<Uint8Array> | undefined;
  let command: Promise<void> | undefined;
  let resetting = false;
  let cancelling: Promise<void> | undefined;
  let live = false;
  let result: MonitorExit = 'failed';

  function cancelRead() {
    live = false;
    cancelling ??= reader?.cancel().catch(() => {});
  }

  async function issue(action: () => Promise<void>) {
    if (!live || signal.aborted || command) throw new Error('Monitor command unavailable');
    command = action();
    try {
      await command;
    } finally {
      command = undefined;
    }
  }

  try {
    signal.throwIfAborted();
    if (!port.readable || !port.writable) throw new Error('Serial streams unavailable');
    reader = port.readable.getReader();
    const output = port.writable.getWriter();
    writer = output;
    signal.addEventListener('abort', cancelRead, { once: true });
    await resetToApplication(port);
    signal.throwIfAborted();
    live = true;
    result = 'ended';
    onReady({
      write: bytes => issue(() => output.write(bytes)),
      reset: () => issue(async () => {
        resetting = true;
        try {
          await resetToApplication(port);
        } finally {
          resetting = false;
        }
      }),
    });

    while (!signal.aborted) {
      const { value, done } = await reader.read();
      if (done || signal.aborted) break;
      if (value?.length) onData(value);
    }
  } catch {
    // A stream error ends this session. Do not resend data or silently reopen the port.
  } finally {
    signal.removeEventListener('abort', cancelRead);
    cancelRead();
    // Never let a late reset edge reach the next session.
    if (resetting) await command?.catch(() => {});
    const drained = await finishCleanup(Promise.allSettled([cancelling, command]));
    if (!drained) void writer?.abort().catch(() => {});
    reader?.releaseLock();
    writer?.releaseLock();
    const closed = await finishCleanup(Promise.resolve().then(() => port.close()));
    if (!closed || !drained) result = 'closeFailed';
    else if (signal.aborted) result = 'stopped';
  }
  return result;
}
