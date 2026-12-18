# @velortec/financeiro-react

Biblioteca React/TypeScript reutilizável para o backend `financeiro`. Ela fornece rotas, navegação, páginas, hooks, serviços, contratos TypeScript e estilos temáticos. Não cria aplicação, `BrowserRouter`, autenticação, refresh de token ou `QueryClient` próprios.

## Arquitetura e dependências

React, React DOM, React Router e TanStack Query são `peerDependencies`: a aplicação consumidora fornece uma única instância de cada uma. O módulo também recebe o cliente HTTP autenticado do frontend-base. Todas as requisições declaram `security: 'bearer'` e usam URLs iniciadas em `/financeiro`; o cliente-base, cuja `baseURL` já contém `/api/v1`, produz o prefixo final `/api/v1/financeiro`.

Os estilos usam os tokens CSS do consumidor (`--font-body`, `--font-heading`, `--color-primary`, `--color-surface`, `--color-border`, `--color-text`, `--color-muted`, `--color-danger`, `--color-warning`, `--color-success` e `--radius-md`) e apenas possuem fallbacks. Não há layout global concorrente.

## Instalação e atualização

```bash
npm install @velortec/financeiro-react@0.1.0
```

Atualize informando explicitamente a versão desejada. O pacote deve ser publicado pelo repositório `velortec/financeiro-frontend-react`; durante desenvolvimento também pode ser instalado por tarball (`npm pack`) ou dependência Git versionada.

## Contrato público

As principais exportações são:

- `FinanceiroProvider` e `useFinanceiro`;
- `financeiroRoutes`, `financeiroNavigation` e `getFinanceiroNavigation`;
- `financePermissions` e `registrationPermission`;
- `createFinanceService`, `useFinanceList`, `useFinanceDetail`, `useFinanceMutation` e `financeKeys`;
- páginas e componentes financeiros;
- tipos dos contratos HTTP e `FinanceHttpClient`.

O consumidor deve importar o CSS uma vez:

```ts
import '@velortec/financeiro-react/styles.css';
```

## Composição

O cliente do frontend-base é estruturalmente compatível com `FinanceHttpClient`.

```tsx
import { QueryClientProvider } from '@tanstack/react-query';
import { useRoutes } from 'react-router-dom';
import { FinanceiroProvider, financeiroRoutes } from '@velortec/financeiro-react';
import { apiClient } from './infra/http/http-client';

function FinanceiroRoutes() {
  return useRoutes(financeiroRoutes);
}

// Dentro do Router, AuthProvider e QueryClientProvider já existentes:
<FinanceiroProvider http={apiClient} permissions={accessContext.permissoes}>
  <FinanceiroRoutes />
</FinanceiroProvider>
```

O pacote também oferece a composição pronta para uma rota curinga do Router existente:

```tsx
<Route path="financeiro/*" element={
  <FinanceiroModule
    http={apiClient}
    permissions={accessContext.permissoes}
    references={references}
  />
} />
```

`FinanceiroModule` não cria Router nem QueryClient. O artefato compilável [integration/frontend-base-composition.tsx](integration/frontend-base-composition.tsx) demonstra a composição com `useAuth` e `apiClient` reais do frontend-base.

Na árvore principal de rotas, monte o componente acima em `financeiro/*`. Nenhum router adicional deve ser criado.

Para integrar à sidebar/topbar:

```tsx
const items = getFinanceiroNavigation(accessContext.permissoes);
items.map(item => <NavLink key={item.to} to={item.to}>{item.label}</NavLink>);
```

Alternativamente, `FinanceiroNavigation` renderiza o bloco filtrado pronto para inserção no `nav` do `AuthenticatedLayout`.

## Referências externas

O consumidor fornece um `ExternalReferenceAdapter`; o módulo fornece toda a interface de busca, carregamento, erro, vazio, paginação e seleção. Para o frontend-base:

```ts
const references = createFrontendBaseReferenceAdapter(apiClient, {
  supplierRole: 'FORNECEDOR',
  customerRole: 'CLIENTE',
  sellerRole: 'VENDEDOR',
});
```

