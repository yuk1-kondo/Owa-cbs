# 計画書 — 教室予約トップの初回読み込み改善

> **目的**: 利用者が「最初の読み込みに時間がかかる」と感じる原因を固定し、実装順・変更範囲・受け入れ条件・やってはいけないことを残す。  
> **対象**: 教室予約トップ `/`（本運用の主画面）。駐車場 `/parking` と管理 `/admin` は初回バンドルから外す対象であり、画面自体の高速化は後回し。  
> **作成日**: 2026-09-08  
> **実施状況（2026-09-09）**: フェーズ1（1-A / 1-B）とフェーズ2-A を本番反映済み。**本番 v2.22.0**。詳細は `HANDOVER_2026-09-09_first-load-and-parking-ux.md`。  
> **現状バージョン**: アプリ表示 `2.22.0`（`src/version.ts` / `package.json` 揃え済み）  
> **本番 Firebase プロジェクト例**: `owa-cbs`  
> **この文書の位置づけ**: 計画＋実施状況。未実施はフェーズ2-B / 2-C / フェーズ3。  
> **前提の記録**:
> - `HANDOVER_2026-08-27_ledger-first-load-parking.md`（空台帳対策と「初回は若干遅い」トレードオフ）
> - `HANDOVER_2026-04-15_ledger-firestore-rules.md`（教室列消失・Rules と一覧クエリ）
> - `HANDOVER_2026-09-09_first-load-and-parking-ux.md`（本計画の実施記録）
> - `TECH_MEMO_HANDOVER.md`

---

## 0. 一言で言うと

遅くなった主因は、駐車場機能の追加で **初回 JS が増えたこと** と、空台帳再発防止のため **認証・教室・予約が揃うまで台帳を出さない** ようにしたことの重ね合わせである。

空の `—` が残る不具合は戻さない。待ち時間だけを短くする。

---

## 1. 利用者から見た問題

| 項目 | 内容 |
|------|------|
| 報告 | 最近、最初の読み込みに時間がかかる |
| 対象画面 | 教室予約トップ（日付台帳） |
| 体感 | スケルトン（読み込み中）が長く、当日の教室列・予約セルが出るまで待つ |
| 発生しやすい条件 | 初回アクセス、ログイン済み（セッション復元あり）、校内回線・端末差 |

「最近」に対応するコード上の変化は **2026-08-27 前後の駐車場追加と台帳初回表示改修**（コミット `f1af21b` / `5704695`）。同日の引き継ぎにも「初回は若干遅いが実用の範囲」と明記されている。現場報告は、そのトレードオフが実運用で効いてきたものと見る。

---

## 2. 現状の初回ロード（実装に入る前の事実）

### 2.1 起動から表示までの直列

```
HTML + Google Fonts（Noto Sans JP 400/500/700）
  → main.js（約 231KB gzip、駐車場・管理画面を同梱）
  → config.ts: 環境変数が無い Hosting では同期 XHR で /__/firebase/init.json
  → Firestore persistentLocalCache（IndexedDB）初期化
  → Firebase Auth セッション復元
  → ログイン済みなら user_access_exclusions → user_access（ブロック確認、直列）
  → useAuth が authReady=true
  → ここから rooms / 当日 reservations / science_group_members / system_settings
  → 並行して admin_users を uid → email → legacy の最大 3 段（失敗時 1 秒リトライ）
  → isAdmin / isScienceMember 確定で rooms 再取得（roomsLoaded を false に戻す）
  → スケルトン解除 + 120ms
```

### 2.2 表示ゲート（これが「読み込み中」の長さそのもの）

`DailyLedgerView` は次が全部揃うまでスケルトンを維持する。

- `authReady`
- `roomsLoaded`（教室一覧の取得完了。0 件でも true）
- `reservationsLoading === false`（`MonthlyReservationsContext` の初回 `setRange` 完了）
- 解除後さらに `setTimeout(..., 120)`

`MonthlyReservationsContext` の `loading` 初期値は `true`。`setRange` が走るまで台帳は出ない。`setRange` は `authReady` 後にしか呼ばれない。

### 2.3 初回に走る Firestore 読取

