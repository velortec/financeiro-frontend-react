import type { QueryParams, UUID } from './types';

const commonSort = [
  ['codigo', 'Código'], ['descricao', 'Descrição'], ['data_emissao', 'Emissão'],
  ['data_competencia', 'Competência'], ['data_vencimento', 'Vencimento'],
  ['plano_conta', 'Plano de contas'], ['centro_custo', 'Centro de custo'],
  ['valor_original', 'Valor original'], ['saldo_pendente', 'Saldo pendente'],
  ['situacao_financeira', 'Situação financeira'],
];
export const obligationSort = {
  payable: [...commonSort, ['fornecedor', 'Fornecedor'], ['data_ultimo_pagamento', 'Último pagamento']],
  receivable: [...commonSort, ['cliente', 'Cliente'], ['vendedor', 'Vendedor'], ['data_ultimo_recebimento', 'Último recebimento']],
};

export function obligationFilters(values: Record<string, string>, kind: keyof typeof obligationSort): QueryParams {
  const { descricao, ordenar_por, direcao, somente_pendentes, ...filters } = values;
  const result: QueryParams = { ...filters };
  if (descricao?.trim()) result.descricao = descricao.trim();
  if (somente_pendentes === 'true') result.somente_pendentes = true;
  if (obligationSort[kind].some(([value]) => value === ordenar_por)) {
    result.ordenar_por = ordenar_por;
    result.direcao = direcao === 'asc' ? 'asc' : 'desc';
  }
  return result;
}

export function obligationAssociationPayload(
  editing: boolean, unit: UUID | null | undefined, prediction: UUID | null | undefined,
) {
  return {
    ...(!editing && unit ? { unidade_operacional_uuid: unit } : {}),
    ...(prediction !== undefined && (editing || prediction !== null)
      ? { conta_financeira_prevista_uuid: prediction }
      : {}),
  };
}

export function predictionReferenceStatus(
  uuid: UUID, items: readonly { uuid: UUID }[], total: number,
) {
  if (items.some(item => item.uuid === uuid)) return 'available';
  return total <= items.length ? 'unavailable' : 'inconclusive';
}

export function predictionDraftStatus(
  review: boolean, unit: UUID | null | undefined, selection: { unit: UUID | null | undefined } | undefined,
) {
  if (review) return 'review';
  return selection && (unit === undefined || selection.unit !== unit) ? 'wrong-unit' : 'ready';
}

export function effectiveAccountNames(items: readonly { uuid: UUID; nome: string }[]) {
  return items.map(item => item.nome).join(', ') || '—';
}

export function movementTimestamp(value: string | null | undefined, locale = 'pt-BR', compact = false) {
  return value ? new Intl.DateTimeFormat(locale, {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
    ...(!compact && { second: '2-digit', fractionalSecondDigits: 3 }),
  }).format(new Date(value)) : '—';
}