Pessoas são consultadas por papel e Unidades Operacionais pelo endpoint público de referências. Como a versão atual do backend-base não possui busca textual em `GET /pessoas`, o adaptador percorre apenas as páginas autorizadas do papel solicitado e pagina localmente o resultado filtrado. UUIDs selecionados são enviados nos payloads financeiros.

A navegação e os guards de rota usam as permissões da aplicação hospedeira.
Uma rota financeira protegida bloqueia a montagem da página sem permissão
de consulta. A autorização final pertence ao backend. A configuração
do módulo recebe os códigos de permissão e não expõe escopo global.
Assim, uma ação com permissão cadastral pode ser rejeitada com HTTP 403
quando o backend também exige acesso global.

### Abrangência e referências de contas financeiras

O cadastro apresenta os três estados de abrangência e aceita configurar
somente todas as UOPs ou UOPs específicas. A opção sem configuração omite os
campos de abrangência. Em edição, vínculos inalterados são omitidos do PATCH
e continuam visíveis mesmo quando a referência atual não retorna seu UUID.
Ao passar para abrangência geral, o formulário envia lista vazia.

`useFinancialAccountReferences(uop, params)` usa as referências operacionais
com o cliente e cache do consumidor. Passe `undefined` enquanto a UOP for
desconhecida, `null` quando a obrigação não tiver UOP e o UUID quando a UOP
estiver determinada. Pagamento e recebimento usam a UOP retornada na
obrigação. O GET exige `financeiro.referencia_operacional.consultar`.

Nos formulários dos lotes F e G, mantenha o vínculo histórico em estado
separado das opções elegíveis. Deixe o PATCH omitir a associação inalterada,
envie um UUID novo por escolha explícita e use `null` somente onde o contrato
admite remoção. Se a UOP mudar, valide a escolha contra a referência da nova
UOP antes de enviar e preserve o vínculo persistido até uma ação válida.
O hook não inclui contas históricas nas opções de novos vínculos.

### Verificação focal do Lote E

Os testes puros podem ser executados com Node que suporte remoção de tipos TS:

```powershell
node --experimental-strip-types --test tests/lote-e.test.mjs
```

Use a composição de integração existente para estes cenários de interface:

1. Abra uma URL direta de consulta sem a permissão correspondente e confirme
   o estado de acesso negado, sem GET da página protegida. Confira também
   Configurações sem acesso a cadastros. Com permissão apenas para
   parcelamentos, abra lista e detalhe e confira a ausência de link
   contextual para a própria página ou para contas avulsas.
2. Em um pagamento ou recebimento, confirme que uma UOP ainda desconhecida
   não dispara o GET. Com `null`, confirme que o GET omite o parâmetro. Com
   UOP resolvida, confirme o envio de `unidade_operacional_uuid`. Compare as
   mensagens de falta de permissão, 403 do backend, carregamento e lista vazia.
   Atrase a resposta da primeira UOP enquanto muda para a segunda e confira
   que a seleção anterior é limpa e suas opções não aparecem na nova UOP.
3. Abra os formulários de baixa, obrigação e parcelamento e confira que
   nenhum deles consulta referências de contas financeiras. Confira que
   transferências mantêm sua consulta própria, sem UOP de obrigação.
4. Edite apenas o nome de uma conta com vínculo histórico inativo. Confirme
   que o UUID continua visível como fallback e que o PATCH omite abrangência
   e vínculos. Em uma reconfiguração específica, verifique a mensagem de
   lista vazia e a rejeição de vínculos indisponíveis. Passe para geral e
   confira a lista vazia. No detalhe, confira nomes das UOPs autorizadas e
   fallback por UUID sem GET individual por vínculo.
5. Crie, edite, ative e desative uma conta. Confira a atualização da lista,
   do detalhe correspondente quando existente e das referências já carregadas
   para diferentes UOPs e páginas. Consultas de outros recursos mantêm seu
   estado. Sem escopo global, confira a mensagem de rejeição do backend.

## Funcionalidades implementadas

