// Reduz as fotos no próprio aparelho antes de enviar (também remove a localização gravada nelas).
const form=document.getElementById('envio');
if(form){
  const fotos={},msg=document.getElementById('msg');
  const avisa=t=>{msg.textContent=t;msg.hidden=!t;if(t)msg.scrollIntoView({block:'center'})};
  async function reduz(arq){
    const url=URL.createObjectURL(arq);
    try{
      const im=new Image();im.src=url;await im.decode();
      const k=Math.min(1,2000/Math.max(im.naturalWidth,im.naturalHeight)),c=document.createElement('canvas');
      c.width=Math.max(1,Math.round(im.naturalWidth*k));c.height=Math.max(1,Math.round(im.naturalHeight*k));
      const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(im,0,0,c.width,c.height);
      return c.toDataURL('image/jpeg',.86);
    }finally{URL.revokeObjectURL(url)}
  }
  let ocupadas=0;
  form.querySelectorAll('input[type=file]').forEach(i=>i.addEventListener('change',async()=>{
    const arq=i.files[0];if(!arq)return;avisa('');ocupadas++;
    try{
      const d=await reduz(arq),lab=i.closest('label');fotos[i.dataset.slot]=d;
      lab.querySelector('img')?.remove();const im=new Image();im.src=d;im.alt='';lab.prepend(im);lab.classList.add('tem');
    }catch{avisa('Não consegui abrir essa foto. Tente uma em JPG ou PNG.')}
    finally{ocupadas--;i.value=''}
  }));
  form.addEventListener('submit',async e=>{
    e.preventDefault();avisa('');
    if(ocupadas)return avisa('Aguarde as fotos terminarem de carregar.');
    const falta=[...form.querySelectorAll('[data-obrig]')].filter(i=>!fotos[i.dataset.slot]).map(i=>i.dataset.nome);
    if(falta.length)return avisa('Faltam estas fotos: '+falta.join(', ')+'.');
    const b=form.querySelector('button');b.disabled=true;b.textContent='Enviando fotos…';
    try{
      const dados=Object.fromEntries(new FormData(form));dados.fotos=fotos;
      const r=await fetch('/api/pedidos',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(dados)});
      const j=await r.json();if(!r.ok)throw new Error(j.erro);
      location.href='/pedido/'+j.protocolo;
    }catch(err){avisa(err instanceof TypeError?'Sem conexão. Suas fotos continuam aqui, tente de novo.':err.message||'Não foi possível enviar.');b.disabled=false;b.textContent='Enviar para análise'}
  });
}
document.getElementById('imprimir')?.addEventListener('click',()=>print());
document.querySelectorAll('[data-confirma]').forEach(f=>f.addEventListener('submit',e=>{if(!confirm(f.dataset.confirma))e.preventDefault()}));
