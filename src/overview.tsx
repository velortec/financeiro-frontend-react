import { useState } from 'react';
import { Guard, PageHeader, Status } from './components';
import { useFinanceiro } from './context';
import { financePermissions as permissions } from './permissions';
import { AnalyticDate, AnalyticOrigin, AnalyticFilterForm, AnalyticQueryState, Indicators, MoneyText, analyticDefaults, useAnalytic } from './analytic-components';
import { evolutionFilters, obligationOrigin, priorityName, type AnalyticFilters } from './analytics-model';
import type { EvolucaoAnalitica, VisaoGeral } from './types';

function Priority({rows, payable}: {
  rows: VisaoGeral['contas_pagar_prioritarias'] | VisaoGeral['contas_receber_prioritarias']; payable: boolean;
}) {
  const {can} = useFinanceiro();
  return <section className="fin-card"><h2>{payable ? 'Contas a pagar prioritárias' : 'Contas a receber prioritárias'}</h2>
    {rows.length === 0 ? <p>Nenhuma obrigação prioritária.</p> : <ul className="fin-list">{rows.map(row => {
      const target = obligationOrigin(payable ? 'CONTA_PAGAR' : 'CONTA_RECEBER', row.uuid, can(permissions.payable.read), can(permissions.receivable.read));
      const party = 'fornecedor' in row ? row.fornecedor?.nome : row.cliente?.nome;
      return <li key={row.uuid}><div>
        <AnalyticOrigin target={target}>{row.descricao}</AnalyticOrigin>
        <small className="fin-code">{[row.codigo, party].filter(Boolean).join(' · ')}</small>
        <Status>{row.situacao_financeira}</Status>
        <small className="fin-code">UOP · {priorityName(row.unidade_operacional)}</small>
        <small className="fin-code">Conta prevista · {priorityName(row.conta_financeira_prevista)}</small>
      </div><div>Vencimento <AnalyticDate value={row.data_vencimento}/><br/>
        Saldo pendente <strong className="fin-money"><MoneyText value={row.saldo_pendente}/></strong>
      </div></li>;
    })}</ul>}
  </section>;
}

function Evolution({shared}: {shared: AnalyticFilters}) {
  const { can } = useFinanceiro();
  const [granularity, setGranularity] = useState('DIA');
  const query = useAnalytic<EvolucaoAnalitica>('/analises/evolucao', evolutionFilters(shared, granularity), can(permissions.evolution));
  return <section className="fin-card"><h2>Evolução financeira</h2>
    <p>Período, UOP e conta seguem os filtros aplicados na Visão Geral. A série distingue conta efetiva nas realizações e conta prevista nas projeções.</p>
    <label>Granularidade <select value={granularity} onChange={event => setGranularity(event.target.value)}>
      <option value="DIA">Dia</option><option value="SEMANA">Semana</option>
      <option value="MES">Mês</option><option value="ANO">Ano</option>
    </select></label>
    <AnalyticQueryState loading={query.isLoading} error={query.error} onRetry={() => void query.refetch()}>{query.data && (
      !query.data.itens.length ? <p className="fin-state">Nenhum período retornado para estes filtros.</p> :
        <div className="fin-table-scroll" tabIndex={0} role="region" aria-label="Tabela com rolagem horizontal"><table className="fin-table"><thead><tr><th>Período</th><th className="fin-money">Receitas realizadas</th>
          <th className="fin-money">Despesas realizadas</th><th className="fin-money">Saldo realizado</th>
          <th className="fin-money">Receitas previstas</th><th className="fin-money">Despesas previstas</th>
          <th className="fin-money">Saldo previsto</th></tr></thead>
          <tbody>{query.data.itens.map(item => <tr key={item.periodo_inicial}>
            <td><AnalyticDate value={item.periodo_inicial}/>{item.periodo_final !== item.periodo_inicial && <> a <AnalyticDate value={item.periodo_final}/></>}</td>
            {[item.receitas_realizadas, item.despesas_realizadas, item.saldo_realizado, item.receitas_previstas, item.despesas_previstas, item.saldo_previsto]
              .map((value, index) => <td key={index} className="fin-money"><MoneyText value={value}/></td>)}
          </tr>)}</tbody>
        </table></div>
    )}</AnalyticQueryState>
  </section>;
}

export function OverviewPage() {
  const { can } = useFinanceiro();
  const [defaults] = useState(() => analyticDefaults('visao'));
  const [filters, setFilters] = useState(defaults);
  const query = useAnalytic<VisaoGeral>('/analises/visao-geral', filters, can(permissions.overview));
  const report = query.data;
  const canOverview = can(permissions.overview);
  return <Guard code={canOverview ? permissions.overview : permissions.evolution}>
    <PageHeader title={canOverview ? 'Visão geral' : 'Evolução financeira'}
      description={canOverview ? 'Posição atual, movimentações no período e obrigações prioritárias.' : undefined}/>
    <AnalyticFilterForm kind="visao" defaults={defaults} onApply={setFilters}/>
    {canOverview && <AnalyticQueryState loading={query.isLoading} error={query.error} onRetry={() => void query.refetch()}>{report && <>
      <section className="fin-card"><h2>Posição atual</h2><p>A conta filtrada representa a previsão da obrigação.</p>
        <Indicators items={ [['Total a pagar atual', report.a_pagar_atual], ['Total a receber atual', report.a_receber_atual]] }/>
      </section>
      <section className="fin-card"><h2>Movimentações no período</h2>
        <p><AnalyticDate value={report.periodo_inicial}/> a <AnalyticDate value={report.periodo_final}/> · A conta filtrada representa a conta utilizada.</p>
        <Indicators items={ [['Pagamentos no período', report.pagamentos_no_periodo], ['Recebimentos no período', report.recebimentos_no_periodo]] }/>
      </section>
      <div className="fin-grid"><Priority rows={report.contas_pagar_prioritarias} payable/><Priority rows={report.contas_receber_prioritarias} payable={false}/></div>
    </>}</AnalyticQueryState>}
    {can(permissions.evolution) && <Evolution shared={filters}/>}
  </Guard>;
}
