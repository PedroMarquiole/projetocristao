'use strict';
// Autenticação de peças. Não instala nem chama nada de fora: só precisa do Node.js 22.13 ou mais novo.
process.removeAllListeners('warning');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {DatabaseSync}=require('node:sqlite'),qrcode=require('./qrcode.js');

const PORTA=+process.env.PORTA||3000,DADOS=process.env.DADOS||path.join(__dirname,'dados'),FOTOS=path.join(DADOS,'fotos');
fs.mkdirSync(FOTOS,{recursive:true});
const db=new DatabaseSync(path.join(DADOS,'banco.sqlite'));
db.exec(`PRAGMA journal_mode=WAL;PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS ajustes(chave TEXT PRIMARY KEY,valor TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessoes(hash TEXT PRIMARY KEY,expira INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS pedidos(id INTEGER PRIMARY KEY,protocolo TEXT UNIQUE NOT NULL,criado INTEGER NOT NULL,
 cliente TEXT NOT NULL,contato TEXT NOT NULL,produto TEXT NOT NULL,marca TEXT NOT NULL,categoria TEXT NOT NULL,serie TEXT NOT NULL,obs TEXT NOT NULL,fotos TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS certificados(codigo TEXT PRIMARY KEY,pedido INTEGER UNIQUE NOT NULL REFERENCES pedidos(id),emitido INTEGER NOT NULL,
 produto TEXT NOT NULL,marca TEXT NOT NULL,resultado TEXT NOT NULL CHECK(resultado IN('autentica','nao_autentica')),parecer TEXT NOT NULL,fotos TEXT NOT NULL,cancelado INTEGER);`);
const um=(s,...a)=>db.prepare(s).get(...a),todos=(s,...a)=>db.prepare(s).all(...a),roda=(s,...a)=>db.prepare(s).run(...a);
const ajuste=(k,p='')=>um('SELECT valor FROM ajustes WHERE chave=?',k)?.valor??p;
const grava=(k,v)=>roda('INSERT INTO ajustes VALUES(?,?) ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor',k,v);

// ---------- senha e sessão ----------
const sha=t=>crypto.createHash('sha256').update(t).digest('hex');
const cifra=s=>{const sal=crypto.randomBytes(16);return sal.toString('hex')+':'+crypto.scryptSync(s,sal,64).toString('hex')};
const confere=s=>{const [sal,h]=ajuste('senha').split(':');return crypto.timingSafeEqual(Buffer.from(h,'hex'),crypto.scryptSync(s,Buffer.from(sal,'hex'),64))};
function senhaNova(){const s=crypto.randomBytes(9).toString('base64url');grava('senha',cifra(s));roda('DELETE FROM sessoes');console.log('\n  SENHA DO PAINEL: '+s+'\n  Anote. Ela não aparece de novo.\n')}
if(process.argv[2]==='nova-senha'){senhaNova();process.exit()}
if(!ajuste('senha'))senhaNova();
const biscoito=q=>/(?:^|; )s=([\w-]+)/.exec(q.headers.cookie||'')?.[1];
const logado=q=>{const b=biscoito(q);return !!b&&!!um('SELECT 1 FROM sessoes WHERE hash=? AND expira>?',sha(b),Date.now())};
const tentativas=new Map();
function excedeu(k,max,ms){const n=Date.now(),l=(tentativas.get(k)||[]).filter(t=>n-t<ms);if(l.length>=max)return true;l.push(n);tentativas.set(k,l);return false}
setInterval(()=>{const n=Date.now();for(const[k,l]of tentativas)if(n-l.at(-1)>36e5)tentativas.delete(k);roda('DELETE FROM sessoes WHERE expira<?',n)},6e5).unref();
const local=q=>/^(::1|(::ffff:)?127\.)/.test(q.socket.remoteAddress||'');
const ip=q=>(local(q)&&q.headers['x-forwarded-for']?.split(',').at(-1).trim())||q.socket.remoteAddress;
const seguro=q=>local(q)&&q.headers['x-forwarded-proto']==='https';

