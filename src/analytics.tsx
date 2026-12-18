import { Fragment, useState } from 'react';
import { Guard, PageHeader, Pager } from './components';
import { useFinanceiro } from './context';
import { financePermissions as permissions } from './permissions';
import { AnalyticDate, AnalyticOrigin, AnalyticFilterForm, AnalyticQueryState, MoneyText, analyticDefaults, useAnalytic } from './analytic-components';
import { analyticsMoney, dreDetailContext, dreDetailGroups, dreDetailParams, monthlyDetailFilters, monthlyDrePath, obligationOrigin, validateCompetencies, type AnalyticFilters } from './analytics-model';
import type { CompetenciaDre, Dre, DreComparativoMensal, DreDetail, GrupoDre, GrupoDreMensal, PlanoConta } from './types';

function Detail({ group, filters, month, expected, onClose }: {group: {plano_conta: PlanoConta}; filters: AnalyticFilters; month?: string; expected?: string; onClose: () => void}) {
  const [page, setPage] = useState(1);
  const { can } = useFinanceiro();
  const query = useAnalytic<DreDetail>(`/analises/dre/${group.plano_conta.uuid}/detalhamento`, dreDetailParams(filters, page), can(permissions.dre));
  return <div className="fin-modal-backdrop"><section className="fin-modal fin-modal--wide" role="dialog" aria-modal="true" aria-labelledby="fin-dre-detail-title">
    <h2 id="fin-dre-detail-title">Detalhamento · {group.plano_conta.nome}{month && <> · {monthLabel(month)}</>}</h2>
    <AnalyticQueryState loading={query.isLoading} error={query.error} onRetry={() => void query.refetch()}>{query.data && <>
      {expected !== undefined && analyticsMoney(expected) !== analyticsMoney(query.data.valor_total) &&
        <p className="fin-state" role="status">O total da célula era <MoneyText value={expected}/>. O detalhamento devolveu um total diferente nesta leitura.</p>}
      <p>Total do grupo <strong><MoneyText value={query.data.valor_total}/></strong> · {query.data.total} eventos</p>
      {!query.data.items.length ? <p className="fin-state">Nenhum evento nesta página.</p> :
        <div className="fin-table-scroll" tabIndex={0} role="region" aria-label="Tabela com rolagem horizontal"><table className="fin-table"><thead><tr><th>Data</th><th>Origem</th><th>Conta contribuinte</th><th>Descrição</th><th>Documento</th><th className="fin-money">Valor</th></tr></thead>
          <tbody>{query.data.items.map((item, index) => {
            const target = obligationOrigin(item.origem, item.origem_uuid, can(permissions.payable.read), can(permissions.receivable.read));
            const label = item.origem_codigo ?? item.origem.replaceAll('_', ' ');
            return <tr key={`${item.origem_uuid}-${index}`}><td><AnalyticDate value={item.data_evento}/></td>
              <td><AnalyticOrigin target={target}>{label}</AnalyticOrigin></td>
              <td>{item.plano_conta.codigo} · {item.plano_conta.nome}</td><td>{item.descricao}</td><td>{item.documento || '—'}</td>
              <td className="fin-money"><MoneyText value={item.valor}/></td></tr>;
          })}</tbody>
        </table></div>}
      <Pager page={query.data.page} size={query.data.page_size} total={query.data.total} onChange={setPage}/>
    </>}</AnalyticQueryState>
    <footer><button type="button" onClick={onClose}>Fechar</button></footer>
  </section></div>;
}

