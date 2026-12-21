export type SerialMonitorError = string | null;

export type SerialMonitorTabProps = {
  /** Undefined for the legacy connection, null for native USB. */
  trialBaud?: number | null;
  monitorText?: string;
  monitorActive?: boolean;
  monitorError?: SerialMonitorError;
  canStart?: boolean;
  canCommand?: boolean;
  monitorStarting?: boolean;
};

export type SerialMonitorTabEmits = {
  (e: 'start-monitor'): void;
  (e: 'stop-monitor'): void;
  (e: 'clear-monitor'): void;
  (e: 'reset-board'): void;
  (e: 'send-monitor-text', value: string): void;
};
