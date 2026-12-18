import { type FormEvent, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ExternalReferenceInput, FormSelect, type FormFieldDefinition, ModalForm, PageHeader, Permission, QueryState, Status, brl, date } from './components';
import { useQueryClient } from '@tanstack/react-query';
import { financeKeys, useFinanceDetail, useFinanceMutation } from './hooks';
import { ObligationAssociations, useObligationAssociations, validatePredictionChange, useAccountNames } from './obligation-associations';
import { administrativeFields, decimalMoney, moneyInCents, MoneyInputError, safeInstallmentFields } from './financial-form-model';
import { LocalFormValidationError, formErrorMessage } from './form-validation';
import { financePermissions, registrationPermission } from './permissions';
import { useFinancialReferences } from './domain-components';
import type { Parcelamento, ParcelamentoPagarDetail, ParcelamentoReceberDetail } from './types';
import { useFinanceiro } from './context';

type Kind = 'payable' | 'receivable';
const path = (kind: Kind) => kind === 'payable' ? '/parcelamentos-pagar' : '/parcelamentos-receber';

export function InstallmentForm({ kind, onClose }: { kind: Kind; onClose: () => void }) {
  const refs = useFinancialReferences(undefined, false);
  const associations = useObligationAssociations();
  const { can } = useFinanceiro();
  const canChoose = can(financePermissions.referenceRead) && can(registrationPermission(financePermissions.registrations.financialAccount, 'consultar'));
  const mutation = useFinanceMutation<Parcelamento, Record<string, unknown>>('create', path(kind));
  const [mode, setMode] = useState<'AUTOMATICO' | 'PERSONALIZADO'>('AUTOMATICO');
  const [count, setCount] = useState(2); const [error, setError] = useState('');
  const submitting = useRef(false);
  const [busy, setBusy] = useState(false);
  const currentContext = useRef('');
  const context = JSON.stringify([kind, canChoose, associations.unit]);
  useLayoutEffect(() => {
    currentContext.current = context;
    return () => { currentContext.current = ''; };
  }, [context]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setError('');
    try {
      const raw = Object.fromEntries(new FormData(event.currentTarget));
      const data = Object.fromEntries(Object.entries(raw).filter(([, value]) => String(value) !== ''));
      for (const [name, options] of [['plano_conta_uuid', refs.plans], ['centro_custo_uuid', refs.centers]] as const) {
        if (data[name] && !options.some(option => option.value === data[name])) {
          throw new LocalFormValidationError('Revise o plano de contas e o centro de custo antes de enviar.');
        }
      }
      delete data.unidade_operacional_uuid;
      const total = decimalMoney(data.valor_total, true);
      if (total === undefined) throw new MoneyInputError('Informe o valor total.');
      const payload: Record<string, unknown> = { ...data, valor_total: total, ...associations.payload(), modo: mode, quantidade_parcelas: count };
      if (mode === 'PERSONALIZADO') {
        const parcelas = Array.from({ length: count }, (_, index) => ({ numero: index + 1, valor: decimalMoney(data[`parcela_${index}_valor`], true), data_vencimento: data[`parcela_${index}_vencimento`] }));
        if (parcelas.some(item=>item.valor===undefined) || parcelas.reduce((sum, item) => sum + (moneyInCents(item.valor) ?? 0n), 0n) !== moneyInCents(total)) { setError('A soma das parcelas personalizadas deve ser igual ao valor total.'); return; }
        payload.parcelas = parcelas; Object.keys(payload).filter((key) => key.startsWith('parcela_')).forEach((key) => delete payload[key]);
      }
      setBusy(true);
      await validatePredictionChange(associations, canChoose);
      if (currentContext.current !== context) {
        throw new LocalFormValidationError('O contexto do parcelamento mudou. Revise os dados antes de enviar.');
      }
      await mutation.mutateAsync(payload);
      onClose();
    } catch (requestError) {
      setError(requestError instanceof MoneyInputError ? requestError.message : formErrorMessage(requestError));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  const party = kind === 'payable' ? { name: 'fornecedor_uuid', label: 'Fornecedor', referenceKind: 'fornecedor' as const } : { name: 'cliente_uuid', label: 'Cliente', referenceKind: 'cliente' as const };
  return <div className="fin-modal-backdrop" onKeyDown={event => { if (event.key === "Escape" && !submitting.current) onClose(); }}><section className="fin-modal fin-modal--wide" role="dialog" aria-modal="true"><h2>Novo parcelamento a {kind === 'payable' ? 'pagar' : 'receber'}</h2><form onSubmit={submit} className="fin-form-grid"><fieldset disabled={busy} style={{ display: "contents" }}>
    <label>Modo<select value={mode} onChange={(event) => setMode(event.target.value as typeof mode)}><option value="AUTOMATICO">Automático</option><option value="PERSONALIZADO">Personalizado</option></select></label><label>Descrição<input name="descricao" required /></label><label>Data da negociação<input name="data_negociacao" type="date" required /></label><label>Valor total (R$)<input name="valor_total" inputMode="decimal" required /></label><label>Quantidade de parcelas<input name="quantidade_parcelas" type="number" min="1" value={count} onChange={(event) => setCount(Math.max(1, Number(event.target.value)))} /></label>
    <label>Plano de Contas<FormSelect field={{ name: "plano_conta_uuid", label: "Plano de Contas", required: true, options: refs.plans }} initial="" /></label><label>Centro de Custo<FormSelect field={{ name: "centro_custo_uuid", label: "Centro de Custo", options: refs.centers }} initial="" /></label><ExternalReferenceInput field={party} />{kind === 'receivable' && <ExternalReferenceInput field={{ name: 'vendedor_uuid', label: 'Vendedor', referenceKind: 'vendedor' }} />}
    <ObligationAssociations draft={associations} showUnit={kind === 'payable'} allowPrediction/>
    <label>Documento<input name="documento" /></label><label className="fin-span-2">Observações<textarea name="observacoes" /></label>{mode === 'AUTOMATICO' ? <><label>Primeiro vencimento<input name="primeiro_vencimento" type="date" required /></label><label>Periodicidade<select name="periodicidade" required><option value="MENSAL">Mensal</option><option value="QUINZENAL">Quinzenal</option><option value="SEMANAL">Semanal</option></select></label></> : <fieldset className="fin-span-2"><legend>Parcelas personalizadas</legend>{Array.from({ length: count }, (_, index) => <div className="fin-installment-row" key={index}><strong>{index + 1}</strong><label>Valor (R$)<input name={`parcela_${index}_valor`} inputMode="decimal" required /></label><label>Vencimento<input name={`parcela_${index}_vencimento`} type="date" required /></label></div>)}</fieldset>}
    </fieldset>{error && <p className="fin-error fin-span-2" role="alert">{error}</p>}<footer className="fin-span-2"><button type="button" className="fin-secondary" onClick={() => { if (!submitting.current) onClose(); }} disabled={busy}>Cancelar</button><button disabled={busy}>{busy ? 'Criando…' : 'Criar parcelamento'}</button></footer>
  </form></section></div>;
}

export function InstallmentDetailPage({ kind }: { kind: Kind }) {
  const { uuid } = useParams(); const navigate = useNavigate(); const {path:modulePath}=useFinanceiro();
  const query = useFinanceDetail<ParcelamentoPagarDetail | ParcelamentoReceberDetail>(`${path(kind)}/${uuid}`, Boolean(uuid));
  const [editing, setEditing] = useState(false); const [canceling, setCanceling] = useState(false);
  const cancel = useFinanceMutation<Parcelamento, { motivo_cancelamento: string }>('action', `${path(kind)}/${uuid}/cancelar`);
  const editPermission = kind === 'payable' ? financePermissions.payableInstallment.edit : financePermissions.receivableInstallment.edit;
  const cancelPermission = kind === 'payable' ? financePermissions.payableInstallment.cancel : financePermissions.receivableInstallment.cancel;
  const item = query.data;
  const accountName = useAccountNames(Boolean(item?.parcelas.some(row => row.conta_financeira_prevista_uuid)));
  return <><PageHeader title={item?.codigo ?? 'Parcelamento'} description={item?.descricao} /><QueryState loading={query.isLoading} error={query.error}>{item && <><div className="fin-kpis"><article><span>Valor total</span><strong>{brl(item.valor_total)}</strong></article><article><span>Parcelas</span><strong>{item.quantidade_parcelas}</strong></article><article><span>Negociação</span><strong>{date(item.data_negociacao)}</strong></article><article><span>Situação</span><strong><Status>{item.status}</Status></strong></article></div><section className="fin-card fin-actions"><Permission code={editPermission}><button disabled={!item.ativo || item.status === 'CANCELADO'} onClick={() => setEditing(true)}>Editar</button></Permission><Permission code={cancelPermission}><button className="fin-danger" disabled={item.status === 'CANCELADO'} onClick={() => setCanceling(true)}>Cancelar parcelamento</button></Permission></section><section className="fin-card"><h2>Parcelas</h2><div className="fin-table-scroll" tabIndex={0} role="region" aria-label="Tabela com rolagem horizontal"><table className="fin-table"><thead><tr><th>Parcela</th><th>Descrição</th><th>Vencimento</th><th>UOP / Conta prevista</th><th className="fin-money">Valor</th><th className="fin-money">Saldo</th><th>Situação</th><th>Ação</th></tr></thead><tbody>{item.parcelas.map((row) => <tr key={row.uuid}><td>{row.numero_parcela ?? '—'}</td><td><button className="fin-link-button fin-text-left" onClick={() => navigate(modulePath(`${kind === 'payable' ? 'contas-pagar' : 'contas-receber'}/${row.uuid}`))}>{row.descricao}</button></td><td>{date(row.data_vencimento)}</td><td>{row.unidade_operacional?.nome ?? row.unidade_operacional?.uuid ?? '—'}<small className="fin-code">Prevista: {accountName(row.conta_financeira_prevista_uuid)}</small></td><td className="fin-money">{brl(row.valor_original)}</td><td className="fin-money">{brl(row.saldo_pendente)}</td><td><Status>{row.situacao_financeira}</Status></td><td><button className="fin-link-button" onClick={() => navigate(modulePath(`${kind === 'payable' ? 'contas-pagar' : 'contas-receber'}/${row.uuid}`))}>Ver conta</button></td></tr>)}</tbody></table></div></section></>}</QueryState>{editing && uuid && <InstallmentEditForm key={uuid} uuid={uuid} kind={kind} onClose={()=>setEditing(false)}/>} {canceling && <ModalForm title="Cancelar parcelamento" fields={[{ name: 'motivo_cancelamento', label: 'Motivo', type: 'textarea', required: true }]} onClose={() => setCanceling(false)} onSubmit={async (data) => { await cancel.mutateAsync(data as { motivo_cancelamento: string }); await query.refetch(); }} />}</>;
}

function InstallmentEditForm({ kind, uuid, onClose }: {kind: Kind; uuid: string; onClose: () => void}) {
  const permissions=kind==='payable'?financePermissions.payableInstallment:financePermissions.receivableInstallment;
  const { can }=useFinanceiro();
  const allowed=can(permissions.read)&&can(permissions.edit);
  const url=`${path(kind)}/${uuid}`;
  const query=useFinanceDetail<ParcelamentoPagarDetail|ParcelamentoReceberDetail>(url,allowed,true);
  const update=useFinanceMutation<Parcelamento,Record<string,unknown>>('update',url);
  const client = useQueryClient();
  const loaded=allowed&&query.isFetchedAfterMount&&!query.isPlaceholderData&&!query.isError&&query.data?.uuid===uuid?query.data:undefined;
  const [item, setItem] = useState(loaded);
  if (allowed && !item && loaded) setItem(loaded);
  const stale = Boolean(item && loaded !== item);
  const fields: FormFieldDefinition[] = administrativeFields(
    item?.campos_editaveis, ['descricao', ...safeInstallmentFields],
    Boolean(allowed&&item?.ativo&&item?.status!=='CANCELADO'), safeInstallmentFields,
  ).map(name=>({
    name, label:name==='descricao'?'Descrição':name==='documento'?'Documento':'Observações',
    type:name==='observacoes'?'textarea':undefined, required:name==='descricao', empty:name==='descricao'?undefined:'text',
  }));
  return <ModalForm patch title={item?`Editar ${item.codigo}`:'Editar parcelamento'} fields={fields}
    initialValues={item?{...item}:undefined} readOnly={!fields.length || stale} onClose={onClose}
    onSubmit={async data=>{
      const current = client.getQueryState(financeKeys.detail(url));
      if (current?.status !== 'success' || current.data !== item) {
        throw new LocalFormValidationError('O detalhe mudou. Reabra a edição para revisar os dados.');
      }
      if (Object.keys(data).length) await update.mutateAsync(data);
    }}>
    {stale && <p role="alert">O detalhe mudou ou ficou indisponível. Reabra a edição para revisar os dados.</p>}
    {allowed?<QueryState loading={query.isFetching&&!item} error={query.error}>
      {!fields.length&&<p>O detalhe não está disponível para edição.</p>}
      {item&&!fields.some(field=>field.name==='descricao')&&<p>Descrição preservada: {item.descricao}</p>}
    </QueryState>:<p role="alert">Acesso negado.</p>}
  </ModalForm>;
}
