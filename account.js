let leaving = false
// Supabase Free の Project URL と Publishable key のみを設定
const googleEnabled = false
const projectUrl = 'https://jtubcmxnncbkxeavmjkl.supabase.co'
const publishableKey = 'sb_publishable_2ydgcUQhAItIgh5VFEEB3w_aw3XhpRY'

let client, account, pending, saving, conflict = false
let lastSnapshot, revision = null
const accountButton = $('account')
const configured = projectUrl && publishableKey
const pendingKey = () => 'margin.pending.' + account.id

function syncLabel(message) {
  accountButton.textContent = message
  if ($('syncStatus')) $('syncStatus').textContent = message
}

function queueSave() {
  const snapshot = JSON.stringify(state)
  if (lastSnapshot === snapshot) return true
  const next = {snapshot, revision: crypto.randomUUID(), base: revision}
  try {
    sessionStorage.setItem(pendingKey(), JSON.stringify(next))
  } catch {
    notify('一時保存できません。設定からバックアップしてください。')
    return false
  }
  pending = next
  lastSnapshot = snapshot
  flush()
  return true
}

function flush() {
  if (!pending || saving || conflict) return saving
  saving = writeChanges().catch(() => {
    syncLabel('未同期・再試行')
    notify('未同期です。タブを閉じずに再試行してください。')
  }).finally(() => { saving = null })
  return saving
}

async function writeChanges() {
  while (pending) {
    syncLabel('保存中…')
    const item = pending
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
        conflict = true
        syncLabel('更新の競合')
        notify('別の端末で更新されました。アカウントを確認してください。')
        return
      }
    }
    revision = item.revision
    if (pending === item) {
      sessionStorage.removeItem(pendingKey())
      pending = null
    } else {
      pending.base = revision
      sessionStorage.setItem(pendingKey(), JSON.stringify(pending))
    }
  }
  syncLabel('同期済み')
}

async function readCloud() {
  const {data, error} = await client.from('margin_data').select('revision,snapshot')
    .eq('owner', account.id).maybeSingle()
  if (error) throw error
  return data
}

async function logout() {
  if (saving) await saving
  if (pending && !confirm('未同期の変更を破棄してログアウトしますか？')) return
  document.body.inert = true
  try {
    leaving = true
    const {error} = await client.auth.signOut({scope:'local'})
    if (error) throw error
    sessionStorage.removeItem(pendingKey())
    leaving = true
    pending = null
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
    E('p','field-note','別の端末での変更は再読み込みで反映されます。同期済みになってからタブを閉じてください。'),
    btn('バックアップを保存',()=>download('margin-backup.json',state)))
  if (conflict) {
    body.append(btn('クラウドの内容を読み直す',()=>{
      if (!confirm('このタブの未同期の変更を破棄しますか？')) return
      leaving = true
      sessionStorage.removeItem(pendingKey())
      pending = null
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
        pending = JSON.parse(sessionStorage.getItem(pendingKey()))
        if (pending && pending.revision === revision) {
          sessionStorage.removeItem(pendingKey())
          pending = null
        }
        if (pending) state = normalizeBackup(JSON.parse(pending.snapshot))
        else if (remote) state = normalizeBackup(remote.snapshot)
        lastSnapshot = JSON.stringify(state)
        syncLabel('同期済み')
        if (pending) flush()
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
window.addEventListener('beforeunload',event=>{
  if (pending) { event.preventDefault(); event.returnValue = true }
})
startReader()