// ---------- utilidades ----------
const SLOTS={1:['Frente',1],2:['Verso',1],3:['Logotipo de perto',1],4:['Número de série ou etiqueta interna',1],5:['Costuras e ferragens',0],6:['Nota fiscal ou embalagem',0],7:['Interior',0],8:['Sola ou base',0]};
const CATS=['Bolsa','Relógio','Calçado','Roupa','Joia','Óculos','Acessório','Outro'];
const ROT={pendente:'Em análise',autentica:'Autêntica',nao_autentica:'Não autêntica',cancelado:'Certificado cancelado'};
const ICO={autentica:'<path d="M7 12.5l3.5 3.5L17 9"/>',nao_autentica:'<path d="M8 8l8 8M16 8l-8 8"/>',cancelado:'<path d="M5 19L19 5"/>',pendente:'<path d="M12 7v5l3 2"/>'};
const ico=s=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="10.5"/>${ICO[s]}</svg>`;
const e=t=>String(t??'').replace(/[&<>"']/g,c=>`&#${c.charCodeAt()};`);
const data=t=>new Date(t).toLocaleDateString('pt-BR',{day:'2-digit',month:'long',year:'numeric',timeZone:'America/Sao_Paulo'});
const limpa=(t,n)=>String(t??'').trim().slice(0,n);
const situacao=c=>!c?.codigo?'pendente':c.cancelado?'cancelado':c.resultado;
const baseURL=q=>ajuste('url')||(seguro(q)?'https://':'http://')+q.headers.host;
function qr(txt){const c=qrcode(0,'M');c.addData(txt);c.make();const n=c.getModuleCount(),m=4;let d='';for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(c.isDark(y,x))d+=`M${x+m} ${y+m}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n+m*2} ${n+m*2}" width="600" height="600" shape-rendering="crispEdges" role="img" aria-label="QR code"><path fill="#fff" d="M0 0h${n+m*2}v${n+m*2}H0z"/><path fill="#0a0a0a" d="${d}"/></svg>`}
class Erro extends Error{constructor(s,m){super(m);this.status=s}}
const corpo=(q,max)=>new Promise((ok,no)=>{let n=0;const p=[];q.on('data',b=>{n+=b.length;if(n>max){no(new Erro(413,'As fotos ficaram grandes demais.'));q.resume();q.removeAllListeners('data')}else p.push(b)});q.on('end',()=>ok(Buffer.concat(p).toString()));q.on('error',no)});
const manda=(r,s,t,b,h={})=>{r.writeHead(s,{'content-type':t,...h});r.end(b)};
const vai=(r,u,h={})=>{r.writeHead(303,{location:u,...h});r.end()};
function pagina(q,r,titulo,miolo,s=200){
  const nome=e(ajuste('nome','auth')),adm=logado(q)&&q.url.startsWith('/painel');
  manda(r,s,'text/html; charset=utf-8',`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${e(titulo)} | ${nome}</title><link rel="stylesheet" href="/estilo.css"><link rel="icon" href="data:,"><body>
<header class="topo"><div class="larg"><a class="nome" href="/">${nome}</a>${adm?'<a href="/painel">Pedidos</a><a href="/painel/ajustes">Ajustes</a>':'<a href="/enviar">Enviar peça</a><a href="/#verificar">Verificar</a>'}</div></header>
<main>${miolo}</main><footer><div class="larg"><p>${nome} é um serviço independente e não representa as marcas analisadas. O resultado é um parecer feito a partir das fotos enviadas.${ajuste('contato')?' Contato: '+e(ajuste('contato')):''}</p></div></footer><script src="/app.js"></script></body></html>`,{'cache-control':'no-store'});
}

