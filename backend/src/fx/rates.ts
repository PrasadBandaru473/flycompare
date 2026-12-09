// Static FX rates → AED. Demo-grade; refresh manually if needed.
const FX_TO_AED: Record<string, number> = {
  AED: 1,
  SAR: 0.98,
  INR: 0.044,
  USD: 3.67,
  EUR: 3.99,
  GBP: 4.64,
  KWD: 11.97,
  BHD: 9.74,
  QAR: 1.01,
  OMR: 9.54,
}

export function toAED(price: number, currency: string): number {
  return Math.round(price * (FX_TO_AED[currency] ?? 1))
}

export function isKnownCurrency(currency: string): boolean {
  return currency in FX_TO_AED
}
