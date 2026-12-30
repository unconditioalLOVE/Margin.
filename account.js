let leaving = false
// Supabase Free の Project URL と Publishable key のみを設定
const googleEnabled = false
const projectUrl = 'https://jtubcmxnncbkxeavmjkl.supabase.co'
const publishableKey = 'sb_publishable_2ydgcUQhAItIgh5VFEEB3w_aw3XhpRY'

let client, account, pending, saving, conflict = false
let lastSnapshot, cloudSnapshot, revision = null
let saveTimer, retryTimer, conflictInfo = null
const accountButton = $('account')
const configured = projectUrl && publishableKey
const pendingKey = () => 'margin.pending.' + account.id

function syncLabel(message) {
  accountButton.textContent = message
  if ($('syncStatus')) $('syncStatus').textContent = message
}

function mergeAccountData(base, local, remote, preference='') {
  const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
  const overlaps=[];
  function merge(b,l,r,path){
    if(equal(l,b))return r;
    if(equal(r,b)||equal(l,r))return l;
    const field=path.at(-1);
    if(path.length===1 && field==='last')return l;
    if(path[0]==='progress'&&path.length===3){
      if(field==='lastViewed')return Math.max(l||0,r||0);
      if(['selected','anchor','selectedAnchor','scrollTop','mode','original','showAnswers','allowTranslation','inkHidden'].includes(field))return l;
    }
    if(object(l)&&object(r)&&(object(b)||b===undefined)){
      const baseObject=b||{};
      return Object.fromEntries([...new Set([...Object.keys(r),...Object.keys(l),...Object.keys(baseObject)])].map(k=>[k,merge(baseObject[k],l[k],r[k],[...path,k])]).filter(([,v])=>v!==undefined));
    }
    if(Array.isArray(l)&&Array.isArray(r)&&(Array.isArray(b)||b===undefined)){
      let key;
      if(path.length===1&&field==='vocabulary')key=v=>v&&typeof v.text==='string'?JSON.stringify([v.text.normalize('NFKC').trim().toLowerCase(),String(v.pos||'').trim().toLowerCase()]):undefined;
      else if(field==='read'||field==='warnings'||field==='forms')key=v=>typeof v==='string'?v:undefined;
      else if(field==='ink')key=v=>JSON.stringify(v);
      else if(field==='lessons'||field==='bookmarks'||field==='marks')key=v=>v&&typeof v.id==='string'?v.id:undefined;
      if(key){
        const lists=[b||[],l,r];const maps=lists.map(a=>new Map(a.map(v=>[key(v),v])));
        if(maps.every((m,i)=>!m.has(undefined)&&m.size===lists[i].length)){
          const [bm,lm,rm]=maps;
          return [...new Set([...l.map(key),...r.map(key),...(b||[]).map(key)])].map(k=>merge(bm.get(k),lm.get(k),rm.get(k),[...path,k])).filter(v=>v!==undefined);
        }
      }
    }
    overlaps.push(path.join(' / '));
    return preference==='remote'?r:l;
  }
  const value=merge(base,local,remote,[]);
  return {value,overlaps}
}