| フェーズ | 対象 | 回数 | 備考 |
|----------|------|------|------|
| ブロック確認 | `user_access_exclusions/{uid}` → `user_access/{uid}` | 0〜2 | ログイン済みのみ。Auth コールバックをブロックする |
| 管理者判定 | `admin_users` | 1〜3 | uid → email → legacy。キャッシュあり |
| スーパー管理者 | `admin_users` 追加 | 0〜3 | `isAdmin` が true のときだけ |
| 権限リトライ | 上記の再実行 | +1 セット | permission-denied 時 **+1 秒** |
| 教室一覧 | `rooms` 全件 | 1（再実行あり） | ページネーションなし。権限変化で再取得 |
| 理科グループ | `science_group_members/{uid}` | 0〜1 | uid あり |
| 当日予約 | `reservations` 範囲クエリ | 1 | 失敗時 400ms 後に `getDocsFromServer` |
| 会議室パスコード | `system_settings/global` | 1 | `ReservationModal` が閉じたまま常時マウント |

目安:

- 未ログイン: 約 3 read（rooms / reservations / settings）＋ Auth 解決待ち
- ログイン済み一般: 約 7〜9 read
- ログイン済み管理者: 約 8〜12 read

`rooms` / `reservations` の Rules は **`allow read: if true`**（2026-08-27 本番復旧済み）。アプリだけが認証完了を待っている。

### 2.4 `/` で独立している `useAuth()`

フックであり Context ではない。呼ぶたびに `onAuthStateChanged` を登録し、発火のたびに `roomsService.clearRoomsCache()` する。

教室トップの初回マウント（2026-09-08 時点）:

| コンポーネント | 用途 |
|----------------|------|
| `MainApp` | `currentUser`（予約ボタンの disabled） |
| `AppHeader` | ログイン表示・管理リンク |
| `DailyLedgerView` | `authReady` / `isAdmin` / uid |
| `ReservationModal` | `isAdmin`（閉じたまま常時マウント） |

サイドパネルを開いたときだけ `SidePanel` と `ReservationDataProvider` が追加で登録する。

`adminCache` があるので管理者判定の **読取自体** は重複しにくい。問題は **教室キャッシュ破棄の多重実行** と、各所の `authReady` / `isAdmin` が微妙にずれること。

### 2.5 バンドル

- Create React App（`react-scripts` 5）
- `React.lazy` / ルート分割なし
- `App.tsx` が `MainApp` / `ParkingApp` / `AdminPage` を静的 import
- `AdminPage` が駐車場設定・CSV・ユーザー管理などを静的 import
- 本番 `main.js` 約 231KB gzip。非圧縮では Firebase SDK が支配的で、駐車場＋管理 UI が数十 KB 乗っている

### 2.6 8/27 引き継ぎとの差分（計画時点）

当時の残課題「教室トップで `useParkingAccess` が走る」は、現状の `MainApp` では解消済み。ヘッダーの駐車場リンクは権限判定なしで常時表示。教室トップの初回 Firestore に駐車場コレクションは出ていない。残っているのは **JS 同梱** と **認証・スケルトン待ち**。

---

## 3. 原因の整理（優先度）

### 高（体感に直結）

1. **スケルトンが予約取得完了まで外れない**（8/27 の意図的変更）  
   空セル防止と引き換えに「読み込み中」が伸びた。失敗時 400ms + サーバー直読みが重なる。
2. **公開データを `authReady` 待ち**  
   Rules は未ログイン読取可なのに、Auth 復元とブロック確認の後ろに教室・予約が並ぶ。
3. **`useAuth` の非 Context 化**  
   4 本のリスナー、教室キャッシュ破棄、権限確定後の rooms 再取得で `roomsLoaded` が戻る。
4. **コード分割なし**  
   教室トップでも駐車場・管理画面を毎回ダウンロード・パースする。

### 中

5. 管理者判定が台帳の再取得を引っ張る（3 段直列、permission-denied で +1 秒）
6. `ReservationModal` 常時マウント + `system_settings` 取得
7. Hosting 時の同期 XHR（`config.ts`）
8. Google Fonts と 512px favicon が初回ネットワークを奪う

### 低（今回の主対象外）

9. `rooms` 全件取得（件数は多くない想定）
10. 開発時 StrictMode の effect 二重実行
11. persistentLocalCache の初回 IndexedDB コスト（2 回目以降はプラス）

### 否定する原因

