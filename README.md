# Nexa Play

O frontend existente é servido pelo backend Node.js com Express. A API usa o MySQL 8 e o esquema fornecido em [nex_sql.sql](nex_resume2/sql/nex_sql.sql).

## Abrir pelo Explorador do Windows

Na pasta que contém o `package.json`, dê dois cliques em **Abrir NexaQuest.cmd**. O atalho inicia o servidor com a configuração do `.env` ou reabre a prévia e seu MySQL isolado nesta máquina. Use esse atalho para abrir o site com acesso à API.

## Executar localmente

Na pasta que contém o `package.json`, com Node.js 22 ou superior e acesso ao MySQL 8:

```powershell
npm install
Copy-Item .env.example .env
```

Preencha `DB_USER` e `DB_PASSWORD` em `.env` de acordo com sua conexão. `DB_HOST`, `DB_PORT` e `DB_NAME` permitem apontar para uma instância ou um banco separado. No PowerShell, use `npm.cmd` se a política de execução bloquear `npm`.

- Para experimentar com dados de exemplo, defina `DB_NAME=nexa_play_demo` em `.env` e execute `npm run db:init -- --demo`. O comando cria um banco separado na instância configurada e carrega quatro jornadas de exemplo.
- Para um banco novo sem o catálogo de exemplo, execute `npm run db:init`.
- Para conectar ao banco que já tem as sete tabelas originais, execute `npm run db:init -- --existente` com uma conta autorizada a criar tabelas. O comando instala os complementos, níveis e conquistas iniciais no banco configurado.

Para importar manualmente pelo MySQL Workbench, abra e execute [nex_sql.sql](nex_resume2/sql/nex_sql.sql). O arquivo cria ou complementa o banco `nexa_play`. Para incluir as jornadas de exemplo em um banco de teste, execute `SET @nexa_demo = 1;` na mesma conexão antes de executar o arquivo.

```powershell
npm start
```

