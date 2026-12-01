# Rephrase

見直しを1回挟むだけで、AI の応答のスロップ（口癖や不自然な言い回し）はだいぶ取れます。

Claude Code の出力と表示のあいだに、推敲の工程を1つ挟むだけの、シンプルで薄い**出力整形 mod** です。応答をフックで受け取り、Opus 5.5 で**口癖や口語的な言い回し**を言い換えてから表示します。スキルのように呼び出す手間がなく、プロンプトも短いため、**すべての応答に使ってもコストは小さい**です。Claude との普段のやり取りが読みやすくなります。

<!-- raw -->
> **推敲前**　この修正は体感速度にかなり効きます。地味に効いてくるのが古い版の設定で、ここを拾わないと詰みます。
>
> **推敲後**　この修正で、画面が表示されるまでの待ち時間がかなり短く感じられるようになります。目立ちませんが影響が大きいのが古いバージョンの設定で、この値を取得して反映しないと、修正全体が成り立たなくなります。

> **Before**　Here's the thing: the value gets baked in at launch, so every time the app comes back to the foreground, it just sails through untouched. It's not about speed. It's about trust.
>
> **After**　The value is read once at launch and stored, so when the app returns to the foreground, it is not read again and the old value stays on screen. The goal is not speed. The goal is for the displayed value to match the current data, so users can rely on what they see.
<!-- /raw -->

## 導入

Claude Code のセッションで、次の1行を実行します。マーケットプレイスの追加を聞かれたら `y` を入力してください。**導入したセッションから、すぐに推敲が始まります**。

```
/plugin install rephrase --marketplace snoozelag/claude-mods
```

- シェルから導入する場合：`claude plugin install rephrase --marketplace snoozelag/claude-mods`
- デスクトップアプリの場合：入力欄の横の「+」から「Plugins」を開き、`snoozelag/claude-mods` をマーケットプレイスとして追加してから、rephrase を追加します

## 使い方

**導入後の操作は必要ありません**。推敲の結果は、次のコマンドで確認できます。

| コマンド | 内容 |
|---|---|
| `/rephrase-before` | 直前の応答の推敲前の文章を表示します |
| `/rephrase-samples [件数]` | 推敲の前後の文章を新しい順に表示します |
| `/rephrase-words` | グロッサリーの中身と、ファイルの場所を表示します |
| `/rephrase-add 言葉 → 言い換え` | ユーザーグロッサリーに言葉を追加します |
| `/rephrase-cost` | 推敲の効果と、増えた費用の割合を表示します |

## 仕組み

Claude は応答を書くとき、内容の組み立てを優先するため、口癖が出やすくなります。書き終えた文章の言い換えだけを任されると、**言葉選びに集中できる**ため、自然な文章になります。この mod はこの特性を利用し、出力のたびに言い換えだけを任せる工程を自動で挟みます。

- 言い換えるのは、応答を表示する前と、`.md`・`.txt` のファイルに書き込む前です。文体と口調は変えません
- コード・パス・URL と、`<!-- raw -->` から `<!-- /raw -->` までは推敲しません

## グロッサリー

「版」のように、モデル自身が不自然と気づかない言葉は、推敲のプロンプトだけでは**言い換えられません**。グロッサリーに登録した言葉は推敲のたびにプロンプトへ加わるため、言い換えの対象になります。

- **標準のグロッサリー**：[`words.default.md`](words.default.md) の30の言葉です。最初から有効になっています
- **ユーザーグロッサリー**：任意の言葉を追加できます。日本語以外の言葉も登録できます
- **追加の方法**：`/rephrase-add 版 → バージョン` のように実行するか、`~/.config/rephrase/words.md` に `- 言葉 → 言い換え` の形で書き込みます
- **確認の方法**：`/rephrase-words` で、標準のグロッサリーとユーザーグロッサリーの中身を表示します

## 検証

約1日あたりの記録です。

| 区分 | 回数・割合 |
|---|---|
| チャットの返答 | 176回 |
| 推敲に回した | 162回 |
| 推敲に回さなかった | 14回 |
| 差し替えた | 159回（推敲に回した162回の約98.1%） |
| 費用の増加 | 約2.9% |
| 書き換えた文字数 | 約7.3% |

約1日分のチャットの返答176回のうち、159回を推敲して差し替え、費用の増加は約2.9%でした。

- **環境**：Claude Opus 5.5、Claude Code 2.1.333（macOS）。ほかのモデルでは効果が異なる可能性があります
- **方法**：CLAUDE.md・フック・メモリーを無効にした `claude -p` に同じ文章を渡し、モデルとプロンプトを変えて比較しました
- **チャットの返答**：mod が受け取った Claude の返答の数です。ファイルに書いた文章も少し含みます
- **推敲に回さなかった**：日本語の地の文が短い返答です
- **差し替えた**：推敲した文で元の文を置き換えた回数です
- **費用の増加**：トークン数を料金比で重み付けして算出しています（`/rephrase-cost`）
- **書き換えた文字数**：推敲前後の編集距離を元の字数で割った値です
