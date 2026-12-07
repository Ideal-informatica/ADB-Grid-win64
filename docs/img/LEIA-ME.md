# Imagens da documentação

Os arquivos `.svg` desta pasta são **marcadores de posição**. Para trocar pela captura real:

1. Salve a captura aqui com o mesmo nome base (ex.: `grade.png`).
2. Atualize as referências com um comando só (na raiz do projeto):
   `sed -i 's#docs/img/\([a-z-]*\)\.svg#docs/img/\1.png#g; s#img/\([a-z-]*\)\.svg#img/\1.png#g' README.md docs/MANUAL.md`
3. Apague o `.svg` correspondente.

Nomes usados: `grade`, `barra-status`, `arquivos`, `apps`, `conexao`, `visao-geral`, `sobre`.
