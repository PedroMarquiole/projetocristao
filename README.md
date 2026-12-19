# Loop Ótica — site institucional

Site estático (HTML e CSS puros, sem build; estilos em `site.css`) da Loop Ótica, em Itabira, MG.

| Página | Arquivo |
|---|---|
| Início | `index.html` |
| Sobre nós | `sobre.html` |
| Marcas | `marcas.html` |
| Contato | `contato.html` |

As fotos em `img/` são provisórias (recortes do Instagram) e devem ser trocadas pelos originais.

Publicado na Vercel: cada `git push` na branch principal atualiza o site.

O óculos 3D do topo da página inicial fica em `js/oculos3d.js`, gerado a partir de `src/oculos3d.js` (three.js) com:
`npx esbuild src/oculos3d.js --bundle --minify --format=iife --target=safari15 --outfile=js/oculos3d.js`.
Em aparelhos sem suporte a 3D, aparece a foto no lugar.
