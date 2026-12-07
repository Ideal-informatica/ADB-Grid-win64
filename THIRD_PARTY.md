# Componentes de terceiros

| Componente | Uso | Licença |
|---|---|---|
| [scrcpy / scrcpy-server v5.0.1](https://github.com/Genymobile/scrcpy) (Genymobile) | Servidor enviado ao aparelho e protocolo de vídeo/controle | Apache 2.0 |
| adb (Android Platform-Tools, Google) | Comunicação com os aparelhos | Apache 2.0 / termos das Platform-Tools |
| [Electron](https://www.electronjs.org/) | Aplicativo de desktop | MIT |

Os binários não ficam no repositório: `npm run fetch-bin` baixa do release oficial e confere o SHA-256. A licença do scrcpy acompanha os binários em `resources/scrcpy/LICENSE.txt`.
O ADB Grid é um projeto independente e não é afiliado ao scrcpy, ao Google ou ao Aya.