- 駐車場コレクションと教室 `reservations` の衝突（8/27 に否定済み）
- 教室トップでの駐車場 Firestore 読取（現状は走らない）
- 「データ量が増えただけ」を第一原因にする仮定（当日 1 日分クエリ。増分は副次）

---

## 4. 目標と非目標

### 目標

| 指標 | 目安 |
|------|------|
| 教室トップでスケルトンが外れ、教室列が見えるまで | 校内 Wi-Fi・通常端末で **2 秒以内**（要実測。現状比で体感が明確に短くなること） |
| 当日予約セルが埋まるまで | 列表示の直後〜数百 ms。失敗時はプレースホルダのまま再取得し、空の `—` で固まらない |
| 初回 JS | `/` から駐車場・管理チャンクを外す。gzip で **数十 KB 減** を狙う |

計測は実装ブランチで「スケルトン解除までの ms」を一時ログし、未ログイン / 一般 / 管理者で各 5 回取る。固定のラボ数値は持たない。

### 非目標（この計画ではやらない）

- Firestore Rules で `rooms` / `reservations` を再び認証必須にする
- 予約の `onSnapshot` 化（初回は速くならない。課金と複雑さだけ増える）
- 駐車場データの教室トップ先読み
- Vite 移行・大規模な状態管理の入れ替え
- 駐車場台帳・管理画面そのものの高速化（分割の恩恵は受ける）

### 守る仕様

- 未ログインでも当日台帳は見える（現行 Rules どおり）
- 理科専用教室は `filterScienceOnlyRoomsForViewer` で列から外す（厳密秘匿はクライアント＋運用前提。4 月の方針）
- ログイン後に予約が空のまま残らない（8/27 の `refetch` は残す）
- 一度出した台帳を、同一日の refetch で点滅させない（`revealedRef` は残す）
- ブロックユーザーは入れない（確認の **タイミング** は表示の後ろにずらしてよい。結果の扱い自体は変えない）

---

## 5. フェーズ計画

各フェーズは独立してデプロイ可能な単位にする。1 のあとで計測し、足りなければ 2 に進む。

---

### フェーズ 1 — 起動コストを落とす（効果大・表示ロジックはほぼ触らない）

**ねらい**: ダウンロードと認証の重複を先に減らす。空セル対策のスケルトン条件はまだ変えない。

#### 1-A. ルートのコード分割

| 項目 | 内容 |
|------|------|
| 変更 | `App.tsx` で `ParkingApp` / `AdminPage` を `React.lazy` + `Suspense` |
| フォールバック | 既存の読み込み中トーンに合わせた短いプレースホルダ（新規デザインを作らない） |
| 追加 | `AdminPage` 内の設定パネルも、選択中セクションだけ dynamic import できるならやる。必須はルート分割まで |
| 触らない | ルーティングパス、ヘッダーのリンク文言 |

受け入れ:

- `/` の初回ネットワークに `ParkingApp` / `AdminPage` のチャンクが無い
- `/parking` と `/admin` は従来どおり開き、遅延読み込みの一瞬以外の機能差が無い
- ビルド後に `build/static/js` が複数チャンクになる

#### 1-B. `AuthProvider` 化

| 項目 | 内容 |
|------|------|
| 新規 | `AuthProvider`（名前は既存の hooks 慣習に合わせてもよい）。`index.tsx` または `App.tsx` で 1 回だけ包む |
| 既存 `useAuth` | Provider 配下の購読フックに変える。呼び出し側の API（`currentUser`, `authReady`, `isAdmin` 等）は維持 |
| `clearRoomsCache` | **ログイン成功・ログアウト・uid 変化のときだけ**。`onAuthStateChanged` の毎回発火では捨てない |
| 管理者判定 | 1 箇所。`adminCache` は残してよい |

`useAuth` を呼んでいる箇所（2026-09-08）:

- `MainApp`, `AppHeader`, `DailyLedgerView`, `ReservationModal`
- `SidePanel`, `DailyReservationTable`, `ReservationDataContext`
- `ParkingApp`, `AdminPage` および `admin/*Settings`

受け入れ:

- 教室トップで `onAuthStateChanged` が 1 本
- ログイン切替で理科専用教室の見え方が取り違えられない（キャッシュ破棄のタイミング確認）
- 管理リンクの表示、予約作成ボタンの disabled、駐車場の権限判定が現行どおり

リスクと回避:

