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

## 単語帳

表をタップして意味を確認し、裏を0.5秒長押しすると例文が開きます。例文は左右にスワイプし、タップで意味に戻ります。上に送ると「覚えた」、下に送ると「覚えていない」に登録されます。パソコンではカードにフォーカスして Enter、E、矢印キーでも操作できます。

「設定」の「Gemini APIキー」で [Google AI Studio](https://aistudio.google.com/apikey) の無料枠を確認し、キーを登録してください。アプリから契約状況は判定できません。キーは端末ごとに設定します。既定ではアカウント別にブラウザの localStorage に残るため、共有端末では保存をオフにしてください。「設定」から削除できます。

本文または＋から追加した英語と品詞を Gemini 3.1 Flash-Lite に送ります。キーがない場合は英語を先に保存し、キーの登録時に取得待ちのカードを処理します。単語帳を開くと既存カードの原形を確認し、欠けた例文と和訳を補います。補完対象の語義や例文も送信します。利用上限に達した場合は時間を置いてから開き直してください。生成内容は「編集」で修正できます。語義・例文・習熟度は教材と同じ保存先に残ります。ログイン時は同期完了を待ってから端末を切り替えてください。
