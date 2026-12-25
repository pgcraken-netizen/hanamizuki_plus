# 花みずき＋ シフト

訪問看護ステーション向けの、シフト作成と日々の予実記録のアプリです。

- 管理者（パソコン）：`/admin`。毎月の5つの手順（①職員 ②利用者様 ③相性 ④シフト表 ⑤確認して確定）、先の予定、全体を見る、急な変更、地図、名簿、使用届、控え
- 従業員（スマホ・iPad）：`/s/<閲覧用アドレス>`。ログインなしで、今日の予定、行程表、勤務表、地図、日々の予実記録
- お助けキャラクター「みずぽん」：管理者の画面だけに出る。話す中身は `src/lib/guide.ts`、絵は `src/components/admin/Mascot.tsx`（このアプリのためのオリジナル）。画面のボタンの言葉を変えたら `guide.ts` も合わせる（`tests/helper.test.ts` が見つける）

## 決まりごと

**実在の利用者様と職員の情報は、データベースだけに入れます。** コード、テスト、ひな型のExcel、コミットの履歴には入れないでください。控えのファイル（`*.json.gz`）も同じです。

## 作り

- Next.js（App Router）、TypeScript、PostgreSQL。表は最初に開いたときに `hana` スキーマへ自動で作られます。
- `src/lib/engine.ts`：月のコピー、警告、代わりの候補、変更案
- `src/lib/month.ts`：先月との顔ぶれの違い、3つのシフトの案、忙しさ、版ごとの変わったところ
- `src/lib/ahead.ts`：先の予定。まだ作っていない月は、今のシフトの写し（`traceDocs`）に、変更（`hana.ahead`）を重ねて見せ、月の表を作るときに入れます。「この日だけ」の変更は次の月へ写しません
- `src/lib/overview.ts`：全体を見る（仕事量、かたより、移動の平均とランキング）。距離は訪問先を直線で結んだ目安です
- `src/app/api/s/[token]/home`：職員の自宅の場所。本人用リンク（`hana.home_keys`）を開いた端末にだけ、本人の分を返します。訪問マップや `StaffView` には入れません
- `src/lib/sheet.ts`：行程表と勤務表の形。画面・Excel・PowerPoint・印刷は、すべてここから作ります
- `src/lib/rosterRead.ts` / `rosterBuild.ts`：過去のExcel（名簿・相性表・行程表・出勤簿・使用届）から名簿をつくる。今の名簿は上書きせず、空きだけを埋めます。読んだ相性は `Client.given` に置き、③で押されるまで確定しません
- `src/server/excel/`：Excel の書き出し。使用届は丸囲みが図形なので、`templates/` の XML を直接直します（一般的なライブラリで保存し直すと図形が消えます）
- `src/lib/staffView.ts`：従業員のページに送る項目。相性、管理者のメモ、自宅、作成中の表は送りません

## 動かす

```sh
npm ci
DATABASE_URL=postgres://... npm run dev   # /setup で最初の管理者を登録
npm run typecheck && npm test
```

| 環境変数 | 内容 |
|---|---|
| `DATABASE_URL` または `POSTGRES_URL` | PostgreSQL の接続先（必須） |
| `DATABASE_CA_CERT` | データベースの証明書を検証するときの CA（任意） |
| `HANA_INSECURE_COOKIE` | 手元の http で本番ビルドを試すときだけ `1` |
