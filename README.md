# CircleNote Android

一款可以圈选原文、批注和修改笔记的 Android 应用。支持本地 HTML、Markdown 和 TXT，提供文档历史、导入导出、PDF、GitHub 目录和内置 Hermes。手机端界面与 Android 工程都在这个仓库中。

**应用 ID** 为 `com.circlenote.standalone`，支持 Android 7.0+ 的 ARM64 设备。首次启动使用独立存储，内置示例指南。GitHub、云目录、远程服务和模型账号均由使用者配置。

## 应用更新

0.1.27（versionCode 37）新增可选的云端分发。已有 0.1.26 的设备先用同包名、同签名的新版 APK 覆盖安装一次。在「设置 → 应用更新」检查。手机前台通过独立的 WSS 连接接收版本变动提示，随后用 HTTPS 验签、下载差异文件。离线时仍可使用本地笔记。应用关闭时不保持更新连接。更新无需授权读取笔记。

- 发布机在构建时通过 `CIRCLENOTE_UPDATE_FEED` 指定本版本的 HTTPS 分发根地址。个人安装包的地址可以从 APK 中提取，仅能下载该版本的发布文件。不要将个人构建、分发地址或密钥提交到仓库。未设置时不启用云端通知和整包更新。
- 界面修订按原生版本号隔离。自定义 HTTPS 界面地址优先，留空使用内置分发地址。网络访问失败时可使用已配置并有授权的 GitHub 更新源。签名验证失败时停止。仍支持手动导入签名 ZIP。
- 完整 APK 使用单独的签名清单，仅从内置分发地址获取。点击「下载并安装」后，如系统要求允许安装应用，按提示授权并回到本页再次点击。保持应用在前台，校验后在系统安装器确认。无需卸载旧版。
- 发布脚本和服务部署说明位于独立的 circlenote-phone-bridge 工程的 `updates/README.md`。

## 配对 Windows 电脑

0.1.29 新增「设置 → 电脑与 Agent 连接 → 已授权电脑」。手机可为每台电脑分别选择目录、只读或读写权限和期限。默认只读，默认勾选本地笔记的项目总览。授权只覆盖目录直属的 HTML、Markdown 和 TXT，单篇上限 1,000,000 字节。导入笔记本授权的是手机应用内副本。子目录需要另选。

解压 Windows x64 便携包，打开 Start.cmd，选择匹配版本。在手机「配对 Windows 电脑」里选择权限，生成 5 分钟一次性配对码，直接输入电脑。主版和 Spatial 分别配对。手机联网并运行连接服务时，电脑可直接读写，保存后回读核对。内容变化会阻止写入，请保留草稿并重新读取后合并。可在手机历史版本恢复修改前的内容。

电脑申请删除后必须在手机「已授权电脑 → 审核删除申请」确认，5 分钟到期。可从「恢复已删除笔记」取回正文和历史版本。手机可逐台撤销、查看近期访问或全部暂停。应用重新打开时会尝试恢复已开启的连接。若系统停止后台服务，请在手机打开应用后重试。更改权限请撤销并重新配对。之前临时授权的范围与确认方式保持不变。

构建时由独立 phone-bridge 仓库的 updates/config.py 注入中转地址、应用准入标识和更新地址。没有相应配置的源码构建不启用长期设备连接。

## 手机项目供 Mac Agent 读写

从 0.1.28 起可选择「设置 → 电脑与 Agent 连接 → 授权项目总览」，配对后 Mac 能读取本地笔记中“项目总览”文件夹的直属 HTML 文件及后续保存版本。授权有效期为 15 分钟或 1 小时。不要把不希望共享的内容放进该目录。

1. 在 Mac 的 circlenote-phone-bridge 工程运行 bridge/连接手机笔记.command，在终端输入手机临时码并保持窗口开启。
2. 使用 circlenote-projects Skill，或同一工程的 MCP 服务。新建和更新先发送一份临时提案。手机打开同一个面板，点「审核」，对照新旧正文和源文件，再确认或拒绝。
3. 确认后回文件树点刷新。首次写入在「本地笔记 / 项目总览」下新建文件。更新保留历史记录。Mac 可取回最新原件，按 SHA-256 验证保存结果。手机已有新修改时，过期提案不能覆盖它。
4. 断开即失效。仅在已授权且手机在线时传输数据，当前不做无人值守同步。两版各有自己的目录，需分别连接。目录导入、GitHub 目录和普通笔记不自动加入项目授权。

## 单篇笔记只读

0.1.26 增加可选的单篇只读连接。在本地笔记的「更多操作 → 连接 Mac Agent」授权，从「设置 → 电脑与 Agent 连接」管理。默认关闭。需要安装新版 APK 并配置 HTTPS 中转。详见[复现步骤、权限边界与 IPv6 直连后续计划](docs/phone-agent.md)。

## Spatial 界面预览

