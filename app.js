import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, collection, addDoc, getDocs, deleteDoc, doc, query, orderBy, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";
import { initPdv } from "./pdv.js";
import { initCaixa } from "./caixa.js";
import { initConfig, store } from "./config.js";
import { initEquipe, loadProfile } from "./equipe.js";
import { renderGestao, margin } from "./gestao.js";
import { updateDoc } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { runTransaction } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const configured = firebaseConfig.apiKey !== "SUA_API_KEY" && firebaseConfig.projectId !== "SEU_PROJECT_ID";
let auth, db, currentUser, profile, config, equipe;
const staffPages=["pdv","caixa","sales","customers","config"];
let products = [], customers = [], sales = [], expenses = [], session = null, history = [];
const $ = id => document.getElementById(id);
const money = n => Number(n || 0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const dateFmt = value => { const d = value?.toDate ? value.toDate() : new Date(value || Date.now()); return d.toLocaleDateString("pt-BR"); };
const safe = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

const localDate = (date = new Date()) => {
  const d = date instanceof Date ? date : new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
};
const csvCell = value => {
  let v = String(value ?? "");
  if (/^[=+@\- \t\r]/.test(v)) v = "'" + v;
  return `"${v.replaceAll('"','""')}"`;
};
const exportCsv = (filename, headers, rows) => {
  const csv = [headers, ...rows].map(row => row.map(csvCell).join(";")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\ufeff"+csv], {type:"text/csv;charset=utf-8"}));
  const a = document.createElement("a"); a.href=url; a.download=filename; a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1500);
};

let toastTimer;
function toast(msg){const el=$("toast");el.textContent=msg;el.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove("show"),3200)}
function showPage(page){if(profile?.role!=="admin"&&!staffPages.includes(page))return;document.querySelectorAll(".page").forEach(p=>p.classList.remove("active"));$("page-"+page).classList.add("active");document.querySelectorAll(".nav-item").forEach(b=>b.classList.toggle("active",b.dataset.page===page));$("pageCrumb").textContent=document.querySelector(`[data-page="${page}"]`).textContent.trim();$("sidebar").classList.remove("open")}
function openModal(id){$(id).classList.add("open")}
function closeModal(el){el.classList.remove("open")}
function userCollection(name){return collection(db,"users",profile.storeId,name)}
async function loadData(){
  const [p,c,s,x,k]=await Promise.all([getDocs(userCollection("products")),getDocs(userCollection("customers")),getDocs(query(userCollection("sales"),orderBy("createdAt","desc"))),getDocs(userCollection("expenses")),getDocs(userCollection("cashSessions"))]);
  session=k.docs.find(d=>d.id==="atual")?.data()||null;history=k.docs.filter(d=>d.id!=="atual").map(d=>d.data()).sort((a,b)=>b.closedAt-a.closedAt);
  expenses=x.docs.map(d=>({id:d.id,...d.data()}));
  products=p.docs.map(d=>({id:d.id,...d.data()}));customers=c.docs.map(d=>({id:d.id,...d.data()}));sales=s.docs.map(d=>({id:d.id,...d.data()}));renderAll();
}
async function addRecord(name,data){await addDoc(userCollection(name),{...data,createdAt:serverTimestamp()});await loadData();toast("Registro salvo com sucesso!")}
async function removeRecord(name,id){if(!confirm("Deseja realmente excluir este registro?"))return;const ref=doc(db,"users",profile.storeId,name,id);
  if(name==="sales"){ // estorna o estoque das vendas do PDV
    await runTransaction(db,async tx=>{
      const items=(await tx.get(ref)).data()?.items||[];
      const refs=items.map(i=>doc(userCollection("products"),i.productId));
      const snaps=await Promise.all(refs.map(r=>tx.get(r)));
      snaps.forEach((s,n)=>{if(s.exists())tx.update(refs[n],{stock:Number(s.data().stock)+items[n].qty})});
      tx.delete(ref);
    });
  }else await deleteDoc(ref);await loadData();toast("Registro excluído.")}
