// Only the isolated UI test build uses the deterministic loader simulator.
import { requestSerialPort, createEsptoolClient } from './esptoolClient.mock';

export const deviceBackend = {
  kind: 'esptool' as const,
  requestPort: requestSerialPort,
  createClient: createEsptoolClient,
};
