# APP-ICON-1 — Webアプリアイコン共通必須契約

利用者決定: 2026-12-05。実装Owner #61、横断適用Owner devflow #1303。元図案は各appが所有し、登録・検証の共通責務はSite Kitが所有する。

## 必須成果物・受入

| 用途 | 資産・登録 |
| --- | --- |
| ブラウザ/Hub | 正式SVGとHTML headのrel=icon（既存の同等形式も可） |
| iOSホーム画面 | 同図案180×180 PNG、rel=apple-touch-icon sizes=180x180 |
| Manifest | 同図案192×192・512×512 PNG、type/sizesを正しく宣言し、HTMLからmanifestを参照 |
| 共有プレビュー | 同じ512×512 PNGを再利用し、静的headの `og:image` に公開先の絶対HTTPS URLを1件指定 |
| 複数app | 各入口・画像・manifestを区別し、公開URLで同じappへ解決 |

SVGから派生画像をオフライン制作し、図案を変えない。iOSではapple-touch-iconがmanifest iconsに優先する（https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/）。既存同等実装は検証して維持する。既存maskable/monochrome variantはその目的を維持する。普通の正方形PNGをmaskableと偽らない。既存のid/start_url/scope/display/その他owner設定は保持。新規manifestは明示した開始ページと相対scopeを使い、移植性のためidを省略して標準のstart_url由来identityを用いる（idの相対解決はorigin基準: https://www.w3.org/TR/appmanifest/）。異なるappの開始ページを共用しない。起動方式はowner指定。manifest追加に伴う表示モード変更はowner要求に従う。

2026-12-05追加決定：5D Gomoku #47 / PR #48 で既存512 PNGを `og:image` に指定し、利用者がiOS共有画面の表示改善を確認した。共有プレビューもアイコン設定の必須契約に含める（Site Kit #63）。表示倍率はOS・共有先に依存し、各端末で同一の描画結果を保証するものではない。別画像や実行時SEO adapterは不要。

## 共通実装

`packages/features/app-icons.mjs` はNode 22のビルド時CLI。外部依存・ブラウザJS・通信・service worker・キャッシュ登録を追加しない。appごとの設定は `spikes/m0/app-icons.json` を参照。各appで entry/svg/touch/png192/png512/manifest を公開成果物root相対で指定し、新規manifestの場合のみ createManifest を明示する。既存manifestの場合は createManifest を省略する。設定rootの `publicBaseUrl` は実際の公開成果物rootを表す末尾 `/` 付きの絶対HTTPS URL（例 `https://kinoko34077.github.io/kinotch-site-kit/`）。`png512` をそのrootに対して解決し、app固有の `og:image` を生成する。公開先を推測しない。旧固定版の利用側は版更新時にこの設定1項目を追加する。

HTMLの静的headに `<!-- kinotch-app-icons -->` または開始・終了markerで囲んだ既存iconブロックを1か所置く。既存の競合するfavicon/touch/manifestリンクおよび `og:image` 系メタデータをブロック外に残さない。既存の共有画像指定は所有者の確認の下で管理ブロックへ移す。OGタイトルなど別メタデータは保持する。base要素がある場合はhost adapterを要する。生成先を実際の公開成果物rootとし、ownerが既存公開経路へ接続する。

```sh
node packages/features/app-icons.mjs apply OUTPUT_ROOT CONFIG_JSON
node packages/features/app-icons.mjs verify OUTPUT_ROOT CONFIG_JSON
```

applyは全appの相対パス・ファイル・PNG IHDR寸法・既存manifest・競合を検証してからHTMLの明示ブロック（共有プレビューを含む）とmanifest iconsのみ整合する。既存manifestのその他の値を保持し、再実行で同じ結果となる。verifyは出力が生成結果と一致することを読み取りのみで確認する。画像の完全decode・同図案・実公開HTTP/MIME/パス・iOS実機は別の受入証拠。CSP/公開範囲を無断で緩めない。新規のSW/オフライン/push/auth/権限は本契約の対象外。

## 検証・導入

既存Site KitのVanilla/React公開buildを代表2入口とする。PNG 6点は承認済み原本からの派生、既存SVGは不変。既存CIで静的契約テストと両hostの実buildを実行。公開後は各入口のHTML・manifest・PNG解決に加え、共有画像URLと512 PNGのHTTP/MIME/寸法を確認する。既存appへの横断適用はdevflow #1303で有限管理。共通機構は他repoへのソース複製でなく、同一正本の固定版をbuild/検証時に利用する。既存同等の検証済み実装を不要に置換しない。正式なパッケージリリースや新しい公開範囲は本契約に含まない。
