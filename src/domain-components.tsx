import { MovementCancelForm, MovementDate, MovementDetails, MovementEditForm, movementValue, type Movement } from './movement-forms';
import { useAccountNames } from './obligation-associations';
import { useQueryClient } from '@tanstack/react-query';
import { administrativeFields, centsFromOfficial, centsToDecimal, correctionBalance, isCancelledMovement, MoneyInputError, safeObligationFields } from './financial-form-model';
import { ObligationAssociations, useObligationAssociations, validatePredictionChange } from './obligation-associations';
import { LocalFormValidationError } from './form-validation';
import { useLayoutEffect, useRef, useState } from 'react';
import { ModalForm, Pager, Permission, QueryState, Status, brl, date, type FormFieldDefinition } from './components';
import { financeKeys, useFinanceDetail, useFinanceList, useFinanceMutation, useFinancialAccountReferences } from './hooks';
import { financePermissions, registrationPermission } from './permissions';
import { useFinanceiro } from './context';
import type { ContaPagar, ContaPagarDetail, ContaReceber, ContaReceberDetail, FormaPagamento, PlanoConta, TipoCentroCusto, UUID } from './types';

type Option={value:string;label:string};
const options=(items:Array<{uuid:string;codigo:string;nome:string}>|undefined):Option[]=>(items??[]).map(item=>({value:item.uuid,label:`${item.codigo} · ${item.nome}`}));
const iso=(value:unknown)=>typeof value==='string'&&value&&!value.endsWith('Z')?new Date(value).toISOString():value;

export function useFinancialReferences(unit: UUID | null | undefined = null, includeAccounts = true, usage?: 'PAGAMENTO' | 'RECEBIMENTO'){
 const {can}=useFinanceiro();
 const allowed=can(financePermissions.referenceRead);
 const plans=useFinanceList<PlanoConta>('/referencias/planos-conta',{page_size:100},allowed);
 const centers=useFinanceList<TipoCentroCusto>('/referencias/centros-custo',{page_size:100},allowed);
 const accounts=useFinancialAccountReferences(includeAccounts ? unit : undefined,{page_size:100});
 const methods=useFinanceList<FormaPagamento>('/referencias/formas-pagamento',{page_size:100, uso:usage},allowed);
 return {plansAvailable:Boolean(allowed&&plans.data&&!plans.isError&&!plans.isPlaceholderData),centersAvailable:Boolean(allowed&&centers.data&&!centers.isError&&!centers.isPlaceholderData),plans:options(allowed&&!plans.isError&&!plans.isPlaceholderData?plans.data?.items:undefined),centers:options(allowed&&!centers.isError&&!centers.isPlaceholderData?centers.data?.items:undefined),accounts:options(accounts.data?.items),methods:options(allowed&&!methods.isError&&!methods.isPlaceholderData?methods.data?.items:undefined),accountsError:accounts.error,accountsLoading:accounts.isLoading,accountsState:accounts.state,loading:plans.isLoading||centers.isLoading||accounts.isLoading||methods.isLoading};
}

const obligationBaseFields=(refs:ReturnType<typeof useFinancialReferences>):FormFieldDefinition[]=>[
 {name:'descricao',label:'Descrição',required:true},{name:'documento',label:'Documento'},{name:'data_emissao',label:'Data de emissão',type:'date'},
 {name:'data_competencia',label:'Data de competência',type:'date',required:true},{name:'data_vencimento',label:'Data de vencimento',type:'date',required:true},
 {name:'valor_original',label:'Valor original (R$)',money:'positive',required:true},{name:'plano_conta_uuid',label:'Plano de Contas',options:refs.plans,required:true},
 {name:'centro_custo_uuid',label:'Centro de Custo',options:refs.centers},{name:'observacoes',label:'Observações',type:'textarea'},
];
type ObligationDetail = ContaPagarDetail | ContaReceberDetail;
type ObligationFormProps = {
  kind: 'payable'|'receivable'; account?: ContaPagar|ContaReceber; onClose: () => void;
  onSaved?: (account: ContaPagar|ContaReceber, registerMovement: boolean) => void;
};

