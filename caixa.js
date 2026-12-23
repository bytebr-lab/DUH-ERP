import { doc, runTransaction, updateDoc, arrayUnion } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

import { store } from "./config.js";
const $ = id => document.getElementById(id);
const cents = v => Math.round(Number(v||0)*100);
const money = c => (c/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const safe = v => String(v??"").replace(/[&<>"']/g,c=>`&#${c.charCodeAt(0)};`);
const when = d => new Date(d).toLocaleString("pt-BR",{dateStyle:"short",timeStyle:"short"});
const row = (a,b) => `<div class="pdv-line"><span>${a}</span><b>${b}</b></div>`;

export function initCaixa({getState,userCollection,getDb,reload,toast}){
  const current = () => doc(userCollection("cashSessions"),"atual");
  let busy=false, receivingId=null, editingAt=null;
  const btn=(action,id,label)=>`<button type="button" class="action-btn${action.includes("del")?" delete":""}" data-cash="${action}" data-id="${id}">${label}</button>`;
  const stopEdit=()=>{editingAt=null;$("moveForm").reset();$("moveSubmit").textContent="Registrar";$("moveCancel").classList.add("hidden")};
  const changeMoves=change=>runTransaction(getDb(),async tx=>{
    const snap=await tx.get(current());
    if(!snap.exists())throw new Error("O caixa já foi fechado.");
    tx.update(current(),{moves:change(snap.data().moves||[])});
  });

  function totals(s){
    const {sales,expenses}=getState();
    const by={Dinheiro:0,Pix:0,"Débito":0,"Crédito":0,"Não informado":0};
    let pending=0,count=0;
    sales.forEach(v=>{
      if(v.status==="Pendente"){if(v.sessionId===s.sid)pending+=cents(v.amount);return}
      if((v.receiptSessionId||v.sessionId)!==s.sid)return;
      (v.payments||[{method:v.payment,amount:v.amount}]).forEach(x=>by[x.method in by?x.method:"Não informado"]+=cents(x.amount));count++;
    });
    const sum=type=>(s.moves||[]).filter(m=>m.type===type).reduce((a,m)=>a+cents(m.amount),0);
    const supply=sum("Suprimento"), withdraw=sum("Sangria");
    const paid=expenses.filter(e=>e.sessionId===s.sid).reduce((a,e)=>a+cents(e.amount),0);
    return {by,pending,count,supply,withdraw,paid,expected:cents(s.float)+by.Dinheiro+supply-withdraw-paid};
  }
  const report = (s,t) => row("Aberto em",when(s.openedAt))+row("Fundo de troco",money(cents(s.float)))+row("Recebimentos",t.count)+
    Object.entries(t.by).map(([k,v])=>row(k,money(v))).join("")+row("Fiado pendente",money(t.pending))+
    row("Suprimentos",money(t.supply))+row("Sangrias",money(t.withdraw))+row("Saídas em dinheiro",money(t.paid))+
    row("Esperado na gaveta",money(t.expected));

  function render(){
    const {session:s,history}=getState();
    $("cashOpenBox").classList.toggle("hidden",!!s);
    $("cashRunning").classList.toggle("hidden",!s);
    $("cashSummary").innerHTML=s?report(s,totals(s)):"";
    $("cashMoves").innerHTML=(s?.moves||[]).map(m=>row(`${m.type}: ${safe(m.reason)}`,money(cents(m.amount))+" "+btn("edit-move",m.at,"Editar")+btn("del-move",m.at,"Excluir"))).join("");
    $("cashHistory").innerHTML=history.map(h=>`<tr><td>${when(h.openedAt)}</td><td>${when(h.closedAt)}</td><td>${money(h.expected)}</td><td>${money(h.counted)}</td><td>${money(h.counted-h.expected)}</td><td>${btn("edit",h.sid,"Editar")}${btn("reopen",h.sid,"Reabrir")}${btn("del",h.sid,"Excluir")}</td></tr>`).join("")||'<tr><td colspan="6" class="empty">Nenhum caixa fechado.</td></tr>';
  }
  async function run(task,ok){
    if(busy)return false;busy=true;
    try{await task();await reload();toast(ok);return true}
    catch(err){toast(err.code?"Não foi possível salvar. Verifique a conexão.":err.message);await reload().catch(()=>{});return false}
    finally{busy=false}
  }
  $("openForm").addEventListener("submit",async e=>{e.preventDefault();
    const float=Number(e.target.elements.float.value);
    if(await run(()=>runTransaction(getDb(),async tx=>{
      if((await tx.get(current())).exists())throw new Error("O caixa já está aberto.");
      tx.set(current(),{sid:doc(userCollection("cashSessions")).id,float,openedAt:Date.now(),moves:[]});
    }),"Caixa aberto."))e.target.reset();
  });
  $("moveForm").addEventListener("submit",async e=>{e.preventDefault();
    const f=e.target.elements, amount=Number(f.amount.value), type=f.type.value, reason=f.reason.value.trim();
    const s=getState().session;if(!s)return;
    const old=(s.moves||[]).find(m=>m.at===editingAt);
    // gaveta sem o lançamento que está sendo editado
    const drawer=totals({...s,moves:(s.moves||[]).filter(m=>m.at!==editingAt)}).expected;
    if(type==="Sangria"&&cents(amount)>drawer){toast("Sangria maior que o dinheiro na gaveta.");return}
    const task=old
      ?()=>changeMoves(list=>list.map(m=>m.at===old.at?{type,amount,reason,at:old.at}:m))
      :()=>updateDoc(current(),{moves:arrayUnion({type,amount,reason,at:Date.now()})});
    if(await run(task,old?"Movimentação atualizada.":`${type} registrado(a).`))stopEdit();
  });
  $("moveCancel").addEventListener("click",stopEdit);
  document.addEventListener("click",async e=>{
    const b=e.target.closest("[data-cash]");if(!b)return;
    const {cash:action,id}=b.dataset, {session,history}=getState();
    if(action==="edit-move"){
      const m=session?.moves.find(x=>String(x.at)===id);if(!m)return;
      const f=$("moveForm").elements;f.type.value=m.type;f.amount.value=m.amount;f.reason.value=m.reason;
      editingAt=m.at;$("moveSubmit").textContent="Salvar alteração";$("moveCancel").classList.remove("hidden");f.amount.focus();
    }else if(action==="del-move"){
      if(confirm("Excluir esta movimentação?")&&await run(()=>changeMoves(list=>list.filter(m=>String(m.at)!==id)),"Movimentação excluída."))stopEdit();
    }else{
      const h=history.find(x=>x.sid===id);if(!h)return;
      const ref=doc(userCollection("cashSessions"),id);
      if(action==="edit"){
        const text=prompt("Valor contado correto (R$):",(h.counted/100).toFixed(2).replace(".",","));
        if(text===null)return;
        const value=Number(text.trim().replace(/\.(?=\d{3},)/g,"").replace(",","."));
        if(!text.trim()||!(value>=0)){toast("Valor inválido.");return}
        await run(()=>updateDoc(ref,{counted:cents(value)}),"Fechamento atualizado.");
      }else if(action==="del"){
        if(confirm("Excluir este fechamento do histórico? As vendas e saídas não são apagadas."))await run(()=>runTransaction(getDb(),async tx=>{tx.delete(ref)}),"Fechamento excluído.");
      }else if(confirm("Reabrir este caixa para corrigir? Depois feche novamente.")){
        await run(()=>runTransaction(getDb(),async tx=>{
          const [open,old]=await Promise.all([tx.get(current()),tx.get(ref)]);
          if(open.exists())throw new Error("Feche o caixa atual antes de reabrir outro.");
          if(!old.exists())throw new Error("Este fechamento não existe mais.");
          const {closedAt,expected,counted,...data}=old.data();
          tx.set(current(),data);tx.delete(ref);
        }),"Caixa reaberto.");
      }
    }
  });
  $("closeForm").addEventListener("submit",async e=>{e.preventDefault();
    const counted=cents(e.target.elements.counted.value);
    await reload();
    const s=getState().session;if(!s)return;
    const t=totals(s), diff=counted-t.expected;
    const result=diff===0?"Caixa conferido":diff>0?`Sobra de ${money(diff)}`:`Falta de ${money(-diff)}`;
    if(!confirm(`${result}. Fechar o caixa?`))return;
    const html=report(s,t)+row("Contado",money(counted))+row("Resultado",result);
    if(await run(()=>runTransaction(getDb(),async tx=>{
      const snap=await tx.get(current());
      if(snap.data()?.sid!==s.sid)throw new Error("Este caixa já foi fechado.");
      tx.set(doc(userCollection("cashSessions"),s.sid),{...snap.data(),closedAt:Date.now(),expected:t.expected,counted});
      tx.delete(current());
    }),"Caixa fechado.")){
      e.target.reset();
      $("receipt").innerHTML=`<h3>${safe(store.name)}</h3><p>Fechamento ${when(Date.now())}</p><hr>${html}`;
      window.print();
    }
  });
  // Baixa de fiado
  document.addEventListener("click",e=>{const b=e.target.closest("[data-receive]");if(!b)return;
    if(!getState().session){toast("Abra o caixa para receber.");return}
    receivingId=b.dataset.receive;$("receiveModal").classList.add("open");
  });
  $("receiveForm").addEventListener("submit",async e=>{e.preventDefault();
    const payment=e.target.elements.payment.value;
    if(await run(()=>runTransaction(getDb(),async tx=>{
      const ref=doc(userCollection("sales"),receivingId);
      const [cash,sale]=await Promise.all([tx.get(current()),tx.get(ref)]);
      if(!cash.exists())throw new Error("Abra o caixa para receber.");
      if(sale.data()?.status!=="Pendente")throw new Error("Esta venda já foi baixada.");
      tx.update(ref,{status:"Concluída",payment,paidAt:Date.now(),receiptSessionId:cash.data().sid});
    }),"Pagamento recebido."))$("receiveModal").classList.remove("open");
  });
  return {render};
}
