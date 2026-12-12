import assert from 'node:assert/strict';
import test from 'node:test';
import { QueryClient } from '@tanstack/react-query';
import { effectiveAccountNames, movementTimestamp, obligationAssociationPayload, obligationFilters, predictionDraftStatus, predictionReferenceStatus } from '../src/obligation-model.ts';

test('criação envia UOP escolhida e previsão no mesmo nível', () => {
  assert.deepEqual(obligationAssociationPayload(false, 'uop', 'prevista'), {
    unidade_operacional_uuid: 'uop', conta_financeira_prevista_uuid: 'prevista',
  });
  assert.deepEqual(obligationAssociationPayload(false, null, undefined), {});
});

test('PATCH preserva vínculos omitidos e distingue remoção e substituição', () => {
  assert.deepEqual(obligationAssociationPayload(true, 'historica', undefined), {});
  assert.deepEqual(obligationAssociationPayload(true, 'historica', null), { conta_financeira_prevista_uuid: null });
  assert.deepEqual(obligationAssociationPayload(true, 'historica', 'nova'), { conta_financeira_prevista_uuid: 'nova' });
});

test('compõe pesquisa e filtros exatos com ordenação e pendências', () => {
  assert.deepEqual(obligationFilters({
    descricao: '  aluguel  ', somente_pendentes: 'true', ordenar_por: 'data_ultimo_pagamento',
    unidade_operacional_uuid: 'uop', fornecedor_uuid: 'fornecedor',
  }, 'payable'), {
    descricao: 'aluguel', somente_pendentes: true, ordenar_por: 'data_ultimo_pagamento',
    direcao: 'desc', unidade_operacional_uuid: 'uop', fornecedor_uuid: 'fornecedor',
  });
  assert.deepEqual(obligationFilters({
    descricao: ' ', ordenar_por: 'data_ultimo_pagamento', direcao: 'asc',
  }, 'receivable'), {});
});

test('consulta com outro filtro ou página possui cache distinto', () => {
  const client = new QueryClient();
  const first = obligationFilters({ descricao: 'aluguel' }, 'payable');
  const second = obligationFilters({ descricao: 'salário' }, 'payable');
  client.setQueryData(['financeiro', '/contas-pagar', { ...first, page: 1, page_size: 20 }], ['primeira']);
  assert.equal(client.getQueryData(['financeiro', '/contas-pagar', { ...second, page: 1, page_size: 20 }]), undefined);
  assert.equal(client.getQueryData(['financeiro', '/contas-pagar', { ...first, page: 2, page_size: 20 }]), undefined);
});

test('mostra todas as contas efetivas e distingue timestamp nulo', () => {
  assert.equal(effectiveAccountNames([]), '—');
  assert.equal(effectiveAccountNames([{ uuid: 'a', nome: 'Caixa' }, { uuid: 'b', nome: 'Banco histórico' }]), 'Caixa, Banco histórico');
  assert.equal(movementTimestamp(null), '—');
  assert.match(movementTimestamp('2026-12-11T01:02:03.123Z'), /123/);
});

test('revalida a escolha por UUID independentemente da página aberta', () => {
  assert.equal(predictionReferenceStatus('selecionada', [{ uuid: 'selecionada' }], 4), 'available');
  assert.equal(predictionReferenceStatus('selecionada', [{ uuid: 'alternativa' }], 1), 'unavailable');
  assert.equal(predictionReferenceStatus('selecionada', [{ uuid: 'alternativa' }], 4), 'inconclusive');
});

test('exige revisão ou bloqueia escolha capturada em outro contexto', () => {
  assert.equal(predictionDraftStatus(true, 'nova', undefined), 'review');
  assert.equal(predictionDraftStatus(false, 'nova', { unit: 'antiga' }), 'wrong-unit');
  assert.equal(predictionDraftStatus(false, null, { unit: null }), 'ready');
});

test('direção sem critério não ativa filtro e referências exatas são compostas', () => {
  assert.deepEqual(obligationFilters({ direcao: 'desc' }, 'payable'), {});
  assert.deepEqual(obligationFilters({
    direcao: 'asc', plano_conta_uuid: 'plano', centro_custo_uuid: 'centro',
  }, 'receivable'), { plano_conta_uuid: 'plano', centro_custo_uuid: 'centro' });
});

test('formato compacto mantém minutos e o complementar preserva milissegundos', () => {
  const stamp = '2026-12-11T01:02:03.123Z';
  assert.match(movementTimestamp(stamp, 'pt-BR', true), /:\d{2}$/);
  assert.doesNotMatch(movementTimestamp(stamp, 'pt-BR', true), /123/);
  assert.match(movementTimestamp(stamp, 'pt-BR'), /123/);
});
