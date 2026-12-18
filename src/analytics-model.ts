import type { GrupoDre } from './types';

const dimensions = ['conta_financeira_uuid', 'instituicao_financeira_uuid', 'plano_conta_uuid', 'centro_custo_uuid', 'forma_pagamento_uuid'] as const;
const periods = ['periodo_inicial', 'periodo_final'] as const;
const dates = ['data_inicial', 'data_final'] as const;
const fields = {
  fluxo: [...periods, ...dimensions, 'incluir_projecoes', 'incluir_vencidos'],
  dre: [...periods, 'plano_conta_uuid', 'centro_custo_uuid'],
  visao: [...dates, 'unidade_operacional_uuid', 'conta_financeira_uuid'],
  resumo: [...dates, ...dimensions, 'uop_uuid'],
  evolucao: [...dates, ...dimensions, 'granularidade', 'uop_uuid'],
} as const;
export type AnalyticKind = keyof typeof fields;
export type AnalyticFilters = Record<string, string>;

export function analyticFilters(kind: AnalyticKind, values: AnalyticFilters): AnalyticFilters {
  const result: AnalyticFilters = {};
  for (const key of fields[kind]) {
    const value = values[key]?.trim();
    if (value) result[key] = value;
  }
  return result;
}

export function dreDetailParams(filters: AnalyticFilters, page: number) {
  const { periodo_inicial, periodo_final, centro_custo_uuid } = filters;
  return { periodo_inicial, periodo_final, centro_custo_uuid, page, page_size: 20 };
}

export function dreDetailContext(uuid: string, filters: AnalyticFilters) {
  return JSON.stringify([uuid, dreDetailParams(filters, 1)]);
}

type DreBranch = {plano_conta: Pick<GrupoDre['plano_conta'], 'uuid'>; filhos: DreBranch[]};

export function dreDetailGroups(groups: DreBranch[], selected?: string): Set<string> {
  const result = new Set<string>();
  function walk(nodes: DreBranch[], include: boolean) {
    for (const node of nodes) {
      const inside = include || node.plano_conta.uuid === selected;
      if (inside) result.add(node.plano_conta.uuid);
      walk(node.filhos, inside);
    }
  }
  walk(groups, !selected);
  return result;
}

export function cashFlowDirection(row: { natureza: string | null; tipo_evento: string; afeta_saldo?: boolean }): 'ENTRADA' | 'SAIDA' | null {
  if (row.afeta_saldo === false || row.tipo_evento === 'TRANSFERENCIA_INTERNA') return null;
  if (row.natureza === 'ENTRADA' || row.natureza === 'SAIDA') return row.natureza;
  if (['PAGAMENTO', 'TRANSFERENCIA_SAIDA'].includes(row.tipo_evento)) return 'SAIDA';
  if (['RECEBIMENTO', 'TRANSFERENCIA_ENTRADA'].includes(row.tipo_evento)) return 'ENTRADA';
  return null;
}

export function obligationOrigin(origin: string, uuid: string, canPayable: boolean, canReceivable: boolean) {
  if (origin === 'CONTA_PAGAR' && canPayable) return `contas-pagar/${uuid}`;
  if (origin === 'CONTA_RECEBER' && canReceivable) return `contas-receber/${uuid}`;
  return null;
}

export function cashModeFilters(values: AnalyticFilters, allowed: boolean) {
  const params = analyticFilters('fluxo', values);
  if (!allowed || params.incluir_projecoes !== 'true') {
    delete params.incluir_projecoes;
    delete params.incluir_vencidos;
  } else if (params.incluir_vencidos !== 'true') {
    delete params.incluir_vencidos;
  }
  return params;
}

export function canProjectCash(canReadCash: boolean, canReadSummary: boolean) {
  return canReadCash && canReadSummary;
}

export function cashPeriodError(filters: AnalyticFilters) {
  if (filters.incluir_projecoes && !filters.periodo_final) return 'Informe a data final da projeção.';
  return '';
}

export function validateCompetencies(months: string[]) {
  if (!months.length || months.length > 12) return 'Selecione de 1 a 12 competências.';
  if (months.some(month => month.length !== 7 || !/^[0-9]{4}-(0[1-9]|1[0-2])$/.test(month) || month.startsWith('0000'))) {
    return 'Informe uma competência válida.';
  }
  if (new Set(months).size !== months.length) return 'A competência já foi selecionada.';
  const ordinals = months.map(month => Number(month.slice(0, 4)) * 12 + Number(month.slice(5)));
  return Math.max(...ordinals) - Math.min(...ordinals) >= 36 ? 'A janela deve ter até 36 meses.' : '';
}

export function monthlyDrePath(months: string[]) {
  const query = new URLSearchParams();
  for (const month of [...months].sort()) query.append('competencias', month);
  return `/analises/dre/comparativo-mensal?${query.toString()}`;
}

export function monthlyDetailFilters(filters: AnalyticFilters, month: {periodo_inicial: string; periodo_final: string}) {
  return { ...filters, periodo_inicial: month.periodo_inicial, periodo_final: month.periodo_final };
}

export function evolutionFilters(shared: AnalyticFilters, granularidade: string) {
  return analyticFilters('evolucao', {...shared, uop_uuid: shared.unidade_operacional_uuid, granularidade});
}

export function priorityName(reference: {nome: string} | null) {
  return reference?.nome ?? 'Sem vínculo';
}

export function projectionEventLabel(event: {previsto: boolean; vencido_anterior: boolean}) {
  return event.vencido_anterior ? 'Previsto vencido' : event.previsto ? 'Previsto' : 'Realizado';
}

export function currentNavigation() {
  let revision = 0;
  return {
    invalidate: () => { revision += 1; },
    start: () => {
      const started = ++revision;
      return () => started === revision;
    },
  };
}

export function analyticErrorStatus(error: unknown) {
  return (error as { response?: {status?: number} } | null)?.response?.status;
}

export function analyticsMoney(value: string, locale = 'pt-BR') {
  const [whole, fraction = ''] = value.split('.');
  const digits = BigInt(whole);
  const base = digits === 0n && value.startsWith('-') ? -0 : digits;
  return new Intl.NumberFormat(locale, { style: 'currency', currency: 'BRL' })
    .formatToParts(base)
    .map(part => part.type === 'fraction' ? fraction.padEnd(2, '0') : part.value).join('');
}