// ---------- páginas públicas ----------
const inicio=(q,r)=>pagina(q,r,'Autenticação de peças de luxo',`<section class="heroi"><div><h1>Prove que a sua peça é original</h1><p>Envie as fotos, receba o parecer e mostre ao comprador uma página de validação com QR code.</p><div class="linha"><a class="bt" href="/enviar">Enviar minha peça</a><a class="bt claro" href="#verificar">Verificar um código</a></div></div><div class="tag" aria-hidden="true"><div><b>${e(ajuste('nome','auth'))}</b>${qr(baseURL(q))}</div></div></section>
<div class="larg miolo"><div class="passos"><div><h3>Você fotografa</h3><p>Frente, verso, logotipo e número de série. O formulário mostra cada foto necessária.</p></div><div><h3>Nós analisamos</h3><p>Um especialista examina os detalhes e emite o parecer.</p></div><div><h3>O comprador confere</h3><p>O QR code abre a página com o nome da peça, as fotos e o resultado.</p></div></div>
<section id="verificar" class="estreito"><h2>Verificar um certificado</h2><form action="/verificar"><label>Código do certificado<input name="codigo" required maxlength="20" autocomplete="off" placeholder="Ex.: A1B2-C3D4-E5F6"></label><button class="bt">Verificar</button></form></section></div>`);
const enviar=(q,r)=>pagina(q,r,'Enviar peça',`<div class="larg miolo estreito"><h1>Enviar peça</h1><p>Use boa luz e deixe os detalhes nítidos. As quatro primeiras fotos são obrigatórias.</p><form id="envio"><div class="fotos">${Object.entries(SLOTS).map(([k,[n,o]])=>`<label class="slot"><input type="file" accept="image/*" data-slot="${k}" data-nome="${n}" ${o?'data-obrig':''}><span>${n}${o?'':' <small>opcional</small>'}</span></label>`).join('')}</div>
<label>Nome da peça<input name="produto" required maxlength="120" placeholder="Ex.: Bolsa de couro preta, tamanho médio"></label><div class="duas"><label>Marca<input name="marca" required maxlength="60"></label><label>Categoria<select name="categoria">${CATS.map(c=>`<option>${c}</option>`).join('')}</select></label></div>
<label>Número de série <small>(se houver)</small><input name="serie" maxlength="60" autocomplete="off"></label><label>Onde comprou e outras observações <small>(opcional)</small><textarea name="obs" rows="3" maxlength="1000"></textarea></label>
<div class="duas"><label>Seu nome<input name="cliente" required maxlength="80" autocomplete="name"></label><label>WhatsApp ou e-mail<input name="contato" required maxlength="120"></label></div>
<p>Seu nome e contato não aparecem no certificado. Fotos escolhidas da peça aparecem.</p><p id="msg" class="aviso erro" role="alert" hidden></p><button class="bt">Enviar para análise</button></form></div>`);
async function criar(q,r){
  let d;try{d=JSON.parse(await corpo(q,28e6))}catch(x){if(x instanceof Erro)throw x;throw new Erro(400,'Envio inválido.')}
  const v={produto:limpa(d?.produto,120),marca:limpa(d?.marca,60),cliente:limpa(d?.cliente,80),contato:limpa(d?.contato,120)};
  if(Object.values(v).some(x=>!x))throw new Erro(400,'Preencha nome da peça, marca, seu nome e contato.');
  const f=[];for(const[k,[n,o]]of Object.entries(SLOTS)){const m=/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(d.fotos?.[k]||''),b=m&&Buffer.from(m[1],'base64');
    if(b&&b[0]===0xff&&b[1]===0xd8&&b[2]===0xff)f.push([k,b]);else if(o||d.fotos?.[k])throw new Erro(400,'Foto ausente ou inválida: '+n+'.')}
  if(excedeu('envio'+ip(q),10,36e5))throw new Erro(429,'Muitos envios seguidos. Tente de novo em uma hora.');
  const prot=crypto.randomBytes(8).toString('hex').toUpperCase(),pasta=path.join(FOTOS,prot);fs.mkdirSync(pasta);
  try{for(const[k,b]of f)fs.writeFileSync(path.join(pasta,k+'.jpg'),b);
    roda('INSERT INTO pedidos(protocolo,criado,cliente,contato,produto,marca,categoria,serie,obs,fotos) VALUES(?,?,?,?,?,?,?,?,?,?)',prot,Date.now(),v.cliente,v.contato,v.produto,v.marca,CATS.includes(d.categoria)?d.categoria:'Outro',limpa(d.serie,60),limpa(d.obs,1000),f.map(x=>x[0]).join(','));
  }catch(x){fs.rmSync(pasta,{recursive:true,force:true});throw x}
  manda(r,201,'application/json',JSON.stringify({protocolo:prot}));
}
function pedido(q,r,prot){
  const p=um('SELECT p.*,c.codigo,c.resultado,c.cancelado FROM pedidos p LEFT JOIN certificados c ON c.pedido=p.id WHERE protocolo=?',prot);if(!p)throw new Erro(404,'Pedido não encontrado.');const s=situacao(p);
  pagina(q,r,'Seu pedido',`<div class="larg miolo estreito"><h1>${s==='pendente'?'Recebemos sua peça':'Análise concluída'}</h1><dl><dt>Peça</dt><dd>${e(p.produto)}</dd><dt>Situação</dt><dd class="st ${s}">${ico(s)}${ROT[s]}</dd><dt>Protocolo</dt><dd class="cod">${p.protocolo}</dd></dl>${p.codigo?`<a class="bt" href="/c/${p.codigo}">Abrir página de validação</a>`:'<p class="aviso">Salve o endereço desta página. É por ela que você acompanha o resultado.</p>'}</div>`);
}
const mostraCod=c=>c.match(/.{4}/g).join('-');
function certificado(q,r,cod){
  const c=um('SELECT c.*,p.categoria,p.serie FROM certificados c JOIN pedidos p ON p.id=c.pedido WHERE codigo=?',cod);
  if(!c)return pagina(q,r,'Código não encontrado',`<div class="selo nao_autentica"><div class="larg">${ico('nao_autentica')}<h1>Código não encontrado</h1><p>Nenhum certificado foi emitido com este código.</p></div></div><div class="larg miolo"><a class="bt" href="/#verificar">Tentar outro código</a></div>`,404);
  const s=situacao(c),sub={autentica:'Peça analisada e considerada original.',nao_autentica:'Peça analisada e não reconhecida como original.',cancelado:'Este certificado não vale mais. Não use em uma venda.'}[s];
  pagina(q,r,c.produto,`<div class="selo ${s}"><div class="larg">${ico(s)}<h1>${ROT[s]}</h1><p class="peca">${e(c.produto)}</p><p>${sub}</p></div></div><div class="larg miolo analise"><section><h2>Compare com a peça</h2><div class="fotos">${c.fotos.split(',').filter(Boolean).map(k=>`<figure><a href="/c/${cod}/foto/${k}"><img src="/c/${cod}/foto/${k}" alt="${SLOTS[k][0]}"></a><figcaption>${SLOTS[k][0]}</figcaption></figure>`).join('')}</div></section>
<section><dl><dt>Marca</dt><dd>${e(c.marca)}</dd><dt>Categoria</dt><dd>${e(c.categoria)}</dd>${c.serie.length>5?`<dt>Série</dt><dd>final ${e(c.serie.slice(-3))}</dd>`:''}<dt>Emitido em</dt><dd>${data(c.emitido)}</dd><dt>Código</dt><dd class="cod">${mostraCod(cod)}</dd></dl>${c.parecer?`<h3>Parecer</h3><p style="white-space:pre-line">${e(c.parecer)}</p>`:''}<p class="aviso">Vai comprar? Confira se marcas de uso, costuras e detalhes são iguais aos das fotos. Um QR code pode ser copiado para outra peça.</p></section></div>`);
}
function foto(r,prot,k,cache){const a=path.join(FOTOS,prot,k+'.jpg');if(!fs.existsSync(a))throw new Erro(404,'Foto não encontrada.');manda(r,200,'image/jpeg',fs.readFileSync(a),{'cache-control':cache})}

