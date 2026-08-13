# Biblioteca Semântica Trivia

Aplicação web estática (HTML/CSS/JS puro) integrada ao Firebase Auth, Firestore e Storage para publicar e consultar conteúdos técnicos em PDF/PPTX.

## Perfis de acesso

- **Admin**: usuário autenticado do domínio `@triviatrens.com.br` com Firebase Custom Claim `role: "admin"`, ou o e-mail administrador inicial `vinicius.matheus@triviatrens.com.br`.
  - Pode carregar PDFs/PPTX.
  - Pode organizar conteúdos em pastas/caminhos.
  - Pode criar/alterar conteúdo publicado no Firestore e Storage.
- **User**: usuário autenticado do domínio `@triviatrens.com.br` sem claim administrativa.
  - Pode visualizar caminhos/pastas.
  - Pode abrir arquivos publicados.
  - Pode buscar semanticamente nos textos extraídos de PDFs/PPTX publicados.

> O admin inicial `vinicius.matheus@triviatrens.com.br` é reconhecido pelo cliente e pelas regras Firebase. Ainda assim, o caminho recomendado para escalar admins é aplicar a custom claim `role: "admin"` via Firebase Admin SDK, fora do cliente web.

## Login permitido

O app mantém somente o login com Google via Firebase Authentication. O cliente bloqueia contas Google fora do domínio `@triviatrens.com.br`; as regras do Firebase também exigem esse domínio para leitura.

## Conteúdos PDF/PPTX

O administrador usa o botão de upload na biblioteca para informar:

- título;
- caminho/pasta, por exemplo `manutenção/portas/série-h`;
- arquivo `.pdf`, `.ppt` ou `.pptx` com limite de **200 MB**.

O arquivo original é salvo no Firebase Storage em `published/{caminho}/...`, preservando fotos, tabelas e formatação. Além disso, o app gera uma prévia visual: para PDF, renderiza a primeira página como imagem; para PPTX, salva a primeira imagem incorporada encontrada em `published/{caminho}/previews/...`. O Firestore (`contents`) guarda apenas metadados, URLs, texto extraído e tokens de busca; os binários e imagens ficam no Firebase Storage. Arquivos baseados só em imagem podem aparecer com pouca prévia textual, mas continuam disponíveis para abertura/download.

## Autorização administrativa com Firebase Custom Claims

O cliente web lê o ID token com `user.getIdTokenResult(true)` e só renderiza telas administrativas quando a custom claim contém `role: "admin"` ou quando o e-mail autenticado é `vinicius.matheus@triviatrens.com.br`. As regras do Firestore e Storage repetem a validação com `request.auth.token.role == "admin"` ou com esse e-mail administrador, então a segurança não depende da interface.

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

3. Aplique a claim ao administrador inicial:

   ```bash
   node scripts/set-admin-claim.mjs --email=vinicius.matheus@triviatrens.com.br
   ```

Depois disso, o usuário deve sair e entrar novamente para receber um ID token atualizado.

## Publicar regras de segurança

As regras em `firestore.rules` e `storage.rules` permitem leitura apenas para usuários autenticados do domínio Trivia e exigem `request.auth.token.role == "admin"` ou `request.auth.token.email == "vinicius.matheus@triviatrens.com.br"` para uploads, criação de caminhos/pastas e alterações de conteúdo. O Storage aceita PDFs/PPT/PPTX e imagens de prévia (`png`, `jpeg`, `webp`) até 200 MB.

```bash
firebase deploy --only firestore:rules,storage
```

## Deploy no Render

1. Suba este repositório no GitHub.
2. No Render, crie um **Static Site** apontando para o repositório.
3. Configure o publish directory para `webapp`.
4. Ou use `webapp/render.yaml` como referência.