export function ObligationForm(props: ObligationFormProps) {
  if (!props.account) return <ObligationFields kind={props.kind} onClose={props.onClose} onSaved={props.onSaved}/>;
  return <ObligationEditLoader key={props.account.uuid} kind={props.kind} uuid={props.account.uuid} onClose={props.onClose}/>;
}

function ObligationEditLoader({uuid, kind, onClose}: ObligationFormProps & {uuid: UUID}) {
  const { can } = useFinanceiro();
  const permissions = kind === 'payable' ? financePermissions.payable : financePermissions.receivable;
  const allowed = can(permissions.read) && can(permissions.edit);
  const query = useFinanceDetail<ObligationDetail>(
    `/${kind === 'payable' ? 'contas-pagar' : 'contas-receber'}/${uuid}`, allowed, true,
  );
  const loaded = allowed && query.isFetchedAfterMount && !query.isPlaceholderData && !query.isError && query.data?.uuid === uuid && query.data.pode_editar ? query.data : undefined;
  const [initial, setInitial] = useState(loaded);
  if (!initial && loaded) setInitial(loaded);
  if (allowed && initial) {
    return <ObligationFields kind={kind} account={initial} stale={loaded !== initial} onClose={onClose}/>;
  }
  return <ModalForm title="Editar obrigação" fields={[]} readOnly onClose={onClose}>
    {allowed ? <QueryState loading={query.isFetching || !query.isFetchedAfterMount} error={query.error}>
      <p>O detalhe não está disponível para edição.</p>
    </QueryState> : <p role="alert">Acesso negado à edição da obrigação.</p>}
  </ModalForm>;
}

