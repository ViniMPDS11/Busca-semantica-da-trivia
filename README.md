# Aplicação Web Estática com Firebase Auth + Firestore

## O que foi implementado
- Aplicação **web** (sem Node.js no runtime e sem React Native) usando HTML/CSS/JS puro.
- Tela inicial de login.
- Opção de registro limitada a `@triviatrens.com.br`.
- Validação de lista permitida no Firestore (`allowed_emails`).
- Controle de troca obrigatória de senha via Firestore (`users/{uid}.mustChangePassword`).
- Tela provisória pós-login com mensagem de boas-vindas.

## Estrutura
- `index.html`: telas (login, registro, troca de senha, home).
- `main.js`: regras de autenticação, registro, login e troca de senha.
- `styles.css`: estilo básico.
- `render.yaml`: exemplo de configuração para Render Static Site.

## Como funciona a lista separada de e-mails
1. Crie a coleção `allowed_emails` no Firestore.
2. Use o e-mail como ID do documento, por exemplo:
   - `allowed_emails/maria.silva@triviatrens.com.br`
   - Campo sugerido: `mustChangePassword: true`
3. Só quem estiver nessa lista consegue registrar.

## Senha padrão e segurança (sem backend)
Como você não quer Node.js/backend, não existe ambiente confiável para lógica administrativa sensível.

Sugestão segura neste cenário:
- Pré-criar usuários no Firebase Authentication pelo console/importação.
- Definir senha inicial `Comporte@123` no processo administrativo.
- Gravar `users/{uid}.mustChangePassword = true` no Firestore.
- O app obriga troca de senha após login e então grava `mustChangePassword = false`.

> Observação: sem backend, regras críticas ficam mais limitadas do ponto de vista de segurança. Para produção, o ideal é adicionar um backend mínimo só para operações administrativas.

## Deploy no Render (site estático)
1. Suba este repositório no GitHub.
2. No Render, crie **Static Site** apontando para o repo.
3. Configure o publish directory para `webapp`.
4. Ou use o `webapp/render.yaml` como referência.

## Configuração Firebase
No arquivo `webapp/main.js`, preencha:
- `apiKey`
- `authDomain`
- `projectId`
- `appId`

## Paginação e listagem de falhas
- A listagem do dashboard usa paginação no servidor com parâmetros de:
  - `page` (página atual)
  - `size` (tamanho da página)
  - `sortBy`/`sortDir` (ordenação)
  - filtros (`series`, `dateFrom`, `dateTo`)
- O estado é persistido na URL para preservar filtros e ordenação ao navegar entre páginas.
- O painel exibe total de itens, seletor de tamanho de página e navegação completa (primeira, anterior, próxima e última).

### Avaliação: cursor-based pagination
- Para volume alto e registros com atualização frequente, pagination com cursor é preferível a offset:
  - mantém melhor performance em coleções grandes;
  - reduz inconsistências quando novos registros entram entre requisições;
  - combina bem com Firestore (`startAfter` + `orderBy`).

## Autorização administrativa com Firebase Custom Claims

O cliente web só libera telas e ações administrativas quando o ID token do Firebase Auth contém a custom claim `role: "admin"`. O domínio `@triviatrens.com.br` continua sendo obrigatório para qualquer leitura autenticada dos conteúdos publicados.

### Aplicar a claim de admin fora do cliente web

Nunca defina custom claims no navegador. Use o Firebase Admin SDK em um ambiente administrativo seguro (máquina local autorizada, CI protegido ou Cloud Shell) com uma service account do projeto.

1. Instale a dependência administrativa fora do bundle do cliente:

   ```bash
   npm install --save-dev firebase-admin
   ```

2. Exporte o JSON da service account em uma variável de ambiente protegida:

   ```bash
   export FIREBASE_SERVICE_ACCOUNT_JSON='{"type":"service_account",...}'
   ```

3. Aplique a claim ao usuário administrador padrão:

   ```bash
   node scripts/set-admin-claim.mjs --email=vinicius.matheus@triviatrens.com.br
   ```

O script valida o domínio corporativo, busca o usuário por e-mail com o Admin SDK e aplica `role: "admin"` ao UID encontrado. Depois disso, o usuário deve sair e entrar novamente para receber um ID token atualizado.

### Publicar regras de segurança

As regras em `firestore.rules` e `storage.rules` permitem leitura apenas para usuários autenticados do domínio Trivia e exigem `request.auth.token.role == "admin"` para uploads, criação de caminhos/pastas e alterações de conteúdo.

```bash
firebase deploy --only firestore:rules,storage
```