分支 `design/spatial-glass` 使用暖白目录、纸张缩略图、浮动导航和单行阅读工具栏。界面样式在 [spatial.css](src/spatial.css)，目录和时间轴共用 [BrowseChrome](src/components/BrowseChrome.tsx)。阅读器保留原文排版，GitHub 同步操作在右上角的更多菜单中。

此分支的调试包沿用独立版应用 ID，版本为 `0.1.29-spatial`。在已安装同签名独立版的设备上会覆盖升级，建议用模拟器或测试设备体验。新手指南只在初始化时写入。构建前端后，使用本机的 Playwright 和 Chromium 运行 `node tests/spatial.browser.mjs`，以示例数据检查手机及分栏样式，截图保存在 `artifacts/spatial/`。

## 快速构建

准备 Node.js 22.18+、JDK 21、Android SDK 36（含 Build Tools）、Python 3.13 和 Git。设置 `JAVA_HOME` 和 `ANDROID_HOME`，确保 `python3`、`python3.13` 可用。如 Python 3.13 使用其他命令名，可将 `CIRCLENOTE_BUILD_PYTHON` 设置为其绝对路径。在 macOS 或 Linux 的项目根目录执行以下命令。

```sh
npm ci
npm run hermes:prepare
npm run apk
```

首次构建需要联网下载依赖。`hermes:prepare` 根据 [upstream.json](upstream.json) 恢复固定版本的 [Hermes Agent](https://github.com/NousResearch/hermes-agent)，同时保留上游许可。已有同一提交的干净本地检出时可使用 `npm run hermes:prepare -- --source /path/to/hermes-agent`。

`npm run apk` 构建前端、同步 Capacitor、运行 Gradle 调试构建、Android lint 和 JVM 测试。成功后在 `artifacts/` 中生成调试 APK、SHA-256 和验证报告。`python3 scripts/verify_runtime.py` 可进一步检查打包的 Python 运行时、原生库依赖与测试结果，并刷新依赖清单。商用发布前需要另行配置 Android 正式签名。

## 目录与调试

| 目录 | 主要内容 |
| --- | --- |
| [src](src/) | React 阅读器、文件树、圈选批注、对话、编辑与设置 |
| [android](android/) | Android 原生工程、Capacitor 插件、手机存储、GitHub 和签名更新 |
| [原生插件](android/app/src/main/java/com/circlenote/standalone/) | 本地笔记、PDF、语音、Hermes 和 GitHub 桥接 |
| [Python](android/app/src/main/python/) | 内置 Agent 适配与笔记工具 |
| [scripts](scripts/) | 构建 APK、打包和校验界面更新 |
| [tests](tests/) | 前端、Python 和模拟器测试 |

`npm run dev` 启动浏览器预览。原生文件、语音与 Agent 功能需在 Android 上验证。`npm run build:hermes` 把 APK 所需的前端资源生成到 `www/`。

```sh
npm run lint
npm test
npm run test:mobile-python
npm run build:hermes
```

## 数据与更新

- 在「设置 → GitHub 目录」添加个人仓库、分支和目录。读取需要相应仓库的 Contents 读取权限，确认写回需要写入权限。编辑时使用本地草稿，提交前核对文件版本。
- 远程服务仅支持 HTTPS。默认构建未设置知识库、服务器或 GitHub 更新仓库。无需配置这些服务即可使用本地笔记。
- `.env.hermes` 仅包含三个构建开关。不要提交令牌、个人笔记、签名密钥、依赖目录和安装包。

### 可选的签名界面更新

普通构建无需私钥。自行维护分发时，在首次构建前生成自己的 P-256 密钥，把验证公钥编入 APK。保留并备份私钥，避免覆盖已有密钥。需要更换公钥时必须重新安装相应版本的 APK。

```sh
mkdir -p .private
key=.private/circlenote-ui-p256.pem
test ! -e "$key" && (umask 077 && openssl ecparam -name prime256v1 -genkey -noout -out "$key")
openssl pkey -in "$key" -pubout -outform DER | openssl base64 -A > android/app/src/main/res/raw/ui_release_key.txt
npm run apk
npm run ui:package -- --revision 1
```

`artifacts/ui/` 中的签名 ZIP 可用于离线更新。后续修订号必须递增。更新包按原生版本号分开，当前版本号为 38。原生插件、权限和内置 Python 的变化需要重新构建 APK。

如需使用 GitHub 分发，在编译 APK 和发布时均设置 `CIRCLENOTE_UI_REPO=owner/repository`，指向你自己的私有更新仓库。在已登录 GitHub CLI 的发布机运行 `npm run ui:deploy -- --shell 38 --github`。脚本校验签名后写入 `ui-updates` 分支并回读。可以使用 `--verify-github` 代替 `--github` 只做核验。也可以在手机设置中填写自己的 HTTPS 更新源。
