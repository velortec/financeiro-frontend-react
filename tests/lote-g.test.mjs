import assert from 'node:assert/strict';
import test from 'node:test';
import {
  administrativeFields, canReplaceReceiptAccount, isCurrentIntent, centsFromOfficial, centsToDecimal, correctionBalance,
  changedCheckbox, changedEffectiveAccount, changedField, changedLocalTimestamp, decimalMoney, isCancelledMovement, moneyInCents,
  safeInstallmentFields, safeObligationFields, timestampToLocalInput, paymentPreview,
} from '../src/financial-form-model.ts';

test('normaliza decimal pt-BR exatamente e distingue zero e ausência', () => {
  assert.equal(decimalMoney('1.234,56'), '1234.56');
  assert.equal(decimalMoney('0'), '0.00');
  assert.equal(decimalMoney(''), undefined);
  assert.equal(moneyInCents('0,10') + moneyInCents('0,20'), moneyInCents('0,30'));
  assert.equal(moneyInCents('999999999999.99'), 99999999999999n);
});

test('rejeita escala, formatos e limites inválidos sem arredondar', () => {
  for (const invalid of ['1,234', '1.2.3', '1e2', '-1', '1000000000000.00']) assert.throws(() => decimalMoney(invalid));
  assert.throws(() => decimalMoney('0,00', true));
});

test('PATCH preserva histórico e distingue limpeza de vínculo e texto', () => {
  assert.equal(changedField('histórica', 'histórica', 'null'), undefined);
  assert.equal(changedField('', 'histórica', 'null'), null);
  assert.equal(changedField('', 'texto', 'text'), '');
  assert.equal(changedField('', null, 'null'), undefined);
  assert.equal(changedField('nova', 'histórica', 'null'), 'nova');
});

test('matriz comum protege campos dependentes de origem', () => {
  assert.deepEqual(safeObligationFields, ['documento', 'observacoes', 'plano_conta_uuid', 'centro_custo_uuid']);
  assert.deepEqual(safeInstallmentFields, ['documento', 'observacoes']);
});

test('conta efetiva inalterada é omitida e substituição é explícita', () => {
  assert.deepEqual(changedEffectiveAccount('histórica', 'histórica'), {});
  assert.deepEqual(changedEffectiveAccount('histórica'), {});
  assert.deepEqual(changedEffectiveAccount('histórica', 'nova'), { conta_financeira_uuid: 'nova' });
});

test('cancelamento usa os dois estados oficiais e data de pagamento preserva o instante', () => {
  assert.equal(isCancelledMovement('CANCELADA'), true);
  assert.equal(isCancelledMovement('CANCELADO'), true);
  assert.equal(isCancelledMovement('EFETIVADA'), false);
  const stamp = '2026-12-12T12:30:01.123Z';
  assert.equal(new Date(timestampToLocalInput(stamp)).toISOString(), stamp);
});

test('campos administrativos respeitam capacidades, inelegibilidade e fallback', () => {
  const supported = ['descricao', 'documento', 'valor_original'];
  assert.deepEqual(administrativeFields(['documento', 'uuid'], supported, true), ['documento']);
  assert.deepEqual(administrativeFields(['descricao'], supported, false), []);
  assert.deepEqual(administrativeFields([true], supported, true, ['documento']), ['documento']);
  assert.deepEqual(administrativeFields([], supported, true, ['documento']), []);
});

test('piso oficial e saldo final usam centavos sem limitar totais derivados', () => {
  const pagar = centsFromOfficial('100.01');
  const receber = centsFromOfficial('99.99') + centsFromOfficial('0.02');
  assert.equal(receber, pagar);
  assert.equal(correctionBalance('100,01', pagar), 0n);
  assert.equal(centsToDecimal(correctionBalance('100.03', receber)), '0.02');
  assert.throws(() => correctionBalance('100.00', pagar), /inferior/);
  assert.equal(centsFromOfficial('1000000000000.01'), 100000000000001n);
});

test('recebimento só oferece troca com capacidade explícita, estado e permissão', () => {
  assert.equal(canReplaceReceiptAccount(true, true, 'EFETIVADO'), true);
  assert.equal(canReplaceReceiptAccount(undefined, true, 'EFETIVADO'), false);
  assert.equal(canReplaceReceiptAccount(false, true, 'EFETIVADO'), false);
  assert.equal(canReplaceReceiptAccount(true, false, 'EFETIVADO'), false);
  assert.equal(canReplaceReceiptAccount(true, true, 'CANCELADO'), false);
});

test('checkbox omite equivalência e mantém false explícito', () => {
  assert.equal(changedCheckbox(true, true, true), undefined);
  assert.equal(changedCheckbox(false, true, true), false);
  assert.equal(changedCheckbox(false, false, false), false);
});

test('invalida intenção quando o contexto ou a seleção muda durante a consulta', () => {
  assert.equal(isCurrentIntent('recebimento/uop-a', 'recebimento/uop-a', 1, 1), true);
  assert.equal(isCurrentIntent('recebimento/uop-a', 'recebimento/uop-b', 1, 1), false);
  assert.equal(isCurrentIntent('recebimento/uop-a', 'recebimento/uop-a', 1, 2), false);
  assert.equal(isCurrentIntent('recebimento/uop-a', '', 1, 1), false);
});

test('horário local sem segundos não altera instante original equivalente', () => {
  const timestamp = '2026-12-14T14:00:00.000Z';
  assert.equal(changedLocalTimestamp(timestampToLocalInput(timestamp).slice(0, 16), timestamp), undefined);
});


test('prévia de pagamento calcula os dois totais em centavos e aceita opcionais vazios', () => {
  assert.deepEqual(paymentPreview({ valor_principal: '0,10', juros: '0,20', multa: '', desconto: '0,04' }),
    { status: 'available', paid: '0.30', settled: '0.14' });
  assert.deepEqual(paymentPreview({ valor_principal: '1', juros: '0' }),
    { status: 'available', paid: '1.00', settled: '1.00' });
});

test('prévia distingue ausência e valor inválido e suporta totais acima do limite individual', () => {
  assert.equal(paymentPreview({ valor_principal: '' }).status, 'missing');
  assert.equal(paymentPreview({ valor_principal: '0' }).status, 'invalid');
  assert.equal(paymentPreview({ valor_principal: '2', desconto: 'inválido' }).status, 'invalid');
  assert.deepEqual(paymentPreview({ valor_principal: '999999999999.99', juros: '0.01', desconto: '0.02' }),
    { status: 'available', paid: '1000000000000.00', settled: '1000000000000.01' });
});
