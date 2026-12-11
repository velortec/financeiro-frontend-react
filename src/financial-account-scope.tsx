import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ModalForm, Pager, QueryState, type FormFieldDefinition } from './components';
import { LocalFormValidationError } from './form-validation';
import { useFinanceiro } from './context';
import { financeKeys, useFinanceDetail } from './hooks';
import type { AlcanceOperacional, AlcanceOperacionalConfiguravel, ContaFinanceira, UUID } from './types';

import { EmptyOperationalScopeError, operationalScopePayload } from './financial-account-scope-model';

const labels: Record<AlcanceOperacional, string> = {
  TODAS_UOPS: 'Todas as UOPs',
  UOPS_ESPECIFICAS: 'UOPs específicas',
  PENDENTE_CONFIGURACAO: 'Pendente de configuração',
};

function useOperationalUnits(enabled: boolean) {
  const { references } = useFinanceiro();
  return useQuery({
    queryKey: financeKeys.detail('referencia-externa/unidades-operacionais'),
    queryFn: async () => {
      const pageSize = 100;
      const first = await references!.search({ kind: 'unidade_operacional', page: 1, pageSize });
      const units = [...first.items];
      const pages = Math.ceil(first.total / first.page_size);
      for (let page = 2; page <= pages; page += 1) {
        const result = await references!.search({ kind: 'unidade_operacional', page, pageSize });
        units.push(...result.items);
      }
      return units;
    },
    enabled: enabled && Boolean(references),
  });
}

export function AccountScopeLabel({ account }: { account: ContaFinanceira }) {
  const total = account.unidades_operacionais_uuids.length;
  return <>{labels[account.alcance_operacional]}{account.alcance_operacional === 'UOPS_ESPECIFICAS' && ` · ${total}`}</>;
}

export function FinancialAccountDetails({ uuid, onClose }: { uuid: UUID; onClose: () => void }) {
  const detail = useFinanceDetail<ContaFinanceira>(`/contas-financeiras/${uuid}`);
  const units = useOperationalUnits(Boolean(detail.data?.unidades_operacionais_uuids.length));
  return <ModalForm title={detail.data?.nome ?? 'Conta financeira'} fields={[]} onClose={onClose} readOnly>
    <div className="fin-span-2">
      <QueryState loading={detail.isLoading} error={detail.error}>
        {detail.data && <>
          <p>{detail.data.codigo} · {detail.data.ativo ? 'Ativa' : 'Inativa'}</p>
          <p><strong>Abrangência:</strong> <AccountScopeLabel account={detail.data}/></p>
          {detail.data.unidades_operacionais_uuids.length > 0 && <ul aria-label="UOPs vinculadas">
            {detail.data.unidades_operacionais_uuids.map(id => <li key={id}>{units.data?.find(unit => unit.uuid === id)?.nome ?? id}</li>)}
          </ul>}
        </>}
      </QueryState>
    </div>
  </ModalForm>;
}

export function AccountScopeForm({ title, fields, account, onClose, onSubmit }: {
  title: string;
  fields: FormFieldDefinition[];
  account?: ContaFinanceira;
  onClose: () => void;
  onSubmit: (data: Record<string, unknown>) => Promise<unknown>;
}) {
  const { references } = useFinanceiro();
  const [mode, setMode] = useState<AlcanceOperacionalConfiguravel | ''>(
    account?.alcance_operacional === 'PENDENTE_CONFIGURACAO' ? '' : account?.alcance_operacional ?? '',
  );
  const [units, setUnits] = useState(account?.unidades_operacionais_uuids ?? []);
  const [page, setPage] = useState(1);
  const query = useOperationalUnits(mode === 'UOPS_ESPECIFICAS');
  const pageSize = 20;
  const visible = query.data?.slice((page - 1) * pageSize, page * pageSize);
  const remove = (uuid: UUID) => setUnits(current => current.filter(id => id !== uuid));

  return <ModalForm title={title} fields={fields} initialValues={account ? {...account} : { permite_movimentacao: true }}
    onClose={onClose} onSubmit={data => {
      let scope;
      try {
        scope = operationalScopePayload(mode, units, account);
      } catch (error) {
        if (error instanceof EmptyOperationalScopeError) throw new LocalFormValidationError(error.message);
        throw error;
      }
      if (scope.alcance_operacional === 'UOPS_ESPECIFICAS') {
        if (!query.data || query.isError) {
          throw new LocalFormValidationError('Aguarde uma consulta válida das UOPs antes de reconfigurar.');
        }
        if (units.some(uuid => !query.data?.some(unit => unit.uuid === uuid))) {
          throw new LocalFormValidationError('Remova as UOPs indisponíveis para concluir a reconfiguração.');
        }
      }
      return onSubmit({ ...data, ...scope });
    }}>
    <fieldset className="fin-span-2">
      <legend>Abrangência operacional</legend>
      <label>Abrangência<select value={mode} onChange={event => setMode(event.target.value as typeof mode)}>
        {(!account || account.alcance_operacional === 'PENDENTE_CONFIGURACAO') && <option value="">Sem configuração</option>}
        <option value="TODAS_UOPS">{labels.TODAS_UOPS}</option>
        <option value="UOPS_ESPECIFICAS">{labels.UOPS_ESPECIFICAS}</option>
      </select></label>
      {mode === 'UOPS_ESPECIFICAS' && <>
        {units.length > 0 && <ul aria-label="UOPs selecionadas">{units.map(uuid => <li key={uuid}>
          {query.data?.find(unit => unit.uuid === uuid)?.nome ?? uuid}{' '}
          <button type="button" className="fin-link-button" onClick={() => remove(uuid)}>Remover</button>
        </li>)}</ul>}
        {references ? <QueryState loading={query.isLoading} error={query.error} empty={!query.data?.length}>
          {visible?.map(unit => <label key={unit.uuid} className="fin-check">
            <input type="checkbox" checked={units.includes(unit.uuid)} onChange={event => {
              if (!event.target.checked) {
                remove(unit.uuid);
                return;
              }
              setUnits(current => [...new Set([...current, unit.uuid])]);
            }}/>
            <span>{unit.codigo ? `${unit.codigo} · ` : ''}{unit.nome}</span>
          </label>)}
          {query.data && <Pager page={page} size={pageSize} total={query.data.length} onChange={setPage}/>}
        </QueryState> : <p className="fin-error">Referência de UOPs não configurada.</p>}
      </>}
    </fieldset>
  </ModalForm>;
}
