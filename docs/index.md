# ドキュメント台帳

## 方針

実装済みの挙動はソースコードとテストを一次ソースとする。Docs はコードから直接読み取れない「なぜ」「変えてはいけないこと」「運用時に何をするか」だけを扱う。

以下は Docs に複製しない。

- ルートやエンドポイントの一覧
- リクエスト、レスポンス、画面 props の例
- DB の列、型、インデックス
- 環境変数、設定値、カテゴリ、閾値の一覧
- 画面に表示する項目やコンポーネントの見た目
- フレームワーク一般のコーディング規約

コードへの入口を示せば足りる内容は文書化しない。文書を更新するのは、プロダクト意図、不変条件、責務分担、判断理由、運用手順が変わったときだけとする。

将来、外部利用者向けの API 契約やスキーマ資料が必要になった場合は、Markdown へ手書きせず、契約テストや実装から生成できる形式を採用する。

## 文書一覧

現行版の起動と公開は [端末保存版の運用](device.md)、構成を変えた理由と影響は [移行レポート](laravel-to-cloudflare.md) を参照する。

| 文書 | 責務 | 更新する条件 |
|---|---|---|
| [laravel-to-cloudflare.md](laravel-to-cloudflare.md) | Laravel 版と端末保存版の構成、使い方、運用の違い | 比較する構成や利用者への影響が変わるとき |
| [device.md](device.md) | 端末保存版の起動、公開、データ保全 | 現行版の運用手順が変わる |
| [product-principles.md](product-principles.md) | 誰のどんな課題を解くか、体験上の原則 | 対象利用者、提供価値、体験原則が変わる |
| [brand-language.md](brand-language.md) | 読み手、言葉の意味、ブランド表現の境界 | 話者、用語の意味、伝える約束が変わる |
| [user-flows.md](user-flows.md) | 複数画面をまたぐ導線と状態遷移の意図 | 導線、状態の意味、失敗後の復帰方法が変わる |
| [ai-architecture.md](ai-architecture.md) | AI 処理の責務分担と設計理由 | 同期・非同期境界、外部サービス、保存責務が変わる |
| [security-invariants.md](security-invariants.md) | 常に守るセキュリティ・プライバシー制約 | 制約を追加・変更するときだけ |
| [setup.md](setup.md) | 旧 Laravel 版の開発環境を立ち上げる手順 | 必要ツールや起動手順が変わる |
| [deploy.md](deploy.md) | 旧 Railway 環境の運用記録 | インフラ構成、起動方式、確認手順が変わる |

## 端末保存版の一次ソース

- 画面と端末保存は `device/src/main.tsx`、`device/src/db.ts`、`device/src/backup.ts`
- 送信と AI 処理は `device/src/queue.ts`、`device/worker/`
- 配信と検証は `wrangler.jsonc`、`device/sw.js`、`device/tests/`

## 旧 Laravel 版の一次ソース

| 知りたいこと | 一次ソース |
|---|---|
| HTTP ルート、middleware | `routes/` |
| 入力と認可 | `app/Http/Requests/`、`app/Policies/`、middleware |
| 画面構成と Inertia props | Controller、`resources/js/Pages/`、TypeScript 型 |
| DB 構造と制約 | `database/migrations/`、`app/Models/` |
| カテゴリや Laravel 設定 | `config/` |
| AI プロンプトと解析ロジック | `app/Services/ImageAnalysisService.php` |
| 非同期処理と状態更新 | `app/Jobs/AnalyzeObservationJob.php` |
| 正常系・異常系の保証 | `tests/` |
| 開発・ビルド用コマンド | `composer.json`、`package.json`、`compose.yaml` |
| 本番イメージと起動処理 | `Dockerfile`、`.dockerignore`、`railway/start.sh` |
