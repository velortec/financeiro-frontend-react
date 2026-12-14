import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalReferenceInput, Pager, QueryState } from './components';
import { useFinanceiro } from './context';
import { financeKeys, useFinancialAccountReferences } from './hooks';
import { financePermissions, registrationPermission } from './permissions';
import { LocalFormValidationError } from './form-validation';
import { obligationAssociationPayload, predictionDraftStatus, predictionReferenceStatus } from './obligation-model';
import { financialAccountReferenceKey, financialAccountReferenceParams } from './financial-account-scope-model';
import { createFinanceService } from './service';
import type { ContaBase, ContaFinanceira, ExternalReferenceKind, ReferenciaContaFinanceira, UUID } from './types';

const readAccount = registrationPermission(financePermissions.registrations.financialAccount, 'consultar');

export function useAccountNames(enabled: boolean) {
  const { http, can } = useFinanceiro();
  const allowed = can(readAccount);
  const query = useQuery({
    queryKey: financeKeys.list('/contas-financeiras', { names: true }),
    enabled: allowed && enabled,
    queryFn: async () => {
      const service = createFinanceService(http);
      const first = await service.list<ContaFinanceira>('/contas-financeiras', { page: 1, page_size: 100 });
      const items = [...first.items];
      for (let page = 2; page <= Math.ceil(first.total / first.page_size); page++) {
        const result = await service.list<ContaFinanceira>('/contas-financeiras', { page, page_size: 100 });
        items.push(...result.items);
      }
      return new Map(items.map(item => [item.uuid, item.nome]));
    },
  });
  return (uuid?: UUID | null) => uuid ? (allowed && enabled && !query.isError && !query.isPlaceholderData ? query.data?.get(uuid) : undefined) ?? uuid : '—';
}

export function useCounterpartyNames(kind: Extract<ExternalReferenceKind, 'fornecedor' | 'cliente'>, ids: UUID[]) {
  const { references, can } = useFinanceiro();
  const allowed = can('cadastros.referencia_pessoa.consultar');
  const client = useQueryClient();
  const unique = [...new Set(ids)].sort();
  const query = useQuery({
    queryKey: financeKeys.list(`referencia-externa/${kind}`, { ids: unique.join(',') }),
    enabled: Boolean(allowed && references && unique.length),
    queryFn: async () => {
      const missing = new Set(unique);
      const names = new Map<UUID, string>();
      const pageSize = 100;
      let pages = 1;
      for (let page = 1; page <= pages && missing.size; page++) {
        const result = await client.fetchQuery({
          queryKey: financeKeys.list(`referencia-externa/${kind}`, { page, pageSize }),
          queryFn: () => references!.search({ kind, page, pageSize }),
          staleTime: 60_000,
        });
        pages = Math.ceil(result.total / result.page_size);
        for (const item of result.items) {
          if (missing.delete(item.uuid)) names.set(item.uuid, item.nome);
        }
      }
      return names;
    },
  });
  return (uuid?: UUID | null) => uuid ? (allowed && references && !query.isError && !query.isPlaceholderData ? query.data?.get(uuid) : undefined) ?? uuid : '—';
}

export function useObligationAssociations(account?: ContaBase) {
  const originalUnit = account ? account.unidade_operacional === undefined ? undefined : account.unidade_operacional?.uuid ?? null : null;
  const [unit, setUnit] = useState<UUID | null | undefined>(originalUnit);
  const { http, can } = useFinanceiro();
  const [prediction, setPrediction] = useState<UUID | null | undefined>();
  const [selection, setSelection] = useState<{ unit: typeof unit; item: ReferenciaContaFinanceira }>();
  const revision = useRef(0);
  const [reviewPrediction, setReviewPrediction] = useState(false);
  const persisted = account?.conta_financeira_prevista_uuid;
  const changeUnit = (next: UUID | null) => {
    if (next === unit) return;
    revision.current++;
    setUnit(next);
    setReviewPrediction(Boolean(prediction || (persisted && next !== originalUnit)));
    setPrediction(undefined);
    setSelection(undefined);
  };
  return {
    unit, originalUnit, changeUnit, prediction, reviewPrediction, persisted,
    selection,
    setPrediction: (value: null | undefined) => { revision.current++; setPrediction(value); setSelection(undefined); setReviewPrediction(false); },
    choosePrediction: (item: ReferenciaContaFinanceira) => {
      revision.current++;
      setReviewPrediction(false);
      if (item.uuid === persisted) { setPrediction(undefined); setSelection(undefined); return; }
      setPrediction(item.uuid);
      setSelection({ unit, item });
    },
    revalidate: async () => {
      const version = revision.current;
      let item = selection?.item;
      if (!item && persisted && unit !== originalUnit && prediction === undefined
          && can(readAccount) && can(financePermissions.referenceRead)) {
        try {
          item = await createFinanceService(http).get<ContaFinanceira>(`/contas-financeiras/${persisted}`);
        } catch {
          return version === revision.current ? 'inconclusive' : 'changed';
        }
      }
      if (version !== revision.current) return 'changed';
      if (!item) return;
      const params = { busca: item.codigo, page: 1, page_size: 20 };
      const [_, path] = financialAccountReferenceKey(unit, params);
      const result = await createFinanceService(http).list<ReferenciaContaFinanceira>(
        path, { ...params, ...financialAccountReferenceParams(unit ?? null) },
      );
      if (version !== revision.current) return 'changed';
      return predictionReferenceStatus(item.uuid, result.items, result.total);
    },
    payload: () => ({ ...obligationAssociationPayload(Boolean(account), unit, prediction),
      ...(account && unit !== undefined && unit !== originalUnit ? { unidade_operacional_uuid: unit } : {}),
    }),
  };
}