// ---------- painel ----------
const entrar=(q,r,erro)=>pagina(q,r,'Entrar',`<div class="larg miolo estreito"><h1>Painel</h1>${erro?`<p class="aviso erro" role="alert">${erro}</p>`:''}<form method="post" action="/painel/entrar"><label>Senha<input type="password" name="senha" required autocomplete="current-password"></label><button class="bt">Entrar</button></form></div>`,erro?401:200);
function lista(q,r,f){
  const cond={pendente:'c.codigo IS NULL',autentica:"c.resultado='autentica' AND c.cancelado IS NULL",nao_autentica:"c.resultado='nao_autentica' AND c.cancelado IS NULL",cancelado:'c.cancelado IS NOT NULL'};if(!cond[f])f='pendente';
  const j='FROM pedidos p LEFT JOIN certificados c ON c.pedido=p.id WHERE ',l=todos(`SELECT p.*,c.codigo,c.resultado,c.cancelado,c.produto cp ${j}${cond[f]} ORDER BY p.criado ${f==='pendente'?'ASC':'DESC'} LIMIT 300`);
  pagina(q,r,'Pedidos',`<div class="larg miolo"><h1>Pedidos</h1>${ajuste('url')?'':'<p class="aviso">Antes de imprimir QR codes, informe o endereço do site em <a href="/painel/ajustes">Ajustes</a>. O endereço fica gravado no QR.</p>'}<nav class="abas">${Object.keys(cond).map(k=>`<a href="?f=${k}" ${k===f?'aria-current="page"':''}>${{pendente:'Para analisar',autentica:'Autênticas',nao_autentica:'Não autênticas',cancelado:'Canceladas'}[k]} (${um('SELECT count(*) n '+j+cond[k]).n})</a>`).join('')}</nav>
${l.length?`<ul class="lista">${l.map(p=>`<li><a href="/painel/p/${p.id}"><img loading="lazy" src="/painel/foto/${p.id}/1" alt=""><span><b>${e(p.cp||p.produto)}</b><small>${e(p.marca)}, enviada por ${e(p.cliente)} em ${data(p.criado)}</small></span><span class="st ${situacao(p)}">${ico(situacao(p))}${ROT[situacao(p)]}</span></a></li>`).join('')}</ul>`:'<p>Nenhuma peça aqui.</p>'}</div>`);
}
function analise(q,r,id){
  const p=um('SELECT * FROM pedidos WHERE id=?',id);if(!p)throw new Erro(404,'Pedido não encontrado.');
  const c=um('SELECT * FROM certificados WHERE pedido=?',id),s=situacao(c),pub=c?c.fotos.split(','):['1','2'];
  pagina(q,r,p.produto,`<div class="larg miolo"><p><a href="/painel">Voltar aos pedidos</a></p><h1>${e(c?.produto||p.produto)}</h1><p class="st ${s}">${ico(s)}${ROT[s]}</p><div class="analise"><section><div class="fotos">${p.fotos.split(',').map(k=>`<figure><a href="/painel/foto/${id}/${k}" target="_blank"><img src="/painel/foto/${id}/${k}" alt="${SLOTS[k][0]}"></a><figcaption>${SLOTS[k][0]}${c?`<br>${pub.includes(k)?'Pública':'Privada'}`:`<label><input type="checkbox" form="dec" name="foto" value="${k}" ${pub.includes(k)?'checked':''}>Mostrar na página</label>`}</figcaption></figure>`).join('')}</div>
<dl><dt>Marca</dt><dd>${e(p.marca)}</dd><dt>Categoria</dt><dd>${e(p.categoria)}</dd><dt>Série</dt><dd>${e(p.serie)||'Não informada'}</dd><dt>Observações</dt><dd>${e(p.obs)||'Nenhuma'}</dd><dt>Cliente</dt><dd>${e(p.cliente)}</dd><dt>Contato</dt><dd>${e(p.contato)}</dd><dt>Protocolo</dt><dd><a href="/pedido/${p.protocolo}">${p.protocolo}</a></dd></dl></section><section>
${c?`<h2>Certificado</h2><img class="qr" src="/qr/${c.codigo}.svg" alt="QR code do certificado"><p class="cod">${mostraCod(c.codigo)}</p><div class="linha"><a class="bt" href="/c/${c.codigo}">Ver página pública</a><a class="bt claro" href="/painel/etiqueta/${c.codigo}">Imprimir etiqueta</a><a class="bt claro" href="/qr/${c.codigo}.svg" download="qr-${c.codigo}.svg">Baixar QR</a></div><p style="margin-top:20px">${e(c.parecer)}</p><form method="post" action="/painel/p/${id}/cancelar" data-confirma="${c.cancelado?'Reativar este certificado?':'Cancelar este certificado? A página pública vai avisar que ele não vale mais.'}"><button class="bt claro">${c.cancelado?'Reativar certificado':'Cancelar certificado'}</button></form>`
:`<h2>Sua decisão</h2><form id="dec" method="post" action="/painel/p/${id}/decidir" data-confirma="Emitir o certificado com este resultado?"><label>Nome no certificado<input name="produto" required maxlength="120" value="${e(p.produto)}"></label><label>Marca<input name="marca" required maxlength="60" value="${e(p.marca)}"></label><fieldset><legend>Resultado</legend><label class="opc"><input type="radio" name="resultado" value="autentica" required>Autêntica</label><label class="opc"><input type="radio" name="resultado" value="nao_autentica">Não autêntica</label></fieldset><label>Parecer <small>(aparece na página pública)</small><textarea name="parecer" rows="5" maxlength="1500" placeholder="O que você conferiu e o que encontrou"></textarea></label><button class="bt">Emitir certificado</button></form>`}</section></div></div>`);
}
function ajustes(q,r,msg='',ruim=false){pagina(q,r,'Ajustes',`<div class="larg miolo estreito"><h1>Ajustes</h1>${msg?`<p class="aviso ${ruim?'erro':'bom'}" role="status">${msg}</p>`:''}<form method="post" action="/painel/ajustes"><label>Nome do negócio<input name="nome" required maxlength="40" value="${e(ajuste('nome','auth'))}"></label><label>Endereço do site <small>(vai dentro dos QR codes)</small><input name="url" type="url" placeholder="https://seudominio.com.br" value="${e(ajuste('url'))}"></label><label>Contato no rodapé<input name="contato" maxlength="120" value="${e(ajuste('contato'))}"></label><button class="bt">Salvar ajustes</button></form><h2 style="margin-top:44px">Trocar senha</h2><form method="post" action="/painel/senha"><label>Senha atual<input type="password" name="atual" required autocomplete="current-password"></label><label>Nova senha <small>(10 caracteres ou mais)</small><input type="password" name="nova" required minlength="10" autocomplete="new-password"></label><button class="bt">Trocar senha</button></form><form method="post" action="/painel/sair" style="margin-top:44px"><button class="bt claro">Sair do painel</button></form></div>`,ruim?400:200)}
function novaSessao(q,r,para){const b=crypto.randomBytes(32).toString('base64url');roda('INSERT INTO sessoes VALUES(?,?)',sha(b),Date.now()+7*864e5);vai(r,para,{'set-cookie':`s=${b}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800${seguro(q)?'; Secure':''}`})}

