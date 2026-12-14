import { useLayoutEffect, useRef, useState } from 'react';
import { brl, date, ModalForm, Pager, QueryState, type FormFieldDefinition } from './components';
import { useFinanceiro } from './context';
import { canReplaceReceiptAccount, isCurrentIntent, centsFromOfficial, centsToDecimal, changedEffectiveAccount, changedLocalTimestamp, timestampToLocalInput } from './financial-form-model';
import { LocalFormValidationError } from './form-validation';
import { useQueryClient } from '@tanstack/react-query';
import { financeKeys, useFinanceDetail, useFinanceList, useFinanceMutation, useFinancialAccountReferences } from './hooks';
import { createFinanceService } from './service';
import { financialAccountReferenceKey, financialAccountReferenceParams } from './financial-account-scope-model';
import { movementTimestamp, predictionReferenceStatus } from './obligation-model';
import { useAccountNames } from './obligation-associations';
import { financePermissions } from './permissions';
import type { BaixaContaReceber, ContaPagar, ContaReceber, Pagamento, Recebimento, RecebimentoDetail, ReferenciaContaFinanceira, UUID } from './types';

export type Movement = Pagamento | Recebimento | BaixaContaReceber;

export function movementValue(row: Movement) {
  return 'valor_principal' in row ? row.valor_pago : row.valor;
}

export function MovementDate({ row }: { row: Movement }) {
  const { locale } = useFinanceiro();
  if ('data_baixa' in row) return <>{date(row.data_baixa)}</>;
  const stamp = 'data_pagamento' in row ? row.data_pagamento : row.data_recebimento;
  return <time dateTime={stamp} title={movementTimestamp(stamp, locale)} aria-label={movementTimestamp(stamp, locale)}>{movementTimestamp(stamp, locale, true)}</time>;
}

export function MovementDetails({ row, accountName }: {
  row: Movement;
  accountName: (uuid?: UUID | null) => string;
}) {
  return <>
    {'conta_financeira_uuid' in row && <>
      <small className="fin-code">Conta efetiva: {accountName(row.conta_financeira_uuid)}</small>
      <small className="fin-code">Forma: {row.forma_pagamento_nome}</small>
    </>}
    {'valor_principal' in row && <small className="fin-code">
      Principal {brl(row.valor_principal)} · Juros {brl(row.juros)} · Multa {brl(row.multa)} ·
      Desconto {brl(row.desconto)} · Acréscimos {brl(row.outros_acrescimos)} ·
      Pago {row.valor_pago == null ? '—' : brl(row.valor_pago)} · Liquidado {brl(centsToDecimal(centsFromOfficial(row.valor_principal)+centsFromOfficial(row.desconto)))}
      {row.status === 'CANCELADO' && ' · Valor histórico'}
    </small>}
    {row.documento && <small className="fin-code">Documento: {row.documento}</small>}
    {row.observacoes && <small className="fin-code">Observações: {row.observacoes}</small>}
    {row.motivo_cancelamento && <small className="fin-code">Motivo do cancelamento: {row.motivo_cancelamento}</small>}
  </>;
}

type MovementFormProps = { row: Movement; path: string; onClose: () => void; readOnly?: boolean };

export function MovementEditForm(props: MovementFormProps) {
  return <MovementDetailLoader key={props.row.uuid} {...props}/>;
}

