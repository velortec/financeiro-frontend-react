import { useLayoutEffect, useRef, useState } from 'react';
import { cashExportAvailable, createCashExportSession, prepareCashExport } from './cash-export-model';
import { useLocation, useNavigate } from 'react-router-dom';
import { Guard, PageHeader } from './components';
import { useFinanceiro } from './context';
import { PaymentForm } from './domain-components';
import { financePermissions as permissions } from './permissions';
import { createFinanceService } from './service';
import { AnalyticDate, AnalyticOrigin, AnalyticFilterForm, AnalyticQueryState, Indicators, MoneyText, analyticDefaults, useAnalytic, useCurrentNavigation } from './analytic-components';
import { canProjectCash, cashFlowDirection, obligationOrigin, projectionEventLabel, type AnalyticFilters } from './analytics-model';
import type { ContaPagar, ContaReceber, FluxoCaixa, LinhaFluxoCaixa, Pagamento, Recebimento } from './types';

type Origin = {kind: 'payable'; account: ContaPagar} | {kind: 'receivable'; account: ContaReceber};

function CashReport({filters}: {filters: AnalyticFilters}) {
  const { can, path, http, permissions: grantedPermissions } = useFinanceiro();
  const navigate = useNavigate();
  const projected = filters.incluir_projecoes === 'true';
  const authorized = can(permissions.cashFlow) && (!projected || canProjectCash(can(permissions.cashFlow), can(permissions.overview)));
  const query = useAnalytic<FluxoCaixa>('/analises/fluxo-caixa', filters, authorized);
  const [checking, setChecking] = useState(false);
  const [movement, setMovement] = useState<Origin | null>(null);
  const [actionError, setActionError] = useState('');
  const navigation = useCurrentNavigation(JSON.stringify(filters));
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [session] = useState(createCashExportSession);
  const mounted = useRef(false);
  const revision = useRef(0);
  const exportContext = JSON.stringify([filters, [...grantedPermissions].sort()]);
  const exportReady = cashExportAvailable({
    appliedContext: exportContext, responseContext: query.data ? exportContext : undefined,
    cashAllowed: can(permissions.cashFlow), summaryAllowed: can(permissions.overview), projected,
    report: query.data, fetching: query.isFetching, placeholder: query.isPlaceholderData, error: query.isError,
  });
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useLayoutEffect(() => {
    session.update(exportReady ? exportContext : null);
    return () => { revision.current++; session.update(null); };
  }, [session, exportReady, exportContext, query.data]);

  async function exportReport() {
    if (!exportReady || !query.data) return;
    const started = revision.current;
    let began = false;
    try {
      await session.run(exportContext, async () => {
        began = true;
        setExporting(true);
        setExportError('');
        const prepared = prepareCashExport(query.data!, filters);
        const writer = await import('./cash-export-xlsx');
        return { blob: await writer.generateCashWorkbook(prepared), filename: prepared.filename, download: writer.downloadCashWorkbook };
      }, result => result.download(result.blob, result.filename));
    } catch {
      if (mounted.current && revision.current === started) setExportError('Não foi possível gerar a planilha. Tente novamente.');
    } finally {
      if (began && mounted.current) setExporting(false);
    }
  }


  async function openOrigin(row: Pick<LinhaFluxoCaixa, 'origem' | 'origem_uuid'>, register: boolean) {
    const isCurrent = navigation.start();
    const service = createFinanceService(http);
    setChecking(true);
    setActionError('');
    try {
      let origin: Origin;
      if (row.origem === 'PAGAMENTO') {
        const payment = await service.get<Pagamento>(`/pagamentos/${row.origem_uuid}`);
        if (!isCurrent()) return;
        origin = {kind: 'payable', account: await service.get<ContaPagar>(`/contas-pagar/${payment.conta_pagar_uuid}`)};
      } else {
        const receipt = await service.get<Recebimento>(`/recebimentos/${row.origem_uuid}`);
        if (!isCurrent()) return;
        origin = {kind: 'receivable', account: await service.get<ContaReceber>(`/contas-receber/${receipt.conta_receber_uuid}`)};
      }
      if (!isCurrent()) return;
      if (!register) {
        navigate(path(`${origin.kind === 'payable' ? 'contas-pagar' : 'contas-receber'}/${origin.account.uuid}`));
      } else if (origin.kind === 'payable' ? origin.account.pode_pagar : origin.account.pode_receber) {
        setMovement(origin);
      } else {
        setActionError('A obrigação relacionada não permite registrar nova movimentação no estado atual.');
      }
    } catch {
      if (isCurrent()) setActionError('Não foi possível consultar a origem desta movimentação.');
    } finally {
      if (isCurrent()) setChecking(false);
    }
  }

  function actions(row: Pick<LinhaFluxoCaixa, 'origem' | 'origem_uuid'>) {
    const payable = row.origem === 'PAGAMENTO';
    const canView = payable ? can(permissions.payment.read) && can(permissions.payable.read) :
      row.origem === 'RECEBIMENTO' && can(permissions.receipt.read) && can(permissions.receivable.read);
    const canRegister = canView && can(payable ? permissions.payment.create : permissions.receipt.create);
    return <div className="fin-row-actions">
      {canView && <button type="button" className="fin-link-button" disabled={checking} onClick={() => void openOrigin(row, false)}>Ver origem</button>}
      {canRegister && <button type="button" className="fin-link-button" disabled={checking} onClick={() => void openOrigin(row, true)}>{payable ? 'Pagar novamente' : 'Receber novamente'}</button>}
      {row.origem === 'TRANSFERENCIA' && can(permissions.transfer.read) && <AnalyticOrigin target="transferencias" verify={`transferencias/${row.origem_uuid}`}>Ver transferências</AnalyticOrigin>}
    </div>;
  }

  const report = query.data;
  if (!authorized) return <p className="fin-state fin-error" role="alert">Seu perfil não permite consultar esta modalidade. Aplique a modalidade realizada.</p>;
  return <>
    <AnalyticQueryState loading={query.isLoading} error={query.error} onRetry={() => void query.refetch()}>{report && <section className="fin-card">
      {exportReady && <div className="fin-actions"><button type="button" disabled={exporting} onClick={() => void exportReport()}>{exporting ? 'Gerando planilha…' : 'Exportar para Excel'}</button></div>}
      {exportError && <p role="alert" className="fin-error">{exportError}</p>}
      <h2>Caixa realizado</h2>
      <Indicators items={[
        ['Saldo inicial efetivado', report.saldo_inicial], ['Entradas realizadas', report.total_entradas],
        ['Saídas realizadas', report.total_saidas], ['Saldo final realizado', report.saldo_final],
      ]}/>
      {actionError && <p role="alert" className="fin-error">{actionError}</p>}
      {projected ? (report.projecao ? <>
        <h2>Caixa projetado</h2>
        <p>As previsões representam os saldos pendentes atuais. As previsões vencidas selecionadas são posicionadas na abertura do período.</p>
        {(filters.instituicao_financeira_uuid || filters.forma_pagamento_uuid) &&
          <p>Os filtros de instituição financeira e forma de pagamento excluem previsões.</p>}
        <Indicators items={[
          ['Entradas previstas', report.projecao.entradas_previstas], ['Saídas previstas', report.projecao.saidas_previstas],
          ['Saldo final projetado', report.projecao.saldo_final_projetado],
        ]}/>
        {report.projecao.eventos.length ? <div className="fin-table-scroll" tabIndex={0} role="region" aria-label="Tabela com rolagem horizontal"><table className="fin-table fin-cash-flow-table">
          <thead><tr><th>Data financeira</th><th>Evento e origem</th><th>Natureza</th><th>Valor</th><th>Efeito no saldo</th><th>Saldo acumulado</th><th>Ações</th></tr></thead>
          <tbody>{report.projecao.eventos.map(row => {
            const target = row.previsto ? obligationOrigin(row.origem, row.origem_uuid, can(permissions.payable.read), can(permissions.receivable.read)) : null;
            return <tr key={`${row.origem}-${row.origem_uuid}-${row.tipo_evento}`}>
              <td><AnalyticDate value={row.data}/>{row.vencimento && <small className="fin-code">Vencimento <AnalyticDate value={row.vencimento}/></small>}</td>
              <td><strong>{projectionEventLabel(row)}</strong><br/><AnalyticOrigin target={target}>{row.descricao}</AnalyticOrigin>
                <small className="fin-code">{row.tipo_evento.replaceAll('_', ' ')}</small></td>
              <td>{row.natureza === 'ENTRADA' ? 'Entrada' : row.natureza === 'SAIDA' ? 'Saída' : 'Transferência interna'}</td>
              <td className="fin-money"><MoneyText value={row.valor}/></td>
              <td className="fin-money">{!row.afeta_saldo && <>Sem efeito · </>}<MoneyText value={row.efeito_no_saldo}/></td>
              <td className="fin-money"><MoneyText value={row.saldo_acumulado}/></td>
              <td>{row.previsto ? null : actions(row)}</td>
            </tr>;
          })}</tbody>
        </table></div> : <p className="fin-state">Nenhum evento realizado ou previsto para os filtros aplicados.</p>}
      </> : <p className="fin-state fin-error" role="alert">O serviço não devolveu a projeção solicitada.</p>) : !report.linhas.length ? <p className="fin-state">Nenhuma movimentação realizada nos filtros aplicados.</p> :
        <div className="fin-table-scroll" tabIndex={0} role="region" aria-label="Tabela com rolagem horizontal"><table className="fin-table fin-cash-flow-table"><thead><tr><th>Data financeira</th><th>Movimentação</th><th>Natureza e origem</th>
          <th className="fin-money">Valor</th><th className="fin-money">Saldo após o evento</th><th>Ações</th></tr></thead>
          <tbody>{report.linhas.map((row, index) => {
            const direction = cashFlowDirection(row);
            const account = row.conta_financeira_nome || [row.conta_origem_nome, row.conta_destino_nome].filter(Boolean).join(' → ');
            return <tr key={`${row.origem_uuid}-${index}`}>
              <td><AnalyticDate value={row.data}/></td>
              <td>{row.descricao}<small className="fin-code">{[row.contraparte_nome, account, row.centro_custo_nome, row.documento].filter(Boolean).join(' · ')}</small></td>
              <td>{direction === 'ENTRADA' ? 'Entrada' : direction === 'SAIDA' ? 'Saída' : 'Sem efeito no saldo'}
                <small className="fin-code">{row.tipo_evento.replaceAll('_', ' ')}</small></td>
              <td className="fin-money"><MoneyText value={row.valor}/></td><td className="fin-money"><MoneyText value={row.saldo}/></td>
              <td>{actions(row)}</td>
            </tr>;
          })}</tbody>
        </table></div>}
    </section>}</AnalyticQueryState>
    {movement && <PaymentForm kind={movement.kind} account={movement.account} onClose={() => {setMovement(null); void query.refetch();}}/>}
  </>;
}

export function CashFlowPage() {
  const { permissions: granted } = useFinanceiro();
  const { key } = useLocation();
  const [defaults] = useState(() => analyticDefaults('fluxo'));
  const [filters, setFilters] = useState(defaults);
  return <Guard code={permissions.cashFlow}>
    <PageHeader title="Fluxo de caixa"/>
    <AnalyticFilterForm kind="fluxo" defaults={defaults} onApply={setFilters}/>
    <CashReport key={JSON.stringify([filters, key, [...granted].sort()])} filters={filters}/>
  </Guard>;
}
