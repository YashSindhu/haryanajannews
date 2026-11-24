(() => {
const cfg=window.HJN_CONFIG||{};
const configured=cfg.supabaseUrl&&cfg.supabaseAnonKey&&!cfg.supabaseUrl.includes("YOUR_")&&!cfg.supabaseAnonKey.includes("YOUR_");
const sb=configured?window.supabase.createClient(cfg.supabaseUrl,cfg.supabaseAnonKey):null;
let lang="hi",activeCategory="All",stories=[],editing=null;
const $=id=>document.getElementById(id);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const dateFmt=d=>new Date(d).toLocaleDateString(lang==="hi"?"hi-IN":"en-IN",{day:"numeric",month:"short",year:"numeric"});
const title=s=>lang==="hi"?(s.title_hi||s.title_en):(s.title_en||s.title_hi);
const summary=s=>lang==="hi"?(s.summary_hi||s.summary_en):(s.summary_en||s.summary_hi);
const body=s=>lang==="hi"?(s.body_hi||s.body_en):(s.body_en||s.body_hi);
function toast(msg){$("toast").textContent=msg;$("toast").classList.add("show");setTimeout(()=>$("toast").classList.remove("show"),2600)}
function show(id){$(id).classList.remove("hidden")}function hide(id){$(id).classList.add("hidden")}
function setLang(){document.documentElement.lang=lang;$("langBtn").textContent=lang==="hi"?"EN":"हिंदी";document.querySelectorAll("[data-hi][data-en]").forEach(el=>el.innerHTML=el.dataset[lang]);render()}
function render(){
 const q=$("searchInput").value.trim().toLowerCase();
 const list=stories.filter(s=>(activeCategory==="All"||s.category===activeCategory)&&(!q||[s.title_hi,s.title_en,s.summary_hi,s.summary_en].join(" ").toLowerCase().includes(q)));
 $("newsGrid").innerHTML=list.map(s=>`<article class="news-card" data-id="${s.id}"><div class="news-image">${s.image_url?`<img src="${esc(s.image_url)}" alt="">`:'<div class="no-image">▤</div>'}</div><div class="news-meta"><span class="tag">${esc(s.category)}</span><span>${dateFmt(s.published_at||s.created_at)}</span>${s.is_breaking?'<span class="tag">BREAKING</span>':""}</div><h3>${esc(title(s))}</h3><p>${esc(summary(s)||"")}</p><div class="read-more">${lang==="hi"?"पूरी खबर पढ़ें →":"READ FULL STORY →"}</div></article>`).join("");
 $("emptyState").classList.toggle("hidden",list.length>0);$("status").textContent=list.length?`${list.length} ${lang==="hi"?"खबरें":"stories"}`:"";
 document.querySelectorAll(".news-card").forEach(el=>el.addEventListener("click",()=>openArticle(el.dataset.id)));
 const breaking=stories.find(s=>s.is_breaking);$("breakingText").textContent=breaking?title(breaking):(lang==="hi"?"Haryana Jan News में आपका स्वागत है — ताज़ा खबरों के लिए जुड़े रहें।":"Welcome to Haryana Jan News — stay tuned for the latest updates.");
}
async function loadStories(){
 if(!sb){$("status").textContent="Setup required: add your Supabase URL and anon key in config.js, then follow README.";return}
 const {data,error}=await sb.from("news").select("*").eq("status","published").order("published_at",{ascending:false});
 if(error){$("status").textContent="Could not load news. Check Supabase setup and table policies.";console.error(error);return}
 stories=data||[];render();
}
function openArticle(id){const s=stories.find(x=>x.id===id);if(!s)return;$("articleContent").innerHTML=`<p class="eyebrow">${esc(s.category)} · ${dateFmt(s.published_at||s.created_at)}</p><h1>${esc(title(s))}</h1><p class="article-summary">${esc(summary(s))}</p>${s.image_url?`<img src="${esc(s.image_url)}" alt="">`:""}<div class="article-body">${esc(body(s)||"")}</div>`;show("articleModal")}
function openLogin(){show("loginModal");$("loginError").textContent=""}
function resetForm(){$("storyForm").reset();$("storyId").value="";$("isPublished").checked=true;editing=null;$("saveMessage").textContent=""}
function switchTab(tab){document.querySelectorAll(".tab").forEach(b=>b.classList.toggle("active",b.dataset.tab===tab));$("manageTab").classList.toggle("hidden",tab!=="manage");$("writeTab").classList.toggle("hidden",tab!=="write");if(tab==="write"&&!editing)resetForm()}
async function refreshAdmin(){
 const {data,error}=await sb.from("news").select("*").order("created_at",{ascending:false});
 if(error){toast("Unable to load newsroom");return}
 $("adminStories").innerHTML=(data||[]).map(s=>`<div class="admin-row"><div><strong>${esc(s.title_hi||s.title_en)}</strong><small>${esc(s.category)} · ${s.status} · ${dateFmt(s.created_at)}</small></div><div class="row-actions"><button data-edit="${s.id}">Edit</button><button data-toggle="${s.id}">${s.status==="published"?"Unpublish":"Publish"}</button><button class="delete" data-delete="${s.id}">Delete</button></div></div>`).join("")||'<p class="muted">No stories yet. Write your first story.</p>';
 $("adminStories").querySelectorAll("[data-edit]").forEach(b=>b.onclick=()=>editStory(data.find(s=>s.id===b.dataset.edit)));
 $("adminStories").querySelectorAll("[data-toggle]").forEach(b=>b.onclick=()=>toggleStory(data.find(s=>s.id===b.dataset.toggle)));
 $("adminStories").querySelectorAll("[data-delete]").forEach(b=>b.onclick=()=>deleteStory(b.dataset.delete));
}
function editStory(s){editing=s;$("storyId").value=s.id;$("titleHi").value=s.title_hi||"";$("titleEn").value=s.title_en||"";$("summaryHi").value=s.summary_hi||"";$("summaryEn").value=s.summary_en||"";$("bodyHi").value=s.body_hi||"";$("bodyEn").value=s.body_en||"";$("category").value=s.category;$("isBreaking").checked=s.is_breaking;$("isPublished").checked=s.status==="published";switchTab("write")}
async function toggleStory(s){const status=s.status==="published"?"draft":"published";const {error}=await sb.from("news").update({status,published_at:status==="published"?new Date().toISOString():null}).eq("id",s.id);if(error)toast(error.message);else{toast("Story updated");await refreshAdmin();await loadStories()}}
async function deleteStory(id){if(!confirm("Delete this story permanently?"))return;const {error}=await sb.from("news").delete().eq("id",id);if(error)toast(error.message);else{toast("Story deleted");await refreshAdmin();await loadStories()}}
$("storyForm").addEventListener("submit",async e=>{
 e.preventDefault();if(!sb)return;
 const id=$("storyId").value;let imageUrl=editing?.image_url||null;const file=$("imageFile").files[0];
 if(file){if(file.size>5*1024*1024){$("saveMessage").textContent="Image must be under 5 MB.";return}
 const ext=(file.name.split(".").pop()||"jpg").toLowerCase().replace(/[^a-z0-9]/g,"");const path=`${crypto.randomUUID()}.${ext}`;
 const up=await sb.storage.from("news-images").upload(path,file,{upsert:false});if(up.error){$("saveMessage").textContent="Image upload failed: "+up.error.message;return}
 imageUrl=sb.storage.from("news-images").getPublicUrl(path).data.publicUrl;
 }
 const status=$("isPublished").checked?"published":"draft";
 const payload={title_hi:$("titleHi").value.trim(),title_en:$("titleEn").value.trim(),summary_hi:$("summaryHi").value.trim(),summary_en:$("summaryEn").value.trim(),body_hi:$("bodyHi").value.trim(),body_en:$("bodyEn").value.trim(),category:$("category").value,image_url:imageUrl,is_breaking:$("isBreaking").checked,status,published_at:status==="published"?new Date().toISOString():null};
 const res=id?await sb.from("news").update(payload).eq("id",id):await sb.from("news").insert(payload);
 if(res.error){$("saveMessage").textContent=res.error.message;return}
 toast("Story saved");resetForm();switchTab("manage");await refreshAdmin();await loadStories();
});
$("loginForm").addEventListener("submit",async e=>{e.preventDefault();if(!sb)return;const {error}=await sb.auth.signInWithPassword({email:$("loginEmail").value,password:$("loginPassword").value});if(error){$("loginError").textContent=error.message;return}hide("loginModal");show("editorModal");await refreshAdmin()});
$("logoutBtn").onclick=async()=>{await sb.auth.signOut();hide("editorModal");toast("Logged out")};
$("adminOpen").onclick=$("footerAdmin").onclick=openLogin;
$("langBtn").onclick=()=>{lang=lang==="hi"?"en":"hi";setLang()};
$("searchInput").oninput=render;
document.querySelectorAll(".chip").forEach(b=>b.onclick=()=>{activeCategory=b.dataset.cat;document.querySelectorAll(".chip").forEach(x=>x.classList.toggle("active",x===b));render()});
document.querySelectorAll("[data-close]").forEach(b=>b.onclick=()=>hide(b.dataset.close));
["loginModal","editorModal","articleModal"].forEach(id=>$(id).addEventListener("click",e=>{if(e.target.id===id)hide(id)}));
document.querySelectorAll(".tab").forEach(b=>b.onclick=()=>switchTab(b.dataset.tab));
$("cancelEdit").onclick=()=>{resetForm();switchTab("manage")};
$("todayDate").textContent=new Date().toLocaleDateString("en-IN",{weekday:"short",day:"numeric",month:"short",year:"numeric"});$("year").textContent=new Date().getFullYear();
$("mobileMenu").onclick=()=>document.querySelector(".nav nav").classList.toggle("mobile-show");
if(!configured){$("status").textContent="Website preview ready. Connect Supabase to publish and manage real news.";stories=[{id:"demo1",title_hi:"हरियाणा जन न्यूज़ में आपका स्वागत है",title_en:"Welcome to Haryana Jan News",summary_hi:"आपका अपना डिजिटल न्यूज़ पोर्टल तैयार है। Admin setup के बाद आप अपनी खबरें प्रकाशित कर सकते हैं।",summary_en:"Your digital news portal is ready. Connect the admin backend to start publishing.",body_hi:"यह एक डेमो स्टोरी है। इसे हटाकर अपनी खबर प्रकाशित करें।",body_en:"This is a demo story. Replace it with your first report.",category:"Haryana",created_at:new Date().toISOString(),is_breaking:true}];render()}
else loadStories();
})();