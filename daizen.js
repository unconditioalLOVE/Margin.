/* Private English Daizen review transfer. No content is shipped with the public app. */
const DAIZEN_URL='https://english-review-mori.fancybasil16384.chatgpt.site';
const DAIZEN_PENDING='margin-daizen-pending-v1';
function normalizeDaizen(raw){
 if(!raw||raw.version!==1||raw.source!=='english-daizen'||!Array.isArray(raw.marks)||!Array.isArray(raw.bookmarks)||!Array.isArray(raw.items))return null;
 const valid=id=>typeof id==='string'&&/^[A-Za-z0-9_-]+\/\d+(?:\/example\/\d+)?$/.test(id)&&id.length<=100;
 const marks=[...new Set(raw.marks.filter(valid))].slice(0,2500),bookmarks=[...new Set(raw.bookmarks.filter(valid))].slice(0,5);
 const ids=new Set([...marks,...bookmarks]),map=new Map();
 for(const x of raw.items.slice(0,2500)){if(!x||!ids.has(x.id)||map.has(x.id))continue;const limit=(v,n)=>typeof v==='string'?v.slice(0,n):'';map.set(x.id,{id:x.id,label:limit(x.label,220)||x.id,example:limit(x.example,700),meaning:limit(x.meaning,1000)})}
 const items=[...ids].map(id=>map.get(id)||{id,label:id,example:'',meaning:''});
 return{version:1,source:'english-daizen',exportedAt:typeof raw.exportedAt==='string'&&Number.isFinite(Date.parse(raw.exportedAt))?raw.exportedAt:new Date().toISOString(),marks,bookmarks,items,hideJapanese:raw.hideJapanese!==false};
}
function refreshDaizenButton(){const b=$('englishReviewBtn');if(!b)return;const d=state.englishDaizen;b.textContent=d&&d.marks.length+d.bookmarks.length?'英語大全 · '+d.marks.length+'★ / '+d.bookmarks.length+'🔖':'英語大全'}
function openDaizenSite(id=''){const url=DAIZEN_URL+(id?'/#daizen-item='+encodeURIComponent(id):'/');window.open(url,'_blank','noopener,noreferrer')}
function openDaizenDialog(initial='marks'){
 const d=state.englishDaizen,wrap=E('div','daizen-review'),counts=E('p','muted',d?'★ '+d.marks.length+'件　🔖 '+d.bookmarks.length+'/5':'英語大全のマーク・しおりをここで復習できます。');
 const action=E('div','row');action.append(btn('英語大全を開く',()=>openDaizenSite(),'primary'));
 const file=E('input');file.type='file';file.accept='.json,application/json';file.hidden=true;
 action.append(btn('JSONを取り込む',()=>file.click(),'quiet'),file);file.onchange=async()=>{try{if(!file.files?.[0])return;if(file.files[0].size>2500000)throw new Error('ファイルが大きすぎます。');const raw=normalizeDaizen(JSON.parse(await file.files[0].text()));if(!raw)throw new Error('英語大全のJSONではありません。');applyDaizen(raw,true)}catch(e){notify(e.message||'取り込めませんでした。')}};
 wrap.append(counts,action);
 if(!d){wrap.append(E('p','field-note','英語大全を開き、上部の「Marginに引き継ぐ」を押すだけで、マーク・しおり・和訳設定を保存できます。'));dialog('英語大全',wrap);return}
 wrap.append(E('p','field-note','英語大全からの引き継ぎ：'+new Date(d.exportedAt).toLocaleString('ja-JP')+' ／ '+(account?'アカウント保存':'この端末内に保存')));
 const filters=E('div','row daizen-filters'),search=E('input');search.type='search';search.placeholder='マークした語句・例文を検索';search.setAttribute('aria-label','英語大全を検索');let mode=initial,marked=btn('★ マーク '+d.marks.length,()=>{mode='marks';render()}),booked=btn('🔖 しおり '+d.bookmarks.length,()=>{mode='bookmarks';render()});filters.append(marked,booked);const list=E('div','daizen-list');wrap.append(filters,search,list);
 const index=new Map(d.items.map(x=>[x.id,x]));
 function render(){
  marked.classList.toggle('on',mode==='marks');booked.classList.toggle('on',mode==='bookmarks');list.replaceChildren();
  const q=search.value.trim().toLowerCase();let count=0;
  for(const id of d[mode]||[]){const it=index.get(id)||{id,label:id};if(q&&![it.label,it.example,it.meaning].join(' ').toLowerCase().includes(q))continue;count++;
   const article=E('article','daizen-item');const heading=E('strong','',it.label||id);article.append(heading);
   if(it.example&&it.example!==it.label)article.append(E('p','daizen-example',it.example));
   if(it.meaning){const answer=E('p','daizen-meaning',it.meaning);answer.hidden=d.hideJapanese;const toggle=btn(answer.hidden?'和訳・意味を見る':'和訳・意味を隠す',()=>{answer.hidden=!answer.hidden;toggle.textContent=answer.hidden?'和訳・意味を見る':'和訳・意味を隠す'},'quiet');article.append(toggle,answer)}
   article.append(btn('元の項目を開く',()=>openDaizenSite(id),'quiet'));list.append(article);
  }
  if(!count)list.append(E('div','empty',q?'該当する項目がありません。':'まだ保存されていません。'));
 }
 search.oninput=render;render();dialog('英語大全',wrap);
}
function applyDaizen(data,open=false){
 state.englishDaizen=data;
 try{if(account)sessionStorage.removeItem(DAIZEN_PENDING);else sessionStorage.setItem(DAIZEN_PENDING,JSON.stringify(data))}catch{}
 save();refreshDaizenButton();if(open)openDaizenDialog();notify('英語大全：マーク '+data.marks.length+'件、しおり '+data.bookmarks.length+'件を引き継ぎました。');
}
async function decodeDaizen(encoded){
 if(!/^[jg][A-Za-z0-9_-]+$/.test(encoded)||encoded.length>58000)throw new Error('引き継ぎデータが無効です。');
 const raw=atob(encoded.slice(1).replace(/-/g,'+').replace(/_/g,'/')),bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));let decoded=bytes;
 if(encoded[0]==='g'){
  if(typeof DecompressionStream!=='function')throw new Error('JSONファイルで取り込んでください。');
  const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();let chunks=[],length=0;
  for(;;){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>2500000){await reader.cancel();throw new Error('データが大きすぎます。')}chunks.push(value)}
  decoded=new Uint8Array(length);let offset=0;for(const c of chunks){decoded.set(c,offset);offset+=c.byteLength}
 }
 const data=normalizeDaizen(JSON.parse(new TextDecoder().decode(decoded)));if(!data)throw new Error('引き継ぎデータを読み込めません。');return data;
}
async function consumeDaizenTransfer(){
 const hash=location.hash;if(hash.startsWith('#daizen-transfer=')){
  try{const data=await decodeDaizen(hash.slice('#daizen-transfer='.length));history.replaceState(null,'',location.pathname+location.search);applyDaizen(data,true)}
  catch(e){history.replaceState(null,'',location.pathname+location.search);notify(e.message||'英語大全から引き継げませんでした。');openDaizenDialog()}
  return;
 }
 if(account){try{const pending=normalizeDaizen(JSON.parse(sessionStorage.getItem(DAIZEN_PENDING)||'null'));if(pending){const current=state.englishDaizen;sessionStorage.removeItem(DAIZEN_PENDING);if(!current||Date.parse(pending.exportedAt)>=Date.parse(current.exportedAt))applyDaizen(pending,true)}}catch{}}
 refreshDaizenButton();
}
