# Contribuindo

Obrigado pelo interesse! Antes de abrir um PR:

1. Abra uma **issue** descrevendo o problema ou a ideia (use os modelos).
2. `npm install`, `npm run fetch-bin` e `npm test` — os testes são em Node puro e devem passar.
3. Mantenha o foco: **uma mudança por PR**, sem refatorar código que não faz parte dela.
4. Interface, log e comentários em **português (pt-BR)**.
5. Siga as regras de [docs/DESENVOLVIMENTO.md](docs/DESENVOLVIMENTO.md) (ex.: nomes vindos do aparelho nunca em `innerHTML`; parsing de saída do adb em `parsers.js` com teste).
6. Atualize `CHANGELOG.md` e, se mudar algo visível, `docs/MANUAL.md`.
7. Diga no PR o que **foi** e o que **não foi** testado em aparelho real.

Segurança: não publique serial, IP ou logs com dados pessoais nas issues.