function renderAll(){
  pdv.render();caixa.render();renderGestao({sales,expenses,products});
  $("statSales").textContent=sales.length;$("statRevenue").textContent=money(sales.reduce((a,s)=>a+Number(s.amount||0),0));$("statProducts").textContent=products.length;$("statCustomers").textContent=customers.length;
  $("recentSales").innerHTML=sales.slice(0,5).map(s=>`<tr><td>${safe(s.customerName)}</td><td>${dateFmt(s.createdAt)}</td><td>${money(s.amount)}</td><td><span class="status ${s.status==="Pendente"?"pending":""}">${safe(s.status)}</span></td></tr>`).join("")||'<tr><td colspan="4" class="empty">Nenhuma venda registrada.</td></tr>';
  const low=products.filter(p=>Number(p.stock)<=Number(p.min??5));$("lowStockList").innerHTML=low.map(p=>`<div class="stock-row"><div><b>${safe(p.name)}</b><small>${safe(p.category)}</small></div><span class="stock-number">${p.stock} un.</span></div>`).join("")||'<div class="empty">Tudo certo por aqui.</div>';
  const ps=$("productSearch").value.toLowerCase();const filteredP=products.filter(p=>(p.name+" "+p.category).toLowerCase().includes(ps));$("productCount").textContent=`${filteredP.length} produtos`;
  $("productsTable").innerHTML=filteredP.map(p=>`<tr><td><b>${safe(p.name)}</b></td><td>${safe(p.category)}</td><td>${p.cost?money(p.cost):"—"}</td><td>${money(p.price)}</td><td>${margin(p)}</td><td>${p.stock} un.</td><td><button class="action-btn" data-edit="${p.id}">Editar</button><button class="action-btn delete" data-delete="products" data-id="${p.id}">Excluir</button></td></tr>`).join("")||'<tr><td colspan="7" class="empty">Nenhum produto encontrado.</td></tr>';
  const cs=$("customerSearch").value.toLowerCase();const filteredC=customers.filter(c=>(c.name+" "+c.email+" "+c.phone).toLowerCase().includes(cs));$("customerCount").textContent=`${filteredC.length} clientes`;
  $("customersTable").innerHTML=filteredC.map(c=>`<tr><td><b>${safe(c.name)}</b></td><td>${safe(c.phone||"—")}</td><td>${safe(c.email||"—")}</td><td>${dateFmt(c.createdAt)}</td><td><button class="action-btn delete" data-delete="customers" data-id="${c.id}">Excluir</button></td></tr>`).join("")||'<tr><td colspan="5" class="empty">Nenhum cliente encontrado.</td></tr>';
  const ss=$("saleSearch").value.toLowerCase();const filteredS=sales.filter(s=>(s.customerName+" "+s.description).toLowerCase().includes(ss));$("saleCount").textContent=`${filteredS.length} vendas`;
  $("salesTable").innerHTML=filteredS.map(s=>`<tr><td>${safe(s.customerName)}</td><td>${dateFmt(s.createdAt)}</td><td>${safe(s.description)}</td><td>${money(s.amount)}</td><td><span class="status ${s.status==="Pendente"?"pending":""}">${safe(s.status)}</span></td><td>${s.status==="Pendente"?`<button class="action-btn" data-receive="${s.id}">Receber</button>`:""}<button class="action-btn delete" data-delete="sales" data-id="${s.id}">Excluir</button></td></tr>`).join("")||'<tr><td colspan="6" class="empty">Nenhuma venda encontrada.</td></tr>';
  
  $("financeTable").innerHTML=sales.map(s=>`<tr><td>${dateFmt(s.createdAt)}</td><td>${safe(s.description)}</td><td>${safe(s.customerName)}</td><td>${money(s.amount)}</td><td><span class="status ${s.status==="Pendente"?"pending":""}">${safe(s.status)}</span></td></tr>`).join("")||'<tr><td colspan="5" class="empty">Sem movimentações.</td></tr>';
  $("averageTicket").textContent=money(sales.length?sales.reduce((a,s)=>a+Number(s.amount||0),0)/sales.length:0);$("stockTotal").textContent=products.reduce((a,p)=>a+Number(p.stock||0),0);$("criticalStock").textContent=products.filter(p=>Number(p.stock)<=Number(p.min??5)).length;$("activeCustomers").textContent=customers.length;
  $("saleCustomer").innerHTML=customers.map(c=>`<option value="${c.id}">${safe(c.name)}</option>`).join("")||'<option value="">Cadastre um cliente primeiro</option>';
}
async function startApp(user){
  try{
    profile=await loadProfile(db,user);
    if(!profile.active){await signOut(auth);$("loginError").textContent="Seu acesso foi desativado.";return}
  }catch{await signOut(auth);$("loginError").textContent="Não foi possível carregar seu perfil. Verifique a conexão e as regras do Firestore.";return}
  currentUser=user;const isAdmin=profile.role==="admin";
  document.body.classList.toggle("staff",!isAdmin);
  $("loginScreen").classList.add("hidden");$("app").classList.remove("hidden");
  $("userAvatar").textContent=(user.displayName||profile.name||user.email)[0].toUpperCase();
  showPage(isAdmin?"dashboard":"pdv");
  await Promise.all([loadData(),config.load(profile.storeId),equipe.load()]).catch(()=>toast("Erro ao carregar os dados."));
}
const caixa=initCaixa({getState:()=>({sales,expenses,session,history}),userCollection,getDb:()=>db,reload:loadData,toast});
document.querySelector('[data-open="expenseModal"]').addEventListener("click",()=>{$("expenseForm").elements.date.value=localDate()});
$("expenseForm").addEventListener("submit",async e=>{e.preventDefault();const f=new FormData(e.target),b=e.submitter;b.disabled=true;try{await addRecord("expenses",{description:f.get("description").trim(),category:f.get("category"),payment:f.get("payment"),amount:Number(f.get("amount")),date:f.get("date"),sessionId:f.get("payment")==="Dinheiro"&&session&&f.get("date")>=localDate(new Date(session.openedAt))?session.sid:""});e.target.reset();closeModal($("expenseModal"))}catch{toast("Erro ao salvar a saída.")}finally{b.disabled=false}});
let editingId=null;
function productForm(p){ // p = produto em edição; vazio = novo
  editingId=p?.id||null;const f=$("productForm");f.reset();
  if(p)["name","category","price","stock","code","cost","min"].forEach(k=>f.elements[k].value=p[k]??"");
  if(!p)f.elements.min.value=store.minStock;
  f.querySelector("h2").textContent=p?"Editar produto":"Novo produto";
}
document.querySelector('[data-open="productModal"]').addEventListener("click",()=>productForm());
document.addEventListener("click",e=>{const b=e.target.closest("[data-edit]");if(!b)return;const p=products.find(x=>x.id===b.dataset.edit);if(p){productForm(p);openModal("productModal")}});
$("backupBtn").addEventListener("click",()=>{
  const payload={app:"DUH Multimarcas ERP",version:"11.0.0",exportedAt:new Date().toISOString(),storeId:profile?.storeId||null,schemaVersion:11,settings:{...store},products,customers,sales,expenses,history,
    counts:{products:products.length,customers:customers.length,sales:sales.length,expenses:expenses.length,closedCashSessions:history.length}};
  const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:"application/json"}));
  const link=document.createElement("a");link.href=url;link.download=`backup-duh-v11-${localDate()}.json`;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);toast("Backup v11 gerado.");
});
const pdv=initPdv({getState:()=>({products,customers,session}),userCollection,getDb:()=>db,reload:loadData,toast});
if(!configured){$("loginError").textContent="Configure primeiro as credenciais em firebase-config.js."; $("loginForm").addEventListener("submit",e=>{e.preventDefault();$("loginError").textContent="Firebase ainda não configurado. Consulte o README."})}
else{const app=initializeApp(firebaseConfig);auth=getAuth(app);db=getFirestore(app);queueMicrotask(()=>{config=initConfig({auth,db,toast});equipe=initEquipe({auth,db,getProfile:()=>profile,toast})});onAuthStateChanged(auth,user=>{if(user)startApp(user);else{currentUser=null;pdv.reset();$("app").classList.add("hidden");$("loginScreen").classList.remove("hidden")}});$("loginForm").addEventListener("submit",async e=>{e.preventDefault();$("loginError").textContent="";try{await signInWithEmailAndPassword(auth,$("loginEmail").value,$("loginPassword").value)}catch(err){$("loginError").textContent="Não foi possível entrar. Verifique e-mail e senha."}});$("logoutBtn").addEventListener("click",()=>signOut(auth))}
$("todayLabel").textContent=new Date().toLocaleDateString("pt-BR",{weekday:"short",day:"2-digit",month:"short",year:"numeric"});
document.querySelectorAll("[data-page]").forEach(b=>b.addEventListener("click",()=>showPage(b.dataset.page)));
document.querySelectorAll("[data-goto]").forEach(b=>b.addEventListener("click",()=>showPage(b.dataset.goto)));
document.querySelectorAll("[data-open]").forEach(b=>b.addEventListener("click",()=>openModal(b.dataset.open)));
document.querySelectorAll(".close-modal").forEach(b=>b.addEventListener("click",()=>closeModal(b.closest(".modal-backdrop"))));
document.querySelectorAll(".modal-backdrop").forEach(b=>b.addEventListener("click",e=>{if(e.target===b)closeModal(b)}));
$("mobileMenu").addEventListener("click",()=>$("sidebar").classList.toggle("open"));
["productSearch","customerSearch","saleSearch"].forEach(id=>$(id).addEventListener("input",renderAll));
document.addEventListener("click",e=>{const b=e.target.closest("[data-delete]");if(b&&currentUser)removeRecord(b.dataset.delete,b.dataset.id).catch(()=>toast("Erro ao excluir registro."))});
$("productForm").addEventListener("submit",async e=>{e.preventDefault();const f=new FormData(e.target);try{const data={name:f.get("name").trim(),category:f.get("category").trim(),code:f.get("code").trim(),cost:Number(f.get("cost")),min:Number(f.get("min")||5),price:Number(f.get("price")),stock:Number(f.get("stock"))};if(editingId){await updateDoc(doc(userCollection("products"),editingId),data);await loadData();toast("Produto atualizado.")}else await addRecord("products",data);e.target.reset();closeModal($("productModal"))}catch{toast("Erro ao salvar produto.")}});
$("customerForm").addEventListener("submit",async e=>{e.preventDefault();const f=new FormData(e.target);try{await addRecord("customers",{name:f.get("name").trim(),phone:f.get("phone").trim(),email:f.get("email").trim()});e.target.reset();closeModal($("customerModal"))}catch{toast("Erro ao salvar cliente.")}});
$("saleForm").addEventListener("submit",async e=>{e.preventDefault();const f=new FormData(e.target);const customer=customers.find(c=>c.id===f.get("customerId"));if(!customer){toast("Cadastre um cliente primeiro.");return}try{await addRecord("sales",{customerId:customer.id,customerName:customer.name,description:f.get("description").trim(),amount:Number(f.get("amount")),status:f.get("status"),payment:f.get("payment"),sessionId:session?.sid||""});e.target.reset();closeModal($("saleModal"))}catch{toast("Erro ao registrar venda.")}});

