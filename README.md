<div align="center">

<img src="icons/icon128.png" alt="Actinom logo" width="96" height="96" />

# Actinom

**Download any web page or whole website as an offline-ready ZIP.**

[![Version](https://img.shields.io/badge/version-1.0.0-blue)](../../releases)
[![License](https://img.shields.io/badge/license-Apache%202.0-green)](LICENSE)
[![Manifest](https://img.shields.io/badge/manifest-v3-orange)](manifest.json)
[![Chrome](https://img.shields.io/badge/Chrome-extension-4285F4?logo=googlechrome&logoColor=white)](#installation)

[Install](#installation) · [Features](#features) · [Usage](#usage) · [Permissions](#permissions) · [Contributing](#contributing)

</div>

---

## Overview

Actinom saves a web page, or a whole website, as a ZIP you can open offline. It collects the HTML, CSS, JavaScript, images and fonts, and rewrites every link so the copy works without the internet. Use it for your own sites, backups and offline reference.

<div align="center">
  <img src="assets/actinom-demo.gif" alt="Actinom demo" width="720" />
</div>

## Features

- **This page or whole site**: save the current page, or crawl linked pages with a page limit and link depth (1 to 3).
- **Sitemap support**: optionally read `sitemap.xml` to find pages that are not linked from the menu.
- **Original or rendered snapshot**: keep the site's own scripts, or save the page after JavaScript ran (best for React and Vue sites).
- **Choose what to include**: images, CSS, JavaScript, fonts, and video or audio, with a file-size limit.
- **Offline-ready output**: `index.html`, other pages in folders, and an `assets/` folder with all links rewritten.
- **Privacy-first**: everything runs on your device. Nothing is uploaded.
- **Lightweight**: no build step and no external dependencies.

## Installation

Actinom is not on the Chrome Web Store yet, so install it manually. It works in Chrome, Edge, Brave and other Chromium browsers.

1. Clone the repository
   ```bash
   git clone https://github.com/umrjjj/Actinom.git
   cd Actinom
   ```
2. Open `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select the project folder.
5. Pin **Actinom** from the puzzle-piece menu.

## Usage

1. Open the website you want to save and click the **Actinom** icon.
2. Choose **This page** or **Whole site**, then pick the source and what to include.
3. Press **Download**. Progress is shown in a window, then download the ZIP.
4. Unzip it and open `index.html`. For JavaScript-heavy sites, serve the folder locally (for example `python -m http.server`).

> Only download sites you own or have permission to copy.

## Permissions

| Permission | Why it's needed |
| --- | --- |
| `tabs` | Read the active tab's title and URL, and load pages while crawling. |
| `scripting` | Read the page's content and rendered HTML. |
| `storage` | Remember your settings. |
| `<all_urls>` | Fetch the page's files (CSS, JS, images, fonts) from any site you choose to save. |

## Tech Stack

- JavaScript, HTML and CSS (no framework, no build step)
- Chrome Extensions API (Manifest V3)
- A small bundled ZIP writer (`lib/zip.js`)

## Project Structure

```
Actinom/
├── manifest.json
├── popup.html / popup.css / popup.js     # toolbar popup and settings
├── studio.html / studio.css / studio.js  # crawl and download window
├── theme.css
├── lib/zip.js                            # ZIP writer
├── icons/
├── assets/                               # demo.gif
├── LICENSE
└── README.md
```

## Development

There is nothing to build. Edit the files, then press the reload button for Actinom on `chrome://extensions`.

## Contributing

Contributions are welcome.

1. Fork the repo
2. Create a branch: `git checkout -b feature/your-feature`
3. Commit your changes: `git commit -m "Add your feature"`
4. Push and open a Pull Request

## Privacy

Actinom runs entirely in your browser. It only requests the files of the site you choose to save, and it stores only your settings locally. No data is collected or sent anywhere else.

## License

Distributed under the Apache License 2.0. See [`LICENSE`](LICENSE) for details.

## Author

**Umar Mujtaba**
GitHub: [@umrjjj](https://github.com/umrjjj) · LinkedIn: [Umar Mujtaba](https://www.linkedin.com/in/umar-mujtaba-saeed)

---

<div align="center">
  <sub>If Actinom is useful to you, consider giving it a ⭐</sub>
</div>
