import type { FluxoCaixa } from './types';
import type { AnalyticFilters } from './analytics-model';

// Values are prepared for a future XLSX writer. Text cells must use the writer's String type.
export type CashCell = { type: 'text'; value: string } | { type: 'number'; value: number; format: string } | null;
const text = (value: string | null | undefined): CashCell => value == null ? null : { type: 'text', value };
export function cashExportMoney(value: string | null | undefined): CashCell {
  if (value == null) return null;
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match) return text(value);
  const fraction = match[3] ?? '';
  const significant = (match[2] + fraction).replace(/^0+/, '').replace(/0+$/, '');
  const number = Number(value);
  // Excel retains at most 15 significant digits. Long scales and negative zero remain text.
  if (significant.length > 15 || fraction.length > 15 || !Number.isFinite(number) || Math.abs(number) >= 1e15 ||
      (number === 0 && match[1] === '-')) return text(value);
  const normalized = value.replace(/^(-?)0+(?=\d)/, '$1');
  if (number.toFixed(fraction.length) !== normalized) return text(value);
  const format = '#,##0' + (fraction.length ? '.' + '0'.repeat(fraction.length) : '');
  return { type: 'number', value: number, format };
}

export function cashExportAvailable(input: {
  appliedContext: string; responseContext?: string; cashAllowed: boolean; summaryAllowed: boolean;
  projected: boolean; report?: FluxoCaixa; fetching: boolean; placeholder: boolean; error: boolean;
}) {
  return input.cashAllowed && (!input.projected || input.summaryAllowed) && input.appliedContext === input.responseContext &&
    !input.fetching && !input.placeholder && !input.error && Boolean(input.report) &&
    (!input.projected || Boolean(input.report?.projecao));
}

export function prepareCashExport(report: FluxoCaixa, applied: AnalyticFilters) {
  const projected = applied.incluir_projecoes === 'true';
  if (projected && !report.projecao) throw new Error('Projeção indisponível.');
  const summary: CashCell[][] = [
    [text('Fluxo de caixa'), text(projected ? 'Realizado com projeções' : 'Realizado')],
    [text('Período inicial'), text(report.periodo_inicial)],
    [text('Período final'), text(report.periodo_final)],
    ...([
      ['Conta financeira', 'conta_financeira_uuid'], ['Instituição financeira', 'instituicao_financeira_uuid'],
      ['Plano de contas', 'plano_conta_uuid'], ['Centro de custo', 'centro_custo_uuid'],
      ['Forma de pagamento', 'forma_pagamento_uuid'],
    ] as const).map(([label, key]) => [text(label), text(applied[key])]),
    [text('Incluir vencidos anteriores'), text(projected && applied.incluir_vencidos === 'true' ? 'Sim' : 'Não')],
    [text('Saldo inicial efetivado'), cashExportMoney(report.saldo_inicial)],
    [text('Entradas realizadas'), cashExportMoney(report.total_entradas)],
    [text('Saídas realizadas'), cashExportMoney(report.total_saidas)],
    [text('Saldo final realizado'), cashExportMoney(report.saldo_final)],
  ];
  if (projected && report.projecao) {
    summary.push([text('Entradas previstas'), cashExportMoney(report.projecao.entradas_previstas)],
      [text('Saídas previstas'), cashExportMoney(report.projecao.saidas_previstas)],
      [text('Saldo final projetado'), cashExportMoney(report.projecao.saldo_final_projetado)],
      [text('Previsões'), text('Saldo pendente atual das obrigações elegíveis')]);
  }
  const events: CashCell[][] = [[
    'Data financeira', 'Vencimento original', 'Modalidade', 'Vencido anterior', 'Tipo de evento',
    'Origem', 'UUID de origem', 'Descrição', 'Contraparte', 'Conta financeira', 'Conta origem',
    'Conta destino', 'Plano de contas', 'Centro de custo', 'Forma de pagamento', 'Natureza',
    'Documento', 'Situação', 'Valor', 'Afeta saldo', 'Efeito no saldo', 'Saldo acumulado',
  ].map(text)];
  if (projected && report.projecao) {
    for (const row of report.projecao.eventos) events.push([
      text(row.data), text(row.vencimento), text(row.previsto ? 'Previsto' : 'Realizado'),
      text(row.vencido_anterior ? 'Sim' : 'Não'), text(row.tipo_evento), text(row.origem),
      text(row.origem_uuid), text(row.descricao), null, text(row.conta_financeira_uuid), null, null,
      null, null, null, text(row.natureza), null, null, cashExportMoney(row.valor),
      text(row.afeta_saldo ? 'Sim' : 'Não'), cashExportMoney(row.efeito_no_saldo), cashExportMoney(row.saldo_acumulado),
    ]);
  } else {
    for (const row of report.linhas) events.push([
      text(row.data), text(row.vencimento), text('Realizado'), null, text(row.tipo_evento), text(row.origem),
      text(row.origem_uuid), text(row.descricao), text(row.contraparte_nome),
      text(row.conta_financeira_nome ?? row.conta_financeira_uuid),
      text(row.conta_origem_nome ?? row.conta_origem_uuid), text(row.conta_destino_nome ?? row.conta_destino_uuid),
      text(row.plano_conta_uuid), text(row.centro_custo_nome ?? row.centro_custo_uuid), text(row.forma_pagamento_uuid),
      text(row.natureza), text(row.documento), text(row.status), cashExportMoney(row.valor),
      text(row.afeta_saldo ? 'Sim' : 'Não'), null, cashExportMoney(row.saldo),
    ]);
  }
  const safeDate = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : 'sem-data';
  return { filename: `fluxo-caixa_${projected ? 'projetado' : 'realizado'}_${safeDate(report.periodo_inicial)}_${report.periodo_final ? safeDate(report.periodo_final) : 'aberto'}.xlsx`, summary, events };
}


// The caller updates the context on authorization, query and lifecycle changes.
// A generated file is handed to save only while that exact context remains current.
export function createCashExportSession() {
  let context: string | null = null;
  let revision = 0;
  let busy = false;
  return {
    update(next: string | null) {
      if (context !== next) { context = next; revision++; }
    },
    async run<T>(expected: string, generate: () => Promise<T>, save: (file: T) => void) {
      if (busy || !context || context !== expected) return false;
      busy = true;
      const started = revision;
      try {
        const file = await generate();
        if (revision !== started || context !== expected) return false;
        save(file);
        return true;
      } finally {
        busy = false;
      }
    },
  };
}
