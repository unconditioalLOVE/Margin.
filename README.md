# Margin. のログイン設定

静的ホスティングと Supabase Free を使います。未設定時は従来のゲスト保存のみです。

1. [Supabase](https://supabase.com/dashboard) で Free のプロジェクトを作り、SQL Editor で [setup.sql](setup.sql) を一度実行します。
2. Authentication の URL Configuration で Site URL と Redirect URLs に、実際に公開する Margin. の HTTPS URL を末尾のスラッシュ・パスまで含めて登録します。Email とメール確認を有効にします。
3. [account.js](account.js) 冒頭の projectUrl と publishableKey に Project URL と公開用キー（sb_publishable_…）を入れます。secret、service_role、DB パスワードは絶対に入れません。
4. index.html、vocabulary.js、account.js を同じディレクトリに公開します。ログイン → 新規登録 → メール確認の順に進みます。無料の標準メール送信は宛先や件数に制限があります。一般ユーザーにも提供する場合は [SMTP の制限](https://supabase.com/docs/guides/auth/auth-smtp) を確認してください。
5. Google ログインも使う場合は [Google プロバイダ設定](https://supabase.com/docs/guides/auth/social-login/auth-google) に従い、Google 側に Supabase のコールバック URL を登録します。クライアント ID とシークレットは Supabase に設定し、account.js の googleEnabled を true にします。

## 保存と確認

ログイン状態は同じブラウザの localStorage に保存されます。共有端末では必ずログアウトしてください。同期済みのボタンからゲストのデータを取り込めます。取り込みは全置換で、元データはこのブラウザに残ります。共有端末では注意してください。

別端末で同じアカウントにログインして教材・単語・進捗・設定を確認し、別アカウントで表示されないことも確認してください。変更ごとに全体を保存するので、無料枠の通信量に注意してください。未同期のままタブを閉じると変更が失われます。競合した場合はバックアップを保存してからクラウドの内容を読み直してください。

## 単語一覧のAI機能

[Google AI Studio](https://aistudio.google.com/apikey) で課金を有効にしていない Free Tier プロジェクトのキーを使用してください。アプリから契約状況は判定できません。Gemini 3.1 Flash-Lite を使い、上限時は処理を停止します。APIキーは既定でブラウザの localStorage にアカウント別（ゲストは共通）で保存され、ログアウト後も残ります。共有端末では保存をオフにしてください。保存したキーは単語一覧の「APIキーを削除」で消せます。生成結果は再読み込みで消えます。
