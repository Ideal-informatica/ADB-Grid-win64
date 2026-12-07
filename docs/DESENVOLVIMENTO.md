# Guia de desenvolvimento — ADB Grid

## Ambiente
Node 22+. Clone o repositório e rode:
```
npm install
npm run fetch-bin    # adb + scrcpy-server v5.0.1 em resources/scrcpy/ (SHA-256 conferido)
npm start            # app em modo dev
npm test             # testes rápidos em Node puro (sem Electron/aparelho)
```
`npm run fetch-bin -- --platform win64|win32|winarm64|linux-x86_64|macos-aarch64|macos-x86_64` escolhe a plataforma dos binários.

## Empacotar
- `npm run pack:win` → `dist/ADB-Grid-win32-x64/` (`ADB-Grid.exe` + `resources/app.asar`); funciona no Linux. O ícone do `.exe` só é aplicado ao empacotar no Windows (ou com wine).
- `npm run dist` → instalador (electron-builder; rode no SO alvo).
- Só o `app.asar`: copie `src/` e `package.json` para uma pasta e rode `npx @electron/asar pack <pasta> app.asar`.
- `adb.exe` e `scrcpy-server` ficam **fora** do asar de propósito (`resources/resources/scrcpy/` no empacotado; `paths.js` trata).

## Arquitetura
Processo principal (`src/`) + renderer em JS puro carregado por `<script>` (sem build de front-end, sem lint). A única ponte é `preload.js` (`window.api`, contextIsolation ligado).

| Arquivo | Papel |
|---|---|
| `main.js` | Janela, `poll()` de `adb devices` a cada 2 s, streams por aparelho, qualidade, áudio, scrcpy externo, log, IPC de toque/tecla/clipboard, `about:*` |
| `manager.js` | IPC das abas Arquivos/Apps/Visão Geral/Conexão (`fs:*`, `app:*`, `dev:*`, `net:*`) |
| `device.js` | Ciclo de vida de 1 aparelho: push do jar, `adb forward`, sockets de vídeo/áudio/controle, `QUALITY` |
| `protocol.js` | Parsers do stream (`VideoParser`, `AudioParser`, `DeviceMessageParser`) e mensagens de controle |
| `adb.js` | Wrapper do adb; cai para o adb do PATH se não houver o embutido |
| `parsers.js` | Parsers puros da saída do adb/dumpsys (testáveis) |
| `presence.js` | `reconcile()`: tolerância a quedas (12 s "Reconectando...") |
| `apkicon.js`, `zipicon.js`, `icons.js` | Ícones lidos do APK (manifest + resources.arsc), cache por pacote |
| `exif.js`, `winstate.js`, `paths.js` | Miniatura EXIF, posição da janela, caminhos dos binários |
| `about.js` | Dados da aba Sobre (`ABOUT`, `CONTACTS`) e `safeUrl()` |
| `renderer/` | `index.html`, `renderer.js` (grade/decodificação), `tabs.js`, `statusbar.js`, `files.js`, `apps.js`, `overview.js`, `net.js`, `viewer.js`, `about.js`, `log.*`, `boot.js` |

Fluxo de vídeo: `device.js` envia o servidor, abre o túnel e 2–3 sockets; o renderer decodifica H.264 com WebCodecs, um canvas por aparelho, recebendo os quadros por `MessagePort` direto (o IPC comum é só fallback). Quadros fora da tela não são decodificados (`video:visible`).

## Como adicionar uma função
1. Lógica em `manager.js` (ou `main.js` para stream/janela) com `ipcMain.handle('area:acao', ...)`.
2. Exponha em `preload.js` (`api.xxx`).
3. Use no renderer. Aba nova: botão em `#tabs`, view em `index.html`, entrada em `TABS` e `showTab()` (`tabs.js`) e `<script>` **antes** de `boot.js`.
4. Parsing de saída do adb vai em `parsers.js` com teste em `test/`; não parseie dentro do IPC.
5. Atualize `CHANGELOG.md` e `docs/MANUAL.md`.

## Regras do projeto
- Nomes vindos do aparelho (apps, arquivos, modelo) **nunca** em `innerHTML`: use `h()` (`tabs.js`) ou `textContent`.
- `boot.js` (`api.ready()`) é o **último** script.
- O seletor de aparelho é único, na barra superior; a barra de status fica sempre visível.
- Ao esconder algo com `hidden`, confira que existe `[hidden]{display:none}` para o elemento.
- Electron 45: `clipboard.readText()` pode devolver Promise; use `await`.
- Toda operação leva `serial` e usa `adb -s`; ações destrutivas pedem confirmação; pastas raiz são protegidas (`PROTECTED`).
- `SERVER_VERSION` (`paths.js`) tem de bater com o `scrcpy-server`. O formato do stream mudou na 5.0.x (cabeçalho de codec com 4 bytes, bits de config/keyframe em outras posições, pacotes de "sessão"): **não corrija o protocolo de memória pelo scrcpy 2.x/3.x**; confira o código da 5.0.1 e atualize `test/protocol.test.js`. `RESET_VIDEO` = byte `17`.
- Links externos só por `api.aboutOpen(url)` (passa por `safeUrl`: https, mailto, tel).
- Tamanho dos apps: `dumpsys diskstats`; se vazio, dispara o job de estatísticas (`cmd jobscheduler run -f android 1145656139`) e relê por até ~40 s; sem resultado, `du` da pasta de instalação.

## Dados do usuário
`app.getPath('userData')`: `window-state.json`, `icon-cache/<pacote>.png` (e `.none`), `thumb-cache/`. `localStorage`: `quality`, `hw`, `stats`, `ip`, `port`, `recent2`, `fsMode`, `fsLast`.

## Integração contínua e releases
- `.github/workflows/ci.yml`: a cada push/PR roda `npm test` e `pack:win`, publicando o artefato `ADB-Grid-win64`.
- `.github/workflows/release.yml`: ao criar uma tag `vX.Y.Z` roda os testes, empacota e anexa `ADB-Grid-win64-vX.Y.Z.zip` ao Release.

Para publicar: suba `version` no `package.json`, atualize o `CHANGELOG.md`, faça commit e então:
```
git tag v0.12.4
git push origin main --tags
```

## Ícone
`src/assets/icon.png` (janela) e `build/icon.ico` (executável/instalador) vêm do logotipo da aba Sobre.
