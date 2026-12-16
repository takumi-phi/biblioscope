# biblioscope
Inspectional Reading Support System（点検読書メモ）

`index.html` 1ファイルだけで動く、外部通信なしの点検読書メモです。ブラウザで開けば使えます。

## データの保存先（localStorage）

| キー | 内容 |
| --- | --- |
| `biblioscope.notes.v1` | メモ本体（v0.1と同じ配列形式） |
| `biblioscope.deleted.v1` | 削除記録（ID → 削除日時）。古いJSONからの復活を防ぐ |
| `biblioscope.drafts.v2` | 書きかけの入力（タブごと、最新10件） |
| `biblioscope.tabs.alive` | 開いているタブの生存確認（下書きの引き取り判定用） |
| `biblioscope.lastBackup` | 最後にJSONバックアップを出力した日時 |
| `biblioscope.rescue.<日時>` | 読込時に壊れていた元データの退避 |

保存はブラウザ・プロファイルに依存します。HTMLファイルを移動・改名すると、ブラウザによっては既存データが見えなくなります。定期的にJSONバックアップを出力してください。

## JSON形式

- v2（v0.2以降が出力）：`{version: 2, exported, notes, deleted: [{id, deleted}]}`
- v1（v0.1が出力）も読み込めます。同じIDは更新日時が新しい方を採用し、削除日時が更新日時以降のメモは復活させません。

## 確認方法

```
node tests/smoke.js     # Playwright と Chromium が必要
node tests/restore.js   # 空からのJSON復元・iPhone幅の表示
```

2タブ同時保存（10件ずつの連続保存を含む）、タブ別の下書き、同名異訳のMarkdown見出し、破損データの除外と退避、下書き復元、削除メモの非復活、Markdown出力、CSP違反と外部リクエストがないことを確認します。

`restore.js` は、保存領域が空のブラウザ（ホーム画面アプリへの移行や、Safariの7日制限で消えた後を想定）でJSONを読み込み、全項目・削除記録・精読候補が元どおり戻るか、復元後に保存を続けられるかを確認します。あわせて iPhone 幅（320／390／430px）で横はみ出しがないこと、入力欄の文字が16px以上であること（iOSのフォーカス時の自動拡大を防ぐ）を確認します。

## iPadで使う（GitHub Pages）

公開URL：https://takumi-phi.github.io/biblioscope/

- iPadのSafariは、保存したHTMLファイルを直接開くとスクリプトが動かないため、Pagesで配信したURLを開いてください。
- Safariは、7日間開かなかったサイトの端末内保存（localStorage）を消すことがあります。共有ボタン →「ホーム画面に追加」から開くと、この制限を受けません（Safariのタブとホーム画面のアプリは保存場所が別です。どちらか一方に決めて使ってください）。
- 「JSONバックアップ」はファイルアプリの「ダウンロード」に保存されます。こまめに出力してください。
- `.nojekyll` は、GitHub Pagesにファイルを加工せずそのまま配信させるための空ファイルです。
