export function LegalLinks() {
    return (
        <div
            role="group"
            aria-label="利用条件"
            className="flex flex-wrap justify-center gap-x-4 text-xs text-brand-primary-dark"
        >
            <a className="py-3 underline" href="#/terms">
                利用規約
            </a>
            <a className="py-3 underline" href="#/privacy">
                プライバシーポリシー
            </a>
        </div>
    );
}

export default function Legal({ privacy }: { privacy: boolean }) {
    return (
        <article className="space-y-4 break-words leading-relaxed">
            <a href="#/settings" className="inline-block py-2 font-bold text-brand-primary-dark">
                ‹ 設定へ
            </a>
            <h1 className="text-2xl font-bold">{privacy ? 'プライバシーポリシー' : '利用規約'}</h1>
            {privacy ? (
                <>
                    <h2 className="lens-section-title">端末に残るもの</h2>
                    <p>
                        LensClipは写真、名前、判定結果、設定、発音の音声をこのブラウザに保存します。ほかの端末には同期しません。図鑑の削除は設定から、写真の削除は写真のメニューからできます。サイトのデータを消すと図鑑も消えます。
                    </p>
                    <p>
                        バックアップには写真と記録、保存した撮影場所が含まれます。ファイルは暗号化されません。不要になったファイルはご自身で削除してください。
                    </p>
                    <h2 className="lens-section-title">写真の判定と発音</h2>
                    <p>
                        初回に同意すると、新しく追加した写真を縮小し、位置情報などの付加情報を除いてCloudflare経由でGoogleのGeminiに送ります。圏外で追加した写真はオンラインでアプリを開いたときに送ります。送信前は写真の画面で取り消せます。
                    </p>
                    <p>
                        範囲を指定した場合はその部分だけを送ります。訂正した名前で説明の更新を選んだときは、写真と入力した名前を送ります。発音は別に同意を得て、保存済みの音声がない場合に英語名だけを送ります。
                    </p>
                    <p>
                        LensClipのサーバーには写真や回答を保存しません。送信した情報にはGoogleの
                        <a
                            className="underline"
                            href="https://ai.google.dev/gemini-api/terms"
                            rel="noreferrer"
                            target="_blank"
                        >
                            Gemini API利用規約
                        </a>
                        が適用されます。端末の記録を削除しても送信済みの情報は取り消せません。
                    </p>
                    <h2 className="lens-section-title">地図と画像検索</h2>
                    <p>
                        撮影場所の保存は任意です。設定をオンにすると、追加する写真に含まれる位置情報を保存します。「現在地を付けて撮る」で撮影場所が写真にないときは、端末に許可を求めて現在地を使います。
                    </p>
                    <p>
                        地図を表示するとOpenStreetMapに表示範囲が伝わります。Google
                        マップを開くと座標が、画像で見比べると名前がGoogleに渡ります。
                    </p>
                    <h2 className="lens-section-title">通信と利用状況</h2>
                    <p>
                        配信や不正利用の防止のため、CloudflareがIPアドレスなどの通信情報を処理します。利用上限と費用の確認には、回数や使用量の数値を使います。写真、入力した名前、AIの回答を利用状況のログに記録しません。
                    </p>
                </>
            ) : (
                <>
                    <p>
                        LensClipは身近なものを写真で調べ、自分の図鑑に残せるサービスです。18歳以上の方が操作してください。
                    </p>
                    <h2 className="lens-section-title">写真を選ぶとき</h2>
                    <p>
                        利用する権利のある写真を選び、人物や個人情報が写った写真は送らないでください。訂正する名前にも個人情報を含めないでください。写真の権利は権利者に帰属します。
                    </p>
                    <h2 className="lens-section-title">判定結果について</h2>
                    <p>
                        名前や説明には誤りが含まれることがあります。食べられるか、触っても安全かなど、健康や安全に関わる判断には使わないでください。
                    </p>
                    <h2 className="lens-section-title">保存と利用上限</h2>
                    <p>
                        図鑑は端末に保存されます。運営者は復旧できません。機種変更やブラウザのデータ削除の前に
                        <a className="underline" href="#/settings/backup">
                            バックアップ
                        </a>
                        を取ってください。
                    </p>
                    <p>
                        利用上限や保守、外部サービスの状況によって、判定や発音が使えないことがあります。第三者の権利を侵害する行為、利用制限の回避、サービスの運営を妨げる行為を禁止します。
                    </p>
                </>
            )}
            <h2 className="lens-section-title">変更とお問い合わせ</h2>
            <p>内容を変更する場合は、このページに変更内容と適用日を掲載します。</p>
            <p>
                LensClip 運営者　河村信一
                <br />
                <a className="underline" href="mailto:corocorococoro@gmail.com">
                    corocorococoro@gmail.com
                </a>
            </p>
            <LegalLinks />
        </article>
    );
}
