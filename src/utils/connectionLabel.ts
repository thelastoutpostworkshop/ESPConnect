// Native USB Serial/JTAG ignores the port's UART baud setting.
export function connectionLabel(baud: number | null): string {
  return baud === null ? 'USB Serial/JTAG' : baud.toLocaleString() + ' bps';
}
