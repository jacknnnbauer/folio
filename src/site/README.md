<p align="center"><img src="docs/assets/icon.svg" width="88" alt="{{zh}}图标"></p>

<h1 align="center">{{zh}} {{en}}</h1>

<p align="center">能折叠的离线 Markdown 编辑器，只有一个文件，有 Windows 版和网页版。</p>

<p align="center"><a href="https://jacknnnbauer.github.io/{{slug}}/">官网</a> · <a href="https://github.com/jacknnnbauer/{{slug}}/releases/latest/download/{{en}}.exe">下载 Windows 版</a> · <a href="https://jacknnnbauer.github.io/{{slug}}/{{slug}}.html">在浏览器里打开</a> · <a href="https://github.com/jacknnnbauer/{{slug}}/issues">反馈问题</a> · <a href="README.en.md">English</a></p>

![{{zh}}里的一篇文稿](docs/assets/table.webp)

## 能做什么

- **折叠块**：输入 `/` 插入；写完标题按回车就是下一个；`Tab` 收进上一个，`Shift+Tab` 移出来，`Alt+↑↓` 挪位置。
- **所见即所得**：写的时候就是成稿的样子，随时能切到源码。
- **图片**：粘贴、拖入或 `/图片`。保存时放进文稿旁边的 `assets` 文件夹，或者嵌进文稿。
- **表格**：从 Excel 粘贴直接成表，回车去下一行，按列对齐。
- **导出**：PDF、HTML、Markdown。
- **尽量不用鼠标**：`/跳到` 去任意标题，`/全部收起`、`/全部展开` 看骨架或通读，在表格里打 `/` 加行、删列、对齐，`Ctrl+K` 加链接。
- **查找和替换**：`Ctrl+F`、`Ctrl+H`，收起的折叠块里也找得到。
- **不丢稿**：写作时每五分钟留一份历史版本，误删能找回；也可以打开自动保存，停笔几秒就写进文件（Chrome、Edge）。
- **通用的 Markdown**：同样的内容总是同样的写法，在 GitHub 等软件里读出来意思不变。每次测试都会用两个别的解析器核对 600 篇随机文稿。
- **字号**：按住 `Ctrl` 滚动滚轮，或在设置里改。
- **界面**：中文和英文。编辑按钮默认不显示，可以在设置里打开；快捷键和技巧在“设置 → 使用说明”。
- **主题**：七套配色和五套字体搭配，思路来自[词镜 Lens](https://github.com/jacknnnbauer/lens)。

文稿是普通的 `.md` 文件，折叠块存成标准的 `<details>`。编辑器没有专门支持的写法（脚注、公式等）会原样保留。

## 浏览器

推荐 Chrome 或 Edge，能直接存回原文件、把图片放进文件夹。Firefox 和 Safari 没有这个能力，保存会变成下载，图片会嵌进文稿。

## 开发

```sh
npm install
npm run build   # 生成 {{zh}}.html 和 docs/{{slug}}.html
npm test        # 需要能 require 到的 Playwright 和 Chromium
```

Windows 版在 `desktop/`：一个 Rust（Tauri）小程序，窗口里是同一个网页，只是直接按路径读写文件。推送后由 GitHub Actions 在 Windows 上构建并试用。`desktop/tauri.conf.json` 里的版本号改了，试用通过后会自动发布到 Releases，说明写在 `desktop/RELEASE.md`。在 Windows 上也可以自己构建：在 `desktop/` 里运行 `cargo build --release --features custom-protocol`。

官网在 `docs/`，用 GitHub Pages 发布。

## 许可

代码以 MIT 许可开源。内置字体（思源宋体、霞鹜文楷、Newsreader、Literata、Playfair、Geist、Instrument Sans）使用 SIL Open Font License 1.1，许可全文在 `src/fonts/`。

我还做了：[词镜 Lens](https://jacknnnbauer.github.io/lens/)、[声屿 Isle](https://jacknnnbauer.github.io/isle/)