Abra [o site local](http://127.0.0.1:3000). Use **Começar agora** na página inicial para jogar. Em **Minha conta**, as jornadas e seus status aparecem abaixo do nome e do e-mail. Use **Sair da conta** na mesma página para encerrar a sessão. O servidor aplica migrações somente via `db:init`. Para usar HTTPS em um ambiente publicado, configure `COOKIE_SECURE=true`.

## Fluxo do jogador

- Cadastro, login e sessão. O perfil mostra nome, e-mail e jornadas. A API valida o CPF do formulário durante o cadastro e armazena nome, e-mail e hash da senha.
- O jogador inicia uma missão de múltipla escolha e recebe XP uma vez após a resposta correta. A jornada termina quando todas as suas missões estão concluídas.
- Os níveis iniciais são Aprendiz (0 XP), Explorador (100 XP), Estrategista (250 XP) e Mestre (450 XP). Cada jornada exige um nível. As primeiras conquistas vêm da primeira missão, primeira jornada completa e 250 XP.
- Os links públicos de conquistas exibem o nome de jogador, a conquista e a data. Os campos de contato da página `land.html` registram mensagens no banco.

## Publicar no GitHub, TiDB Cloud e Render

1. Publique a pasta que contém o `package.json` em um repositório GitHub. Se criar o repositório na sua conta, escolha **Private** para controlar quem acessa o código. Envie a branch `main`. [GitHub Docs](https://docs.github.com/en/repositories/creating-and-managing-repositories/adding-locally-hosted-code-to-github)
2. Crie uma instância **TiDB Cloud Starter** compatível com MySQL. Em **Connect**, copie o host público e o usuário completo com o prefixo. Adicione à lista de IPs permitidos o IP do computador que vai executar a importação. [Conexão pública do TiDB](https://docs.pingcap.com/tidbcloud/connect-via-standard-connection-serverless/)
3. Na raiz do projeto, copie `.env.example` para `.env.tidb` e preencha os dados do TiDB. Esse arquivo é ignorado pelo Git e usado apenas no comando de importação abaixo.

   ```dotenv
   DB_ENGINE=tidb
   DB_TLS=true
   DB_HOST=host-publico-do-tidb
   DB_PORT=4000
   DB_NAME=nexa_play
   DB_USER=usuario-com-prefixo
   DB_PASSWORD=
   ```

   Execute o inicializador uma vez, com um usuário do TiDB autorizado a criar o banco. A opção `--demo` carrega as jornadas de exemplo. [TLS do TiDB Cloud](https://docs.pingcap.com/tidbcloud/secure-connections-to-serverless-clusters/)

   ```powershell
   node --env-file=.env.tidb nex_resume2/site/nexa_quest/server/setup.js --demo
   ```

4. No Render, crie um **Blueprint** a partir do repositório. O `render.yaml` define um **Web Service** no plano Free e pede os valores de `DB_HOST`, `DB_USER` e `DB_PASSWORD` na configuração do serviço. Preencha a senha diretamente no painel. O Blueprint já configura o HTTPS dos cookies e o TLS da conexão com o banco. [Render Blueprints](https://render.com/docs/infrastructure-as-code)
5. No serviço do Render, abra **Connect → Outbound**. Adicione todos os intervalos de IP exibidos à lista de IPs permitidos do TiDB. Depois, faça o deploy e abra `/api/saude` no endereço público. O resultado esperado é `{"status":"ok"}`. [IPs de saída do Render](https://render.com/docs/outbound-ip-addresses) · [Verificação de saúde](https://render.com/docs/health-checks)

O plano Free do Render pode suspender a aplicação quando fica sem tráfego. A primeira visita após a suspensão costuma demorar mais. [Render Free](https://render.com/docs/free)

## API e administração

A [especificação OpenAPI](http://127.0.0.1:3000/api/openapi.json) pode ser importada no Postman ou no Swagger Editor. A [verificação de saúde](http://127.0.0.1:3000/api/saude) informa se o banco responde e tem a estrutura básica.

O cadastro cria jogadores. Para habilitar o CRUD de catálogo para uma conta administradora, cadastre essa conta e, com acesso autorizado ao banco da aplicação, grave o papel na tabela complementar. Substitua o e-mail de exemplo:

```sql
INSERT INTO Usuario_Configuracao (id_usuario, papel)
SELECT id_usuario, 'admin' FROM Usuario
WHERE email = 'admin@exemplo.com'
ON DUPLICATE KEY UPDATE papel = 'admin';
```

O login retorna um cookie de sessão e um token `csrf`. Nas requisições de escrita autenticadas, envie o cookie e o cabeçalho `X-CSRF-Token`. O catálogo administrativo fica em `/api/admin`. O próprio usuário pode atualizar e excluir sua conta em `/api/usuarios/me`.

## Banco

Uma empresa referencia um jogo. Jogos e jornadas se relacionam por `TEM`. As jornadas agrupam missões, e o progresso pertence à combinação de jogador e missão. Uma resposta correta pode gerar XP, alterar o nível e conceder conquistas compartilháveis.

| Estrutura | Chave e função |
| --- | --- |
| `Empresa`, `Jogo`, `Usuario`, `Jornada`, `Missao` | Entidades originais com chave inteira |
| `TEM`, `Progresso_Usuario` | Associações originais com chaves compostas |
| `Usuario_Configuracao`, `Jornada_Configuracao`, `Missao_Configuracao` | Dados opcionais de papel, nível mínimo e enunciado, com a chave da entidade original |
| `Nivel`, `Conquista` | Limiares de progressão e critérios de conquista |
| `Jornada_Missao`, `Missao_Opcao` | Missões ordenadas por jornada e opções por missão |
| `Progresso_Recompensa`, `Usuario_Conquista` | XP concedido por conclusão e conquistas já obtidas |
| `Compartilhamento`, `Sessao`, `Contato`, `Sequencia` | Links públicos, sessões, mensagens e controle de IDs |

[nex_sql.sql](nex_resume2/sql/nex_sql.sql) reúne a estrutura original, as tabelas complementares, os níveis e conquistas iniciais e o catálogo de demonstração opcional. As tabelas originais mantêm as chaves e larguras fornecidas. Se uma jornada antiga ainda usar a referência direta à missão, a API aceita essa vinculação. Contas preexistentes precisam de hashes Scrypt no formato da aplicação para autenticar.

## Testes

Com o catálogo de demonstração em um banco de testes e o servidor iniciado:

```powershell
$env:NEXA_TEST_URL = 'http://127.0.0.1:3000'
npm run test:integration
```

O teste usa uma conta temporária e cobre cadastro, sessão, progressão, desbloqueio, concessão única de XP sob concorrência e compartilhamento.
