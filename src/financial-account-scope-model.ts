import type { AlcanceOperacionalConfiguravel, ContaFinanceira, UUID } from './types';

export class EmptyOperationalScopeError extends Error {}

export function operationalScopePayload(
  mode: AlcanceOperacionalConfiguravel | '',
  units: readonly UUID[],
  initial?: Pick<ContaFinanceira, 'alcance_operacional' | 'unidades_operacionais_uuids'>,
) {
  if (!mode) return {};
  const ids = mode === 'TODAS_UOPS' ? [] : [...new Set(units)];
  if (initial && mode === initial.alcance_operacional
      && ids.length === initial.unidades_operacionais_uuids.length
      && ids.every(uuid => initial.unidades_operacionais_uuids.includes(uuid))) return {};
  if (mode === 'UOPS_ESPECIFICAS' && !ids.length) {
    throw new EmptyOperationalScopeError('Selecione pelo menos uma UOP.');
  }
  return { alcance_operacional: mode, unidades_operacionais_uuids: ids };
}

const financialAccountReferencePath = '/referencias/contas-financeiras';

export function financialAccountReferenceState(unit: UUID | null | undefined, allowed: boolean) {
  if (!allowed) return 'forbidden';
  return unit === undefined ? 'unknown' : 'ready';
}

export function financialAccountReferenceKey(unit: UUID | null | undefined, params = {}) {
  return ['financeiro', financialAccountReferencePath, { ...params, unidade_operacional_uuid: unit }] as const;
}

export function financialAccountInvalidations(uuid?: UUID) {
  const paths = ['/contas-financeiras', financialAccountReferencePath];
  if (uuid) paths.push(`/contas-financeiras/${uuid}`);
  return paths;
}

export function financialAccountReferenceParams(unit: UUID | null) {
  return unit === null ? {} : { unidade_operacional_uuid: unit };
}
