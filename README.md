# MapleStart 🍁

一个简洁的浏览器起始页，带搜索、快捷链接、个人导航页和后台管理。项目自带 Nginx，Docker 一条命令即可运行。

纯静态版保留在 `static` 分支，对应标签 `static-v1.0.0`；`main` 是带后台的完整版。

## 功能

- 多引擎搜索，默认 Bing、Bilibili、Translate、Google、Stack Overflow、GitHub、YouTube、Wikipedia、WolframAlpha、Spotify
- 快捷链接、个人导航页 `/nav`
- 后台管理搜索引擎、快捷链接、导航分类与站点
- 日/夜背景按时间自动切换
- 支持中英文、导入导出、拖拽排序、SVG 图标
- 可选 Caddy 自动 HTTPS，也兼容已有的 Nginx Proxy Manager

## 预览

![预览](MapleStart.png)

## 快速开始

```bash
cp .env.example .env
```

修改 `.env` 里的数据库密码、管理员密码和会话密钥。至少把这三个换掉：

```env
POSTGRES_PASSWORD=...
ADMIN_PASSWORD=...
SESSION_SECRET=...
```

生成随机密钥：

```bash
openssl rand -hex 32
```

启动：

```bash
docker compose up -d --build
```

访问：

```text
首页     http://服务器IP:25250/
登录     http://服务器IP:25250/login
后台     http://服务器IP:25250/admin
导航页   http://服务器IP:25250/nav
```

只有 `25250` 对外。`3210` 是 app 容器内部端口，不映射到宿主机，不需要记。

## 域名与 HTTPS

域名和证书不在后台配置：

| 场景 | 域名 | 证书 |
| --- | --- | --- |
| 没有 NPM | `.env` 的 `APP_DOMAIN` | 自带 Caddy 自动申请 |
| 已经有 NPM | NPM Proxy Host | NPM 自动申请 |

### 没有 NPM

DNS 把域名指向服务器，放行 `80`、`443`，然后：

```env
APP_DOMAIN=start.example.com
BIND_ADDR=127.0.0.1
TRUST_PROXY=2
```

```bash
docker compose --profile tls up -d --build
```

Caddy 会自动申请和续期证书，数据保存在 `data/caddy/`。查看日志：

```bash
docker compose logs -f edge
```

### 已经有 NPM

不要启用 `tls` profile。让 NPM 和 MapleStart 接入同一个 Docker 网络，NPM 转发到：

```text
maplestart-web:80
```

或者让 NPM 通过宿主机端口访问：

```text
host.docker.internal:25250
```

NPM 的 Advanced 里加：

```nginx
client_max_body_size 15m;
```

`.env` 设置：

```env
BIND_ADDR=127.0.0.1
TRUST_PROXY=2
```

如果使用 `host.docker.internal:25250`，`BIND_ADDR` 保持 `0.0.0.0`。

## 后台

后台入口固定为 `/admin`。未登录访问会返回 `404`，不会跳转到登录页。

登录地址可以在「站点设置」里修改，默认是 `/login`。修改后旧地址返回 `404`。

登录失败一次后会要求输入验证码；不会因为失败次数多而把正确密码锁死。

忘记登录地址：

```bash
docker compose exec db psql -U maplestart -d maplestart \
  -c "select value from settings where key='loginPath';"
```

「公开地址」是可选项，只做 Host 跳转，不负责 DNS 和证书。不需要就留空。

## 配置

| 变量 | 说明 |
| --- | --- |
| `HTTP_PORT` | 对外端口，默认 `25250` |
| `BIND_ADDR` | `0.0.0.0` 对外，`127.0.0.1` 只给本机或同网络反代 |
| `POSTGRES_PASSWORD` | 数据库密码 |
| `ADMIN_USERNAME` | 首次初始化的管理员用户名 |
| `ADMIN_PASSWORD` | 首次初始化的管理员密码 |
| `SESSION_SECRET` | 会话签名密钥，至少 32 位 |
| `TRUST_PROXY` | 自带 Nginx 一层填 `1`，前面还有 NPM/Caddy 填 `2` |
| `APP_DOMAIN` | 启用 Caddy HTTPS 时填写 |
| `NPM_REGISTRY` | 构建镜像时的 npm 镜像源 |

## 数据

持久化数据都在 `data/`：

```text
data/postgres/   PostgreSQL
data/uploads/    上传的背景图
data/caddy/      Caddy 证书和状态
```

备份：

```bash
docker compose --profile tls stop
tar -czf maplestart-data-$(date +%F).tar.gz data
docker compose --profile tls start
```

清空并重新初始化：

```bash
./reset.sh
```

## 安全

- 使用强密码和至少 32 位 `SESSION_SECRET`
- 公网部署使用 HTTPS
- 用 NPM/Caddy 时把 `BIND_ADDR` 改成 `127.0.0.1`
- 前面有两层反代时把 `TRUST_PROXY` 改成 `3`
- 不要依赖 CORS 做访问控制，CORS 只约束浏览器

## 许可证

当前版本使用 [GNU Affero General Public License v3.0 only](LICENSE)（AGPL-3.0-only）。

可以自由使用、修改、自托管和分发。如果将修改后的版本作为网络服务提供，需要向用户提供对应源码。闭源商业使用需要单独的商业授权，联系方式见 [NOTICE](NOTICE)。

旧版纯静态发布 `static-v1.0.0` 仍按 MIT 协议提供。

## 致谢

- [一言 API](https://hitokoto.cn/)
- [搜索图标](https://www.iconfont.cn/)
- [背景图片](https://www.peakpx.com/)
