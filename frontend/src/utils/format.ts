export function formatCrc(amount: number): string {
  const rounded = Math.round(amount);
  return `₡${rounded.toLocaleString('es-CR')}`;
}

export function formatUsdFromCrc(amountCrc: number, sellRate: number): string {
  if (!sellRate || sellRate <= 0) return '';
  const usd = amountCrc / sellRate;
  return `$${usd.toFixed(2)} USD`;
}

export function getInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'VC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}
