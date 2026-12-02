# FleetTyre: regras para o Claude Code

App web multi-empresa de gestão de pneus para frotas pesadas. Detalhes completos (stack, modelo de dados, cálculos, segurança) no `README.md`: lê a secção relevante antes de mexer numa zona.

## Git e PRs
- Trabalha **sempre no branch `feature/multi-empresa-tenancy`**. Não cries branches novos.
- Antes de começar, atualiza-o a partir do `main` (`git fetch origin main && git merge --ff-only origin/main`, ou merge normal se divergir).
- Depois de cada alteração: commit, push e **abre sempre um PR** para `main`, sem perguntar. O merge é feito pelo utilizador no GitHub.
- Mensagens de commit e descrições de PR em português (PT-PT).

## Stack (resumo)
- Frontend HTML/CSS/JS vanilla, **sem build step**: um `<script>` por ficheiro em `app.html`, funções globais.
- `server.js`: Node `http` nativo. Serve estáticos, `/env.js` (config pública do Supabase) e `POST /api/contacto`.
- Supabase: Postgres + RLS + Auth + Edge Functions (Deno, em `supabase/functions/`). Deploy no Railway a cada merge para `main`.

## Regras que partem a produção se esquecidas
- **CSP sem `'unsafe-inline'` em scripts**: nunca escrever `onclick="..."`, `oninput="..."`, etc., nem `<script>` inline. Usar `data-onclick="nomeFuncao"` e, com argumentos, `${argsAttr(a, b)}` nos templates (`'$this'`, `'$event'`, `'$value'` são especiais). `data-maiusculas` e `data-prevent` para os casos comuns. Ver `js/acoes.js`. A função chamada tem de ser uma `function` global.
- **Bibliotecas de terceiros** ficam em `assets/vendor/` com a versão no nome, nunca de CDN.
- **Migrações e Edge Functions não têm deploy automático.** Uma Edge Function que dependa de uma migração nova (índice, coluna) parte se a migração não for corrida. No PR e na resposta ao utilizador, diz sempre explicitamente: que migrações correr no SQL Editor, que funções publicar e **por que ordem**. Cada migração nova leva no topo as instruções de deploy (ver as existentes).
- Multi-tenancy: todas as queries filtram por `empresa_id` (além da RLS). As Edge Functions derivam a empresa do JWT, nunca de um parâmetro do pedido.
- Texto de utilizador inserido em HTML passa sempre por `escapeHtml()`.
- **Cálculo de desgaste/alertas/previsão existe em dois sítios**: frontend (`js/utils.js`, `js/alertas.js`, `js/reboques/alertas_r.js`, `js/orcamento.js`) e servidor (`supabase/functions/_shared/previsao-calculo.mjs`, usado pelo resumo semanal). Mudar um obriga a mudar o outro; `tests/previsao-paridade.test.js` falha se divergirem.

## Testes
- `npm test` (node --test, sem dependências). Corre no CI em cada PR.
- **Nunca depender da data real** num teste: passar `hoje` como parâmetro ou usar `ctx.mesAtual()` quando a função o usa por dentro.
- Lógica nova de cálculo: escrever o teste do cenário que a pode partir (ver `tests/custo-por-km.test.js`).

## Design
- Guias em `.claude/skills/` (`emil-design-eng`, `apple-design`). Segue-os em alterações de UI.
- Tokens/cores em `style.css`. A app é usada em telemóvel na oficina: verifica sempre a largura de telemóvel.

## Comunicação com o utilizador
- Responde em português (PT-PT). O utilizador é da área de marketing e gestão, não programador: explica o impacto, não o código.
- Quando algo tem de ser feito pelo utilizador (SQL no Supabase, segredos, deploy de funções), dá os passos exatos e o código pronto a copiar.
