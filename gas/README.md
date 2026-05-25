# GAS contact endpoint setup

この `gas/Code.gs` は、実値をコードに直書きせずに Script Properties から設定を読み込みます。

## 設定手順
1. Apps Scriptエディタを開く
2. 「プロジェクトの設定」を開く
3. 「スクリプト プロパティ」に必要に応じて以下を設定する
   - `SPREADSHEET_ID`
   - `SHEET_NAME`
   - `NOTIFY_TO`

## 補足
- 保存しない場合は `SPREADSHEET_ID` を未設定にする
- 通知メールを送らない場合は `NOTIFY_TO` を未設定にする
- GitHub の Public リポジトリには実際の値をコミットしない