/* Busca geral: localiza registros e leva diretamente à tela correspondente. */
const globalSearch=$("globalSearch"), globalResults=$("globalSearchResults");
function runGlobalSearch(){
  const term=globalSearch.value.trim().toLocaleLowerCase("pt-BR");
  if(!term){globalResults.classList.add("hidden");globalResults.innerHTML="";return}
  const found=[];
  products.filter(p=>`${p.name} ${p.category||""} ${p.code||""}`.toLocaleLowerCase("pt-BR").includes(term)).slice(0,5)
    .forEach(p=>found.push({page:"products",title:p.name,detail:`${p.category||"Produto"} · ${p.stock} un. · ${money(p.price)}`,kind:"Produto",query:p.name}));
  customers.filter(c=>`${c.name} ${c.phone||""} ${c.email||""}`.toLocaleLowerCase("pt-BR").includes(term)).slice(0,5)
    .forEach(c=>found.push({page:"customers",title:c.name,detail:[c.phone,c.email].filter(Boolean).join(" · ")||"Cliente cadastrado",kind:"Cliente",query:c.name}));
  sales.filter(s=>`${s.customerName||""} ${s.description||""}`.toLocaleLowerCase("pt-BR").includes(term)).slice(0,5)
    .forEach(s=>found.push({page:"sales",title:s.customerName||"Venda",detail:`${s.description||"Venda"} · ${money(s.amount)} · ${s.status||""}`,kind:"Venda",query:s.customerName||s.description}));
  globalResults.innerHTML=found.length?found.slice(0,10).map((r,i)=>`<button type="button" data-global-index="${i}"><span><b>${safe(r.title)}</b><small>${safe(r.detail)}</small></span><span class="search-kind">${r.kind}</span></button>`).join(""):'<div class="global-search-empty">Nenhum resultado encontrado.</div>';
  globalResults.classList.remove("hidden");globalResults._items=found.slice(0,10);
}
globalSearch.addEventListener("input",runGlobalSearch);
globalResults.addEventListener("click",e=>{
  const b=e.target.closest("[data-global-index]");if(!b)return;
  const item=globalResults._items?.[Number(b.dataset.globalIndex)];if(!item)return;
  showPage(item.page);
  const target={products:"productSearch",customers:"customerSearch",sales:"saleSearch"}[item.page];
  $(target).value=item.query;renderAll();globalResults.classList.add("hidden");globalSearch.value="";globalSearch.blur();
});
document.addEventListener("click",e=>{if(!e.target.closest(".global-search-wrap"))globalResults.classList.add("hidden")});
document.addEventListener("keydown",e=>{
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"){e.preventDefault();globalSearch.focus();globalSearch.select();return}
  if(document.activeElement===globalSearch&&e.key==="ArrowDown"){
    const first=globalResults.querySelector("[data-global-index]");
    if(first){e.preventDefault();first.focus()}
  }
  if(e.key==="Escape"){globalResults.classList.add("hidden");if(document.activeElement===globalSearch)globalSearch.blur()}
});

$("exportCsv").addEventListener("click",()=>exportCsv("relatorio-vendas-duh.csv",
  ["Cliente","Data","Descrição","Valor","Status","Pagamento"],
  sales.map(s=>[s.customerName,dateFmt(s.createdAt),s.description,s.amount,s.status,s.payment||"—"])));
const exportProducts=$("exportProductsCsv");
if(exportProducts)exportProducts.addEventListener("click",()=>exportCsv("produtos-duh.csv",
  ["Produto","Categoria","Código","Custo","Preço","Estoque","Estoque mínimo"],
  products.map(p=>[p.name,p.category,p.code||"",p.cost||0,p.price,p.stock,p.min??5])));
const exportCustomers=$("exportCustomersCsv");
if(exportCustomers)exportCustomers.addEventListener("click",()=>exportCsv("clientes-duh.csv",
  ["Nome","Telefone","E-mail","Cadastro"],customers.map(c=>[c.name,c.phone||"",c.email||"",dateFmt(c.createdAt)])));