- 全画面が認証に依存するため、Provider の置き場所を間違えると真っ白になる → `App` 直下、Router の外または内のどちらでも全 Route を覆う
- `clearRoomsCache` を減らしすぎると理科フィルタが古い → uid / isAdmin / isScienceMember の変化では **フィルタの再計算** はする。Firestore の再取得はキャッシュが無いときだけ

---

### フェーズ 2 — クリティカルパスを短くする（体感の本丸）

**ねらい**: 教室列を先に出し、予約と権限は後から載せる。8/27 の「空のまま固まる」は再発させない。

#### 2-A. 公開データの先行取得

| データ | 方針 |
|--------|------|
| `rooms` | `authReady` を待たず取得開始 |
| 当日 `reservations` | 同上。`MonthlyReservationsContext` の初回 `setRange` をマウント時に走らせる |
| 理科フィルタ | 権限未確定のうちは **安全側**（理科専用列を出さない）。`isAdmin` / `isScienceMember` 確定後に列を足す |
| 管理者リンク・「予約を追加」 | 現行どおり権限・ログイン待ちでよい |

`ReservationDataContext`（サイドパネル用）も同じ `authReady` 待ちをしている。サイドパネルは初回非表示なので優先度は低いが、同じパターンなら揃える。

受け入れ:

- 未ログインで教室列が、Auth スピナーより先または同時に出始める
- ログイン済みでも、ブロック確認の完了を待たずに rooms / 当日予約のリクエストが飛ぶ
- 一般ユーザーに理科専用教室が先に見えてから消える、というチラつきは許容しない（最初から出さない）

#### 2-B. 権限判定を表示の後ろへ

| 項目 | 内容 |
|------|------|
| `isAdmin` / `isSuperAdmin` | ヘッダー・管理画面用。台帳の初回表示は待たない |
| `admin_users` lookup | 可能なら並列。将来は uid ドキュメントのみに寄せる（legacy はフォールバックのまま残してよい） |
| permission-denied の 1 秒固定待ち | トークン待ちに置き換えるか、短い指数バックオフ。**表示ゲートには使わない** |
| ブロック確認 | Auth コールバックをブロックしない。台帳は出し、blocked なら直後にログアウト＋メッセージ |

受け入れ:

- 一般ユーザーの台帳表示が、管理者 3 段 lookup の完了を待たない
- 管理者は数百 ms 遅れて「管理・設定」が出てよい
- ブロックユーザーは操作できない（一瞬台帳が見えても直ちに遮断）

#### 2-C. スケルトン条件の見直し

現行:

```
初回: authReady && roomsLoaded && !reservationsLoading が揃うまで出すな
その後: refetch では点滅させるな
末尾 +120ms
```

変更後:

```
初回: 教室一覧が 1 回でも返ったら表を出す（0 件でも出す。現行 roomsLoaded の意味は維持）
予約未着: セルはプレースホルダ（既存スケルトン部品をセル単位で流用。新規デザイン禁止）
予約到着 / 失敗リトライ後: セルを埋める。revealedRef で表全体の点滅はしない
権限後追い: 理科列の追加・削除は行単位。表をスケルトンに戻さない
120ms 固定待ち: 削除、または 0 に近い値。視覚的チラつきが残る場合のみ短い delay
```

`MonthlyReservationsContext`:

- 失敗時 400ms + `fromServer` リトライは **残す**（空のまま固まる対策）
- `setRange` の同一範囲スキップも残す
- uid 変化時の `refetch` は残す（8/27 のログイン後空台帳対策）
- 初回成功後に権限が来ても、同じ日付で `loading=true` に戻して表を消さない

受け入れ:

- 教室列が見えてから予約が埋まるまでの空白は短い。固まって全部 `—` のまま、にはならない
- 日付移動中は現行どおりボタン disable でよい
- 未ログイン → ログインで当日予約が補完される

リスク:

- 予約が極端に遅いと「列だけ先に出る」が再発して見える  
  → セル側プレースホルダを残し、コンテキスト `loading` はナビ disable に使う。表全体は消さない
- `isAdmin` 確定で rooms を取り直すと列が増えてレイアウトが跳ぶ  
  → 理科専用は後から **追加のみ**（一般ユーザーには最初から出さないので、管理者だけ列が増える）

---

### フェーズ 3 — 初回の雑務を遅延（仕上げ）

