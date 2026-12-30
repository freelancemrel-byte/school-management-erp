export const colors = {
  primary: '#14532d',
  primaryLight: '#dcfce7',
  accent: '#b45309',
  bg: '#f8fafc',
  card: '#ffffff',
  text: '#0f172a',
  muted: '#64748b',
  border: '#e2e8f0',
  danger: '#b91c1c',
  dangerBg: '#fef2f2',
  success: '#15803d',
  warning: '#b45309',
};

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24 };
export const radius = 12;

export function formatDate(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatDateTime(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString('en-IN', {
    day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
  });
}

export function formatMoney(amount?: number | null, currency = 'INR'): string {
  if (amount === undefined || amount === null || Number.isNaN(amount)) return '—';
  try {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 2 }).format(amount);
  } catch {
    return `${currency} ${amount}`;
  }
}

export function nameOf(v: string | { name?: string } | undefined | null): string {
  if (!v) return '';
  return typeof v === 'string' ? v : v.name ?? '';
}