export function ObligationAssociations({ draft, showUnit, unitLabel, allowPrediction }: {
  draft: ReturnType<typeof useObligationAssociations>;
  showUnit?: boolean;
  unitLabel?: string;
  allowPrediction: boolean;
}) {
  const { can } = useFinanceiro();
  const allowed = can(readAccount) && can(financePermissions.referenceRead);
  const name = useAccountNames(Boolean(draft.persisted));
  return <fieldset className="fin-span-2">
    <legend>Unidade operacional e previsão</legend>
    {showUnit ? <ExternalReferenceInput field={{
      name: 'unidade_operacional_uuid', label: 'Unidade operacional', referenceKind: 'unidade_operacional',
    }} initialValue={draft.originalUnit} onSelect={item => draft.changeUnit(item?.uuid ?? null)}/> : unitLabel && <p>UOP: {unitLabel}</p>}
    {draft.reviewPrediction && <p role="status">A UOP mudou. Escolha uma conta para a nova UOP ou <button type="button" onClick={()=>draft.setPrediction(undefined)}>{draft.persisted ? 'manter previsão para validação pelo backend' : 'continuar sem previsão'}</button>.</p>}
    {draft.persisted && <p>Previsão vinculada: {name(draft.persisted)}</p>}
    {allowPrediction && allowed && <PredictionPicker key={draft.unit ?? (draft.unit === null ? 'sem-uop' : 'desconhecida')} draft={draft}/>}
    {allowPrediction && !allowed && draft.persisted && <button type="button" onClick={() => draft.setPrediction(draft.prediction === null ? undefined : null)}>{draft.prediction === null ? 'Desfazer remoção' : 'Remover previsão'}</button>}
    {allowPrediction && !allowed && <p>Para escolher uma conta prevista, seu perfil precisa consultar contas financeiras e referências operacionais.</p>}
  </fieldset>;
}

function PredictionPicker({ draft }: { draft: ReturnType<typeof useObligationAssociations> }) {
  const [page, setPage] = useState(1);
  const query = useFinancialAccountReferences(draft.unit, { page, page_size: 20 });
  return <div>
    <p>Conta financeira prevista</p>
    {draft.prediction === null && <p>Remoção solicitada.</p>}
    {draft.prediction && <p>Nova previsão: {draft.selection?.item.nome ?? draft.prediction}</p>}
    {draft.persisted && <button type="button" onClick={() => draft.setPrediction(null)}>Remover previsão</button>}
    {draft.prediction !== undefined && <button type="button" onClick={() => draft.setPrediction(undefined)}>Desfazer alteração</button>}
    {query.state === 'unknown' ? <p>Aguardando a UOP da obrigação.</p> :
      <QueryState loading={query.isLoading} error={query.error} empty={!query.data?.items.length}>
        <ul className="fin-reference-list">{query.data?.items.map(item => <li key={item.uuid}>
          <button type="button" onClick={() => draft.choosePrediction(item)}>{item.codigo} · {item.nome}</button>
        </li>)}</ul>
        {query.data && <Pager page={page} size={query.data.page_size} total={query.data.total} onChange={setPage}/>}
      </QueryState>}
  </div>;
}

export async function validatePredictionChange(
  draft: ReturnType<typeof useObligationAssociations>, allowed: boolean, canChange = true,
) {
  const state = predictionDraftStatus(draft.reviewPrediction, draft.unit, draft.selection);
  if (state === 'review') throw new LocalFormValidationError('Revise a conta prevista após alterar a UOP.');
  const preservada = draft.prediction === undefined && draft.persisted && draft.unit !== draft.originalUnit;
  if (draft.prediction === undefined && !preservada) return;
  if (!preservada && !canChange) throw new LocalFormValidationError('A alteração da previsão exige saldo pendente positivo.');
  if (draft.prediction === null) return;
  if (!preservada && (!allowed || !draft.selection || state === 'wrong-unit')) {
    throw new LocalFormValidationError('Selecione a previsão no contexto da UOP da obrigação.');
  }
  let status;
  try {
    status = await draft.revalidate();
  } catch {
    throw new LocalFormValidationError('Não foi possível confirmar a conta prevista. Revise a seleção e tente novamente.');
  }
  if (status === 'changed') throw new LocalFormValidationError('A seleção mudou durante a consulta. Revise e envie novamente.');
  if (status === 'unavailable') {
    throw new LocalFormValidationError('A conta prevista não está mais disponível para esta UOP. Selecione outra conta ou desfaça a alteração.');
  }
}