function MovementDetailLoader({ row, path, onClose, readOnly }: MovementFormProps) {
  const { can } = useFinanceiro();
  const permissions = 'conta_pagar_uuid' in row ? financePermissions.payment
    : 'data_baixa' in row ? financePermissions.writeOff : financePermissions.receipt;
  const allowed = can(permissions.read) && (readOnly || can(permissions.edit));
  const result = useFinanceDetail<Movement | RecebimentoDetail>(`${path}/${row.uuid}`, Boolean(allowed), true);
  const loaded = allowed && result.isFetchedAfterMount && !result.isError
    && !result.isPlaceholderData && result.data?.uuid === row.uuid ? result.data : undefined;
  const [initial, setInitial] = useState(loaded);
  if (!initial && loaded) setInitial(loaded);
  if (allowed && initial && !readOnly && !['CANCELADO', 'CANCELADA'].includes(initial.status)) {
    return <MovementFields row={initial} stale={loaded !== initial} path={path} onClose={onClose}/>;
  }
  if (loaded) {
    if (!readOnly && ['CANCELADO', 'CANCELADA'].includes(loaded.status)) {
      return <ModalForm title={row.codigo} fields={[]} readOnly onClose={onClose}><p>Lançamento cancelado.</p></ModalForm>;
    }
    return <MovementReadForm row={loaded} onClose={onClose}/>;
  }
  return <ModalForm title={row.codigo} fields={[]} readOnly onClose={onClose}>
    {allowed ? <QueryState loading={result.isFetching || !result.isFetchedAfterMount} error={result.error}>
      <p>Detalhe indisponível.</p>
    </QueryState> : <p role="alert">Acesso negado.</p>}
  </ModalForm>;
}

function MovementReadForm({row, onClose}: {row: Movement; onClose: () => void}) {
  const name = useAccountNames('conta_financeira_uuid' in row);
  return <ModalForm title={row.codigo} fields={[]} readOnly onClose={onClose}>
    <div className="fin-span-2"><MovementDate row={row}/> · {row.status}<MovementDetails row={row} accountName={name}/></div>
  </ModalForm>;
}

