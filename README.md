# LensClip

[公開中の LensClip](https://lensclip.crcrccr.workers.dev/) は、写真と記録を端末のブラウザに保存します。ログインは不要です。端末保存版の対象は18歳以上です。本番では初回の同意後、新しい写真を Gemini で自動判定します。

開発には Node.js 24 を使います。`npm ci` のあとに `npm run device:dev` で起動できます。PHP は不要です。[起動・公開と移行上の注意](docs/device.md) を参照してください。

## 従来のサーバー保存版

身の回りで見つけたものを撮影し、AI で調べ、親子で見返せる自分だけの図鑑として残す Web アプリです。

[デモ](https://lensclip.up.railway.app/)

開発環境の立ち上げは [セットアップ手順](docs/setup.md)、ドキュメントの責務と実装の入口は [ドキュメント台帳](docs/index.md) を参照してください。
