# AI 処理の責務分担

端末保存版では IndexedDB の記録自体がキューになる。キューの取得と結果の反映を別トランザクションにし、試行 ID の不一致や削除済みの結果を捨てる。通信はアプリを開いている間に行い、外部呼び出し前の混雑だけを自動再試行する。結果不明の場合は確認なしに再送しない。Worker は利用上限とモデル制約を適用する。

初回は縮小した写真全体を Gemini に送り、名前と位置を一度に取得する。対象を選び直したときだけ端末で切り抜き、枠内の画像とその中の指定位置を送る。端末は返された枠を元の写真の座標に戻す。初回送信前の画像検査は行わない。Gemini が拒否した場合は結果を破棄し、同じ写真を再送しない。

同じ対象について写真から考えられる候補を一度の応答で受け取り、確信度の高い順に並べる。確信度はモデル自身の見積もりで、正答率を保証しない。旧記録などで値がない場合や、本人が訂正した名前には確信度を補わない。候補の閲覧と確定は追加送信を伴わない。名前を手入力して説明の更新を選んだ場合は、名前を確定したうえで同じキューに入れる。更新は通常の判定と同じ利用枠を使い、モデルが返した名前で訂正名を上書きしない。

英語名の読み上げは写真の処理キューから切り離す。写真の追加や復元、クイズの表示では音声を作らない。再生操作を受けたときだけ [ブラウザ側の処理](../device/src/Speech.tsx) が保存済み音声を探し、必要に応じて [Worker](../device/worker/speech.ts) に生成を依頼する。音声用のモデルと声は Worker で固定し、Gemini の会話履歴への保存を無効にする。失敗時の自動再送や端末音声への切り替えは行わない。

以下はサーバー保存版の処理を指す。

この文書は、画像アップロードから結果保存までの境界と、その設計理由を扱う。処理手順、閾値、プロンプト、レスポンス構造は実装を一次ソースとする。

## 全体像

```mermaid
sequenceDiagram
    participant UI as Web UI
    participant Web as Laravel request
    participant Job as Queue job
    participant Vision as Vision API
    participant Gemini as Gemini API
    participant Storage as Storage
    participant DB as Database

    UI->>Web: 写真をアップロード
    Web->>Storage: 一時保存とサムネイル生成
    Web->>DB: 分析中の記録を作成
    Web->>Job: 分析を依頼
    Web-->>UI: 分析中の記録を返す
    Job->>Storage: 画像を正規化して最終保存
    Job->>Vision: 安全性と主対象を確認
    Job->>Gemini: 主対象の画像を同定
    Job->>Storage: 切り抜き画像を保存
    Job->>DB: 結果と状態を保存
    UI->>Web: 状態変化を待つ
    Web-->>UI: 完了または失敗を通知
```

## 境界の理由

- HTTP リクエストでは、アップロードの受理、即時表示用サムネイル、分析中レコードの作成までを行う
- 画像正規化、外部 AI 呼び出し、切り抜き、結果保存は再実行可能な Job に隔離する
- UI は外部 AI API を直接呼ばず、サーバが認証情報・安全設定・モデル制約を強制する
- 通知は画面更新のきっかけに限定し、永続化されたサーバ状態を最終的な正とする

## 再試行

再試行は新しい記録を作らず、既存記録を分析中へ戻して同じ Job の入口を使う。セキュリティ、モデル制御、EXIF の制約は [security-invariants.md](security-invariants.md) を一次ソースとする。

AI の判定訂正は通常の再同定と分け、利用者が確定した名前を変更せずに図鑑情報だけを専用 Job で再生成する。処理ごとの一意トークンを照合し、遅延した旧 Job が新しい状態を上書きしないようにする。

## 一次ソース

| 関心事 | 一次ソース |
|---|---|
| アップロード検証と受理 | `app/Http/Requests/StoreObservationRequest.php`、`app/Http/Controllers/ObservationController.php` |
| 画像保存・正規化 | `app/Services/ObservationService.php`、`app/Jobs/AnalyzeObservationJob.php` |
| 安全性、対象選定、プロンプト | `app/Services/ImageAnalysisService.php` |
| モデル選択 | `app/Services/GeminiModelRegistry.php`、管理画面の設定処理 |
| TTS とキャッシュ | `app/Services/TtsService.php`、`app/Http/Controllers/TtsController.php` |
| 状態遷移と失敗処理 | `app/Jobs/AnalyzeObservationJob.php` と関連テスト |