async function rota(q,r){
  const u=new URL(q.url,'http://x'),p=u.pathname,G=q.method==='GET'||q.method==='HEAD',P=q.method==='POST';let m;
  if(!G&&!P)throw new Erro(405,'Método não aceito.');
  if(P){let o;try{o=new URL(q.headers.origin).host}catch{}if(o!==q.headers.host)throw new Erro(403,'Envio recusado: origem diferente do site.')}
  if(G){
    if(p==='/')return inicio(q,r);if(p==='/enviar')return enviar(q,r);
    if(m=/^\/(estilo\.css|app\.js|geist\.woff2)$/.exec(p))return manda(r,200,{css:'text/css',js:'text/javascript',woff2:'font/woff2'}[m[1].split('.')[1]],fs.readFileSync(path.join(__dirname,'publico',m[1])),{'cache-control':'max-age=3600'});
    if(p==='/verificar')return vai(r,'/c/'+((u.searchParams.get('codigo')||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,20)||'0'));
    if(m=/^\/pedido\/([0-9A-F]{16})$/.exec(p))return pedido(q,r,m[1]);
    if(m=/^\/c\/([A-Z0-9]{1,20})$/.exec(p))return certificado(q,r,m[1]);
    if(m=/^\/c\/([A-F0-9]{12})\/foto\/([1-8])$/.exec(p)){const c=um('SELECT c.fotos,p.protocolo FROM certificados c JOIN pedidos p ON p.id=c.pedido WHERE codigo=?',m[1]);if(!c?.fotos.split(',').includes(m[2]))throw new Erro(404,'Foto não encontrada.');return foto(r,c.protocolo,m[2],'public, max-age=86400')}
    if(m=/^\/qr\/([A-F0-9]{12})\.svg$/.exec(p)){if(!um('SELECT 1 FROM certificados WHERE codigo=?',m[1]))throw new Erro(404,'Código não encontrado.');return manda(r,200,'image/svg+xml',qr(baseURL(q)+'/c/'+m[1]),{'cache-control':'no-store'})}
  }
  if(P&&p==='/api/pedidos')return criar(q,r);
  if(P&&p==='/painel/entrar'){const s=new URLSearchParams(await corpo(q,1e4)).get('senha')||'';if(excedeu('login'+ip(q),8,9e5))return entrar(q,r,'Muitas tentativas. Espere 15 minutos.');if(!confere(s))return entrar(q,r,'Senha incorreta.');tentativas.delete('login'+ip(q));return novaSessao(q,r,'/painel')}
  if(p==='/painel'||p.startsWith('/painel/')){
    if(!logado(q))return G?entrar(q,r):vai(r,'/painel');
    if(G){
      if(p==='/painel')return lista(q,r,u.searchParams.get('f'));if(p==='/painel/ajustes')return ajustes(q,r);
      if(m=/^\/painel\/p\/(\d+)$/.exec(p))return analise(q,r,+m[1]);
      if(m=/^\/painel\/foto\/(\d+)\/([1-8])$/.exec(p)){const x=um('SELECT protocolo FROM pedidos WHERE id=?',+m[1]);if(!x)throw new Erro(404,'Foto não encontrada.');return foto(r,x.protocolo,m[2],'private, max-age=3600')}
      if(m=/^\/painel\/etiqueta\/([A-F0-9]{12})$/.exec(p)){const c=um('SELECT * FROM certificados WHERE codigo=?',m[1]);if(!c)throw new Erro(404,'Código não encontrado.');return pagina(q,r,'Etiqueta',`<div class="larg"><div class="etiqueta"><h3>${e(ajuste('nome','auth'))}</h3><img src="/qr/${c.codigo}.svg" alt="QR code"><p><b>${e(c.produto)}</b></p><p>Aponte a câmera para ver o resultado</p><p class="cod">${mostraCod(c.codigo)}</p></div><p class="naoimprime" style="margin:0 auto 40px;text-align:center"><button class="bt" id="imprimir">Imprimir</button></p></div>`)}
    }else{
      const f=new URLSearchParams(await corpo(q,2e4));
      if(p==='/painel/sair'){roda('DELETE FROM sessoes WHERE hash=?',sha(biscoito(q)));return vai(r,'/',{'set-cookie':'s=; Path=/; Max-Age=0'})}
      if(p==='/painel/ajustes'){let url=limpa(f.get('url'),200);if(url)try{const x=new URL(url);if(!/^https?:$/.test(x.protocol))throw 0;url=x.origin}catch{return ajustes(q,r,'Endereço do site inválido.',true)}grava('nome',limpa(f.get('nome'),40)||'auth');grava('url',url);grava('contato',limpa(f.get('contato'),120));return ajustes(q,r,'Ajustes salvos.')}
      if(p==='/painel/senha'){if((f.get('nova')||'').length<10)return ajustes(q,r,'A nova senha precisa de 10 caracteres ou mais.',true);if(!confere(f.get('atual')||''))return ajustes(q,r,'A senha atual não confere.',true);grava('senha',cifra(f.get('nova')));roda('DELETE FROM sessoes');return novaSessao(q,r,'/painel/ajustes')}
      if(m=/^\/painel\/p\/(\d+)\/(decidir|cancelar)$/.exec(p)){
        const x=um('SELECT * FROM pedidos WHERE id=?',+m[1]);if(!x)throw new Erro(404,'Pedido não encontrado.');
        if(m[2]==='cancelar')roda('UPDATE certificados SET cancelado=CASE WHEN cancelado IS NULL THEN ? END WHERE pedido=?',Date.now(),x.id);
        else{const res=f.get('resultado'),prod=limpa(f.get('produto'),120),marca=limpa(f.get('marca'),60);if(!['autentica','nao_autentica'].includes(res)||!prod||!marca)throw new Erro(400,'Escolha o resultado e preencha nome e marca.');
          const ft=f.getAll('foto').filter(k=>x.fotos.split(',').includes(k));if(!ft.length)throw new Erro(400,'Escolha pelo menos uma foto para a página pública. O comprador precisa dela para comparar.');
          roda('INSERT OR IGNORE INTO certificados(codigo,pedido,emitido,produto,marca,resultado,parecer,fotos) VALUES(?,?,?,?,?,?,?,?)',crypto.randomBytes(6).toString('hex').toUpperCase(),x.id,Date.now(),prod,marca,res,limpa(f.get('parecer'),1500),ft.join(','))}
        return vai(r,'/painel/p/'+x.id)}
    }
  }
  throw new Erro(404,'Página não encontrada.');
}
http.createServer((q,r)=>{
  r.setHeader('content-security-policy',"default-src 'self';style-src 'self' 'unsafe-inline';img-src 'self' data: blob:;frame-ancestors 'none';form-action 'self';base-uri 'none'");
  r.setHeader('x-content-type-options','nosniff');r.setHeader('referrer-policy','same-origin');
  rota(q,r).catch(x=>{const s=x.status||500;if(s===500)console.error(x);const t=s===500?'Algo deu errado. Tente de novo.':x.message;if(r.headersSent)return r.end();
    q.url.startsWith('/api/')?manda(r,s,'application/json',JSON.stringify({erro:t})):pagina(q,r,'Aviso',`<div class="larg miolo"><h1>${e(t)}</h1><a class="bt" href="/">Ir para o início</a></div>`,s)});
}).listen(PORTA,()=>console.log(`Site no ar: http://localhost:${PORTA}\nPainel:     http://localhost:${PORTA}/painel`));