// Keep the on-screen snapshot separate from the merged cloud snapshot.
// A stale open reader must never erase changes from another device on its next save.
// Store large snapshots in IndexedDB, not Web Storage's small per-origin quota.
// Only an account-scoped, tab-local pointer is kept in sessionStorage.
const pendingPointer = 'idb:'
let pendingIO = Promise.resolve(), pendingStorageWarning = false
function pendingDatabase() {
  return new Promise((resolve,reject)=>{
    if (!globalThis.indexedDB) return reject(Error('IndexedDB unavailable'))
    const request = indexedDB.open('margin-sync-v2',1)
    request.onupgradeneeded=()=>request.result.createObjectStore('pending')
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>reject(request.error||Error('IndexedDB open failed'))
    request.onblocked=()=>reject(Error('IndexedDB blocked'))
  })
}
async function pendingRecord(mode,operation) {
  const db=await pendingDatabase()
  try {
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('pending',mode)
      const request=operation(tx.objectStore('pending'))
      tx.oncomplete=()=>resolve(request.result)
      tx.onabort=()=>reject(tx.error||request.error||Error('IndexedDB transaction aborted'))
      tx.onerror=()=>reject(tx.error||request.error||Error('IndexedDB transaction failed'))
    })
  } finally { db.close() }
}
function pendingRecordKey(key,raw) {
  return raw?.startsWith(pendingPointer)?key+':'+raw.slice(pendingPointer.length):null
}
function enqueuePendingIO(work) {
  const job=pendingIO.then(work)
  pendingIO=job.catch(()=>{})
  return job
}
async function readPendingStorage() {
  const key=pendingKey(), raw=sessionStorage.getItem(key)
  if (!raw) return null
  const recordKey=pendingRecordKey(key,raw)
  if (!recordKey) return JSON.parse(raw) // Read old-format pending data without losing it.
  const item=await pendingRecord('readonly',store=>store.get(recordKey))
  if (!item) throw Error('Pending sync record unavailable')
  return item
}
function storePending(item) {
  const key=pendingKey()
  pending=item
  // Serialize writes and deletions, including when a second edit arrives mid-sync.
  void enqueuePendingIO(async()=>{
    let previous=null
    try {
      previous=sessionStorage.getItem(key)
      const pointer=pendingPointer+item.revision
      const recordKey=pendingRecordKey(key,pointer)
      await pendingRecord('readwrite',store=>store.put(item,recordKey))
      // Replace legacy data only once the IndexedDB transaction has committed.
      sessionStorage.setItem(key,pointer)
      const oldKey=pendingRecordKey(key,previous)
      if(oldKey&&oldKey!==recordKey)await pendingRecord('readwrite',store=>store.delete(oldKey)).catch(()=>{})
      pendingStorageWarning=false
    } catch {
      // A browser may disallow IndexedDB. Keep the old storage mechanism as fallback.
      try {
        sessionStorage.setItem(key,JSON.stringify(item))
        const oldKey=pendingRecordKey(key,previous)
        if(oldKey)await pendingRecord('readwrite',store=>store.delete(oldKey)).catch(()=>{})
        pendingStorageWarning=false
      } catch {
        // Don't discard the in-memory edit: cloud sync can still save it.
        if(!pendingStorageWarning)notify('端末への一時保存ができません。同期済みになるまでタブを閉じず、設定からバックアップしてください。')
        pendingStorageWarning=true
      }
    }
  })
}
function clearPendingStorage() {
  const key=pendingKey()
  return enqueuePendingIO(async()=>{
    try {
      const oldKey=pendingRecordKey(key,sessionStorage.getItem(key))
      sessionStorage.removeItem(key)
      if(oldKey)await pendingRecord('readwrite',store=>store.delete(oldKey)).catch(()=>{})
    } catch { /* A synced cloud revision will be recognized on the next launch. */ }
  })
}

function queueSave() {
  const snapshot = JSON.stringify(state)
  if (lastSnapshot === snapshot) return true
  const desired = pending?.snapshot ?? cloudSnapshot ?? lastSnapshot
  const result = mergeAccountData(JSON.parse(lastSnapshot), JSON.parse(snapshot), JSON.parse(desired), 'local')
  const next = {
    snapshot: JSON.stringify(result.value), revision: crypto.randomUUID(),
    base: pending ? pending.base : revision,
    baseSnapshot: pending ? pending.baseSnapshot : cloudSnapshot
  }
  // Preserve any unresolved view conflict across subsequent edits.
  if (pending?.viewConflict || result.overlaps.length) {
    const alternate = pending?.viewConflict ? JSON.parse(pending.viewConflict) : JSON.parse(desired)
    next.viewConflict = JSON.stringify(mergeAccountData(JSON.parse(lastSnapshot), JSON.parse(snapshot), alternate, 'remote').value)
  }
  storePending(next)
  lastSnapshot = snapshot
  if (next.viewConflict) {
    conflict = true
    conflictInfo = {view:true}
    syncLabel('更新内容の確認')
    notify('同じ項目が別の端末で変更されました。アカウントで選択してください。')
    return true
  }
  if (!conflict) {
    syncLabel('保存待ち…')
    clearTimeout(saveTimer)
    saveTimer = setTimeout(flush, 350)
  }
  return true
}

