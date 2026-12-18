import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyticFilters, analyticsMoney, cashFlowDirection,
  dreDetailContext, dreDetailGroups, dreDetailParams, obligationOrigin,
  analyticErrorStatus, canProjectCash, cashModeFilters, cashPeriodError, currentNavigation,
  evolutionFilters, monthlyDetailFilters, monthlyDrePath, priorityName, projectionEventLabel, validateCompetencies,
} from '../src/analytics-model.ts';

test('Fluxo utiliza somente dimensões oficiais e exige data final na projeção', () => {
  const values = {periodo_inicial:'2026-12-01', periodo_final:'2026-12-14', conta_financeira_uuid:'conta',
    instituicao_financeira_uuid:'instituicao', plano_conta_uuid:'plano', centro_custo_uuid:'centro',
    forma_pagamento_uuid:'forma', unidade_operacional_uuid:'uop'};
  const {unidade_operacional_uuid, ...expected} = values;
  assert.deepEqual(analyticFilters('fluxo', values), expected);
  assert.deepEqual(analyticFilters('fluxo', {...values, conta_financeira_uuid:'  '}),
    Object.fromEntries(Object.entries(expected).filter(([key]) => key !== 'conta_financeira_uuid')));
  const {periodo_inicial} = expected;
  assert.equal(cashPeriodError({periodo_inicial}), '');
  assert.match(cashPeriodError({periodo_inicial, incluir_projecoes:'true'}), /data final/);
});

test('natureza de caixa usa o efeito oficial e conserva a apresentação do valor', () => {
  assert.equal(cashFlowDirection({natureza:'ENTRADA',tipo_evento:'RECEBIMENTO',afeta_saldo:true}), 'ENTRADA');
  assert.equal(cashFlowDirection({natureza:'SAIDA',tipo_evento:'PAGAMENTO',afeta_saldo:true}), 'SAIDA');
  assert.equal(cashFlowDirection({natureza:'ENTRADA',tipo_evento:'TRANSFERENCIA_INTERNA',afeta_saldo:false}), null);
  assert.equal(cashFlowDirection({natureza:'SAIDA',tipo_evento:'TRANSFERENCIA_SAIDA',afeta_saldo:true}), 'SAIDA');
  assert.equal(analyticsMoney('-9007199254740993.01', 'en-US'), '-R$9,007,199,254,740,993.01');
  assert.equal(analyticsMoney('-0.05', 'en-US'), '-R$0.05');
});

test('navegação de obrigação exige a permissão do recurso e usa a origem oficial', () => {
  assert.equal(obligationOrigin('CONTA_PAGAR', 'cp', true, false), 'contas-pagar/cp');
  assert.equal(obligationOrigin('CONTA_RECEBER', 'cr', false, true), 'contas-receber/cr');
  assert.equal(obligationOrigin('CONTA_PAGAR', 'cp', false, true), null);
  assert.equal(obligationOrigin('PAGAMENTO', 'pg', true, true), null);
});

test('detalhamento conserva período e centro, com contexto por grupo e paginação oficial', () => {
  const filters = {periodo_inicial:'2026-12-01', periodo_final:'2026-12-14', centro_custo_uuid:'cc', plano_conta_uuid:'pai', conta_financeira_uuid:'conta'};
  const dre = analyticFilters('dre', filters);
  assert.deepEqual(dre, {periodo_inicial:'2026-12-01', periodo_final:'2026-12-14', plano_conta_uuid:'pai', centro_custo_uuid:'cc'});
  assert.deepEqual(dreDetailParams(dre, 2), {periodo_inicial:'2026-12-01', periodo_final:'2026-12-14', centro_custo_uuid:'cc', page:2, page_size:20});
  assert.notEqual(dreDetailContext('pai', dre), dreDetailContext('filho', dre));
  assert.notEqual(dreDetailContext('pai', dre), dreDetailContext('pai', {...dre, centro_custo_uuid:'outro'}));
  assert.equal(JSON.parse(dreDetailContext('pai', dre))[1].page, 1);
});

test('árvore filtrada habilita o detalhe somente para o ramo cujo total corresponde à consulta', () => {
  const group = (uuid, valor, filhos = []) => ({plano_conta:{uuid}, valor, filhos});
  const tree = [group('raiz','3.00',[group('pai','2.00',[group('filho','2.00')]), group('outro','1.00')])];
  assert.deepEqual([...dreDetailGroups(tree, 'pai')], ['pai','filho']);
  assert.deepEqual([...dreDetailGroups(tree)], ['raiz','pai','filho','outro']);
  assert.equal(tree[0].valor, '3.00');
  assert.equal(tree[0].filhos[0].valor, '2.00');
});

test('Schemas da Visão Geral e da Evolução aceitam nomes distintos para UOP', () => {
  const dates = {data_inicial:'2026-12-01', data_final:'2026-12-14', conta_financeira_uuid:'conta'};
  const values = {...dates, unidade_operacional_uuid:'uop', granularidade:'SEMANA'};
  assert.deepEqual(analyticFilters('visao', values), {...dates, unidade_operacional_uuid:'uop'});
  assert.deepEqual(analyticFilters('evolucao', values), {...dates, granularidade:'SEMANA'});
});

