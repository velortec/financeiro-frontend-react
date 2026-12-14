export class MoneyInputError extends Error {}

export function decimalMoney(value: unknown, positive = false): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const raw = String(value).trim();
  if (!raw) return undefined;
  const normalized = /^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(raw)
    ? raw.replaceAll('.', '').replace(',', '.')
    : raw.replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) {
    throw new MoneyInputError('Informe um valor não negativo com até duas casas decimais.');
  }
  const [whole, fraction = ''] = normalized.split('.');
  const digits = whole.replace(/^0+(?=\d)/, '');
  if (digits.length > 12) throw new MoneyInputError('O valor excede o limite de 12 dígitos inteiros.');
  const cents = fraction.padEnd(2, '0');
  if (positive && digits === '0' && cents === '00') throw new MoneyInputError('Informe um valor maior que zero.');
  return `${digits}.${cents}`;
}

export function moneyInCents(value: unknown) {
  const normalized = decimalMoney(value);
  return normalized === undefined ? undefined : BigInt(normalized.replace('.', ''));
}

export const safeObligationFields = ['documento', 'observacoes', 'plano_conta_uuid', 'centro_custo_uuid'] as const;
export const safeInstallmentFields = ['documento', 'observacoes'] as const;

export function administrativeFields(
  capabilities: unknown, supported: readonly string[], allowed: boolean, fallback: readonly string[] = [],
) {
  if (!allowed) return [];
  const candidates = Array.isArray(capabilities) && capabilities.every(field => typeof field === 'string')
    ? capabilities : fallback;
  return supported.filter(field => candidates.includes(field));
}

export function changedCheckbox(value: boolean, initial: unknown, patch: boolean) {
  return patch && value === Boolean(initial) ? undefined : value;
}

export function centsFromOfficial(value: unknown): bigint {
  if (typeof value !== 'string' || !/^\d+(\.\d{1,2})?$/.test(value)) {
    throw new MoneyInputError('Os totais oficiais estão indisponíveis.');
  }
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole + fraction.padEnd(2, '0'));
}

export function centsToDecimal(value: bigint) {
  const absolute = (value < 0n ? -value : value).toString().padStart(3, '0');
  return `${value < 0n ? '-' : ''}${absolute.slice(0, -2)}.${absolute.slice(-2)}`;
}

export function correctionBalance(value: unknown, floor: bigint) {
  const next = decimalMoney(value, true);
  if (!next) throw new MoneyInputError('Informe o novo valor original.');
  const balance = centsFromOfficial(next) - floor;
  if (balance < 0n) throw new MoneyInputError('O novo valor original não pode ser inferior ao total liquidado.');
  return balance;
}

export function canReplaceReceiptAccount(capability: unknown, allowed: boolean, status: string) {
  return capability === true && allowed && status === 'EFETIVADO';
}

export function isCurrentIntent(context: string, currentContext: string, revision: number, currentRevision: number) {
  return context === currentContext && revision === currentRevision;
}

export function changedField(value: string, initial: unknown, empty?: 'text' | 'null') {
  if (value === String(initial ?? '')) return undefined;
  if (value) return value;
  return empty === 'text' ? '' : empty === 'null' ? null : undefined;
}

export function changedEffectiveAccount(initial: string, selected?: string) {
  return selected && selected !== initial ? { conta_financeira_uuid: selected } : {};
}

export function isCancelledMovement(status: string) {
  return status === 'CANCELADO' || status === 'CANCELADA';
}

export function changedLocalTimestamp(value: string, initial: string) {
  const normalized = value.length === 16 ? `${value}:00.000`
    : value.length === 19 ? `${value}.000` : value.padEnd(23, '0');
  if (normalized === timestampToLocalInput(initial)) return undefined;
  const timestamp = new Date(value).toISOString();
  return Date.parse(timestamp) === Date.parse(initial) ? undefined : timestamp;
}

export function timestampToLocalInput(value: string) {
  const instant = new Date(value);
  const local = new Date(instant.getTime() - instant.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 23);
}


export function paymentPreview(values: Record<string, unknown>) {
  try {
    const principal = decimalMoney(values.valor_principal, true);
    const adjustments = ['juros', 'multa', 'outros_acrescimos', 'desconto']
      .map(field => moneyInCents(values[field]) ?? 0n);
    if (principal === undefined) return { status: 'missing' } as const;
    const [interest, fine, surcharge, discount] = adjustments;
    const cents = centsFromOfficial(principal);
    return {
      status: 'available',
      paid: centsToDecimal(cents + interest + fine + surcharge),
      settled: centsToDecimal(cents + discount),
    } as const;
  } catch (error) {
    if (error instanceof MoneyInputError) return { status: 'invalid' } as const;
    throw error;
  }
}