- Visão geral com período, indicadores e obrigações prioritárias.
- Contas a pagar/receber: filtros, paginação, criação, detalhe, edição, cancelamento, indicadores e ações autorizadas retornadas pelo backend.
- Pagamentos, recebimentos e baixas: registro, histórico paginado, edição e cancelamento. Recebimentos usam `Idempotency-Key` e conflitos invalidam as consultas para recuperar o estado atual.
- Parcelamentos a pagar/receber: filtros, criação automática ou personalizada, validação da soma das parcelas, detalhe, navegação para parcelas, edição e cancelamento.
- Transferências: listagem, filtros, criação com referências cadastradas, detalhe e cancelamento.
- Fluxo de caixa com filtros, indicadores, movimentações e saldo entregue pelo selector.
- DRE hierárquica por período, detalhamento paginado e comparação de seis meses com consultas paralelas, sem recalcular os valores dos selectors.
- Tipos de Centro de Custo, Centros de Custo, Plano de Contas, Instituições Financeiras, Contas Financeiras e Formas de Pagamento: consulta, criação, edição, ativação e desativação segundo permissões.
- Estilos responsivos baseados em tokens do frontend-base.

Tipos de Centro de Custo são recursos reais do backend; Centro de Custo recebe `tipo_centro_custo_uuid`. Não há enum agrícola, `campo_uuid`, saldo materializado de conta financeira, Pedido de Venda, Produção Agrícola, Estoque ou entidade específica da Portas Decor.

## Limites de integração conhecidos

- Fornecedor, cliente, vendedor e unidade operacional pertencem ao consumidor. Eles são selecionados pelo contrato `ExternalReferenceAdapter`; nenhum cadastro externo é duplicado no pacote.
- O contrato backend não oferece endpoints separados de integração com Pedido de Venda; esses fluxos permanecem responsabilidade do consumidor.
- A comparação mensal usa uma consulta DRE por mês, executada em paralelo e armazenada pelo cache do TanStack Query. Não foi criado endpoint agregado fictício.

Esses pontos são explicitados para não apresentar placeholders como funcionalidade concluída.

### Obrigações, parcelamentos e listagens

As listagens de pagar e receber usam pesquisa de descrição/contraparte, filtros
por UUID, pendências, ordenação e paginação no servidor. Aplicar filtros reinicia
na primeira página. As contas previstas e efetivas são identificadas separadamente.
A última movimentação exibe data e hora até minutos em horário local.
O elemento de tempo preserva o timestamp original e oferece a leitura completa,
com segundos e milissegundos, no texto acessível e no tooltip. Datas civis mantêm sua apresentação independente.

Os formulários de obrigação e parcelamento a pagar permitem escolher UOP.
O contrato de parcelamento a receber não recebe UOP. Os cabeçalhos não retornam
UOP ou previsão, que podem ser consultadas nas parcelas retornadas no detalhe.
A edição preserva a UOP atual porque o contrato de leitura não identifica
origem externa. A previsão pode ser alterada com saldo pendente positivo.
A omissão preserva o vínculo histórico e a remoção explícita envia null.

Na composição existente, confira a troca rápida de UOP com uma resposta antiga
atrasada, a paginação do seletor de previsão, a preservação histórica em PATCH
sem mudança e a remoção explícita. Confira também o reinício da paginação após
alterar ordenação ou filtros e a exibição de múltiplas contas efetivas.
Confirme que a direção padrão sozinha não ativa a limpeza global, que cada
referência pode ser limpa sem perder as outras e que plano e centro compõem
os filtros exatos. Confira as ações com a tabela estreita.

Selecione uma previsão e pagine antes de salvar. A submissão consulta a
referência oficial por busca do código, na UOP da seleção, e confirma o UUID.
Se a conta deixou de aparecer em uma resposta completa ou a busca falhar, o
formulário bloqueia o envio. Se a busca não for conclusiva por ter mais de uma
página, o backend valida o vínculo ao persistir. Simule a indisponibilidade
entre escolha e envio e a troca de UOP durante a revalidação. Uma previsão
histórica inalterada é omitida e não dispara essa consulta.

Os filtros de plano de contas e centro de custo apresentam apenas a primeira
página de referências, solicitada com até 100 registros cada.

