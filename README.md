# nijiiro

nijiiroは、単一サーバーで完結する、シンプルなATProtocol PDSです。

> [!WARNING]
> このリポジトリは、個人の実験プロジェクトです。セキュリティ的な監査は受けていませんので、自己責任での利用をお願いします。

## セットアップ

### 1. 秘密鍵とパスワードの生成

```sh
bun run setup

REPO_SIGNING_KEY=<hex>
ADMIN_PASSWORD=<base64>
```

続けて対話形式で Bluesky の表示名を入力すると、`records/app.bsky.actor.profile/self.json` が作成されます。

### 2. 環境変数の設定

```sh
cp .env.example .env
```

```env
REPO_DID=did:web:<your-domain>
REPO_HANDLE=<your-handle>
REPO_SIGNING_KEY=<手順1の値>

ADMIN_PASSWORD=<手順1の値>
PDS_URL=https://<your-domain>
PORT=8080
```

DIDドキュメントはこれらの値から自動で生成されます。

### 3. サーバーの起動

```sh
bun run start
```

起動時にリポジトリがまだなければ、レコードから自動でビルドします。

DIDドキュメントが配信されているかの確認

```sh
curl https://<your-domain>/.well-known/did.json
```

## 環境変数

| 名前               | 必須   | 説明                                                        |
| ------------------ | ------ | ----------------------------------------------------------- |
| `REPO_DID`         | はい   | アカウントのDID (例: `did:web:example.com`)                 |
| `REPO_HANDLE`      | はい   | ハンドル (例: `example.com`)                                |
| `REPO_SIGNING_KEY` | はい   | リポジトリの署名鍵 (hex)                                    |
| `ADMIN_PASSWORD`   | はい   | ログイン用パスワード                                        |
| `PDS_URL`          | いいえ | このサーバーの公開URL。デフォルトは `http://localhost:8080` |
| `PORT`             | いいえ | 待ち受けポート。デフォルトは `8080`                         |
| `DATA_DIR`         | いいえ | データの保存先。デフォルトは `.` (コンテナでは `/data`)     |

## データ

すべてのデータは `DATA_DIR` 以下に保存されます。

- `records/` レコード (JSON) と blob。バックアップが必要なのはここです。
- `repo/` レコードからビルドしたリポジトリ。削除しても次回起動時に再ビルドされます。`bun run build` で手動でビルドすることもできます。

## コンテナでの実行

`main` ブランチへの push で、GitHub Actions がイメージを `ghcr.io/marukun712/nijiiro` に公開します。

```sh
docker run --env-file .env -v ./data:/data -p 8080:8080 ghcr.io/marukun712/nijiiro:main
```

Kubernetes などにデプロイする場合は、以下を満たすように環境に合わせて設定してください。

- 環境変数を渡す。`REPO_SIGNING_KEY` と `ADMIN_PASSWORD` はシークレットとして扱う
- `/data` に永続ボリュームをマウントする
- ヘルスチェックには `GET /xrpc/_health` を使う
- `/xrpc/com.atproto.sync.subscribeRepos` の WebSocket を通す
- レプリカは1つにする。状態をファイルとメモリに持つため、複数台では動きません
