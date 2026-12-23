const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function money(cents: number): string {
  return dollars.format(cents / 100);
}

export function formatWorkPrice({ trust, cash }: { trust: number; cash: number }): string {
  return cash ? money(cash) : `${trust.toLocaleString("en-US")} trust`;
}

/** Header ingenuity. Two decimals keep the digits from sliding as it ticks. */
export function formatFixed(value: number): string {
  if (!Number.isFinite(value)) return "0.00";
  if (Math.abs(value) >= 1000) return formatNum(value);
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  const whole = Math.floor(abs);
  const cents = Math.min(99, Math.floor((abs - whole) * 100 + 1e-6));
  return `${sign}${whole}.${String(cents).padStart(2, "0")}`;
}

/** Header balances. Never rounds up to a whole number the player does not have. */
export function formatPrecise(value: number): string {
  if (!Number.isFinite(value)) return "0";
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  if (abs >= 1000) return formatNum(value);
  const whole = Math.floor(abs);
  const cents = Math.min(99, Math.floor((abs - whole) * 100 + 1e-6));
  if (cents <= 0) return sign + String(whole);
  if (cents % 10 === 0) return `${sign}${whole}.${cents / 10}`;
  return `${sign}${whole}.${String(cents).padStart(2, "0")}`;
}

export function formatTrust(value: number): string {
  // Keep four-digit balances comparable with late agent training prices.
  if (value >= 1000 && value < 10000) return String(Math.floor(value));
  return formatPrecise(value);
}

/** Header trust. Two decimals below 1,000 keep the digits from sliding as it ticks. */
export function formatTrustHeader(value: number): string {
  if (value >= 1000 && value < 10000) return String(Math.floor(value));
  return formatFixed(value);
}

export function formatNum(value: number): string {
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  if (abs < 10) return sign + String(Math.round(abs * 10) / 10);
  if (abs < 1000) return sign + String(Math.floor(abs));
  if (abs < 10000) return `${sign}${(abs / 1000).toFixed(1)}k`;
  if (abs < 1_000_000) return `${sign}${Math.floor(abs / 1000)}k`;
  if (abs < 1_000_000_000) {
    const digits = abs < 10_000_000 ? 1 : 0;
    return `${sign}${(abs / 1_000_000).toFixed(digits)}m`;
  }
  return `${sign}${(abs / 1_000_000_000).toFixed(2)}b`;
}

export function formatOutcome(lines: { label: string; amount: number }[] | null | undefined): string {
  if (!lines?.length) return "";
  const said = lines
    .map((line) => {
      const amount = line.label === "Cash" ? money(Math.abs(line.amount)) : formatNum(Math.abs(line.amount));
      return line.amount < 0 ? `${line.label} lost ${amount}` : `${line.label} gained ${amount}`;
    })
    .join(". ");
  return `${said}.`;
}

export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(total / 60);
  const hours = Math.floor(minutes / 60);
  if (hours > 0) return `${hours}h ${minutes % 60}m`;
  return `${minutes}m ${total % 60}s`;
}

export function consentWord(value: number): string {
  if (value >= 4) return "Wide";
  if (value >= 1) return "Holding";
  if (value > -1) return "Open";
  if (value >= -4) return "Narrow";
  return "Spent";
}