Para verificar a proteção da submissão, selecione uma previsão em um novo
parcelamento e atrase a resposta da consulta de revalidação. Clique em Criar,
tente clicar novamente, pressione Enter e tente Cancelar. Os botões devem
permanecer desabilitados, o formulário deve continuar aberto e somente um POST
pode ser iniciado após a resposta. Repita simulando erro da revalidação e,
separadamente, erro do POST. Em cada caso, confira a mensagem e faça uma nova
tentativa. Repita em uma obrigação avulsa e tente também fechar com Escape.

### Edição administrativa e movimentações

Os formulários usam os detalhes certificados no G-C2. O backend informa
campos candidatos à edição, origem externa da obrigação e possibilidade de
trocar a conta de recebimento. Autoria, escopos e elegibilidade final
continuam sendo verificados pelo backend. Se as capacidades estiverem
ausentes, o formulário oferece apenas os campos comuns ou mantém o
vínculo efetivo, conforme o recurso.

O valor original de uma avulsa elegível pode ser corrigido com confirmação
explícita. O piso de pagar vem de `total_liquidado_efetivado`. Em receber,
vem de `total_recebido + total_baixado`. A interface calcula o saldo
estimado em centavos inteiros. Uma correção que reabra a obrigação pode
incluir uma previsão no mesmo PATCH. A alteração de UOP exige revisão da
previsão. Vínculos históricos só saem do PATCH como remoção explícita ou
substituição. Se a referência não puder ser revalidada conclusivamente,
o backend decide a compatibilidade final.

Pagamentos exibem `valor_pago` como valor financeiro e distinguem principal,
componentes e valor liquidado. Um lançamento cancelado mantém valor
histórico. A troca da conta efetiva usa a UOP consultada na obrigação e as
referências operacionais. No recebimento a troca também exige capacidade
explícita no detalhe da movimentação. Edições documentais preservam contas
e formas históricas, mesmo inelegíveis, conforme G-C3. A criação mantém a
idempotência existente dos recebimentos. Cancelamentos preservam o motivo e
o registro histórico.

#### Homologação focal do G-R2

1. Abra a edição pela lista e pelo detalhe. Compare avulsa manual, parcela
   e recebível externo. Simule detalhe inexistente, 403 e resposta sem
   capacidades. Em cabeçalhos manual e externo, confira a descrição.
2. Corrija uma avulsa no piso, acima dele e abaixo dele. Confira o saldo
   estimado, a confirmação e uma avulsa quitada reaberta com previsão no
   mesmo PATCH. Teste UOP com previsão mantida, removida e substituída.
3. Em uma conta histórica, edite apenas documento ou observações e confira
   a omissão das relações inalteradas. Simule falha nas referências, limpeza
   de campo anulável e edição sem mudanças.
4. Compare pagamento e recebimento em listagem, histórico e detalhe.
   Verifique o valor pago, conta histórica e cancelamento com motivo. Teste
   troca de conta com capacidade verdadeira, falsa e ausente. Atrase a
   revalidação e mude a UOP ou seleção durante a espera. O formulário deve
   bloquear a intenção obsoleta. Confira 403, 409, 422 e nova tentativa.


### Homologação manual do Lote G-R3

1. Abra uma edição de parcelamento e altere um campo. Em outra sessão,
   altere o mesmo detalhe e provoque uma atualização da consulta. Confirme que
   o rascunho visível permanece e que o formulário pede para reabrir o detalhe.
2. Abra um lançamento com vínculo histórico e atrase a consulta das opções.
   Confira a preservação do vínculo e do nome da forma de pagamento. Faça
   a consulta falhar após selecionar outra opção e confirme que a mudança
   indisponível não entra no PATCH. Desfaça a seleção e salve só o documento.
3. Atrase a validação da conta efetiva ou prevista. Durante a espera, tente
   editar texto, valores, referências, UOP e previsão, marcar a confirmação,
   reenviar, cancelar e pressionar Escape. Repita em um parcelamento. Confira
   que a requisição conserva os valores capturados e que uma falha recuperável
   libera os campos sem perder o rascunho.
