import assert from 'node:assert/strict';
import test from 'node:test';
import { QueryClient } from '@tanstack/react-query';
import { formErrorMessage, LocalFormValidationError } from '../src/form-validation.ts';
import { financialAccountInvalidations, financialAccountReferenceKey, financialAccountReferenceParams, financialAccountReferenceState, operationalScopePayload } from '../src/financial-account-scope-model.ts';

const uop = '6ea369ff-0b78-434b-b98d-094093812dd9';
const historica = 'ff17abda-c3f8-4073-9423-e29b0de6ac13';
const inicial = {
  alcance_operacional: 'UOPS_ESPECIFICAS',
  unidades_operacionais_uuids: [historica, uop],
};

test('criação sem configuração omite a abrangência', () => {
  assert.deepEqual(operationalScopePayload('', []), {});
});

test('específica requer UOP e elimina duplicações', () => {
  assert.throws(() => operationalScopePayload('UOPS_ESPECIFICAS', []), /pelo menos uma/);
  assert.deepEqual(operationalScopePayload('UOPS_ESPECIFICAS', [uop, uop]), {
    alcance_operacional: 'UOPS_ESPECIFICAS', unidades_operacionais_uuids: [uop],
  });
});

test('edição independente preserva vínculos históricos mesmo com ordem diferente', () => {
  assert.deepEqual(operationalScopePayload('UOPS_ESPECIFICAS', [uop, historica], inicial), {});
});

test('transição para geral envia lista vazia', () => {
  assert.deepEqual(operationalScopePayload('TODAS_UOPS', [historica], inicial), {
    alcance_operacional: 'TODAS_UOPS', unidades_operacionais_uuids: [],
  });
});

test('referência usa o UUID da UOP ou omite o parâmetro sem UOP', () => {
  assert.deepEqual(financialAccountReferenceParams(uop), { unidade_operacional_uuid: uop });
  assert.deepEqual(financialAccountReferenceParams(null), {});
});

test('exibe validação controlada e mantém erros técnicos genéricos', () => {
  assert.equal(formErrorMessage(new LocalFormValidationError('Selecione uma UOP.')), 'Selecione uma UOP.');
  assert.equal(formErrorMessage(new Error('Internal stack details')), 'Não foi possível concluir a operação.');
  assert.equal(formErrorMessage({ response: { status: 403 } }), 'Você não possui autorização para esta operação.');
  assert.match(formErrorMessage({ response: { status: 409 } }), /outra operação/);
  assert.equal(formErrorMessage({ response: { status: 422, data: { detail: 'Valor inválido.' } } }), 'Valor inválido.');
});

test('separa autorização, disponibilidade da UOP e identidade de cache', () => {
  assert.equal(financialAccountReferenceState(uop, false), 'forbidden');
  assert.equal(financialAccountReferenceState(undefined, true), 'unknown');
  assert.equal(financialAccountReferenceState(null, true), 'ready');
  assert.equal(financialAccountReferenceState(uop, true), 'ready');

  const client = new QueryClient();
  client.setQueryData(financialAccountReferenceKey(uop, { page: 1 }), ['conta da primeira UOP']);
  assert.equal(client.getQueryData(financialAccountReferenceKey(historica, { page: 1 })), undefined);
  assert.equal(client.getQueryData(financialAccountReferenceKey(null, { page: 1 })), undefined);
  assert.equal(client.getQueryData(financialAccountReferenceKey(undefined, { page: 1 })), undefined);
});

test('invalida cadastro, detalhe e referências por prefixo, preservando outros recursos', async () => {
  const client = new QueryClient();
  const uuid = '1b38d934-c1b1-444a-ba69-bfb55b53ec3f';
  const list = ['financeiro', '/contas-financeiras', { page: 2 }];
  const detail = ['financeiro', `/contas-financeiras/${uuid}`];
  const refs = [financialAccountReferenceKey(uop, { page: 2 }), financialAccountReferenceKey(null, { page: 1 })];
  const unrelated = [['financeiro', '/referencias/centros-custo'], ['financeiro', '/contas-financeiras/outro']];
  for (const key of [list, detail, ...refs, ...unrelated]) client.setQueryData(key, []);

  assert.deepEqual(financialAccountInvalidations(), ['/contas-financeiras', '/referencias/contas-financeiras']);
  for (const path of financialAccountInvalidations(uuid)) {
    await client.invalidateQueries({ queryKey: ['financeiro', path] });
  }
  for (const key of [list, detail, ...refs]) assert.equal(client.getQueryState(key)?.isInvalidated, true);
  for (const key of unrelated) assert.equal(client.getQueryState(key)?.isInvalidated, false);
});
