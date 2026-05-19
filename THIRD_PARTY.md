# 第三方与许可

本项目自己的代码使用 [GNU Affero General Public License v3.0 only](LICENSE)（AGPL-3.0-only）。

旧版纯静态发布 `static-v1.0.0` 仍按 MIT 协议提供；当前 `main` 及后续版本使用 AGPL-3.0。

## 运行时 npm 依赖

直接依赖：

| 包 | 协议 |
| --- | --- |
| express | MIT |
| pg | MIT |
| helmet | MIT |
| express-rate-limit | MIT |
| multer | MIT |
| cookie-parser | MIT |

传递依赖同样是 MIT、ISC、BSD-2-Clause、BSD-3-Clause、Apache-2.0 这类宽松协议；依赖本身没有 GPL/AGPL。

扫描方式：

```bash
docker compose exec app npm run licenses
```

本地有 Node 时也可以：

```bash
cd server
npm run licenses
```

脚本会读取 `package-lock.json` 和 `node_modules`，支持 `MIT OR Apache-2.0` 这类 SPDX 表达式；遇到未知或不在允许列表的许可证会返回非 0。

## 运行环境

| 组件 | 协议 | 是否必需 |
| --- | --- | --- |
| Node.js | MIT | 是 |
| PostgreSQL | PostgreSQL License | 是 |
| Nginx | BSD-2-Clause | 是 |
| Alpine Linux | 各软件包各自许可 | 基础镜像 |
| Docker Engine / Compose | Apache-2.0 | 是 |
| Caddy | Apache-2.0 | 可选，自动 HTTPS |
| Nginx Proxy Manager | MIT | 可选，外部反代 |

Caddy 只在启用 `--profile tls` 时运行；不启用时项目仍然只依赖 Nginx。

## 素材

- 背景图片：原始项目使用的 peakpx 图片，商用前请确认授权。
- 搜索引擎 SVG：原始项目使用的 iconfont 图标，商用前请确认授权。
- Spotify 图标：来自 Simple Icons（CC0-1.0），Spotify 商标归 Spotify AB 所有。
- 导航页站点图标：运行时从各站点获取的 favicon，不随项目分发，使用时遵循各站点条款。
- 字体：使用系统楷体，不随项目分发。

代码和依赖可以直接开源；商业化的主要注意点是图片和图标素材的授权。
