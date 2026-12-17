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
      const amount = formatNum(Math.abs(line.amount));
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