優先度は 1・2 の実測後。効果が小さいものはスキップしてよい。

| ID | 内容 | 期待 |
|----|------|------|
| 3-A | `ReservationModal` は `isOpen` のときだけマウント。`system_settings` もその時 | 初回 1 read 削減、useAuth も 1 本減る（1-B 後は効果が薄い） |
| 3-B | Firebase 設定の同期 XHR 廃止。CI / デプロイで `REACT_APP_FIREBASE_*` を埋め込むか、非同期初期化 | Hosting 初回のメインスレッド停止をなくす |
| 3-C | Noto Sans JP は使うウェイトだけセルフホスト、またはシステムフォント優先。favicon は SVG / 小さい PNG。`logo512.png` を icon に使わない | フォントと画像の競合を減らす |
| 3-D | `console.log` の本番抑制（認証・Firestore クエリの雑多ログ） | 低スペック端末のメインスレッド |

3-B は初期化順を壊すと全画面が死ぬ。フェーズ 1・2 が安定してからにする。

---

## 6. 実装時のファイル案内

| 領域 | パス |
|------|------|
| ルート・分割 | `classroom-reservation/src/App.tsx` |
| 認証フック | `classroom-reservation/src/hooks/useAuth.ts`（Provider 化） |
| Auth コールバック / ブロック | `classroom-reservation/src/firebase/auth.ts` |
| 管理者判定 | `classroom-reservation/src/firebase/admin.ts`, `adminCache.ts` |
| 教室・予約取得 | `classroom-reservation/src/firebase/firestore.ts` |
| 台帳ゲート | `classroom-reservation/src/components/DailyLedgerView.tsx` |
| 予約 Context | `classroom-reservation/src/contexts/MonthlyReservationsContext.tsx` |
| 教室トップ構成 | `classroom-reservation/src/components/MainApp.tsx` |
| ヘッダー | `classroom-reservation/src/components/layout/AppHeader.tsx` |
| モーダル | `classroom-reservation/src/components/ReservationModal.tsx` |
| 理科フィルタ | `classroom-reservation/src/utils/roomAccess.ts`, `hooks/useScienceGroupMembership.ts` |
| Firebase 初期化 | `classroom-reservation/src/firebase/config.ts` |
| HTML / フォント | `classroom-reservation/public/index.html` |
| Rules（参照のみ。この計画では変更しない） | `firebase-app/firestore.rules` |

駐車場側は分割の import 先として触る。台帳のスケルトンを変えるなら `ParkingLedgerView` は教室と挙動を揃えるか、利用頻度が低いので **教室だけ先に変えて駐車場は据え置き** でもよい。揃える場合はフェーズ 2 の末尾で同じゲート変更を移植する。

---

## 7. 推奨する実装順（作業チケット）

1. 現状の校内実機で、未ログイン / 一般 / 管理者のスケルトン解除時間をメモ（改善前ベースライン）
2. フェーズ 1-A コード分割 → プレビューチャンネルで `/` `/parking` `/admin` を開く
3. フェーズ 1-B AuthProvider → ログイン・ログアウト・管理リンク・理科列
4. 再計測。2 秒に近い・報告が収まりそうならフェーズ 3 の軽いものだけ
5. まだ遅いならフェーズ 2-A → 2-C → 2-B の順（スケルトン緩和を権限移動より先にすると、切り分けがしやすい）
6. フェーズ 3 は実測で効きそうなものだけ
7. `version.ts` と必要なら `package.json` を上げて Hosting デプロイ。Rules は出さない

1 つの PR に 1 フェーズが望ましい。2 は表示条件が変わるのでレビューを厚くする。

---

## 8. テスト計画

### 8.1 教室トップ（必須）

- [ ] 未ログイン: 読み込み中のあと、当日の教室列と予約が出る
- [ ] 一般ログイン（セッションあり）: 同上。理科専用教室は出ない
- [ ] 理科メンバー: 専用教室列が出る。出るタイミングが遅れても、一般教室が消えてやり直さない
- [ ] 管理者: 全列。ヘッダーに「管理・設定」
- [ ] ブロックユーザー: 操作できない（ログアウトまたは拒否）
- [ ] 未ログイン → ログイン: 自分の予約・フィルタが正しく、空のまま残らない
- [ ] 日付の前日 / 今日 / 翌日: 空のまま固まらない。移動中の二重表示で壊れない
- [ ] 予約作成・削除後、同一日の台帳が点滅しすぎない
- [ ] 教室セルクリック → 予約追加（ログイン時）

