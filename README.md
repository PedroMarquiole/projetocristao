# auth: autenticação de peças

Tudo roda dentro desta pasta: site, painel, banco de dados, fotos, login e QR code. Não usa serviço de fora.

## Testar no computador

1. Instale o Node.js 22.13 ou mais novo (nodejs.org). É o programa que executa o sistema.
2. Abra o terminal nesta pasta e rode `node server.js`
3. Anote a **senha do painel**, que aparece só na primeira vez.
4. Abra http://localhost:3000 (site) e http://localhost:3000/painel (painel).

Esqueceu a senha? Rode `node server.js nova-senha`.

## Colocar no ar

Para o QR abrir no celular do comprador, a máquina precisa ficar ligada, na internet e com um endereço fixo.

1. Deixe o sistema rodando em um servidor seu ou alugado (VPS), com um domínio.
2. Ative HTTPS com um proxy na mesma máquina. Com o Caddy, o arquivo `Caddyfile` é só:

   ```
   seudominio.com.br {
     reverse_proxy localhost:3000
   }
   ```

3. Libere para a internet só as portas 80 e 443. Não libere a 3000.
4. No painel, em **Ajustes**, preencha o endereço do site ANTES de imprimir QR codes. Se o domínio mudar depois, as etiquetas já impressas param de funcionar.

## Cópia de segurança

Tudo fica na pasta `dados`. Pare o sistema, copie a pasta e guarde em outro lugar. Ela contém nomes e contatos de clientes: não compartilhe.

## Sobre este ramo

O auth fica no ramo `auth`, separado do site que está na `main`. Não junte os dois.
Para baixar em um servidor: `git clone -b auth --single-branch https://github.com/PedroMarquiole/projetocristao auth`

A pasta `dados` nunca vai para o GitHub, porque tem fotos e contatos de clientes.
A Vercel e o GitHub Pages não servem para este sistema: eles não guardam o banco e as fotos. O `vercel.json` desliga a publicação deste ramo.