test('Fluxo envia a modalidade aplicada e vencidos somente com as duas permissões', () => {
  const dates = {periodo_inicial:'2026-04-01', periodo_final:'2026-04-30'};
  const options = {...dates, incluir_projecoes:'true', incluir_vencidos:'true'};
  assert.equal(canProjectCash(true, true), true);
  assert.equal(canProjectCash(true, false), false);
  assert.equal(canProjectCash(false, true), false);
  assert.deepEqual(cashModeFilters(options, false), dates);
  assert.deepEqual(cashModeFilters(options, true), options);
  assert.deepEqual(cashModeFilters({...options, incluir_vencidos:''}, true), {...dates, incluir_projecoes:'true'});
  assert.notDeepEqual(cashModeFilters(options, false), cashModeFilters(options, true));
  assert.match(cashPeriodError(cashModeFilters({periodo_inicial:dates.periodo_inicial, incluir_projecoes:'true'}, true)), /data final/);
  assert.equal(cashPeriodError({periodo_inicial:dates.periodo_inicial}), '');
});

test('Comparativo aceita meses avulsos e serializa competências repetidas em ordem', () => {
  const months = ['2026-12', '2024-01'];
  assert.equal(validateCompetencies(months), '');
  assert.equal(monthlyDrePath(months), '/analises/dre/comparativo-mensal?competencias=2024-01&competencias=2026-12');
  assert.equal(monthlyDrePath([...months].reverse()), monthlyDrePath(months));
  assert.match(validateCompetencies(['2024-01', '2027-01']), /36/);
  const year = Array.from({length:12}, (_, index) => `2026-${String(index+1).padStart(2, '0')}`);
  assert.equal(validateCompetencies(year), '');
  assert.match(validateCompetencies([...year, '2027-01']), /12/);
  assert.match(validateCompetencies(['2026-01', '2026-01']), /já foi/);
  assert.match(validateCompetencies(['2026-13']), /válida/);
  assert.match(validateCompetencies([]), /1 a 12/);
});

test('Detalhe mensal conserva centro e usa os limites oficiais da célula', () => {
  const month = {periodo_inicial:'2024-02-01', periodo_final:'2024-02-29'};
  const filters = monthlyDetailFilters({centro_custo_uuid:'cc', plano_conta_uuid:'grupo'}, month);
  assert.deepEqual(dreDetailParams(filters, 2), {...month, centro_custo_uuid:'cc', page:2, page_size:20});
  assert.equal(JSON.parse(dreDetailContext('grupo', filters))[1].page, 1);
  assert.notEqual(dreDetailContext('grupo', filters), dreDetailContext('grupo', {...filters, periodo_final:'2024-02-28'}));
});

test('Visão Geral compartilha a UOP com Evolução sob os nomes de cada contrato', () => {
  const shared = {data_inicial:'2026-04-01', data_final:'2026-04-30', unidade_operacional_uuid:'uop', conta_financeira_uuid:'conta'};
  const {unidade_operacional_uuid, ...datesAndAccount} = shared;
  assert.deepEqual(analyticFilters('visao', shared), shared);
  assert.deepEqual(evolutionFilters(shared, 'MES'), {...datesAndAccount, uop_uuid:unidade_operacional_uuid, granularidade:'MES'});
  assert.equal(priorityName({nome:'Servidor'}), 'Servidor');
  assert.equal(priorityName(null), 'Sem vínculo');
});

test('Evento previsto vencido recebe identificação própria e valor decimal exato', () => {
  const event = {previsto:true, vencido_anterior:true, data:'2026-04-01', vencimento:'2026-03-31', efeito_no_saldo:'-0.01'};
  assert.equal(projectionEventLabel(event), 'Previsto vencido');
  assert.equal(projectionEventLabel({...event, vencido_anterior:false}), 'Previsto');
  assert.equal(projectionEventLabel({previsto:false, vencido_anterior:false}), 'Realizado');
  assert.deepEqual([event.data, event.vencimento, analyticsMoney(event.efeito_no_saldo, 'en-US')], ['2026-04-01','2026-03-31','-R$0.01']);
});

test('Navegação pendente se torna obsoleta após invalidar o contexto ou iniciar outra', () => {
  const navigation = currentNavigation();
  const old = navigation.start();
  const current = navigation.start();
  assert.equal(old(), false);
  assert.equal(current(), true);
  navigation.invalidate();
  assert.equal(current(), false);
  assert.equal(navigation.start()(), true);
});

test('Estados analíticos distinguem os códigos de falha de uma resposta legítima', () => {
  assert.equal(analyticErrorStatus(null), undefined);
  for (const status of [403, 422, 503]) assert.equal(analyticErrorStatus({response:{status}}), status);
});
