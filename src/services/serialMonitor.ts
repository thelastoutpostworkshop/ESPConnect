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
  usbReset?: MonitorUsbReset;
}

export type MonitorExit = 'stopped' | 'busy' | 'failed' | 'ended' | 'closeFailed';

// Only the browser's original port object may resume this monitor. Never
// enumerate ports or infer identity from a matching USB vendor/product pair.
export class MonitorUsbReset {
  private deadline = 0;
  private interrupt?: () => void;
  private waiting?: Promise<boolean>;
  private finish?: (returned: boolean) => void;

  constructor(
    private port: SerialPort,
    private serial: EventTarget,
    private enabled: () => boolean,
    private onWaiting: () => void,
  ) {}

  arm(interrupt: () => void) {
    this.interrupt = interrupt;
    this.deadline = this.enabled() ? Date.now() + 2000 : 0;
  }

  disarm() {
    this.deadline = 0;
    this.interrupt = undefined;
  }

  get pending() { return Boolean(this.waiting); }
  get armed() { return this.interrupt && this.enabled() && Date.now() < this.deadline; }

  disconnected(port: SerialPort | null) {
    if (port !== this.port || !this.armed) return false;
    const interrupt = this.interrupt;
    this.disarm();
    this.waiting = new Promise(resolve => {
      const connected = (event: Event) => {
        const returned = (event as Event & { port?: SerialPort }).port ?? event.target;
        if (returned === this.port) this.finish?.(true);
      };
      const timeout = setTimeout(() => this.finish?.(false), 6000);
      this.finish = returned => {
        clearTimeout(timeout);
        this.serial.removeEventListener('connect', connected);
        this.finish = undefined;
        resolve(returned);
      };
      this.serial.addEventListener('connect', connected);
    });
    this.onWaiting();
    interrupt?.();
    return true;
  }

  async wait(signal: AbortSignal) {
    const cancel = () => this.finish?.(false);
    signal.addEventListener('abort', cancel, { once: true });
    try {
      if (signal.aborted) cancel();
      return await this.waiting;
    } finally {
      signal.removeEventListener('abort', cancel);
      this.clear();
    }
  }

  clear() {
    this.disarm();
    this.finish?.(false);
    this.waiting = undefined;
  }
}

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
  const { signal, usbReset } = request;
  let resume = false;
  try {
    while (true) {
      const result = await listen(port, request, resume);
      // The driver's stream error can precede the browser disconnect event.
      // EOF alone must never trigger an open.
      if (usbReset?.armed && (result === 'ended' || result === 'failed')) {
        await new Promise(resolve => setTimeout(resolve, 150));
      }
      if (!usbReset?.pending || result === 'closeFailed') return result;
      const returned = await usbReset.wait(signal);
      if (signal.aborted) return 'stopped';
      if (!returned) return 'ended';
      resume = true;
    }
  } finally {
    usbReset?.clear();
  }
}

async function listen(port: SerialPort, request: MonitorRequest, resume: boolean): Promise<MonitorExit> {
  const { signal, baudRate, onData, onReady, usbReset } = request;
  if (signal.aborted) return 'stopped';
  try {
    const opening = port.open({ baudRate, bufferSize: 65536 });
    if (resume) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const opened = await Promise.race([
          Promise.resolve(opening).then(() => true),
          new Promise<boolean>(resolve => { timer = setTimeout(() => resolve(false), 3000); }),
        ]);
        if (!opened) {
          // Retire the selection and release any late open without touching its signals.
          void Promise.resolve(opening).then(() => port.close()).catch(() => {});
          return 'closeFailed';
        }
      } finally {
        clearTimeout(timer);
      }
    } else await opening;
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
    if (!resume) {
      usbReset?.arm(cancelRead);
      await resetToApplication(port);
    }
    signal.throwIfAborted();
    if (usbReset?.pending) throw new Error('USB reset in progress');
    live = true;
    result = 'ended';
    onReady({
      write: bytes => issue(() => {
        usbReset?.disarm();
        return output.write(bytes);
      }),
      reset: () => issue(async () => {
        resetting = true;
        usbReset?.arm(cancelRead);
        try {
          await resetToApplication(port);
        } finally {
          resetting = false;
        }
      }),
    });

    while (live && !signal.aborted) {
      const { value, done } = await reader.read();
      if (done || !live || signal.aborted) break;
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
