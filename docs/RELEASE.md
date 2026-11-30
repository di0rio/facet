# Releases e atualização automática

O Facet se atualiza pelo `tauri-plugin-updater`, lendo o `latest.json` do último GitHub Release de `di0rio/facet` (o repo precisa ser público, senão o download anônimo dá 404). Cada pacote é assinado (minisign); sem a chave certa, o app recusa a atualização.

## Configuração única

1. Gerar o par de chaves (a chave privada **nunca** vai para o repo):
   ```
   npx @tauri-apps/cli signer generate -w %USERPROFILE%\.tauri\facet.key
   ```
2. Guardar os segredos no GitHub:
   ```
   gh secret set TAURI_SIGNING_PRIVATE_KEY < %USERPROFILE%\.tauri\facet.key
   gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD
   ```
3. Colar o conteúdo de `facet.key.pub` em `plugins.updater.pubkey` no `tauri.conf.json` (hoje é `REPLACE_WITH_PUBLIC_KEY`; enquanto for esse valor, o app pula a checagem e a tela Sobre avisa que não está configurado).
4. Fazer backup da chave privada: se perdê-la, os apps instalados não aceitam mais atualizações.

## Publicar uma versão

1. Subir a versão em `Cargo.toml` e `tauri.conf.json` (mesmo número, ex.: `0.2.0`).
2. Commit, tag e push:
   ```
   git commit -am "chore: release v0.2.0"
   git tag v0.2.0
   git push && git push origin v0.2.0
   ```
3. O workflow `release.yml` builda no Windows (obrigatório) e em Linux e macOS (opcionais, podem falhar sem bloquear), assina e publica o release com o `latest.json`.

O app confere sozinho uma vez por dia (`localStorage` `facet.updateCheckedAt`) e pelo botão "Procurar atualizações" da tela Sobre (`facetUpdater.mount(el)` em `ui/updater.js`).
