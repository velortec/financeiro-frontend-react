import { useQuery } from '@tanstack/react-query';
import { useLayoutEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Pager, QueryState, ExternalReferenceInput, date } from './components';
import { useFinanceiro } from './context';
import { useLocation, useNavigate } from 'react-router-dom';
import { financeKeys } from './hooks';
import { createFinanceService } from './service';
import { financePermissions, registrationPermission } from './permissions';
import { analyticErrorStatus, analyticFilters, analyticsMoney, canProjectCash, cashModeFilters, cashPeriodError, currentNavigation, type AnalyticFilters, type AnalyticKind } from './analytics-model';
import { movementTimestamp } from './obligation-model';
import type { Money, Page, QueryParams } from './types';

export function useAnalytic<T>(path: string, params: QueryParams, enabled: boolean) {
  const { http, permissions, can } = useFinanceiro();
  const blocked = (Boolean(params.unidade_operacional_uuid || params.uop_uuid) && !can(uopPermission)) ||
    (Object.keys(references) as ReferenceField[]).some(field => Boolean(params[field]) && !can(referencePermission(field)));
  const active = enabled && !blocked;
  const query = useQuery({
    queryKey: [...financeKeys.list(path, params), [...permissions].sort()],
    queryFn: () => createFinanceService(http).get<T>(path, params),
    enabled: active,
    placeholderData: undefined,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
  return { ...query,
    error: blocked ? { response: {status: 403} } : query.error,
    data: active && !query.isFetching && !query.isPlaceholderData && !query.isError ? query.data : undefined,
    isLoading: active && (query.isFetching || query.isLoading || query.isPlaceholderData),
  };
}

function localDate(value: Date) {
  return `${value.getFullYear()}-${String(value.getMonth()+1).padStart(2,'0')}-${String(value.getDate()).padStart(2,'0')}`;
}

export function analyticDefaults(kind: AnalyticKind): AnalyticFilters {
  const today=localDate(new Date());
  const start=kind==='dre' ? `${today.slice(0,4)}-01-01` : `${today.slice(0,7)}-01`;
  if(kind==='fluxo'||kind==='dre') return {periodo_inicial:start,periodo_final:today};
  return {data_inicial:start,data_final:today,...(kind==='evolucao'&&{granularidade:'DIA'})};
}

const references = {
  conta_financeira_uuid: ['Conta financeira', '/contas-financeiras', financePermissions.registrations.financialAccount],
  instituicao_financeira_uuid: ['Instituição financeira', '/instituicoes-financeiras', financePermissions.registrations.institution],
  plano_conta_uuid: ['Plano de contas', '/planos-conta', financePermissions.registrations.accountPlan],
  centro_custo_uuid: ['Centro de custo', '/referencias/centros-custo', null],
  forma_pagamento_uuid: ['Forma de pagamento', '/formas-pagamento', financePermissions.registrations.paymentMethod],
} as const;

type ReferenceField = keyof typeof references;
const cashReferences: ReferenceField[] = ['conta_financeira_uuid','instituicao_financeira_uuid','plano_conta_uuid','centro_custo_uuid','forma_pagamento_uuid'];
const uopPermission = 'cadastros.referencia_unidade_operacional.consultar';
function referencePermission(name: ReferenceField) {
  const resource = references[name][2];
  return resource ? registrationPermission(resource, 'consultar') : financePermissions.referenceRead;
}

function CatalogFilter({ name }: {name: ReferenceField}) {
  const { can } = useFinanceiro();
  const [label, path] = references[name];
  const permitted = can(referencePermission(name));
  const [open,setOpen]=useState(false);
  const [page,setPage]=useState(1);
  const [search,setSearch]=useState('');
  const [draft,setDraft]=useState('');
  const [selected,setSelected]=useState<{uuid:string;nome:string}>();
  const query=useAnalytic<Page<{uuid:string;codigo:string;nome:string}>>(path,{page,page_size:20,busca:search||undefined},open&&permitted);
  if (!permitted) return null;
  return <div>
    <input type="hidden" name={name} value={selected?.uuid??''}/>
    <button type="button" className="fin-reference-trigger" aria-expanded={open} onClick={()=>setOpen(!open)}>{label}: {selected?.nome??'Todas as opções'}</button>
    {selected&&<button type="button" className="fin-link-button" onClick={()=>setSelected(undefined)}>Limpar {label.toLowerCase()}</button>}
    {open&&<div className="fin-reference-panel">
      <div className="fin-reference-toolbar"><input aria-label={`Buscar ${label}`} value={draft} onChange={event=>setDraft(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();setSearch(draft.trim());setPage(1);}}}/>
        <button type="button" onClick={()=>{setSearch(draft.trim());setPage(1);}}>Buscar</button></div>
      <QueryState loading={query.isLoading||query.isPlaceholderData} error={query.error} empty={!query.data?.items.length}>
        <ul className="fin-reference-list">{query.data?.items.map(item=><li key={item.uuid}>
          <button type="button" onClick={()=>{setSelected(item);setOpen(false);}}>{[item.codigo,item.nome].filter(Boolean).join(' · ')}</button>
        </li>)}</ul>
        {query.data&&<Pager page={query.data.page} size={query.data.page_size} total={query.data.total} onChange={setPage}/>}
      </QueryState>
    </div>}
  </div>;
}

export function AnalyticFilterForm({kind, defaults, onApply, dimensionsOnly = false}: {
  kind: AnalyticKind; defaults: AnalyticFilters; onApply: (filters: AnalyticFilters) => void; dimensionsOnly?: boolean;
}) {
  const {can}=useFinanceiro();
  const [revision,setRevision]=useState(0);
  const [error,setError]=useState('');
  const [projected,setProjected]=useState(false);
  const allowProjection = kind === 'fluxo' && canProjectCash(can(financePermissions.cashFlow), can(financePermissions.overview));
  const period=kind==='fluxo'||kind==='dre';
  const start=period?'periodo_inicial':'data_inicial';
  const end=period?'periodo_final':'data_final';
  const catalogs: ReferenceField[] = kind==='fluxo'?cashReferences:kind==='dre'
    ? ['plano_conta_uuid','centro_custo_uuid'] : ['conta_financeira_uuid'];
  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values=Object.fromEntries(Array.from(new FormData(event.currentTarget), ([key,value])=>[key,String(value)]));
    const params=kind === 'fluxo' ? cashModeFilters(values, allowProjection) : analyticFilters(kind, values);
    const missingEnd = cashPeriodError(params);
    if (missingEnd) {setError(missingEnd); return;}
    if(params[start]&&params[end]&&params[start]>params[end]){
      setError('A data final não pode ser anterior à data inicial.');
      return;
    }
    setError('');
    onApply(params);
  }
  return <form key={revision} className="fin-filters" onSubmit={apply}>
    {allowProjection && <label>Modalidade<select name="incluir_projecoes" value={projected ? 'true' : ''} onChange={event => setProjected(event.target.value === 'true')}>
      <option value="">Realizado</option><option value="true">Realizado e projetado</option>
    </select></label>}
    {allowProjection && projected && <label className="fin-check"><input type="checkbox" name="incluir_vencidos" value="true"/> Incluir vencidos anteriores</label>}
    {!dimensionsOnly && <>
      <label>De<input name={start} type="date" defaultValue={defaults[start]} required={kind!=='dre'}/></label>
      <label>Até<input name={end} type="date" defaultValue={defaults[end]} required={!period || (allowProjection && projected)}/></label>
    </>}
    {catalogs.filter(name => can(referencePermission(name))).map(name=><CatalogFilter key={name} name={name}/> )}
    {kind==='visao'&&can(uopPermission)&&<ExternalReferenceInput fresh
      field={{name:'unidade_operacional_uuid',label:'Unidade operacional',referenceKind:'unidade_operacional'}} clearable/>}
    {kind==='evolucao'&&<label>Granularidade<select name="granularidade" defaultValue={defaults.granularidade}>
      <option value="DIA">Dia</option><option value="SEMANA">Semana</option>
      <option value="MES">Mês</option><option value="ANO">Ano</option>
    </select></label>}
    <button type="submit">Aplicar filtros</button>
    <button type="button" className="fin-secondary" onClick={()=>{setRevision(revision+1);setError('');setProjected(false);onApply(defaults);}}>Restaurar filtros</button>
    {error&&<p role="alert" className="fin-error">{error}</p>}
  </form>;
}