function flush() {
  clearTimeout(saveTimer)
  clearTimeout(retryTimer)
  if (!pending || saving || conflict || !account || leaving) return saving
  saving = writeChanges().catch(() => {
    syncLabel('未同期・再試行')
    notify('未同期です。タブを閉じずに再試行してください。')
    if (navigator.onLine && !conflict) retryTimer = setTimeout(flush, 10000)
  }).finally(() => { saving = null })
  return saving
}

function flagConflict(remote, overlaps, legacy=false) {
  conflict = true
  conflictInfo = {remote, overlaps, legacy}
  syncLabel('更新内容の確認')
  notify(legacy ? '以前の未同期データがあります。アカウントで復元方法を確認してください。' : '同じ項目が別の端末で変更されました。アカウントで選択してください。')
}

async function writeChanges() {
  let races = 0
  while (pending && !conflict && !leaving) {
    syncLabel('保存中…')
    const item = pending
    await pendingIO
    if (pending !== item || conflict || leaving) continue
    const row = {owner: account.id, revision: item.revision, snapshot: JSON.parse(item.snapshot)}
    const table = client.from('margin_data')
    const query = item.base
      ? table.update(row).eq('owner', account.id).eq('revision', item.base)
      : table.insert(row)
    const {data, error} = await query.select('revision').maybeSingle()
    if (error && error.code !== '23505') throw error
    if (!data) {
      const remote = await readCloud()
      if (remote?.revision !== item.revision) {
        if (conflict) return
        if (!remote) throw Error('Cloud data unavailable')
        const latest = pending
        const remoteSnapshot = JSON.stringify(normalizeBackup(remote.snapshot))
        if (typeof latest.baseSnapshot !== 'string') return flagConflict(remote, [], true)
        const result = mergeAccountData(JSON.parse(latest.baseSnapshot),JSON.parse(latest.snapshot),JSON.parse(remoteSnapshot))
        if (result.overlaps.length) return flagConflict(remote,result.overlaps)
        storePending({snapshot:JSON.stringify(result.value),revision:crypto.randomUUID(),base:remote.revision,baseSnapshot:remoteSnapshot})
        revision = remote.revision
        cloudSnapshot = remoteSnapshot
        if (++races >= 5) {
          syncLabel('同期を再試行中…')
          retryTimer = setTimeout(flush, 1200)
          return
        }
        continue
      }
    }
    revision = item.revision
    cloudSnapshot = item.snapshot
    if (pending === item) {
      pending = null
      await clearPendingStorage()
    } else {
      // The next queued edit already includes this in-flight write.
      storePending({...pending,base:revision,baseSnapshot:cloudSnapshot})
    }
    races = 0
  }
  if (!conflict) syncLabel('同期済み')
}

async function resolveAccountConflict(preference) {
  if (!conflict || !pending) return
  try {
    if (saving) await saving
    const remote = await readCloud()
    if (!remote) throw Error('Cloud data unavailable')
    const local = pending
    const remoteSnapshot = JSON.stringify(normalizeBackup(remote.snapshot))
    let result
    if(local.viewConflict) {
      // First resolve the local-view conflict, then rebase any further cloud changes.
      const chosen = preference==='remote'?local.viewConflict:local.snapshot
      result = mergeAccountData(JSON.parse(local.baseSnapshot),JSON.parse(chosen),JSON.parse(remoteSnapshot),preference)
    } else if(typeof local.baseSnapshot!=='string') {
      // Old versions did not retain a common ancestor. Never guess deletions.
      result = mergeAccountData({},JSON.parse(local.snapshot),JSON.parse(remoteSnapshot), 'remote')
    } else {
      result = mergeAccountData(JSON.parse(local.baseSnapshot),JSON.parse(local.snapshot),JSON.parse(remoteSnapshot),preference)
    }
    storePending({snapshot:JSON.stringify(result.value),revision:crypto.randomUUID(),base:remote.revision,baseSnapshot:remoteSnapshot})
    revision = remote.revision
    cloudSnapshot = remoteSnapshot
    conflict = false
    conflictInfo = null
    closeDialog()
    await flush()
    if (!pending) notify('統合して保存しました。再読み込みすると別端末の変更も表示されます。')
  } catch {
    syncLabel('更新内容の確認')
    notify('統合できませんでした。バックアップしてから再試行してください。')
  }
}

