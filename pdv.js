import { collection, doc, runTransaction, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

import { store } from "./config.js";
const $ = id => document.getElementById(id);
const money = c => (c/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const cents = v => Math.round(Number(v||0)*100);
const safe = v => String(v??"").replace(/[&<>"']/g,c=>`&#${c.charCodeAt(0)};`);

export function initPdv({getState,userCollection,getDb,reload,toast}){
  const cart = new Map(); // id -> quantidade
  let busy=false, lastSale=null;
  const find = id => getState().products.find(p=>p.id===id);
  const totals = () => {
    let sub=0; cart.forEach((q,id)=>sub+=cents(find(id)?.price)*q);
    const discount=Math.min(Math.max(cents($("pdvDiscount").value),0),sub);
    return {sub,discount,total:sub-discount};
  };
  const matches = () => {
    const t=$("pdvSearch").value.trim().toLowerCase();
    return getState().products.filter(p=>`${p.name} ${p.category} ${p.code||""}`.toLowerCase().includes(t));
  };
  function add(id,delta=1){
    const p=find(id); if(!p||busy)return;
    const q=(cart.get(id)||0)+delta;
    if(q>Number(p.stock)){toast("Estoque insuficiente.");return}
    q>0?cart.set(id,q):cart.delete(id);
    render();
  }
  function render(){
    cart.forEach((q,id)=>{const p=find(id);if(!p||Number(p.stock)<1)cart.delete(id);else if(q>p.stock)cart.set(id,Number(p.stock))});
    $("pdvProducts").innerHTML=matches().map(p=>`<button type="button" class="pdv-product" data-add="${p.id}" ${p.stock<1?"disabled":""}><b>${safe(p.name)}</b><small>${safe(p.category)} · ${p.stock} un.</small><strong>${money(cents(p.price))}</strong></button>`).join("")||'<div class="empty">Nenhum produto. Cadastre em Produtos ou mude a busca.</div>';
    $("pdvCart").innerHTML=[...cart].map(([id,q])=>{const p=find(id);return `<div class="cart-row"><div><b>${safe(p.name)}</b><small>${money(cents(p.price))} × ${q} = ${money(cents(p.price)*q)}</small></div><div class="qty"><button type="button" data-qty="-1" data-id="${id}" aria-label="Diminuir">−</button><span>${q}</span><button type="button" data-qty="1" data-id="${id}" aria-label="Aumentar">+</button></div></div>`}).join("")||'<div class="empty">Toque em um produto para começar.</div>';
    const sel=$("pdvCustomer"), current=sel.value;
    sel.innerHTML='<option value="">Consumidor final</option>'+getState().customers.map(c=>`<option value="${c.id}">${safe(c.name)}</option>`).join("");
    sel.value=current; if(sel.selectedIndex<0)sel.value="";
    update();
  }
  function update(){
    const {sub,total}=totals(), cash=$("pdvPayment").value==="Dinheiro";
    $("pdvSubtotal").textContent=money(sub);
    $("pdvTotal").textContent=money(total);
    const split=$("pdvSplit").checked, first=split?cents($("pdvFirstAmount").value):0, second=split?Math.max(total-first,0):0;
    document.querySelectorAll(".split-only").forEach(x=>x.classList.toggle("hidden",!split));
    document.querySelectorAll("[data-split]").forEach(b=>b.classList.toggle("active",(b.dataset.split==="1")===split));
    $("pdvMethodLabel").textContent=split?"1ª forma de pagamento":"Forma de pagamento";
    $("pdvRest").textContent=money(second);
    const cashPart=(cash?total-second:0)+(split&&$("pdvSecond").value==="Dinheiro"?second:0);
    const hasCash=cash||(split&&$("pdvSecond").value==="Dinheiro");
    $("pdvCashBox").classList.toggle("hidden",!hasCash);
    const diff=cents($("pdvReceived").value)-cashPart;
    $("pdvChange").textContent=hasCash&&$("pdvReceived").value?(diff>=0?`Troco: ${money(diff)}`:`Faltam ${money(-diff)}`):"";
    $("pdvFinish").disabled=busy||!cart.size||!getState().session;
    $("pdvClosed").classList.toggle("hidden",!!getState().session);
  }
  function clear(){cart.clear();["pdvDiscount","pdvReceived","pdvSearch","pdvCustomer","pdvFirstAmount"].forEach(i=>$(i).value="");$("pdvSplit").checked=false;$("pdvPayment").value=store.payment;render()}

  async function finish(){
    if(busy||!cart.size)return;
    const {sub,discount,total}=totals(), payment=$("pdvPayment").value;
    const customer=getState().customers.find(c=>c.id===$("pdvCustomer").value);
    if(payment==="Fiado"&&!customer){toast("Selecione o cliente para vender fiado.");return}
    const split=$("pdvSplit").checked, method=$("pdvSecond").value, second=split?total-cents($("pdvFirstAmount").value):0;
    if(split){
      if(payment==="Fiado"||payment===method){toast("Escolha duas formas diferentes, sem fiado.");return}
      if(second<=0||second>=total){toast("Informe na 1ª parte um valor maior que zero e menor que o total.");return}
    }
    const parts=[{method:payment,cents:total-second},...(split?[{method,cents:second}]:[])];
    const cashPart=parts.filter(x=>x.method==="Dinheiro").reduce((a,x)=>a+x.cents,0);
    const tendered=cashPart&&$("pdvReceived").value?cents($("pdvReceived").value):cashPart;
    if(tendered<cashPart){toast("Valor em dinheiro menor que o necessário.");return}
    const received=total-cashPart+tendered, label=parts.map(x=>x.method).join(" + ");
    const payments=parts.map(x=>({method:x.method,amount:x.cents/100}));
    if(document.body.classList.contains("staff")&&store.maxDiscount!==""&&discount>sub*Number(store.maxDiscount)/100){toast(`Desconto máximo para colaborador: ${store.maxDiscount}%.`);return}
    busy=true;update();
    try{
      const db=getDb(), products=userCollection("products"), ref=doc(userCollection("sales"));
      let sale;
      await runTransaction(db,async tx=>{
        const cash=await tx.get(doc(userCollection("cashSessions"),"atual"));
        if(!cash.exists())throw new Error("Abra o caixa antes de vender.");
        const rows=[...cart].map(([id,qty])=>({ref:doc(products,id),id,qty}));
        const snaps=await Promise.all(rows.map(r=>tx.get(r.ref)));
        const items=rows.map((r,i)=>{
          const p=snaps[i].data();
          if(!p||Number(p.stock)<r.qty)throw new Error(`Estoque insuficiente: ${p?.name||"produto removido"}`);
          if(cents(p.price)!==cents(find(r.id).price))throw new Error(`O preço de ${p.name} mudou. Confira o total.`);
          return {productId:r.id,name:p.name,qty:r.qty,price:Number(p.price),cost:Number(p.cost||0)};
        });
        rows.forEach((r,i)=>tx.update(r.ref,{stock:Number(snaps[i].data().stock)-r.qty}));
        sale={origin:"PDV",sessionId:cash.data().sid,customerId:customer?.id||"",customerName:customer?.name||"Consumidor final",
          description:items.map(i=>`${i.qty}× ${i.name}`).join(", "),items,subtotal:sub/100,discount:discount/100,
          amount:total/100,payment:label,...(payment==="Fiado"?{}:{payments}),received:received/100,change:(received-total)/100,
          status:payment==="Fiado"?"Pendente":"Concluída"};
        tx.set(ref,{...sale,createdAt:serverTimestamp()});
      });
      lastSale={...sale,date:new Date()};
      $("pdvPrint").classList.remove("hidden");
      clear();toast("Venda finalizada.");
      if(store.autoPrint==="sim")print();
      await reload();
    }catch(err){
      toast(err.message.startsWith("Abra")||err.message.startsWith("Estoque")||err.message.startsWith("O preço")?err.message:"Não foi possível finalizar. Verifique a conexão.");
      await reload().catch(()=>{});
    }finally{busy=false;update()}
  }
  function print(){
    const s=lastSale;if(!s)return;
    const line=(a,b)=>`<p><span>${a}</span><span>${b}</span></p>`;
    $("receipt").innerHTML=`<h3>${safe(store.name)}</h3><p>${safe([store.document,store.phone].filter(Boolean).join(" · "))}</p><p>${safe(store.address)}</p><p>${s.date.toLocaleString("pt-BR")}</p><p>${safe(s.customerName)}</p><hr>`+
      s.items.map(i=>line(`${i.qty}× ${safe(i.name)}`,money(cents(i.price)*i.qty))).join("")+"<hr>"+
      line("Desconto",money(cents(s.discount)))+line("<b>Total</b>",`<b>${money(cents(s.amount))}</b>`)+
      (s.payments?s.payments.map(x=>line(x.method,money(cents(x.amount)))).join(""):line(s.payment,money(cents(s.amount))))+line("Troco",money(cents(s.change)))+"<p>${safe(store.message)}</p><p>Documento sem valor fiscal</p>";
    $("receipt").style.width=store.width==="58"?"48mm":"72mm";
    window.print();
  }

  $("pdvProducts").addEventListener("click",e=>{const b=e.target.closest("[data-add]");if(b)add(b.dataset.add)});
  $("pdvCart").addEventListener("click",e=>{const b=e.target.closest("[data-qty]");if(b)add(b.dataset.id,Number(b.dataset.qty))});
  $("pdvSearch").addEventListener("input",render);
  $("pdvSearch").addEventListener("keydown",e=>{ // Enter / leitor de código de barras
    if(e.key!=="Enter")return;e.preventDefault();
    const t=e.target.value.trim();if(!t)return;
    const list=matches(), hit=list.find(p=>p.code===t)||(list.length===1?list[0]:null);
    if(hit){e.target.value="";add(hit.id);render()}else toast(list.length?"Toque no produto desejado.":"Produto não encontrado.");
  });
  ["pdvDiscount","pdvReceived","pdvPayment","pdvSplit","pdvSecond","pdvFirstAmount"].forEach(i=>$(i).addEventListener("input",update));
  $("pdvFinish").addEventListener("click",finish);
  document.querySelectorAll("[data-split]").forEach(b=>b.addEventListener("click",()=>{$("pdvSplit").checked=b.dataset.split==="1";update()}));
  $("pdvClear").addEventListener("click",()=>{if(!busy&&(!cart.size||confirm("Cancelar esta venda?")))clear()});
  $("pdvPrint").addEventListener("click",print);
  document.addEventListener("keydown",e=>{
    if(!$("page-pdv").classList.contains("active")||$("app").classList.contains("hidden"))return;
    if(e.key==="F2"){e.preventDefault();$("pdvSearch").focus()}
    if(e.key==="F4"){e.preventDefault();finish()}
  });
  return {render,reset(){lastSale=null;$("pdvPrint").classList.add("hidden");clear()}};
}