function ObligationFields({kind,account:loadedAccount,onClose,onSaved,stale}: Omit<ObligationFormProps, 'account'> & {account?: ObligationDetail; stale?: boolean}) {
 const [account] = useState(loadedAccount);
 const mounted = useRef(false);
 useLayoutEffect(()=>{ mounted.current=true; return ()=>{mounted.current=false;}; },[]);
 const refs=useFinancialReferences(undefined, false);const {can}=useFinanceiro();const path=kind==='payable'?'/contas-pagar':'/contas-receber';const mutation=useFinanceMutation<ContaPagar|ContaReceber,Record<string,unknown>>(account?'update':'create',account?`${path}/${account.uuid}`:path);
 const associations=useObligationAssociations(account);
 const canChoose=can(financePermissions.referenceRead)&&can(registrationPermission(financePermissions.registrations.financialAccount,'consultar'));
 const client = useQueryClient();
 const [newValue, setNewValue] = useState(account?.valor_original ?? '');
 const [confirmedValue, setConfirmedValue] = useState<string>();
 let floor: bigint | undefined;
 try {
   if (account && 'total_liquidado_efetivado' in account) floor = centsFromOfficial(account.total_liquidado_efetivado);
   else if (account && 'total_recebido' in account) floor = centsFromOfficial(account.total_recebido) + centsFromOfficial(account.total_baixado);
 } catch (error) {
   if (!(error instanceof MoneyInputError)) throw error;
 }
 const permitted = account ? administrativeFields(
   typeof account.origem_externa === 'boolean' ? account.campos_editaveis : undefined,
   [...safeObligationFields, 'descricao', 'data_emissao', 'data_competencia', 'data_vencimento',
     'fornecedor_uuid', 'cliente_uuid', 'vendedor_uuid', 'unidade_operacional_uuid',
     'valor_original', 'conta_financeira_prevista_uuid'],
   account.pode_editar,
   [...safeObligationFields, 'conta_financeira_prevista_uuid'],
 ) : [];
 const allowedField = (name: string) => permitted.includes(name)
   && (!account?.origem_externa || [...safeObligationFields, 'conta_financeira_prevista_uuid'].some(field => field === name))
   && !(account?.parcelamento_uuid && ['fornecedor_uuid', 'cliente_uuid', 'unidade_operacional_uuid', 'valor_original'].includes(name));
 const canCorrect = allowedField('valor_original') && floor !== undefined;
 let balance: bigint | undefined;
 try {
   if (account) balance = canCorrect && floor !== undefined
     ? correctionBalance(newValue, floor) : centsFromOfficial(account.saldo_pendente);
 } catch (error) {
   if (!(error instanceof MoneyInputError)) throw error;
 }
 const allowPrediction = !account || (allowedField('conta_financeira_prevista_uuid') && (balance ?? 0n) > 0n);
 const party:FormFieldDefinition=kind==='payable'?{name:'fornecedor_uuid',label:'Fornecedor',referenceKind:'fornecedor'}:{name:'cliente_uuid',label:'Cliente',referenceKind:'cliente'};
 const movementPermission=kind==='payable'?financePermissions.payment.create:financePermissions.receipt.create;
 const afterSave:FormFieldDefinition[]=!account&&can(movementPermission)?[{name:'apos_salvar',label:'Depois de salvar',options:[{value:'DETALHE',label:'Salvar e abrir o detalhe'},{value:'MOVIMENTO',label:`Salvar e registrar ${kind==='payable'?'pagamento':'recebimento'}`}],required:true}]:[];
 const createFields=[party,...(kind==='receivable'?[{name:'vendedor_uuid',label:'Vendedor',referenceKind:'vendedor'} as FormFieldDefinition]:[]),...obligationBaseFields(refs),...afterSave];
 const fields=account ? createFields.filter(field=>allowedField(field.name)
   && (field.name!=='valor_original' || canCorrect)
   ).map(field=>({
   ...field,
   optionsUnavailable: (field.name==='plano_conta_uuid' && !refs.plansAvailable)
     || (field.name==='centro_custo_uuid' && !refs.centersAvailable),
   onValueChange: field.name==='valor_original' ? (value: string) => { setNewValue(value); setConfirmedValue(undefined); } : undefined,
   empty: ['centro_custo_uuid','data_emissao','fornecedor_uuid','cliente_uuid','vendedor_uuid'].includes(field.name) ? 'null' as const
     : field.name==='documento'||field.name==='observacoes' ? 'text' as const : undefined,
 })) : createFields;
 return <ModalForm readOnly={stale} patch={Boolean(account)} title={`${account?'Editar':'Nova'} ${kind==='payable'?'conta a pagar':'conta a receber'}`} fields={fields} initialValues={{...(account??{}),apos_salvar:'DETALHE'} as unknown as Record<string,unknown>} onClose={onClose} onSubmit={async data=>{const {apos_salvar,...payload}=data;
   let finalBalance=balance;
   if (payload.valor_original !== undefined && account) {
     if (!canCorrect || floor === undefined) throw new LocalFormValidationError('A correção não está disponível.');
     try { finalBalance=correctionBalance(payload.valor_original,floor); }
     catch(error) { if(error instanceof MoneyInputError) throw new LocalFormValidationError(error.message); throw error; }
     if (confirmedValue !== newValue) throw new LocalFormValidationError('Confirme a correção do valor original.');
   }
   const changes={...payload,...associations.payload()};
   await validatePredictionChange(associations,canChoose,!account||(allowedField('conta_financeira_prevista_uuid')&&(finalBalance??0n)>0n));
   if(!mounted.current) throw new LocalFormValidationError('O formulário de edição mudou.');
   if(account){
     const latest=client.getQueryState(financeKeys.detail(`${path}/${account.uuid}`));
     if(latest?.status!=='success'||latest.data!==account) throw new LocalFormValidationError('O detalhe mudou. Reabra a edição para revisar os dados.');
   }
   if(account&&!Object.keys(changes).length)return;const saved=await mutation.mutateAsync(changes);onSaved?.(saved,apos_salvar==='MOVIMENTO');return saved}}>{stale&&<p className="fin-span-2" role="alert">O detalhe mudou ou ficou indisponível. Reabra a edição para revisar os dados.</p>}{account&&<div className="fin-span-2">
   <p>{account.codigo} · {account.descricao}{account.origem_externa === true ? ' · Origem externa: os dados de origem são protegidos.' : ''}</p>
   {!Array.isArray(account.campos_editaveis)&&<p>Capacidades indisponíveis. Apenas alterações administrativas comuns são oferecidas.</p>}
   {createFields.filter(field=>!fields.some(editable=>editable.name===field.name)&&field.name!=='valor_original').map(field=>{
     const value=(account as unknown as Record<string,unknown>)[field.name];
     return <p key={field.name}>{field.label}: {String(value??'—')||'—'}</p>;
   })}
   <p>Valor original atual: {brl(account.valor_original)}</p>
   {canCorrect&&floor!==undefined&&<>
     <p>Total liquidado efetivo: {brl(centsToDecimal(floor))}</p>
     <p>Saldo pendente estimado: {balance === undefined ? '—' : brl(centsToDecimal(balance))}</p>
     <p>A correção altera a obrigação sem gerar movimentação de caixa.</p>
     <label><input type="checkbox" checked={confirmedValue===newValue} onChange={event=>setConfirmedValue(event.target.checked?newValue:undefined)}/>Confirmo o novo valor original</label>
   </>}
 </div>}<ObligationAssociations draft={associations} showUnit={!account||allowedField('unidade_operacional_uuid')} unitLabel={account?.unidade_operacional?.nome ?? account?.unidade_operacional?.uuid} allowPrediction={allowPrediction}/></ModalForm>;
}

