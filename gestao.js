const $ = id => document.getElementById(id);
const cents = v => Math.round(Number(v||0)*100);
const money = c => (c/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const safe = v => String(v??"").replace(/[&<>"']/g,c=>`&#${c.charCodeAt(0)};`);
const key = d => d.toLocaleDateString("en-CA"); // AAAA-MM-DD local
const saleDay = s => key(s.createdAt?.toDate?.()||new Date());
export const STOCK = "Compra de mercadoria";

// Totais de um intervalo de datas (inclusive)
function summary(sales,expenses,from,to){
  const inRange=d=>d>=from&&d<=to;
  let revenue=0,cost=0,noCost=0,out=0,opex=0;
  sales.filter(s=>inRange(saleDay(s))).forEach(s=>{
    revenue+=cents(s.amount);
    if(!s.items?.length||s.items.some(i=>!i.cost))noCost++;
    (s.items||[]).forEach(i=>cost+=cents(i.cost)*i.qty);
  });
  expenses.filter(e=>inRange(e.date)).forEach(e=>{out+=cents(e.amount);if(e.category!==STOCK)opex+=cents(e.amount)});
  const profit=revenue-cost-opex; // mercadoria já entra como custo na venda
  return {revenue,profit,margin:revenue?profit/revenue*100:0,out,noCost};
}

export function renderGestao({sales,expenses,products}){
  const now=new Date(), y=now.getFullYear(), m=now.getMonth();
  const lastDay=new Date(y,m,0).getDate();
  const from=key(new Date(y,m,1));
  const cur=summary(sales,expenses,from,key(now));
  const prev=summary(sales,expenses,key(new Date(y,m-1,1)),key(new Date(y,m-1,Math.min(now.getDate(),lastDay))));
  const change=(a,b,lowerIsBetter)=>{
    if(!b)return "<small>Sem base de comparação</small>";
    const p=(a-b)/Math.abs(b)*100, good=lowerIsBetter?p<=0:p>=0;
    return `<small class="${good?"up":"down"}">${p>=0?"▲":"▼"} ${Math.abs(p).toFixed(1).replace(".",",")}% vs. mês anterior</small>`;
  };
  const card=(t,v,c)=>`<article class="stat-card"><div class="stat-top"><span>${t}</span></div><strong>${v}</strong>${c}</article>`;
  const points=(cur.margin-prev.margin).toFixed(1).replace(".",",");
  $("monthStats").innerHTML=
    card("Faturamento do mês",money(cur.revenue),change(cur.revenue,prev.revenue))+
    card("Lucro estimado",money(cur.profit),change(cur.profit,prev.profit))+
    card("Margem de lucro",cur.margin.toFixed(1).replace(".",",")+"%",prev.revenue?`<small class="${cur.margin>=prev.margin?"up":"down"}">${points} pontos vs. mês anterior</small>`:"<small>Sem base de comparação</small>")+
    card("Saídas do mês",money(cur.out),change(cur.out,prev.out,true));
  $("costWarning").textContent=cur.noCost?`${cur.noCost} venda(s) do mês sem custo completo: o lucro pode estar acima do real.`:"";

  const sold={};
  sales.filter(s=>saleDay(s)>=from).forEach(s=>(s.items||[]).forEach(i=>{sold[i.name]=(sold[i.name]||0)+i.qty}));
  const top=Object.entries(sold).sort((a,b)=>b[1]-a[1]).slice(0,5), max=top[0]?.[1];
  $("topProducts").innerHTML=top.map(([n,q])=>`<div class="top-row"><span>${safe(n)}</span><b>${q} un.</b><i style="width:${q/max*100}%"></i></div>`).join("")||'<div class="empty">As vendas do PDV aparecem aqui.</div>';

  const all=sales.filter(s=>s.status!=="Pendente").reduce((a,s)=>a+cents(s.amount),0);
  const out=expenses.reduce((a,e)=>a+cents(e.amount),0);
  $("financeIn").textContent=money(all);
  $("financeOut").textContent=money(out);
  $("financeBalance").textContent=money(all-out);
  $("expenseTable").innerHTML=[...expenses].sort((a,b)=>b.date.localeCompare(a.date)).map(e=>`<tr><td>${e.date.split("-").reverse().join("/")}</td><td>${safe(e.description)}</td><td>${safe(e.category)}</td><td>${safe(e.payment)}</td><td>${money(cents(e.amount))}</td><td><button class="action-btn delete" data-delete="expenses" data-id="${e.id}">Excluir</button></td></tr>`).join("")||'<tr><td colspan="6" class="empty">Nenhuma saída registrada.</td></tr>';

  const stockCost=products.reduce((a,p)=>a+cents(p.cost)*p.stock,0), stockSale=products.reduce((a,p)=>a+cents(p.price)*p.stock,0);
  $("stockValue").textContent=`Estoque a preço de custo: ${money(stockCost)}. A preço de venda: ${money(stockSale)}.`;
}

export const margin = p => p.cost&&p.price ? ((p.price-p.cost)/p.price*100).toFixed(1).replace(".",",")+"%" : "—";