async function readCloud() {
  const {data, error} = await client.from('margin_data').select('revision,snapshot')
    .eq('owner', account.id).maybeSingle()
  if (error) throw error
  return data
}

async function logout() {
  if (!conflict) await flush()
  if (saving) await saving
  if (pending && !confirm('未同期の変更を破棄してログアウトしますか？')) return
  document.body.inert = true
  try {
    leaving = true
    const {error} = await client.auth.signOut({scope:'local'})
    if (error) throw error
    pending = null
    await clearPendingStorage()
    leaving = true
    location.reload()
  } catch {
    leaving = false
    document.body.inert = false
    notify('ログアウトできません。接続を確認してください。')
  }
}

function accountDialog() {
  if (!account) {
    if (location.search === '?guest=1') return location.replace(location.pathname)
    if (!configured) return dialog('ログイン', E('p','','クラウド保存は未設定です。現在はこのブラウザに保存しています。'))
    const email = E('input'), password = E('input'), message = E('p','error')
    email.type = 'email'
    email.autocomplete = 'email'
    password.type = 'password'
    password.autocomplete = 'current-password'
    async function submit(register) {
      if (!email.value.trim() || !email.reportValidity() || !password.value)
        return message.textContent = 'メールアドレスとパスワードを入力してください。'
      const credentials = {email:email.value.trim(),password:password.value}
      message.textContent = '通信中…'
      const {data,error} = register
        ? await client.auth.signUp({...credentials,options:{emailRedirectTo:location.origin+location.pathname}})
        : await client.auth.signInWithPassword(credentials)
      if (error) {
        message.textContent = register ? '登録できません。パスワードの長さや送信制限を確認してください。' : 'ログインできません。入力内容とメール認証を確認してください。'
      } else if (data.session) {
        persist()
        location.reload()
      } else message.textContent = '確認メールが届いたらリンクを開いてログインしてください。'
    }
    password.onkeydown = e => { if (e.key === 'Enter') submit(false) }
    const login = dialog('ログイン', E('p','','このブラウザではログイン状態を維持します。共有端末では使用後にログアウトしてください。ゲストのデータは自動では移行されません。ログイン後に取り込めます。'),
      field('メールアドレス',email),field('パスワード',password),message,
      btn('ログイン',()=>submit(false),'primary'),btn('新規登録',()=>submit(true)))
    if (googleEnabled) login.append(btn('Google でログイン', async () => {
        persist()
        const {error} = await client.auth.signInWithOAuth({provider:'google',
          options:{redirectTo:location.origin + location.pathname}})
        if (error) notify('ログインできませんでした')
      },'primary'))
    return
  }
  const status = E('p','muted',accountButton.textContent)
  status.id = 'syncStatus'
  const body = dialog('アカウント', E('p','',account.email), status,
    E('p','field-note','別端末の異なる変更は自動統合します。表示への反映は再読み込みで行います。同期済みになってからタブを閉じてください。'),
    btn('バックアップを保存',()=>download('margin-backup.json',pending?JSON.parse(pending.snapshot):state)))
  if (conflict) {
    const legacy = conflictInfo?.legacy || (!pending?.baseSnapshot && !pending?.viewConflict)
    body.append(E('p','warning',legacy?'旧バージョンの未同期データです。共通の更新前データがないため、両方の追加を残し、重複部分はクラウドを優先できます。削除や同じ項目への編集は自動復元できません。先にバックアップしてください。':'同じ項目に異なる変更があります。先にバックアップを保存し、重複する変更だけどちらを優先するか選んでください。'))
    if (legacy) body.append(btn('両方の追加を統合する',()=>{
      if(confirm('バックアップを保存しましたか？重複内容はクラウドを優先します。')) resolveAccountConflict('remote')
    },'primary'))
    else {
      body.append(btn('競合箇所のみこの端末を優先',()=>{
        if(confirm('競合した項目のみこの端末を優先します。バックアップを保存しましたか？')) resolveAccountConflict('local')
      },'primary'),btn('競合箇所のみクラウドを優先',()=>{
        if(confirm('競合した項目のみクラウドを優先します。バックアップを保存しましたか？')) resolveAccountConflict('remote')
      }))
    }
    body.append(btn('クラウドのバックアップを保存',async()=>{
      try { const remote=await readCloud();if(remote) download('margin-cloud-backup.json',remote.snapshot) }
      catch { notify('クラウドのバックアップを取得できませんでした。') }
    }))
    body.append(btn('クラウドの内容を読み直す',async()=>{
      if (!confirm('このタブの未同期の変更を破棄しますか？')) return
      leaving = true
      pending = null
      await clearPendingStorage()
      lastSnapshot = JSON.stringify(state)
      location.reload()
    }))
  } else {
    body.append(btn('同期を再試行',flush),btn('ゲストのデータを取り込む',()=>{
      try {
        const raw = localStorage.getItem(storeKey)
        if (!raw) return notify('ゲストのデータがありません')
        const imported = normalizeBackup(JSON.parse(raw))
        if (!confirm(account.email + ' の全データをゲストの内容で置き換えますか？このブラウザにも元のデータが残ります。')) return
        if (lesson) home()
        state = imported
        save()
        applySettings()
        renderHome()
        closeDialog()
      } catch { notify('ゲストのデータを読み込めません') }
    }))
  }
  body.append(btn('ログアウト',logout))
}

