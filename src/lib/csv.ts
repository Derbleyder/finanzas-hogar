/** CSV seguro: escapa comillas y neutraliza fórmulas (=,+,-,@) para evitar inyección en Excel. */
export function cell(v: unknown): string {
  let s = String(v ?? '')
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s
  return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
export function toCsv(head: string[], rows: unknown[][]): string {
  return [head, ...rows].map(r => r.map(cell).join(',')).join('\r\n')
}
