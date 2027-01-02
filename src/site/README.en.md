<p align="center"><img src="docs/assets/icon.svg" width="88" alt="{{en}} icon"></p>

<h1 align="center">{{en}}</h1>

<p align="center">An offline Markdown editor with toggles, in a single file: a Windows app or a web page.</p>

<p align="center"><a href="https://jacknnnbauer.github.io/{{slug}}/en.html">Website</a> · <a href="https://github.com/jacknnnbauer/{{slug}}/releases/latest/download/{{en}}.exe">Download for Windows</a> · <a href="https://jacknnnbauer.github.io/{{slug}}/{{slug}}.html">Open in the browser</a> · <a href="https://github.com/jacknnnbauer/{{slug}}/issues">Issues</a> · <a href="README.md">中文</a></p>

![A document in {{en}}](docs/assets/table-en.webp)

## What it does

- **Toggles**: type `/` to insert one. Enter after the title starts the next, `Tab` moves it into the one above, `Shift+Tab` moves it out, and `Alt+↑↓` moves it up or down.
- **What you see is what you get**, with the source one click away.
- **Pictures**: paste, drag in, or `/picture`. Saving puts them in an `assets` folder beside the document, or inside it.
- **Tables**: paste from Excel, press Enter for the next row, align by column.
- **Export** to PDF, HTML and Markdown.
- **Keyboard first**: `/go` and a space jumps to any title, `/collapse` and `/expand` fold or open every toggle, `/` in a table adds, deletes and aligns, and `Ctrl+K` adds a link.
- **Find and replace**: `Ctrl+F` and `Ctrl+H`, inside closed toggles too.
- **Nothing gets lost**: an earlier version is kept every five minutes as you write, and automatic saving can write to the file whenever you pause (Chrome, Edge).
- **Portable Markdown**: the same content is always written the same way and means the same on GitHub and elsewhere. Every test run checks 600 random documents against two other parsers.
- **Text size**: hold `Ctrl` and turn the wheel, or use Settings.
- **Interface** in English and Chinese. Editing buttons are hidden unless you turn them on in Settings; shortcuts and tips are under Settings → How to use.
- **Themes**: seven colour themes and five sets of typefaces, after [Lens](https://github.com/jacknnnbauer/lens).

Documents are plain `.md` files, and toggles are standard `<details>`. Markdown the editor has no special support for, such as footnotes and formulas, is kept as written.

## Browsers

Chrome or Edge is best: they can save straight back to your file and put pictures in a folder. In Firefox and Safari, saving downloads a copy with the pictures inside it.

## Development

```sh
npm install
npm run build   # writes {{zh}}.html and docs/{{slug}}.html
npm test        # needs Playwright and Chromium
```

The Windows app is in `desktop/`: a small Rust (Tauri) program showing the same page in a window, with direct access to files by path. GitHub Actions builds it on Windows after a push and tries it out. When the version in `desktop/tauri.conf.json` changes and the trial passes, it is published to Releases with the notes in `desktop/RELEASE.md`. To build it yourself on Windows, run `cargo build --release --features custom-protocol` in `desktop/`.

The website is in `docs/`, published with GitHub Pages.

## License

The code is under the MIT license. The built-in fonts (Source Han Serif, LXGW WenKai, Newsreader, Literata, Playfair, Geist, Instrument Sans) are under the SIL Open Font License 1.1; the full texts are in `src/fonts/`.

I also made: [Lens](https://jacknnnbauer.github.io/lens/), [Isle](https://jacknnnbauer.github.io/isle/)