export function AnalyticQueryState({loading,error,children,onRetry}: {loading:boolean;error:unknown;children:ReactNode;onRetry?:()=>void}) {
  if (!loading && analyticErrorStatus(error) === 503) return <div className="fin-state fin-error" role="alert">
    <p>O serviço não conseguiu obter uma leitura consistente. Tente novamente.</p>
    {onRetry && <button type="button" onClick={onRetry}>Tentar novamente</button>}
  </div>;
  const response=(error as {response?:{status?:number;data?:{detail?:unknown}}}|null)?.response;
  if (!loading && response?.status===422) return <p className="fin-error" role="alert">
    {typeof response.data?.detail==='string'?response.data.detail:'Os filtros informados são inválidos.'}
  </p>;
  return <QueryState loading={loading} error={error}>{children}</QueryState>;
}

export function useCurrentNavigation(context: string) {
  const { key } = useLocation();
  const { http, permissions, basePath } = useFinanceiro();
  const [navigation] = useState(currentNavigation);
  const permissionsKey = JSON.stringify([...permissions].sort());
  useLayoutEffect(() => navigation.invalidate, [navigation, key, context, http, permissionsKey, basePath]);
  return navigation;
}

export function AnalyticOrigin({target, verify, children}: {target: string | null; verify?: string; children: ReactNode}) {
  const {key} = useLocation();
  const {permissions, basePath} = useFinanceiro();
  if (!target) return <>{children}</>;
  return <OriginButton key={JSON.stringify([target, verify, key, basePath, [...permissions].sort()])}
    target={target} verify={verify ?? target}>{children}</OriginButton>;
}