function Rows({groups, drillable, onDetail, depth = 0}: {
  groups: GrupoDre[]; drillable: Set<string>; onDetail: (group: GrupoDre) => void; depth?: number;
}) {
  return <>{groups.map(group => {
    const { plano_conta: account, filhos } = group;
    const hasChildren = filhos.length > 0;
    const kind = hasChildren ? 'grupo' : account.aceita_lancamentos ? 'analitica' : 'sintetica';
    const label = hasChildren ? 'Subtotal do grupo' : account.aceita_lancamentos ? 'Conta analítica' : 'Conta sintética';
    return <div key={account.uuid} className="fin-dre-row" data-depth={depth} data-kind={kind} style={{paddingLeft: '1rem'}}>
      <div><span className="fin-dre-name">{account.nome}</span><small className="fin-dre-code">{account.codigo} · {label}</small>
        {drillable.has(account.uuid) && <button type="button" className="fin-link-button" onClick={() => onDetail(group)}>Detalhar {account.nome}</button>}
      </div>
      <strong><MoneyText value={group.valor}/></strong>
      {hasChildren && <details open style={{gridColumn: '1 / -1'}}><summary>Contas do grupo {account.nome}</summary>
        <Rows groups={filhos} drillable={drillable} onDetail={onDetail} depth={depth + 1}/>
      </details>}
    </div>;
  })}</>;
}

function DrePeriod() {
  const { can } = useFinanceiro();
  const [defaults] = useState(() => analyticDefaults('dre'));
  const [filters, setFilters] = useState(defaults);
  const [detail, setDetail] = useState<GrupoDre | null>(null);
  const query = useAnalytic<Dre>('/analises/dre', filters, can(permissions.dre));
  const groups = query.data?.grupos ?? [];
  return <Guard code={permissions.dre}>
    <AnalyticFilterForm kind="dre" defaults={defaults} onApply={next => {setDetail(null); setFilters(next);}}/>
    <AnalyticQueryState loading={query.isLoading} error={query.error} onRetry={() => void query.refetch()}>{query.data && (groups.length ?
      <section className="fin-card fin-dre"><Rows groups={groups} drillable={dreDetailGroups(groups, filters.plano_conta_uuid)} onDetail={setDetail}/></section> :
      <p className="fin-state">Nenhuma conta no período e nos filtros aplicados.</p>)}</AnalyticQueryState>
    {detail && query.data && can(permissions.dre) && <Detail key={dreDetailContext(detail.plano_conta.uuid, filters)} group={detail} filters={filters} onClose={() => setDetail(null)}/>}
  </Guard>;
}

function monthLabel(month: string) {
  return new Intl.DateTimeFormat('pt-BR', {month: 'short', year: 'numeric', timeZone: 'UTC'})
    .format(new Date(`${month}-01T00:00:00Z`));
}

function MonthlyRows({groups, months, drillable, folded, toggle, onDetail, depth = 0}: {
  groups: GrupoDreMensal[]; months: CompetenciaDre[]; drillable: Set<string>;
  folded: Set<string>; toggle: (uuid: string) => void;
  onDetail: (group: GrupoDreMensal, month: CompetenciaDre) => void; depth?: number;
}) {
  return <>{groups.map(group => {
    const account = group.plano_conta;
    const expanded = !folded.has(account.uuid);
    return <Fragment key={account.uuid}>
      <tr><th scope="row" style={{paddingInlineStart: `${depth + 1}rem`}}>
        {group.filhos.length > 0 && <button type="button" className="fin-link-button" aria-expanded={expanded}
          aria-label={`${expanded ? 'Recolher' : 'Expandir'} ${account.nome}`}
          onClick={() => toggle(account.uuid)}>{expanded ? '▾' : '▸'}</button>}
        {' '}{account.codigo} · {account.nome}
      </th>{months.map(month => {
        const value = group.valores[month.competencia];
        return <td key={month.competencia} className="fin-money">{value == null ? 'Indisponível' :
          drillable.has(account.uuid) ? <button type="button" className="fin-link-button"
            aria-label={`Detalhar ${account.nome} em ${monthLabel(month.competencia)}`} onClick={() => onDetail(group, month)}>
            <MoneyText value={value}/>
          </button> : <MoneyText value={value}/>}</td>;
      })}</tr>
      {expanded && group.filhos.length > 0 && <MonthlyRows groups={group.filhos} months={months} drillable={drillable}
        folded={folded} toggle={toggle} onDetail={onDetail} depth={depth + 1}/>}
    </Fragment>;
  })}</>;
}

