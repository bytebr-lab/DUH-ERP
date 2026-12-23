import { updateProfile, updatePassword, verifyBeforeUpdateEmail, reauthenticateWithCredential, EmailAuthProvider, sendPasswordResetEmail, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { doc, getDoc, setDoc } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const $ = id => document.getElementById(id);
export const store = {name:"DUH Multimarcas",document:"",phone:"",address:"",message:"",payment:"Dinheiro",width:"80",autoPrint:"não",maxDiscount:"",minStock:"5"};
const defaults = {...store};
const errors = {"auth/invalid-credential":"Senha atual incorreta.","auth/wrong-password":"Senha atual incorreta.","auth/weak-password":"Senha muito fraca.","auth/email-already-in-use":"Este e-mail já está em uso.","auth/too-many-requests":"Muitas tentativas. Aguarde um pouco."};

export function initConfig({auth,db,toast}){
  let storeId;
  const ref = () => doc(db,"users",storeId,"settings","store");
  const submit=(id,task,ok)=>$(id).addEventListener("submit",async e=>{
    e.preventDefault();const b=e.submitter;b.disabled=true;
    try{await task(e.target.elements,e.target);toast(ok)}
    catch(err){toast(errors[err.code]||(err.code?"Não foi possível salvar. Tente novamente.":err.message))}
    finally{b.disabled=false}
  });
  const reauth=password=>reauthenticateWithCredential(auth.currentUser,EmailAuthProvider.credential(auth.currentUser.email,password));
  const showName=()=>{const u=auth.currentUser;$("userAvatar").textContent=(u.displayName||u.email)[0].toUpperCase()};

  onAuthStateChanged(auth,user=>{
    Object.assign(store,defaults);
    ["storeForm","profileForm","passwordForm","emailForm"].forEach(i=>$(i).reset());
    if(!user)return;
    $("profileForm").elements.name.value=user.displayName||"";
    $("currentEmail").textContent=user.email;showName();
  });
  const showTab=tab=>{
    document.querySelectorAll("[data-tab]").forEach(x=>x.classList.toggle("hidden",x.dataset.tab!==tab));
    document.querySelectorAll("[data-tab-btn]").forEach(b=>b.classList.toggle("active",b.dataset.tabBtn===tab));
  };
  document.querySelectorAll("[data-tab-btn]").forEach(b=>b.addEventListener("click",()=>showTab(b.dataset.tabBtn)));
  async function load(id){
    storeId=id;Object.assign(store,defaults,(await getDoc(ref())).data());
    Object.entries(store).forEach(([k,v])=>{const f=$("storeForm").elements[k];if(f)f.value=v});
    $("pdvPayment").value=store.payment;
    showTab(document.body.classList.contains("staff")?"perfil":"loja");
  }
  submit("storeForm",async f=>{
    const data=Object.fromEntries(Object.keys(defaults).map(k=>[k,f[k].value.trim()]));
    await setDoc(ref(),data);Object.assign(store,data);$("pdvPayment").value=store.payment;
  },"Dados da loja salvos.");
  submit("profileForm",async f=>{await updateProfile(auth.currentUser,{displayName:f.name.value.trim()});showName()},"Perfil atualizado.");
  submit("passwordForm",async(f,form)=>{
    if(f.next.value!==f.confirm.value)throw new Error("As senhas não conferem.");
    await reauth(f.current.value);await updatePassword(auth.currentUser,f.next.value);form.reset();
  },"Senha alterada.");
  submit("emailForm",async(f,form)=>{
    await reauth(f.password.value);await verifyBeforeUpdateEmail(auth.currentUser,f.email.value.trim());form.reset();
  },"Confirme pelo link enviado ao novo e-mail.");
  $("forgotBtn").addEventListener("click",async()=>{
    const email=$("loginEmail").value.trim();
    if(!email){$("loginError").textContent="Digite seu e-mail para recuperar a senha.";return}
    try{await sendPasswordResetEmail(auth,email);$("loginError").textContent="Se o e-mail estiver cadastrado, você receberá o link. Veja também o spam."}
    catch{$("loginError").textContent="Não foi possível enviar. Confira o e-mail e tente de novo."}
  });
  return {load};
}
