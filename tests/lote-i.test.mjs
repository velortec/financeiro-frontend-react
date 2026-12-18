import assert from 'node:assert/strict';
import test from 'node:test';
import { inflateRawSync } from 'node:zlib';
import { generateCashWorkbook } from '../src/cash-export-xlsx.ts';
import { cashExportMoney, cashExportAvailable, prepareCashExport, createCashExportSession } from '../src/cash-export-model.ts';
import { canProjectCash, currentNavigation } from '../src/analytics-model.ts';
import { changedField } from '../src/financial-form-model.ts';
import { formErrorMessage } from '../src/form-validation.ts';

const line = {data:'2026-12-01T12:34:56.123456Z', vencimento:null, origem:'TRANSFERENCIA', origem_uuid:'t1',
  tipo_evento:'TRANSFERENCIA_INTERNA', natureza:null, descricao:'=SUM(A1:A2)', contraparte_nome:null,
  afeta_saldo:false, valor:'-12.30', saldo:'100.00', documento:'@example', status:'EFETIVADO'};
const report = {periodo_inicial:'2026-12-01', periodo_final:null, saldo_inicial:'100.00', total_entradas:'0.00',
  total_saidas:'0.00', saldo_final:'100.00', linhas:[line]};
const filters = {periodo_inicial:'2026-12-01', conta_financeira_uuid:'conta'};
const value = cell => cell?.value ?? null;

test('realizado conserva filtros, ordem, texto literal e saldo oficial', () => {
  const result = prepareCashExport({...report, linhas:[line, {...line, origem_uuid:'t2'}]}, filters);
  assert.match(result.filename, /realizado_2026-12-01_aberto.xlsx$/);
  assert.equal(value(result.summary.find(row => value(row[0]) === 'Conta financeira')[1]), 'conta');
  assert.deepEqual(result.events.slice(1).map(row => value(row[6])), ['t1','t2']);
  assert.deepEqual(result.events[1][7], {type:'text',value:'=SUM(A1:A2)'});
  assert.equal(value(result.events[1][19]), 'Não');
  assert.equal(result.events[1][20], null);
  assert.equal(value(result.events[1][21]), 100);
  assert.equal(value(result.events[1][0]), line.data);
});

test('projeção conserva vencimento, efeito e saldo oficiais', () => {
  const event = {...line, previsto:true, vencido_anterior:true, vencimento:'2025-12-01',
    conta_financeira_uuid:null, efeito_no_saldo:'-8.00', saldo_acumulado:'92.00'};
  const projected = {...report, projecao:{entradas_previstas:'0.00',saidas_previstas:'8.00',
    saldo_final_projetado:'92.00',eventos:[event]}};
  const result = prepareCashExport(projected, {...filters,incluir_projecoes:'true',incluir_vencidos:'true'});
  assert.equal(value(result.events[1][1]), '2025-12-01');
  assert.equal(value(result.events[1][2]), 'Previsto');
  assert.equal(value(result.events[1][3]), 'Sim');
  assert.equal(value(result.events[1][20]), -8);
  assert.equal(value(result.events[1][21]), 92);
  assert.throws(() => prepareCashExport(report, {...filters,incluir_projecoes:'true'}));
});

test('decimais e ausência preservam representação', () => {
  assert.equal(cashExportMoney(null), null);
  assert.equal(value(cashExportMoney('0.00')), 0);
  assert.equal(value(cashExportMoney('-0.05')), -0.05);
  assert.deepEqual(cashExportMoney('1234567890123456.01'), {type:'text',value:'1234567890123456.01'});
  assert.equal(cashExportMoney('1.2300').format, '#,##0.0000');
});

test('consulta vazia é válida com autorização e contexto atual', () => {
  const state = {appliedContext:'a',responseContext:'a',cashAllowed:true,summaryAllowed:false,projected:false,
    report:{...report,linhas:[]},fetching:false,placeholder:false,error:false};
  assert.equal(cashExportAvailable(state), true);
  for (const change of [{responseContext:'b'},{cashAllowed:false},{fetching:true},{placeholder:true},{error:true},{projected:true}])
    assert.equal(cashExportAvailable({...state,...change}), false);
  assert.equal(cashExportAvailable({...state,projected:true,summaryAllowed:true}), false);
  assert.equal(cashExportAvailable({...state,projected:true,report:{...report,projecao:{eventos:[]}}}), false);
  assert.equal(cashExportAvailable({...state,projected:true,summaryAllowed:true,report:{...report,projecao:{eventos:[]}}}), true);
  assert.equal(canProjectCash(true,false), false);
  assert.equal(canProjectCash(true,true), true);
});