function OriginButton({target, verify, children}: {target: string; verify: string; children: ReactNode}) {
  const {http, path} = useFinanceiro();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const navigation = useCurrentNavigation(verify);
  async function open(destination: string) {
    const isCurrent = navigation.start();
    setBusy(true);
    setError(null);
    try {
      await createFinanceService(http).get(`/${verify}`);
      if (isCurrent()) navigate(path(destination));
    } catch (reason) {
      if (isCurrent()) setError(reason);
    } finally {
      if (isCurrent()) setBusy(false);
    }
  }
  return <><button type="button" className="fin-link-button" disabled={busy} onClick={() => void open(target)}>{children}</button>
    {error != null && <AnalyticQueryState loading={false} error={error} onRetry={() => void open(target)}>{null}</AnalyticQueryState>}</>;
}

export function AnalyticDate({value}: {value:string}) {
  const {locale}=useFinanceiro();
  return value.length===10 ? <time dateTime={value}>{date(value)}</time> :
    <time dateTime={value} title={movementTimestamp(value,locale)}>{movementTimestamp(value,locale,true)}</time>;
}

export function MoneyText({value}: {value:Money}) {
  const {locale}=useFinanceiro();
  return <span className={value.startsWith('-')?'fin-negative':undefined}>{analyticsMoney(value,locale)}</span>;
}

export function Indicators({items}: {items: readonly (readonly [string,Money])[]}) {
  return <div className="fin-kpis">{items.map(([label,value])=><article key={label}>
    <span>{label}</span><strong><MoneyText value={value}/></strong>
  </article>)}</div>;
}