function DreMonthly() {
  const { can } = useFinanceiro();
  const [months, setMonths] = useState<string[]>([]);
  const [month, setMonth] = useState('');
  const [error, setError] = useState('');
  const [filters, setFilters] = useState<AnalyticFilters>({});
  const [folded, setFolded] = useState(new Set<string>());
  const [choice, setChoice] = useState<{group: GrupoDreMensal; month: CompetenciaDre} | null>(null);
  const query = useAnalytic<DreComparativoMensal>(monthlyDrePath(months), filters, can(permissions.dre) && months.length > 0);
  const detailFilters = choice && monthlyDetailFilters(filters, choice.month);
  function changeMonths(next: string[]) {
    setMonths(next);
    setChoice(null);
    setError('');
  }
  function addMonth() {
    const next = [...months, month];
    const problem = validateCompetencies(next);
    if (problem) { setError(problem); return; }
    changeMonths(next);
    setMonth('');
  }
  function toggle(uuid: string) {
    setFolded(current => {
      const next = new Set(current);
      if (next.has(uuid)) next.delete(uuid);
      else next.add(uuid);
      return next;
    });
  }
  return <>
    <form className="fin-filters" onSubmit={event => { event.preventDefault(); addMonth(); }}>
      <label>Competência<input type="month" value={month} onChange={event => setMonth(event.target.value)}/></label>
      <button type="submit">Adicionar competência</button>
      {error && <p className="fin-error" role="alert">{error}</p>}
    </form>
    {months.length > 0 && <ul className="fin-list" aria-label="Competências selecionadas">{[...months].sort().map(value =>
      <li key={value}>{monthLabel(value)} <button type="button" className="fin-link-button"
        onClick={() => changeMonths(months.filter(item => item !== value))}
        aria-label={`Remover ${monthLabel(value)}`}>Remover</button></li>
    )}</ul>}
    <AnalyticFilterForm kind="dre" defaults={{}} dimensionsOnly onApply={next => { setChoice(null); setFilters(next); }}/>
    {!months.length ? <p className="fin-state">Selecione uma ou mais competências para consultar.</p> :
      <AnalyticQueryState loading={query.isLoading} error={query.error} onRetry={() => void query.refetch()}>{query.data &&
        (query.data.grupos.length ? <section className="fin-card fin-dre-monthly" tabIndex={0} aria-label="Comparativo mensal">
          <div className="fin-table-scroll" tabIndex={0} role="region" aria-label="Tabela com rolagem horizontal"><table className="fin-table"><thead><tr><th scope="col">Plano de contas</th>{query.data.competencias.map(item =>
            <th scope="col" key={item.competencia} className="fin-money">{monthLabel(item.competencia)}</th>)}</tr></thead>
            <tbody><MonthlyRows groups={query.data.grupos} months={query.data.competencias}
              drillable={dreDetailGroups(query.data.grupos, filters.plano_conta_uuid)} folded={folded} toggle={toggle}
              onDetail={(group, selectedMonth) => setChoice({group, month: selectedMonth})}/></tbody>
          </table></div>
        </section> : <p className="fin-state">Nenhuma conta nos filtros aplicados.</p>)}
      </AnalyticQueryState>}
    {choice && detailFilters && query.data && <Detail key={dreDetailContext(choice.group.plano_conta.uuid, detailFilters)}
      group={choice.group} filters={detailFilters} month={choice.month.competencia}
      expected={choice.group.valores[choice.month.competencia]} onClose={() => setChoice(null)}/>}
  </>;
}

export function DreAnalysisPage() {
  const [monthly, setMonthly] = useState(false);
  return <Guard code={permissions.dre}>
    <PageHeader title="DRE" description="Demonstração do resultado por competência."/>
    <div className="fin-actions" aria-label="Visualização da DRE">
      <button type="button" aria-pressed={!monthly} onClick={() => setMonthly(false)}>DRE por período</button>
      <button type="button" aria-pressed={monthly} onClick={() => setMonthly(true)}>Comparativo mensal</button>
    </div>
    {monthly ? <DreMonthly/> : <DrePeriod/>}
  </Guard>;
}