function MovementFields({ row: loadedRow, path, onClose, stale }: MovementFormProps & { stale: boolean }) {
  const [row] = useState(loadedRow);
  const { can, http } = useFinanceiro();
  const client = useQueryClient();
  const payment = 'conta_pagar_uuid' in row ? row : undefined;
  const writeoff = 'data_baixa' in row;
  const canReadReferences = can(financePermissions.referenceRead);
  const receipt = 'data_recebimento' in row ? row : undefined;
  const receiptCapability = 'pode_alterar_conta_financeira' in row ? row.pode_alterar_conta_financeira : undefined;
  const swap = Boolean(payment) || canReplaceReceiptAccount(receiptCapability, can(financePermissions.receipt.edit), row.status);
  const parentUuid = payment?.conta_pagar_uuid ?? receipt?.conta_receber_uuid;
  const parentPath = `/${payment ? 'contas-pagar' : 'contas-receber'}/${parentUuid}`;
  const parentAllowed = can(payment ? financePermissions.payable.read : financePermissions.receivable.read);
  const parent = useFinanceDetail<ContaPagar | ContaReceber>(
    parentPath, Boolean(swap && parentUuid && parentAllowed && canReadReferences), true,
  );
  const unit = parentAllowed && parent.isFetchedAfterMount && !parent.isError && !parent.isPlaceholderData
    && parent.data?.uuid === parentUuid ? parent.data?.unidade_operacional : undefined;
  const unitId = unit === undefined ? undefined : unit?.uuid ?? null;
  const effective = payment?.conta_financeira_uuid ?? receipt?.conta_financeira_uuid;
  const context = JSON.stringify([row.uuid, parentUuid, unitId, unit !== undefined, swap, canReadReferences, parentAllowed]);
  const latestContext = useRef(context);
  useLayoutEffect(() => {
    latestContext.current = context;
    return () => { latestContext.current = ''; };
  }, [context]);
  const [page, setPage] = useState(1);
  const selectionRevision = useRef(0);
  const [replacement, setReplacement] = useState<{ uuid: UUID; nome: string; codigo: string; unit: UUID | null }>();
  const accounts = useFinancialAccountReferences(swap ? unitId : undefined, { page, page_size: 20 });
  const plans = useFinanceList<{uuid: UUID; nome: string}>('/referencias/planos-conta', { page_size: 100 }, writeoff && canReadReferences);
  const centers = useFinanceList<{uuid: UUID; nome: string}>('/referencias/centros-custo', { page_size: 100 }, writeoff && canReadReferences);
  const methods = useFinanceList<{uuid: UUID; nome: string; permite_pagamento?: boolean}>('/referencias/formas-pagamento', { page_size: 100, uso: 'PAGAMENTO' }, Boolean(payment && canReadReferences));
  const update = useFinanceMutation<Movement, Record<string, unknown>>('update', `${path}/${row.uuid}`);
  const accountName = useAccountNames('conta_financeira_uuid' in row);
  const fields: FormFieldDefinition[] = [
    { name: 'documento', label: 'Documento', empty: 'text' },
    { name: 'observacoes', label: 'Observações', type: 'textarea', empty: 'text' },
  ];
  if (payment) fields.push(
    { name: 'data_pagamento', label: 'Data e hora', type: 'datetime-local', step: '0.001', required: true },
    { name: 'valor_principal', label: 'Valor principal (R$)', money: 'positive', required: true },
    { name: 'juros', label: 'Juros (R$)', money: 'nonnegative', required: true },
    { name: 'multa', label: 'Multa (R$)', money: 'nonnegative', required: true },
    { name: 'desconto', label: 'Desconto (R$)', money: 'nonnegative', required: true },
    { name: 'outros_acrescimos', label: 'Outros acréscimos (R$)', money: 'nonnegative', required: true },
  );
  if (payment) fields.push({
    name: 'forma_pagamento_uuid', label: 'Forma de pagamento', required: true,
    historicalLabel: payment.forma_pagamento_nome || payment.forma_pagamento_uuid,
    optionsUnavailable: !canReadReferences || !methods.data || methods.isError || methods.isPlaceholderData,
    options: canReadReferences && !methods.isError && !methods.isPlaceholderData ? (methods.data?.items ?? []).map(item => ({ value: item.uuid, label: item.nome })) : [],
  });
  if (writeoff) {
    fields.push({ name: 'justificativa', label: 'Justificativa', type: 'textarea', empty: 'text' });
    fields.push({
      name: 'plano_conta_contrapartida_uuid', label: 'Plano de contrapartida', required: true,
      optionsUnavailable: !canReadReferences || !plans.data || plans.isError || plans.isPlaceholderData,
      options: canReadReferences && !plans.isError && !plans.isPlaceholderData ? (plans.data?.items ?? []).map(item => ({ value: item.uuid, label: item.nome })) : [],
    });
    fields.push({
      name: 'centro_custo_uuid', label: 'Centro de custo', empty: 'null',
      optionsUnavailable: !canReadReferences || !centers.data || centers.isError || centers.isPlaceholderData,
      options: canReadReferences && !centers.isError && !centers.isPlaceholderData ? (centers.data?.items ?? []).map(item => ({ value: item.uuid, label: item.nome })) : [],
    });
  }
  const initial = payment ? { ...payment, data_pagamento: timestampToLocalInput(payment.data_pagamento) } : { ...row };
  return <ModalForm title={`Editar ${row.codigo}`} patch readOnly={stale} previewPayment={Boolean(payment)} fields={fields} initialValues={initial} onClose={onClose}
    onSubmit={async data => {
      if (payment && typeof data.data_pagamento === 'string') {
        const changed = changedLocalTimestamp(data.data_pagamento, payment.data_pagamento);
        if (changed === undefined) delete data.data_pagamento;
        else data.data_pagamento = changed;
      }
      if (replacement && effective) {
        if (!swap || !parentAllowed || !accounts.enabled || unitId === undefined || replacement.unit !== unitId) {
          throw new LocalFormValidationError('Selecione uma conta para a UOP atual da obrigação.');
        }
        const revision = selectionRevision.current;
        const params = { busca: replacement.codigo, page: 1, page_size: 20 };
        const movementPath = path;
        const referencePath = financialAccountReferenceKey(replacement.unit, params)[1];
        const pageResult = await createFinanceService(http).list<ReferenciaContaFinanceira>(
          referencePath, { ...params, ...financialAccountReferenceParams(replacement.unit) },
        );
        const currentParent=client.getQueryState<ContaPagar | ContaReceber>(financeKeys.detail(parentPath));
        const currentUnit=currentParent?.data?.unidade_operacional;
        const currentMovement=client.getQueryState(financeKeys.detail(`${movementPath}/${row.uuid}`));
        if (!isCurrentIntent(context, latestContext.current, revision, selectionRevision.current) || currentParent?.status!=='success' || currentUnit===undefined || (currentUnit?.uuid ?? null)!==unitId || currentMovement?.status!=='success' || currentMovement.data!==row) throw new LocalFormValidationError('A conta selecionada mudou durante a consulta. Envie novamente.');
        if (predictionReferenceStatus(replacement.uuid, pageResult.items, pageResult.total) === 'unavailable') {
          throw new LocalFormValidationError('A conta selecionada não está mais disponível para esta UOP.');
        }
        Object.assign(data, changedEffectiveAccount(effective, replacement.uuid));
      }
      if (!Object.keys(data).length) return;
      const current=client.getQueryState(financeKeys.detail(`${path}/${row.uuid}`));
      if(current?.status!=='success'||current.data!==row) throw new LocalFormValidationError('O detalhe mudou. Reabra a edição antes de enviar.');
      await update.mutateAsync(data);
    }}>
    {stale && <p className="fin-span-2" role="alert">O detalhe mudou ou ficou indisponível. Reabra a edição para revisar os dados.</p>}
    {'conta_financeira_uuid' in row && <p className="fin-span-2">Conta efetiva atual: {accountName(row.conta_financeira_uuid)}</p>}
    {(payment ?? receipt) && <p className="fin-span-2">Forma de pagamento vinculada: {(payment ?? receipt)?.forma_pagamento_nome || (payment ?? receipt)?.forma_pagamento_uuid}</p>}
    {receipt && !swap && <p className="fin-span-2">A edição preserva a conta efetiva do recebimento.</p>}
    {swap && <fieldset className="fin-span-2">
      <legend>Trocar conta efetiva</legend>
      {replacement && <p>Nova conta: {replacement.nome} <button type="button" onClick={() => { selectionRevision.current++; setReplacement(undefined); }}>Desfazer</button></p>}
      {!canReadReferences || !parentAllowed ? <p>A troca exige consulta à obrigação e às referências operacionais.</p> :
        <QueryState loading={parent.isLoading || accounts.isLoading} error={parent.error || accounts.error} empty={unit !== undefined && !accounts.data?.items.length}>
          {unit === undefined ? <p>Aguardando confirmação da UOP da obrigação.</p> :
            <><ul className="fin-reference-list">{accounts.data?.items.filter(item => item.uuid !== effective).map(item => <li key={item.uuid}>
              <button type="button" onClick={() => { selectionRevision.current++; setReplacement({ ...item, unit: unit?.uuid ?? null }); }}>{item.codigo} · {item.nome}</button>
            </li>)}</ul>
            {accounts.data && <Pager page={page} size={accounts.data.page_size} total={accounts.data.total} onChange={setPage}/>}</>}
        </QueryState>}
    </fieldset>}
  </ModalForm>;
}

export function MovementCancelForm({ row, path, onClose }: { row: Movement; path: string; onClose: () => void }) {
  const cancel = useFinanceMutation<Movement, Record<string, unknown>>('action', `${path}/${row.uuid}/cancelar`);
  return <ModalForm title={`Cancelar ${row.codigo}`} submitLabel="Confirmar cancelamento"
    fields={[{ name: 'motivo_cancelamento', label: 'Motivo', required: true, type: 'textarea' }]}
    onClose={onClose} onSubmit={data => cancel.mutateAsync(data)}>
    <p className="fin-span-2">Valor: {movementValue(row)==null?'—':brl(movementValue(row))}. O lançamento permanece no histórico como cancelado. O backend recalcula os saldos afetados.</p>
  </ModalForm>;
}