4. No registro e na edição de pagamento, informe principal 100, juros 2, multa
   3, acréscimos 4 e desconto 5. Confira as prévias de 109,00 pago e 105,00
   liquidado. Repita com opcionais vazios, zero e sintaxe inválida. Confira
   que os totais derivados não entram na requisição e que a listagem continua
   exibindo o valor pago oficial.

## Consultas analíticas — Lote H-R2

| Consulta | Contrato consumido |
| --- | --- |
| `GET /analises/fluxo-caixa` | O realizado aceita fim opcional. A projeção exige ambas as datas e `incluir_projecoes=true`. Somente nessa modalidade, `incluir_vencidos=true` posiciona os vencidos anteriores na abertura e preserva o vencimento original. |
| `GET /analises/dre` | Competência por período, com plano e centro opcionais. Hierarquia e valores oficiais. |
| `GET /analises/dre/comparativo-mensal` | De 1 a 12 competências distintas, inclusive avulsas, em janela inclusiva de até 36 meses. Cada competência usa um parâmetro repetido `competencias=AAAA-MM`. Plano e centro continuam opcionais. |
| `GET /analises/dre/{plano_conta_uuid}/detalhamento` | Grupo, datas oficiais da célula, centro e paginação do servidor. O detalhamento fica disponível para grupos cujo valor corresponde ao ramo retornado pela API. O total oficial independe da página. |
| `GET /analises/visao-geral` | Período, `unidade_operacional_uuid` e conta. Prioridades incluem referências anuláveis de UOP e conta prevista, com UUID e nome. |
| `GET /analises/evolucao` | Mesmo período, UOP como `uop_uuid` e mesma conta. Granularidade própria em DIA, SEMANA, MES ou ANO. |

O Fluxo projetado exige as permissões de Fluxo e Resumo. Seus indicadores realizados
e projetados vêm da mesma resposta, sob a interseção de escopos do backend.
A série preserva ordem, efeito e saldo acumulado oficiais, inclusive transferências
neutras. Previsões representam os saldos pendentes atuais, ainda que o período
consultado seja passado. Instituição e forma de pagamento excluem previsões.
A conta representa o vínculo previsto nas pendências e projeções e o vínculo
efetivo nas realizações.

O prefixo dos endpoints é `/api/v1/financeiro`. O pacote usa o cliente, o
QueryClient e a invalidação financeira do host. Os relatórios têm permissões
individuais. Os filtros editados são aplicados explicitamente. Visão Geral e
Evolução fazem leituras independentes e aplicam suas próprias regras de autoria e
período. HTTP 403 indica acesso negado, 422 indica parâmetros inválidos e 503
oferece nova tentativa manual. A navegação contextual valida o acesso no destino.

### Homologação visual e operacional pendente

1. Em um perfil com apenas Fluxo, consulte realizado com fim em branco. Em um
   perfil com ambas as permissões, ative a projeção, confirme a exigência de fim
   e compare vencidos ligados e desligados. Confira a data original, uma
   transferência neutra, o efeito no saldo e instituição e forma nos filtros.
2. Na DRE, consulte o período, depois meses avulsos e um comparativo de 12
   colunas. Confira a rolagem horizontal, expansão, zeros oficiais e detalhes
   em mais de uma página. Alterne a competência e o plano e confira o reinício
   da paginação e a indisponibilidade de ancestrais incompatíveis. Se a célula e
   o detalhe observarem alterações entre as duas leituras, confira o aviso de
   divergência de total.
3. Na Visão Geral, aplique período, UOP e conta e confira o mesmo contexto na
   Evolução. Alterne a granularidade e verifique as prioridades com e sem
   vínculos. Confira a distinção entre saldos atuais e realizações no período.
4. Atrasar uma resposta e trocar rota, filtros ou permissões deve impedir
   navegação obsoleta e ocultar resultados fora do contexto. Simule 403, 422
   e 503 e confira a nova tentativa manual e a diferença para um estado vazio.
5. A homologação renderizada de E, F e G segue planejada para I e K, incluindo
   a remoção explícita de referências anuláveis com consultas auxiliares
   indisponíveis, registrada no G-R3.

Os testes focais de `tests/lote-h.test.mjs` exercitam a lógica compartilhada.
O roteiro acima requer a homologação das telas com o host.