async function startReader() {
  accountButton.onclick = accountDialog
  if (configured && location.search !== '?guest=1') {
    document.body.inert = true
    syncLabel('接続中…')
    try {
      const {createClient} = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm')
      client = createClient(projectUrl,publishableKey,{auth:{storage:localStorage,persistSession:true,autoRefreshToken:true}})
      client.auth.onAuthStateChange((event,session)=>{
        if (account && !leaving && (event==='SIGNED_OUT' || (session && session.user.id!==account.id))) {
          document.body.inert = true
          leaving = true
          location.reload()
        }
      })
      const {data,error} = await client.auth.getSession()
      if (error) throw error
      if (data.session) {
        account = data.session.user
        const remote = await readCloud()
        revision = remote?.revision ?? null
        cloudSnapshot = JSON.stringify(remote ? normalizeBackup(remote.snapshot) : state)
        pending = await readPendingStorage()
        if (pending && pending.revision === revision) {
          pending = null
          await clearPendingStorage()
        }
        if (pending && typeof pending.baseSnapshot !== 'string' && pending.base === revision) {
          storePending({...pending,baseSnapshot:cloudSnapshot})
        } else if (pending) {
          storePending(pending)
        }
        if (pending) state = normalizeBackup(JSON.parse(pending.snapshot))
        else if (remote) state = JSON.parse(cloudSnapshot)
        lastSnapshot = JSON.stringify(state)
        syncLabel('同期済み')
        if (pending?.viewConflict) {
          conflict = true
          conflictInfo = {view:true}
          syncLabel('更新内容の確認')
        } else if (pending) flush()
      }
    } catch {
      document.body.inert = false
      document.body.replaceChildren(E('p','','接続できません。通信環境とログイン設定を確認してください。'),
        btn('再試行',()=>location.reload()),btn('ゲストで開く',()=>location.replace(location.pathname+'?guest=1')))
      return
    }
    document.body.inert = false
  }
  if (!account) {
    syncLabel('ログイン')
    try {
      const raw = localStorage.getItem(storeKey)
      if (raw) state = normalizeBackup(JSON.parse(raw))
    } catch { notify('保存データを読み込めませんでした。バックアップを確認してください。') }
  }
  applySettings()
  renderHome()
  await consumeDaizenTransfer()
}
window.addEventListener('online',flush)
document.addEventListener('visibilitychange',()=>{if(document.hidden)flush()})
window.addEventListener('pagehide',()=>{if(account&&!leaving)flush()})
window.addEventListener('beforeunload',event=>{
  if (pending) { event.preventDefault(); event.returnValue = true }
})
startReader()