export function PaymentForm({kind,account,onClose}:{kind:'payable'|'receivable';account:ContaPagar|ContaReceber;onClose:()=>void}){const unit=account.unidade_operacional;const refs=useFinancialReferences(unit?.uuid ?? null, unit !== undefined, kind==='payable'?'PAGAMENTO':'RECEBIMENTO');const payable=kind==='payable';const path=payable?'/pagamentos':'/recebimentos';const mutation=useFinanceMutation<unknown,Record<string,unknown>>('create',path,{idempotency:!payable});const fields:FormFieldDefinition[]=[{name:payable?'data_pagamento':'data_recebimento',label:'Data e hora',type:'datetime-local',required:true},{name:payable?'valor_principal':'valor',label:payable?'Valor principal (R$)':'Valor (R$)',money:'positive',required:true},{name:'conta_financeira_uuid',label:'Conta financeira',options:refs.accounts,optionsKey:unit?.uuid ?? (unit===null?'sem-uop':'uop-desconhecida'),required:true},{name:'forma_pagamento_uuid',label:'Forma de pagamento',options:refs.methods,required:true},...(payable?[{name:'juros',label:'Juros (R$)',money:'nonnegative'},{name:'multa',label:'Multa (R$)',money:'nonnegative'},{name:'desconto',label:'Desconto (R$)',money:'nonnegative'},{name:'outros_acrescimos',label:'Outros acréscimos (R$)',money:'nonnegative'}] as FormFieldDefinition[]:[]),{name:'documento',label:'Documento'},{name:'observacoes',label:'Observações',type:'textarea'}];return <ModalForm key={account.uuid} previewPayment={payable} title={payable?'Registrar pagamento':'Registrar recebimento'} fields={fields} initialValues={{[payable?'valor_principal':'valor']:account.saldo_pendente}} onClose={onClose} onSubmit={data=>{
 if (!refs.accounts.some(option=>option.value===data.conta_financeira_uuid)) throw new LocalFormValidationError('Selecione uma conta financeira disponível para a UOP.');
 return mutation.mutateAsync({...data,[payable?'conta_pagar_uuid':'conta_receber_uuid']:account.uuid,[payable?'data_pagamento':'data_recebimento']:iso(data[payable?'data_pagamento':'data_recebimento'])});
}}><div className="fin-span-2">{refs.accountsState==='forbidden' ? <p role="alert">Seu perfil não possui permissão para consultar referências financeiras.</p> : refs.accountsState==='unknown' ? <p role="status">A UOP da obrigação ainda não foi determinada.</p> : <QueryState loading={refs.accountsLoading} error={refs.accountsError} empty={!refs.accounts.length}>{null}</QueryState>}</div></ModalForm>}

