export type SerialMonitorError = string | null;

export type MonitorRecording = {
  active: boolean;
  size: number;
};

export type SerialMonitorTabProps = {
  connected: boolean;
  recording: MonitorRecording;
  /** Undefined for the legacy connection, null for native USB. */
  trialBaud?: number | null;
  monitorText?: string;
  lineTimes: number[];
  autoReconnect: boolean;
  reconnecting: boolean;
  monitorActive?: boolean;
  monitorError?: SerialMonitorError;
  canStart?: boolean;
  canCommand?: boolean;
  monitorStarting?: boolean;
};

export type SerialMonitorTabEmits = {
  (e: 'update:autoReconnect', enabled: boolean): void;
  (e: 'start-monitor', record: boolean): void;
  (e: 'start-recording'): void;
  (e: 'stop-recording'): void;
  (e: 'save-recording'): void;
  (e: 'discard-recording'): void;
  (e: 'stop-monitor'): void;
  (e: 'clear-monitor'): void;
  (e: 'reset-board'): void;
  (e: 'send-monitor-text', value: string): void;
};
