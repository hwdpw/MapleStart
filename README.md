# 落枫起始页 🍁

一个简洁优雅的浏览器起始页，集成强大搜索功能与常用导航，旨在显著提升日常浏览效率。支持多引擎搜索，搭配响应式布局和可自定义快捷键，完美适配个人习惯。轻量灵活，高度可个性化，让上网体验更高效、更舒适！

## 功能

- **多引擎搜索**：支持 Google GitHub Spotify ......
- **响应式设计**：适配桌面和移动端与手表端
- **快捷键**
  - `Alt + 1` 到 `Alt + 0` 切换搜索引擎
  - `Enter`：未聚焦时快速触发隐藏搜索
- **导航按钮**：快速访问常用网站
- **一言引用**：底部显示随机名言
- **动态时钟**：实时显示当前时间

## 预览

![预览](MapleStart.png)

## 使用方法

1. 本地预览（推荐）

   ```bash
   ./preview.sh              # 启动，浏览器打开 http://localhost:8080
   ```

   - 优先用容器里的 nginx 预览，和服务器同款；不需要 npm / live-server / Node。
   - 静态文件是只读挂载，改完 HTML/CSS/JS 直接刷新浏览器即可，不用重建容器。
   - 只挂载 `index.html`、`css/`、`js/`、`img/`，不会把 `.git` 暴露给 nginx。
   - 如果 Docker 镜像拉不下来（daemon 没配代理），脚本会自动回退到 Python 内置服务器，同样零下载。
   - nginx 方式关闭：`docker compose down`；Python 方式关闭：按 `Ctrl-C`。

   > 想长期用 nginx 方式，需要给 Docker daemon 配一次代理（现有代理是 `http://127.0.0.1:7897`），然后执行 `docker compose up -d`。

2. 快速确认
   - 直接双击 `index.html` 也能看页面；但 `file://` 下浏览器可能拦截一言 API 的跨域请求，正式预览请用上面的 nginx 容器。

3. 部署
   - 上传到静态托管服务
   - 访问根目录下的 index.html

4. 在线使用
   - [MapleStart](https://start.hwd.pw)

## 安装与配置

- 项目无构建步骤、无 npm 依赖；本地预览唯一依赖是 Docker。
- `nginx.conf` 是本地预览的服务器配置（首页回退、静态资源缓存、隐藏文件拒绝），与线上 nginx 行为保持一致。

- 可自定义
  - 修改 index.html 中的搜索选项和导航按钮
  - 调整 style.css 中的样式
  - 更新 script.js 中的搜索引擎 URL 或快捷键逻辑

## 技术栈

- HTML5
- CSS3
- JavaScript
- nginx（本地预览与线上部署）

## 版权与许可证

© 落枫

本项目秉承 [MIT License](LICENSE) 开源精神，诚邀您自由使用、探索与分享。若转载或传播，烦请标注项目原址。每一行代码，皆凝聚心血与热爱。若您觉得它有一丝美好，不妨点亮一颗 Star 你们支持是我前行的微光。若有意慷慨相助，欢迎移步 [Personal World](https://hwd.pw) ，一盏茶、一份鼓励，皆是对我莫大的温暖。

## 贡献

- 提交 Issue 或 Pull Request 到仓库

## 致谢

- [一言 API](https://hitokoto.cn/)
- [搜索图标](https://www.iconfont.cn/)
- [背景图片](https://www.peakpx.com/)