export function WriteOffForm({account,onClose}:{account:ContaReceber;onClose:()=>void}){const refs=useFinancialReferences(undefined, false);const mutation=useFinanceMutation<unknown,Record<string,unknown>>('create','/baixas-contas-receber');return <ModalForm title="Registrar baixa" fields={[{name:'tipo_baixa',label:'Tipo',required:true,options:['INADIMPLENCIA','PERDA_CREDITO','DISTRATO','DEVOLUCAO','DESCONTO_ACORDO','REMISSAO','AJUSTE_COMERCIAL','OUTRA'].map(v=>({value:v,label:v.replaceAll('_',' ')}))},{name:'data_baixa',label:'Data',type:'date',required:true},{name:'valor',label:'Valor (R$)',money:'positive',required:true},{name:'plano_conta_contrapartida_uuid',label:'Plano de contrapartida',options:refs.plans,required:true},{name:'centro_custo_uuid',label:'Centro de Custo',options:refs.centers},{name:'documento',label:'Documento'},{name:'justificativa',label:'Justificativa',type:'textarea'},{name:'observacoes',label:'Observações',type:'textarea'}]} initialValues={{valor:account.saldo_pendente,data_baixa:new Date().toISOString().slice(0,10)}} onClose={onClose} onSubmit={data=>mutation.mutateAsync({...data,conta_receber_uuid:account.uuid})}/>}

export function MovementHistory({kind,parentUuid}:{kind:'payments'|'receipts'|'writeoffs';parentUuid:UUID}) {
  const [page,setPage]=useState(1);
  const [edit,setEdit]=useState<Movement|null>(null);
  const [view,setView]=useState<Movement|null>(null);
  const [cancel,setCancel]=useState<Movement|null>(null);
  const {can}=useFinanceiro();
  const permissions=kind==='payments'?financePermissions.payment:kind==='receipts'?financePermissions.receipt:financePermissions.writeOff;
  const path=kind==='payments'?'/pagamentos':kind==='receipts'?'/recebimentos':'/baixas-contas-receber';
  const title=kind==='payments'?'Pagamentos':kind==='receipts'?'Recebimentos':'Baixas';
  const allowed=can(permissions.read);
  const query=useFinanceList<Movement>(path,{[kind==='payments'?'conta_pagar_uuid':'conta_receber_uuid']:parentUuid,page,page_size:10},allowed);
  const name=useAccountNames(allowed&&Boolean(query.data?.items.some(row=>'conta_financeira_uuid' in row)));
  if(!allowed)return null;
  return <section className="fin-card"><h2>{title}</h2>
    <QueryState loading={query.isLoading} error={query.error} empty={!query.data?.items.length}>
      <table className="fin-table"><thead><tr><th>Lançamento</th><th>Data</th><th className="fin-money">Valor</th><th>Status</th><th>Ações</th></tr></thead>
        <tbody>{query.data?.items.map(row=><tr key={row.uuid}>
          <td><button className="fin-link-button" onClick={()=>setView(row)}>{row.codigo}</button><MovementDetails row={row} accountName={name}/></td>
          <td><MovementDate row={row}/></td><td className="fin-money">{movementValue(row)==null?'—':brl(movementValue(row))}</td><td><Status>{row.status}</Status></td>
          <td>{!isCancelledMovement(row.status)&&<>
            <Permission code={permissions.edit}><button className="fin-link-button" onClick={()=>setEdit(row)}>Editar</button></Permission>
            <Permission code={permissions.cancel}><button className="fin-link-button fin-text-danger" onClick={()=>setCancel(row)}>Cancelar</button></Permission>
          </>}</td>
        </tr>)}</tbody>
      </table>
      {query.data&&<Pager page={query.data.page} size={query.data.page_size} total={query.data.total} onChange={setPage}/>}
    </QueryState>
    {view&&<MovementEditForm row={view} path={path} readOnly onClose={()=>setView(null)}/>}
    {edit&&<MovementEditForm row={edit} path={path} onClose={()=>setEdit(null)}/>}
    {cancel&&<MovementCancelForm row={cancel} path={path} onClose={()=>setCancel(null)}/>}
  </section>;
}

export function ReferenceDetail<T>({path,enabled=true}:{path:string;enabled?:boolean}){return useFinanceDetail<T>(path,enabled)}
