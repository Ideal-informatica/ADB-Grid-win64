# ADB Grid

[![CI](https://github.com/Ideal-informatica/ADB-Grid-win64/actions/workflows/ci.yml/badge.svg)](https://github.com/Ideal-informatica/ADB-Grid-win64/actions/workflows/ci.yml)

Veja e controle **vários aparelhos Android ao mesmo tempo, numa única janela**. O ADB Grid é um app de desktop (Electron, Windows x64 como alvo principal) que usa `adb` e `scrcpy-server` v5.0.1 embutidos: vídeo H.264 em tempo real, toque, teclado, áudio e área de transferência, além de gerenciador de arquivos, de apps e de conexão.

![Grade de aparelhos](docs/img/grade.svg)

## Recursos
- **Grade multi-aparelho** com vídeo decodificado por WebCodecs (GPU quando disponível) e toque real do mouse.
- **Arquivos**: navegar, baixar, enviar (arrastando), renomear, excluir e ver fotos.
- **Apps**: grade de ícones lidos do próprio APK, tamanhos, abrir, forçar parada, limpar dados, desinstalar, backup do APK.
- **Visão Geral**: modelo, Android, armazenamento, memória, rede e ações rápidas (captura, reiniciar, recovery…).
- **Conexão**: Wi-Fi por IP, escaneamento de porta, mDNS e pareamento (Android 11+).
- **Barra de status** com app em primeiro plano, bateria e volume do aparelho.
- Tolerância a quedas do adb ("Reconectando…" e volta sozinho).

## Baixar e usar
1. Baixe o `.zip` mais recente em **[Releases](https://github.com/Ideal-informatica/ADB-Grid-win64/releases)**.
2. Extraia e abra `ADB-Grid.exe` (não precisa instalar nada; o adb já vem junto).
3. No aparelho, ative a **Depuração USB** e autorize o computador.

Passo a passo completo e solução de problemas: **[Manual do usuário](docs/MANUAL.md)**.

## Para desenvolvedores
```
npm install
npm run fetch-bin    # baixa adb/scrcpy-server v5.0.1 (confere SHA-256); necessário ao clonar
npm start            # modo dev
npm test             # testes rápidos, sem Electron nem aparelho
npm run pack:win     # gera dist/ADB-Grid-win32-x64/
```
Arquitetura, como adicionar funções e como publicar uma versão: **[docs/DESENVOLVIMENTO.md](docs/DESENVOLVIMENTO.md)**. Contribuições: **[CONTRIBUTING.md](CONTRIBUTING.md)**. Histórico: **[CHANGELOG.md](CHANGELOG.md)**.

## Créditos e licenças de terceiros
Baseado no protocolo do [scrcpy](https://github.com/Genymobile/scrcpy) (Genymobile, Apache 2.0), com inspiração no Aya/AdbPlusPlus. Detalhes em [THIRD_PARTY.md](THIRD_PARTY.md).

## Contato
Desenvolvido por **Ismael Pereira — Ideal Informática**: [Telegram](https://t.me/idealinformatica) · [Canal Sources](https://t.me/IdealinformaticaSources) · [GitHub](https://github.com/Ideal-informatica).