### 8.2 分割後の他画面

- [ ] `/parking` 初回だけ短い待ちのあと、台帳が出る
- [ ] `/admin` 各セクション（一般管理者はスーパー専用がグレーアウト）
- [ ] ヘッダーの教室 / 駐車場 / 管理の行き来

### 8.3 回帰（触った状態の周辺）

- [ ] 会議室パスコード削除（モーダル遅延マウント後）
- [ ] 「自分の予約のみ」
- [ ] モバイルの予約シート（`ReservationSheet`）

### 8.4 検証手段

ブラウザで本番相当（プレビューチャンネル）を、キャッシュなしと 2 回目アクセスの両方で見る。開発の StrictMode 二重実行だけを根拠にしない。

---

## 9. ロールバック

| フェーズ | 戻し方 |
|----------|--------|
| 1-A | lazy を静的 import に戻す。チャンク名依存のキャッシュ問題は通常なし |
| 1-B | `useAuth` をフック実装に戻す。呼び出し側 API を変えていなければ差分は Provider 周りに閉じる |
| 2 | `DailyLedgerView` のゲートと `setRange` の `authReady` 待ちを 8/27 時点に戻す。空セル対策は復活する |
| Rules | この計画では変更しない。問題が出ても Rules ロールバック作業は発生させない |

Hosting のみ戻す。`firestore:rules` を巻き込まない。

---

## 10. やってはいけないこと（再掲）

1. **Rules だけ先に厳しくする** — 2026-04 と 8/27 に教室列消失が起きている
2. **空きセル防止を捨てて速さだけ取る** — 予約失敗を無視して表を出すと 8/27 の不具合が戻る
3. **`clearRoomsCache` を完全削除** — ログイン切替で理科の見え方が残る
4. **教室トップで駐車場を先読み** — 使わない通信を増やす
5. **大きなリライト**（Vite、グローバルストア新設、予約のリアルタイム化）を同 PR に混ぜる

---

## 11. 成果物とドキュメント更新（実装時）

実装が終わったら（この計画書の作成時点ではまだやらない）:

- `version.ts` を上げる
- 本ファイルに「実施結果」節を追記するか、`HANDOVER_YYYY-MM-DD_first-load.md` を新しく書く
- `TECH_MEMO_HANDOVER.md` の関連ファイルと改訂履歴を更新する
- 8/27 文書 §5 の残課題（Context 化、初回体感）を「対応済み / 一部対応」に更新する

---

## 12. 改訂履歴（この計画書）

| 日付 | 内容 |
|------|------|
| 2026-09-08 | 初版。原因調査に基づくフェーズ計画。未実装。 |
| 2026-09-09 | フェーズ1（1-A / 1-B）とフェーズ2-A を本番反映（v2.21.0 / v2.22.0）。駐車場UX・駐車場名も同日対応。実施詳細は `HANDOVER_2026-09-09_first-load-and-parking-ux.md`。 |

---

## 13. 実施結果サマリ（2026-09-09）

| フェーズ | 状態 | 本番バージョン | 備考 |
|----------|------|----------------|------|
| 1-A コード分割 | **完了** | v2.21.0 | main.js 約 −21KB gzip |
| 1-B AuthProvider | **完了** | v2.21.0 | リスナー 1 本化。呼び出し側 API 不変 |
| 2-A 公開データ先行取得 | **完了** | v2.22.0 | 予約は表示日1日分のみ。本番確認OK |
| 2-B 管理者判定の後追い | 未実施 | — | 必要なら次候補 |
| 2-C スケルトン緩和 | 未実施 | — | 空セル再発リスク。急がない |
| 3 仕上げ | 未実施 | — | 効果小。必要なら後から |

付帯対応（同日）:

- 駐車場ログインバナー削除・スロットクリックでログイン（v2.21.0）
- 駐車場4枠の名称変更＋`ensureSpots` による既存名同期（v2.21.0）

デプロイ方針: いずれも **Hosting のみ**。Rules は出していない。

---

*このファイルは 2026-09-08 時点の教室トップ初回読み込み改善の計画用です。実施記録の詳細は `HANDOVER_2026-09-09_first-load-and-parking-ux.md` を参照。*
