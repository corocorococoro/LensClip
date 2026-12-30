# LensClip

[公開中の LensClip](https://lensclip.crcrccr.workers.dev/) は、写真と記録を端末のブラウザに保存します。ログインは不要です。端末保存版の対象は18歳以上です。本番では初回の同意後、新しい写真を Gemini で自動判定します。

開発には Node.js 24 を使います。`npm ci` のあとに `npm run device:dev` で起動できます。PHP は不要です。[起動・公開と移行上の注意](docs/device.md) を参照してください。

[Laravel 版からの移行レポート](docs/laravel-to-cloudflare.md) に、保存先や AI 処理の変更点と、機種変更時の注意点をまとめました。

## 旧 Laravel 版（公開終了）

Railway での公開は終了しました。旧版のソースコードとテストはリポジトリに残しています。

旧版の開発環境の立ち上げは [セットアップ手順](docs/setup.md)、ドキュメントの責務と実装の入口は [ドキュメント台帳](docs/index.md) を参照してください。
