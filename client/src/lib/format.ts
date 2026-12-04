// The API speaks integer paisa; the UI shows rupees.
const rupees = new Intl.NumberFormat('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const whole = new Intl.NumberFormat('en-PK')

export const toRupees = (paisa: number) => rupees.format(paisa / 100)
export const pkr = (paisa: number) => `Rs ${toRupees(paisa)}`
export const qty = (n: number) => whole.format(n)

export function signed(paisa: number) {
  const sign = paisa > 0 ? '+' : paisa < 0 ? '−' : ''
  return `${sign}${toRupees(Math.abs(paisa))}`
}

export function pct(change: number, base: number) {
  if (!base) return '0.00%'
  const value = (change / base) * 100
  return `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(2)}%`
}

export const tone = (n: number) => (n > 0 ? 'text-up' : n < 0 ? 'text-down' : 'text-slate-400')

/** Parses "152.5" into 15250 paisa; returns null for anything that isn't a positive amount. */
export function parseRupees(input: string): number | null {
  if (!/^\d+(\.\d{1,2})?$/.test(input.trim())) return null
  const paisa = Math.round(Number(input) * 100)
  return paisa > 0 ? paisa : null
}
