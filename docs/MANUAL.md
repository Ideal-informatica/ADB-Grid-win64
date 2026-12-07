# Manual do usuário — ADB Grid

Guia para quem vai **usar** o programa. Para desenvolver ou compilar, veja [DESENVOLVIMENTO.md](DESENVOLVIMENTO.md).

## Índice
1. [Requisitos](#1-requisitos) · 2. [Instalação](#2-instalação) · 3. [Preparar o aparelho](#3-preparar-o-aparelho) · 4. [Primeiros passos](#4-primeiros-passos)
5. [Aba Aparelhos](#5-aba-aparelhos) · 6. [Barra de status](#6-barra-de-status) · 7. [Arquivos](#7-aba-arquivos) · 8. [Apps](#8-aba-apps)
9. [Conexão](#9-aba-conexão) · 10. [Visão Geral](#10-aba-visão-geral) · 11. [Sobre](#11-aba-sobre) · 12. [Log](#12-log)
13. [Atalhos](#13-atalhos-e-mouse) · 14. [Problemas comuns](#14-problemas-comuns) · 15. [Onde ficam seus dados](#15-onde-ficam-seus-dados)

## 1. Requisitos
- Windows 10/11 de 64 bits (alvo principal). Outros sistemas: veja o guia de desenvolvimento.
- Aparelhos Android com **Depuração USB** ativada. **Áudio** exige Android 11 ou superior.
- Cabo USB de dados, ou Wi-Fi na mesma rede (veja [Conexão](#9-aba-conexão)).
- Não precisa instalar adb nem scrcpy: já vêm junto.

## 2. Instalação
1. Baixe o `.zip` mais recente em **Releases** do GitHub.
2. Extraia numa pasta (ex.: `C:\ADB-Grid`) e abra `ADB-Grid.exe`.
3. Se o Windows SmartScreen avisar, é porque o programa não é assinado digitalmente: escolha "Mais informações › Executar assim mesmo".

A versão do programa aparece na **barra de título** da janela (e na aba Sobre).

## 3. Preparar o aparelho
1. Em **Configurações › Sobre o telefone**, toque 7 vezes em **Número da versão** para liberar as opções do desenvolvedor.
2. Em **Opções do desenvolvedor**, ative **Depuração USB**.
3. Conecte o cabo e, no aparelho, toque em **Permitir** na janela "Permitir depuração USB?" (marque "Sempre permitir" para não ser perguntado de novo).

Alguns fabricantes exigem opções extras para aceitar toque vindo do computador (por exemplo "Depuração USB (configurações de segurança)" em aparelhos Xiaomi/MIUI).

## 4. Primeiros passos
1. Conecte um ou mais aparelhos por USB. Em até ~2 segundos cada um aparece como um **tile** na grade.
2. Se o tile mostrar "não autorizado", aceite a depuração no aparelho.
3. Clique no tile e use o mouse: ele funciona como toque real.

![Grade de aparelhos](img/grade.svg)

## 5. Aba Aparelhos
É a tela principal: uma grade com o vídeo ao vivo de cada aparelho.

**Barra superior**
- **Colunas**: quantos aparelhos por linha (1 a 10).
- **Qualidade** (baixa/média/alta): com 4 ou mais aparelhos use **Média** para evitar atraso.
- **Todos**: marca todos os aparelhos para as ações em lote (Instalar APK e comando shell). Começa desmarcada.
- **Áudio**: toca no PC o som do aparelho escolhido (Android 11+). Escolha o aparelho no botão 🔊/🔇 do tile; toca **um aparelho por vez**.
- **GPU**: decodifica o vídeo pela placa de vídeo. Desmarque se aparecerem falhas na imagem.
- **Estatísticas**: mostra fps, fila de decodificação e quadros descartados em cada aparelho (útil para diagnosticar lentidão).
- **Instalar APK**: instala um APK nos aparelhos marcados.
- **Comando shell** + **Executar**: roda um comando `adb shell` nos aparelhos marcados.
- **Opções extras do scrcpy**: só vale para o botão 🖥 do tile.
- **⤡ Voltar à grade**: aparece quando um aparelho está ampliado.

**No tile**
- 🖥 abre o aparelho numa janela própria do scrcpy.
- 🔊/🔇 escolhe o aparelho que toca áudio.
- Clicar no aparelho da grade também o torna o aparelho atual da [barra de status](#6-barra-de-status).

**Instalar arquivos arrastando**
- Arraste um `.apk` para a janela: sobre um aparelho instala só nele; fora de qualquer tile instala nos aparelhos marcados.
- Outros arquivos arrastados vão para `/sdcard/Download`.

**Quedas de conexão**: se um aparelho some por alguns segundos (adb reiniciando, Wi-Fi oscilando), o tile mostra "Reconectando…" por até 12 s e o vídeo volta sozinho.

## 6. Barra de status
Fica sempre visível, mesmo sem aparelhos.

![Barra de status](img/barra-status.svg)

- **Seletor de aparelho**: único, vale para as abas Visão Geral, Arquivos, Apps e Conexão.
- **App em primeiro plano** (pacote/activity) com **✕** forçar parada, **↻** reiniciar e **ℹ** informações do app.
- **Bateria**: tensão, temperatura e carga.
- **Volume**: **Vol −**, **Vol +** e **Mudo** do aparelho.

## 7. Aba Arquivos
![Aba Arquivos](img/arquivos.svg)

- Navegue pelas pastas do aparelho; **⬆** sobe um nível, o campo de caminho aceita um endereço e **Ir**. Atalhos rápidos: Início, Download e outros.
- **⬇ Baixar para o PC**, **⬆ Enviar arquivos** (ou arraste para a janela), **📁 Nova pasta**, **✏ Renomear**, **Excluir**.
- Botão **☰** (lista, só ícones) ou **miniaturas** (fotos). Clique duplo numa foto abre o **visualizador**: zoom (+/−), arrastar, girar (R), anterior/próxima (← →), ajustar (0), tamanho real (1), baixar, fechar (Esc).
- **Clique direito**: abrir, abrir no PC, baixar, enviar, nova pasta, renomear, excluir, copiar caminho.
- Segurança: excluir pede confirmação, e pastas raiz (`/sdcard`, `/data`…) são protegidas.

## 8. Aba Apps
![Aba Apps](img/apps.svg)

- Grade de ícones (lidos do próprio APK) com o nome do app, ou lista. **🔍＋/🔍－** mudam o tamanho; há filtro de busca.
- **Pacote do Sistema**: mostra também os apps do sistema.
- **＋** instala um APK.
- **Clique direito**: abrir, forçar parada, configurações, limpar dados, desinstalar, desativar/ativar, backup do APK, backup de dados, copiar pacote. **Clique duplo** abre o app no aparelho.
- Os **tamanhos** (app, dados, cache) seguem o que o Android mostra em Configurações › Apps; em alguns aparelhos o sistema leva alguns segundos para calcular.
- Ações destrutivas (limpar dados, desinstalar) pedem confirmação.
- Aviso: o **backup de dados** usa `adb backup` (legado) e falha no Android 12 ou superior. O backup do **APK** é o confiável.

## 9. Aba Conexão
![Aba Conexão](img/conexao.svg)

**Conectar por Wi-Fi**: digite IP e porta e clique **Conectar**. Se não souber a porta, **Escanear portas** procura a porta do adb (5555 e 30000–50000) e conecta; **Buscar na rede** usa mDNS para achar aparelhos anunciados.

**Conexões recentes**: lista com último uso; **Remover selecionados**, **Remover duplicados por IP** e **Limpar lista**.

**Aparelhos do adb (USB e Wi-Fi)**: tabela com tipo, serial, modelo e estado.

**Parear (Depuração sem fio, Android 11+)**: em *Opções do desenvolvedor › Depuração sem fio › Parear com código*, informe o endereço, a porta e o código mostrados no aparelho e clique **Parear**; depois conecte normalmente.

**Ferramentas do adb**: **Ativar Wi-Fi via USB** (faz o aparelho USB escutar na porta 5555 e conecta pelo IP), **Desconectar todos (Wi-Fi)** e **Reiniciar servidor adb**.

## 10. Aba Visão Geral
![Aba Visão Geral](img/visao-geral.svg)

Dados do aparelho atual: nome, marca, modelo, série, Android, kernel, processador, armazenamento, memória, resolução, fonte, Wi-Fi, IP e MAC. **⟳ Atualizar** relê os dados.
Ações rápidas: **Captura** (salva no PC), **Tela** (ligar/bloquear), **Reiniciar**, **Recovery**, **Bootloader** e **Desligar**. As que reiniciam ou desligam pedem confirmação.

## 11. Aba Sobre
![Aba Sobre](img/sobre.svg)

Mostra o desenvolvedor, a Ideal Informática, a versão do programa e os canais oficiais (Telegram, canal Sources e GitHub). Os links abrem no navegador ou no Telegram.

## 12. Log
O botão **📜 Log** (ou **Ctrl+L**) mostra/oculta o registro de eventos. Botões: **Limpar**, **Copiar** (para colar num relato de problema), **Maximizar**, **Janela** (abre separado) e **Ocultar**. O log também avisa quando o servidor adb em uso é de outra versão (Aya, Android Studio…).

## 13. Atalhos e mouse
| Ação | Como |
|---|---|
| Toque | Botão esquerdo no aparelho |
| Voltar | Botão direito |
| Home | Botão do meio |
| Apps recentes | 4º botão do mouse |
| Rolagem | Roda do mouse |
| Mostrar/ocultar log | Ctrl+L |
| Fechar o visualizador de fotos | Esc |

## 14. Problemas comuns
| Sintoma | O que fazer |
|---|---|
| Aparelho não aparece | Troque cabo/porta USB; confirme **Depuração USB** e aceite a autorização no aparelho; em **Conexão** clique **Reiniciar servidor adb**. |
| "não autorizado" | Desbloqueie o aparelho e toque em **Permitir** na janela de depuração. |
| Vídeo com atraso ou travando | Use qualidade **Média/Baixa**, menos colunas ou menos aparelhos; ative **Estatísticas** para ver quadros descartados; desmarque **GPU** se a imagem tiver falhas. |
| Toque não responde | Em alguns fabricantes é preciso liberar "Depuração USB (configurações de segurança)" ou equivalente. |
| Sem áudio | Exige Android 11+; marque **Áudio** e escolha o aparelho no 🔊 do tile (um por vez). |
| Fica em "Reconectando…" | Aguarde até 12 s; se persistir, reconecte o cabo/Wi-Fi e veja o log. |
| Tamanho dos apps diferente das Configurações | Aguarde o cálculo do Android e clique em atualizar; se persistir, abra uma issue com modelo, versão do Android e log. |
| Backup de dados falha | Limitação do `adb backup` no Android 12+; use o backup do APK. |

Para relatar um problema, informe: **modelo + versão do Android + trecho do log (📜 Log › Copiar) + a mensagem exata do tile**, em [Issues](https://github.com/Ideal-informatica/ADB-Grid-win64/issues).

## 15. Onde ficam seus dados
Em `%APPDATA%` (pasta do app): posição da janela, **cache de ícones** de apps (`icon-cache/`) e **miniaturas** de fotos (`thumb-cache/`); pode apagar essas pastas com o programa fechado. As preferências da interface (qualidade, GPU, estatísticas, IP/porta e conexões recentes) ficam no armazenamento local do app. Nada é enviado pela internet.
