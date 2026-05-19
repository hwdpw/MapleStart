# MapleStart 维护笔记

这份文件是给自己看的部署和维护笔记，不属于对外 README。

## 端口约定

- `25250`：唯一对外入口，由自带 Nginx 监听。
- `3210`：app 容器内部端口，不映射宿主机。
- `5432`：PostgreSQL 容器内部端口。
- `80/443`：启用 Caddy 时由 edge 容器使用。

不要再用 `3210` 访问页面。调试 app 可以在服务器上执行：

```bash
docker compose exec app wget -qO- http://127.0.0.1:3210/api/health
```

## 后台入口

- 后台固定 `/admin`。
- 未登录访问 `/admin` 返回 `404`。
- 登录地址可改，默认 `/login`。
- 改登录地址后，旧 `/login` 返回 `404`。
- 登录失败一次后要求验证码，不设硬锁定；正确密码 + 验证码仍可登录。
- 不提供单独修改后台路径的配置，避免多一个入口要记。

忘记登录地址：

```bash
docker compose exec db psql -U maplestart -d maplestart \
  -c "select value from settings where key='loginPath';"
```

## 域名和证书

后台不配置证书。

### 没有 NPM

`.env`：

```env
APP_DOMAIN=start.example.com
BIND_ADDR=127.0.0.1
TRUST_PROXY=2
```

DNS 指向服务器，放行 `80/443`，然后：

```bash
docker compose --profile tls up -d --build
```

Caddy 自动申请证书，证书在 `data/caddy/`。

### 有 NPM

不要启用 `tls` profile。NPM 负责域名和证书，转发到：

```text
maplestart-web:80
```

或者：

```text
host.docker.internal:25250
```

NPM 加：

```nginx
client_max_body_size 15m;
```

`.env`：

```env
BIND_ADDR=127.0.0.1
TRUST_PROXY=2
```

如果 NPM 通过 `host.docker.internal` 访问宿主机端口，`BIND_ADDR` 保持 `0.0.0.0`。

## 公开地址

后台「公开地址」只做 308 Host 跳转，不负责 DNS/证书。

填了域名后，IP 会跳到域名。域名或证书没准备好时不要填，否则会把自己锁在外面。

恢复：

```bash
docker compose exec db psql -U maplestart -d maplestart \
  -c "delete from settings where key='publicUrl';"
docker compose restart app
```

## 默认数据

默认搜索引擎来自旧静态版的顺序和图标，最后一个从 QQ 音乐改为 Spotify：

```text
Bing
Bilibili
Translate
Google
Stack Overflow
GitHub
YouTube
Wikipedia
WolframAlpha
Spotify
```

旧数据库会通过 `engineSeedVersion` 自动迁移：

- v1：补齐到 10 个默认引擎。
- v2：把默认 QQ 音乐替换成 Spotify。
- v3：较早的补齐逻辑。
- v4：再次检查并补齐缺失的默认引擎，修复只升级了一部分的情况。

只补缺失的 slug，不覆盖用户自己改过的同名引擎。

## 许可证

当前 `main` 使用 `AGPL-3.0-only`。

- 自托管、修改、分发可以。
- 修改后作为网络服务提供，需要提供对应源码。
- 闭源商业使用需要单独商业授权。
- 旧 `static-v1.0.0` 仍是 MIT，已发布的旧版本不能追溯更改。

如果以后接受外部贡献，建议要求贡献者同意重新授权条款，否则商业双授权会变复杂。

## 常用命令

```bash
docker compose up -d --build
docker compose ps
docker compose logs -f app
docker compose logs -f edge
docker compose exec app npm run licenses
./reset.sh
```

更新服务器：

```bash
cd ~/work/MapleStart
git pull
docker compose up -d --build
```

`.env` 不在 Git 里，拉代码不会更新它。
