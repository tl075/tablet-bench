# TABLET BENCH — タブレット横断スペック＆価格比較サイト

iPad（初代〜第11世代）、iPad mini（初代〜A20 Pro OLED）、iPad Air（初代〜M4）、iPad Pro（初代〜M5）、Xiaomi Pad（初代 Mi Pad〜Pad 8 Pro）、Redmi Pad（初代〜2 Pro）をはじめ、Galaxy Tab、Lenovo、Surface、Google、Amazon Fire、OPPO、OnePlus、HUAWEI、NEC、ALLDOCUBE まで **主要12メーカー・全120機種** を最大5台まで横並び比較できる静的Webサイトです。

- **1〜5台まで選択可能**（メーカー別絞り込み・検索・定番プリセット付き）
- **金・銀・銅の自動ランキング**（1位＝金、2位＝銀、3位＝銅。重量や価格は低いほど上位）
- **新品＆中古の価格比較＋元サイトへのハイパーリンク**（公式ストア / Amazon / 楽天市場 / メルカリ / イオシス）
- **GitHub Pages（無料）＋ GitHub Actions（無料）** による毎日自動価格更新に対応

---

## GitHub Pages で無料公開する手順（3ステップ）

1. GitHub で新しい **Public（公開）リポジトリ** を作成します（例: `tablet-bench`）。
2. このフォルダの中身をリポジトリの `main` ブランチへプッシュします。
   ```bash
   cd tablet-compare
   git init -b main
   git add .
   git commit -m "Initial commit: TABLET BENCH"
   git remote add origin https://github.com/<あなたのID>/<リポジトリ名>.git
   git push -u origin main
   ```
3. GitHub リポジトリの **Settings → Pages** を開き、**Source** で **GitHub Actions** を選択します。
   - 数十秒〜1分ほどで `https://<あなたのID>.github.io/<リポジトリ名>/` に公開されます。

---

## 毎日無料で価格を自動更新する方法（GitHub Actions）

`.github/workflows/update-prices.yml` が毎日 **日本時間 06:00** に自動実行され、`data/prices.json` を更新してリポジトリへコミットし、GitHub Pages を自動で再デプロイします。

### 楽天の最新実売価格をAPIで自動取得する（完全無料・おすすめ）
1. [楽天ウェブサービス](https://webservice.rakuten.co.jp/) に楽天アカウントでログインし、アプリを新規登録して **アプリID（Application ID）** を無料発行します。
2. GitHub リポジトリの **Settings → Secrets and variables → Actions → New repository secret** を開きます。
3. Name に `RAKUTEN_APP_ID`、Secret に取得したアプリIDを貼り付けて保存します。
4. リポジトリの **Actions** タブから **Update Tablet Prices → Run workflow** を押すと、すぐに手動テストできます。

※ Secrets 未設定の場合でもサイトは正常に動作し、公開構造化データ・中古ショップ価格チェックと最新の参考相場＋各ストア直リンクが表示されます。

---

## ローカルでのプレビュー方法

```bash
cd tablet-compare
python3 -m http.server 8080
```

ブラウザで `http://localhost:8080` を開いて確認できます。
