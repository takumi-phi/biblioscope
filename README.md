# biblioscope
Inspectional Reading Support System（点検読書メモ）

`index.html` 1ファイルだけで動く点検読書メモです。ブラウザで開けば使えます。外部への通信は「書名で検索」を押したときの Google Books だけで、それ以外は Content-Security-Policy でブラウザが禁止します。

## データの保存先（localStorage）

| キー | 内容 |
| --- | --- |
| `biblioscope.notes.v1` | メモ本体（v0.1と同じ配列形式） |
| `biblioscope.deleted.v1` | 削除記録（ID → 削除日時）。古いJSONからの復活を防ぐ |
| `biblioscope.drafts.v2` | 書きかけの入力（タブごと、最新10件） |
| `biblioscope.tabs.alive` | 開いているタブの生存確認（下書きの引き取り判定用） |
| `biblioscope.lastBackup` | 最後にJSONバックアップを出力した日時 |
| `biblioscope.books.v1` | 登録した本（書名・著者・訳者・版・巻）。JSONバックアップに含める |
| `biblioscope.booksApiKey` | Google Books APIキー（任意。この端末だけ。JSONバックアップに含めない） |
| `biblioscope.rescue.<日時>` | 読込時に壊れていた元データの退避 |

保存はブラウザ・プロファイルに依存します。HTMLファイルを移動・改名すると、ブラウザによっては既存データが見えなくなります。定期的にJSONバックアップを出力してください。

## JSON形式

- v2（v0.2以降が出力）：`{version: 2, exported, notes, deleted: [{id, deleted}], books}`（`books` はv0.3から。ないJSONもそのまま読める）
- v1（v0.1が出力）も読み込めます。同じIDは更新日時が新しい方を採用し、削除日時が更新日時以降のメモは復活させません。

## 確認方法

PRを出すと、GitHub Actions（`.github/workflows/test.yml`）が全試験を自動で実行します。手元で実行する場合：

```
npm install && npx playwright install chromium   # 初回のみ
npm test                # = node tests/all.js。以下をすべて実行して結果を一覧
node tests/smoke.js     # Playwright と Chromium が必要
node tests/restore.js   # 空からのJSON復元・iPhone幅の表示
node tests/presets.js   # 本のプリセット登録
node tests/sync.js      # iPhoneとiPadをJSONで往復同期
node tests/stats.js     # 集計ページ
node tests/export.js    # 文献ノートへの書き出し
node tests/search.js    # 書名検索（Google Booksは模擬応答。実際には通信しない）
```

2タブ同時保存（10件ずつの連続保存を含む）、タブ別の下書き、同名異訳のMarkdown見出し、破損データの除外と退避、下書き復元、削除メモの非復活、Markdown出力、CSP違反と外部リクエストがないことを確認します。

`restore.js` は、保存領域が空のブラウザ（ホーム画面アプリへの移行や、Safariの7日制限で消えた後を想定）でJSONを読み込み、全項目・削除記録・精読候補が元どおり戻るか、復元後に保存を続けられるかを確認します。あわせて iPhone 幅（320／390／430px）で横はみ出しがないこと、入力欄の文字が16px以上であること（iOSのフォーカス時の自動拡大を防ぐ）を確認します。

## 本の登録（プリセット）

書名・著者・訳者・版・巻を入れて「この本を登録」を押すと、次からは書名欄で選ぶだけで残りが入ります。通信はしません。同じ書名で押すと上書き更新、一覧は「登録した本」から削除できます（メモは消えません）。JSONバックアップ（`books`）に含まれ、読込で復元されます。

本をまとめて登録したいときは、`notes` を空にして `books` だけを入れたJSONを「JSON読込」で取り込めます（既存のメモは変わりません）。

```json
{"version": 2, "notes": [], "books": [
  {"book": "大衆の反逆", "author": "オルテガ・イ・ガセット", "translator": "佐々木孝", "edition": "岩波文庫 / 2020", "volume": "", "updated": "2026-12-16T00:00:00.000Z"}
]}
```

## 書名検索

書名を入れて「書名で検索」を押すと、Google Books から候補を出します。選ぶと書名・著者・版（出版社 / 出版年）を埋めます。

- 送るのは書名（と、設定していればAPIキー）だけ。メモの本文は送りません。押さない限り通信しません。
- Google Books は訳者を著者と区別しないため、訳者が著者欄に入ることがあります。
- 使うには Google Books API の無料キーが必要です（キーなしの利用枠は全利用者で共有のため、すぐ上限になります）。Google Cloud で Books API の無料キーを作り、「書名検索の設定」に入れてください。iPhoneとiPadではそれぞれ設定します。キーは「HTTPリファラー：takumi-phi.github.io/*」と「Books API のみ」に制限してください。

## 集計ページ（Phase 1用）

`stats.html`（公開URLでは https://takumi-phi.github.io/biblioscope/stats.html ）でJSONバックアップを読み込むと、期間中のメモの件数、メモがある日、日ごとの件数（日本時間）、欄ごとの記入率、本ごとの件数を表示します。ファイルは端末の中だけで読み、通信はCSPで禁止しています。メモの本文は表示しません。記録率の分母（読書した日）は日誌から数えます。

## 文献ノートへの書き出し（Phase 2の試作）

`export.html` でJSONバックアップを読み込むと、Notionの「哲学文献ノート」用のCSV（1冊1行：文献名・著者・版・訳者・対象範囲・読書状態＝点検読書・階層＝点検・再読・要旨）と、各ページの本文に貼るMarkdown（1冊ずつ、著者側の記述→自分の解釈の順）を作ります。端末内で処理し、通信しません。CSVはNotionのデータベースの「CSVを統合」で取り込みます。

## iPhoneとiPadの両方で使う

端末ごとに保存場所が別なので、週1回JSONで同期します。

1. iPhoneで「JSONバックアップ」→ iCloud Drive に保存。
2. iPadで「JSON読込」→ 1のファイルを選ぶ。
3. iPadで「JSONバックアップ」→ iPhoneで「JSON読込」。

同じメモは更新日時が新しい方が残り、削除も反映され、登録した本も統合されます。何度読み込んでも重複しません。

## iPadで使う（GitHub Pages）

公開URL：https://takumi-phi.github.io/biblioscope/

- iPadのSafariは、保存したHTMLファイルを直接開くとスクリプトが動かないため、Pagesで配信したURLを開いてください。
- Safariは、7日間開かなかったサイトの端末内保存（localStorage）を消すことがあります。共有ボタン →「ホーム画面に追加」から開くと、この制限を受けません（Safariのタブとホーム画面のアプリは保存場所が別です。どちらか一方に決めて使ってください）。
- 「JSONバックアップ」はファイルアプリの「ダウンロード」に保存されます。こまめに出力してください。
- `.nojekyll` は、GitHub Pagesにファイルを加工せずそのまま配信させるための空ファイルです。
