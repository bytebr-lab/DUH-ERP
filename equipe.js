import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, createUserWithEmailAndPassword, deleteUser, signOut, sendPasswordResetEmail } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { collection, doc, getDoc, getDocs, setDoc, updateDoc, query, where } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const $ = id => document.getElementById(id);
const safe = v => String(v??"").replace(/[&<>"']/g,c=>`&#${c.charCodeAt(0)};`);

// Perfil de quem entrou. Sem cadastro = dono da loja (primeiro acesso).
export async function loadProfile(db,user){
  const ref=doc(db,"memberships",user.uid), snap=await getDoc(ref);
  if(snap.exists())return snap.data();
  const data={storeId:user.uid,role:"admin",active:true,owner:true,name:user.displayName||"Administrador",email:user.email};
  await setDoc(ref,data);return data;
}

export function initEquipe({auth,db,getProfile,toast}){
  let members=[], second;
  async function load(){
    if(getProfile()?.role!=="admin"){$("teamList").innerHTML="";return}
    const snap=await getDocs(query(collection(db,"memberships"),where("storeId","==",getProfile().storeId)));
    members=snap.docs.map(d=>({id:d.id,...d.data()}));
    const btn=(a,id,l)=>`<button type="button" class="action-btn" data-team="${a}" data-id="${id}">${l}</button>`;
    $("teamList").innerHTML=members.map(m=>`<div class="pdv-line"><span>${safe(m.name)} · ${safe(m.email)}<br><small>${m.owner?"Proprietário":m.role==="admin"?"Administrador":"Colaborador"}${m.active?"":" · desativado"}</small></span><span>${m.owner||m.id===auth.currentUser.uid?"":btn("role",m.id,m.role==="admin"?"Tornar colaborador":"Tornar administrador")+btn("active",m.id,m.active?"Desativar":"Reativar")+btn("reset",m.id,"Enviar link de senha")}</span></div>`).join("");
  }
  $("teamForm").addEventListener("submit",async e=>{
    e.preventDefault();const f=e.target.elements, b=e.submitter;b.disabled=true;
    const email=f.email.value.trim();
    try{
      // app secundário: cria o acesso sem desconectar o administrador
      second??=getAuth(initializeApp(firebaseConfig,"cadastro"));
      const {user}=await createUserWithEmailAndPassword(second,email,f.password.value);
      try{await setDoc(doc(db,"memberships",user.uid),{storeId:getProfile().storeId,role:f.role.value,active:true,name:f.name.value.trim(),email})}
      catch(err){await deleteUser(user);throw err}
      await signOut(second);e.target.reset();toast("Perfil criado.");await load();
    }catch(err){toast(err.code==="auth/email-already-in-use"?"Este e-mail já tem cadastro.":"Não foi possível criar o perfil.")}
    finally{b.disabled=false}
  });
  $("teamList").addEventListener("click",async e=>{
    const b=e.target.closest("[data-team]");if(!b)return;
    const m=members.find(x=>x.id===b.dataset.id), action=b.dataset.team;
    try{
      if(action==="reset"){await sendPasswordResetEmail(auth,m.email);toast("Link enviado.");return}
      if(!confirm(`Confirmar alteração no perfil de ${m.name}?`))return;
      await updateDoc(doc(db,"memberships",m.id),action==="role"?{role:m.role==="admin"?"colaborador":"admin"}:{active:!m.active});
      await load();toast("Perfil atualizado.");
    }catch{toast("Não foi possível alterar o perfil.")}
  });
  return {load};
}