test('sessão bloqueia reentrada, descarta conclusão obsoleta e permite tentativa após erro', async () => {
  const session = createCashExportSession();
  session.update('a');
  let finish;
  const pending = new Promise(resolve => {finish = resolve;});
  const saved = [];
  const first = session.run('a', () => pending, file => saved.push(file));
  assert.equal(await session.run('a', async () => 'duplicate', file => saved.push(file)), false);
  session.update(null);
  session.update('a');
  finish('old');
  assert.equal(await first, false);
  assert.deepEqual(saved, []);
  await assert.rejects(session.run('a', async () => {throw Error('falha');}, () => {}));
  assert.equal(await session.run('a', async () => 'new', file => saved.push(file)), true);
  assert.deepEqual(saved, ['new']);
});

test('PATCH distingue vínculo mantido, removido e substituído', () => {
  assert.equal(changedField('old','old','null'), undefined);
  assert.equal(changedField('','old','null'), null);
  assert.equal(changedField('new','old','null'), 'new');
  const navigation = currentNavigation();
  const current = navigation.start();
  navigation.invalidate();
  assert.equal(current(), false);
});

test('falhas de autenticação e serviço mantêm mensagens distintas', () => {
  assert.match(formErrorMessage({response:{status:401}}), /sessão expirou/);
  assert.match(formErrorMessage({response:{status:403}}), /autorização/);
  assert.match(formErrorMessage({response:{status:503}}), /temporariamente indisponível/);
  assert.match(formErrorMessage({response:{status:409}}), /outra operação/);
});

function unzipWorkbook(bytes) {
  const files = new Map();
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65557) && bytes.readUInt32LE(end) !== 0x06054b50) end--;
  assert.ok(end >= 0 && bytes.readUInt32LE(end) === 0x06054b50, 'diretório ZIP ausente');
  let cursor = bytes.readUInt32LE(end + 16);
  const count = bytes.readUInt16LE(end + 10);
  for (let i = 0; i < count; i++) {
    assert.equal(bytes.readUInt32LE(cursor), 0x02014b50);
    const method = bytes.readUInt16LE(cursor + 10);
    const size = bytes.readUInt32LE(cursor + 20);
    const nameLength = bytes.readUInt16LE(cursor + 28);
    const extraLength = bytes.readUInt16LE(cursor + 30);
    const commentLength = bytes.readUInt16LE(cursor + 32);
    const local = bytes.readUInt32LE(cursor + 42);
    const name = bytes.toString('utf8', cursor + 46, cursor + 46 + nameLength);
    const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    const compressed = bytes.subarray(start, start + size);
    assert.ok(method === 0 || method === 8);
    files.set(name, (method === 8 ? inflateRawSync(compressed) : compressed).toString('utf8'));
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return files;
}

test('gerador produz XLSX com duas abas, células literais e valores oficiais', async () => {
  const prepared = prepareCashExport({...report, linhas:[line, {...line, origem_uuid:'+cmd',
    descricao:'@SUM(A1)', valor:'1234567890123456.01', saldo:'0.00'}, {...line, descricao:'-1+2'}]}, filters);
  const blob = await generateCashWorkbook(prepared);
  const files = unzipWorkbook(Buffer.from(await blob.arrayBuffer()));
  assert.match(files.get('[Content_Types].xml'), /spreadsheetml/);
  assert.match(files.get('xl/workbook.xml'), /Resumo/);
  assert.match(files.get('xl/workbook.xml'), /Eventos/);
  const events = files.get('xl/worksheets/sheet2.xml');
  const strings = files.get('xl/sharedStrings.xml');
  assert.match(events, /t="s"/);
  assert.doesNotMatch(events, /<f(?:\s|>)/);
  for (const literal of ['=SUM(A1:A2)', '@SUM(A1)', '+cmd', '-1+2', '1234567890123456.01', line.data])
    assert.ok(strings.includes(literal), literal);
  assert.match(events, /<v>-12\.3<\/v>/);
  assert.match(events, /<v>0<\/v>/);
});

test('gerador conserva projeção e vencimento na planilha', async () => {
  const event = {...line, previsto:true, vencido_anterior:true, vencimento:'2025-12-01',
    conta_financeira_uuid:null, efeito_no_saldo:'-8.00', saldo_acumulado:'92.00'};
  const prepared = prepareCashExport({...report, projecao:{entradas_previstas:'0.00',
    saidas_previstas:'8.00', saldo_final_projetado:'92.00', eventos:[event]}},
    {...filters,incluir_projecoes:'true',incluir_vencidos:'true'});
  const files = unzipWorkbook(Buffer.from(await (await generateCashWorkbook(prepared)).arrayBuffer()));
  const strings = files.get('xl/sharedStrings.xml');
  for (const literal of ['Realizado com projeções', 'Previsto', '2025-12-01', 'conta'])
    assert.ok(strings.includes(literal), literal);
  const events = files.get('xl/worksheets/sheet2.xml');
  assert.match(events, /<v>-8<\/v>/);
  assert.match(events, /<v>92<\/v>/);
});
