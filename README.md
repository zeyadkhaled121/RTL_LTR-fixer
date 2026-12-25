# Arabic English LTR RTL Fixer

A **zero-build, privacy-first, cross-browser Manifest V3 extension** for **Chrome, Brave, Edge, Opera, Vivaldi, Arc, and Firefox (128+)** that fixes broken mixed Arabic/English RTL & LTR rendering, prompt typing, and copy-paste across AI chat platforms.

---

## Table of Contents

- [What Problem Does This Extension Solve?](#what-problem-does-this-extension-solve)
- [How It Works](#how-it-works)
- [Key Features](#key-features)
- [Supported AI Platforms](#supported-ai-platforms)
- [Installation Guide (All Browsers)](#installation-guide-all-browsers)
  - [Step 0: Download the Extension](#step-0-download-the-extension)
  - [Brave](#brave)
  - [Google Chrome](#google-chrome)
  - [Microsoft Edge](#microsoft-edge)
  - [Opera / Opera GX](#opera--opera-gx)
  - [Vivaldi & Arc](#vivaldi--arc)
  - [Mozilla Firefox (128+)](#mozilla-firefox-128)
  - [Bonus: Desktop App Mode for ChatGPT / Claude / Gemini](#bonus-desktop-app-mode-for-chatgpt--claude--gemini)
- [Using Custom Sites (OpenWebUI, Localhost, Any Website)](#using-custom-sites-openwebui-localhost-any-website)
- [Controls, Typography Studio & Keyboard Shortcuts](#controls-typography-studio--keyboard-shortcuts)
- [Privacy & Permissions](#privacy--permissions)
- [Project Structure & Running Tests](#project-structure--running-tests)
- [Troubleshooting](#troubleshooting)

---

## What Problem Does This Extension Solve?

When you ask AI models (ChatGPT, Gemini, Claude, DeepSeek, Perplexity, Grok, Copilot, Poe, Qwen, etc.) to explain technical, academic, or programming topics in **Arabic mixed with English terms**, almost every AI web interface suffers from six severe bidirectional (Bidi / UAX #9) layout bugs:

### 1. Native `dir="auto"` Breaks on English-Led Arabic Sentences
Browsers decide `dir="auto"` direction strictly from the **first strong directional character**. Whenever an Arabic sentence or bullet starts with a technical English term, the entire sentence flips left-to-right:
- ❌ `React هو مكتبة JavaScript لبناء واجهات المستخدم.` → aligns left, trailing period jumps to the wrong side.
- ❌ `- **API Key**: المفتاح السري المستخدم للمصادقة مع الخادم.` → bullets jump left while Arabic-led bullets align right (**zig-zag lists**).
- ❌ `### Docker Compose في بيئة الإنتاج` → Arabic heading aligns left.

### 2. Scrambled Arrows, Parentheses, Quotes & Symbols Inside Mixed Prose
Under Unicode UAX #9, neutral characters like arrows (`→`, `⇒`, `->`), pipes (`|`), em-dashes (`—`), quotes (`"`), and parentheses (`)`) merge adjacent English terms into reversed LTR runs, and Unicode `→` does **not** mirror in RTL:
- ❌ `بيصنف إيميلات Spam → ML` renders backwards as **`ML → Spam`** (reversing cause and effect!).
- ❌ `Transformer (زي GPT-4) → DL` breaks the closing `)` parenthesis out of `(زي GPT-4)`.
- ❌ `لو سألك *"Every Machine Learning algorithm..."* → **FALSE!**` collides the opening and closing quotes as `""` and throws `!` across the arrow (`! → FALSE`).
- ❌ Standalone KaTeX/MathJax arrows (`$\rightarrow$`) stay pointing backwards (`→`) inside Arabic explanations.

### 3. Jargon-Heavy Arabic Technical Bullets Flip to LTR
Study guides and technical summaries frequently pack lists of English terms or parenthesized translations into Arabic sentences:
- ❌ `Actors & Applications: شركات كبرى بتتبناه (Facebook, Microsoft, Google, NVIDIA) في مجالات: Image processing, Computer vision, NLP.`
- Naive character-ratio detectors see more Latin characters than Arabic characters and falsely flip these bullets to LTR.

### 4. Naive RTL Fixes Corrupt Code Blocks, Inline Code, URLs & Math
Forcing `dir="rtl"` onto an entire AI message flips `<pre>` code blocks, CLI flags (`--save-dev`), file paths (`src/components/App.tsx`), URLs (`https://...`), and KaTeX/MathJax equations backwards.

### 5. Hardcoded Physical CSS & Flipped Tables
Many AI chat frontends hardcode physical `padding-left`, `border-left`, and `text-align: left` instead of CSS logical properties — leaving RTL bullets overlapping text, blockquote accent bars on the wrong side, and Arabic tables with English/math columns flowing backwards.

### 6. Left-Aligned Arabic Prompt Composers & Dirty Copy-Paste
- Typing Arabic prompts into ChatGPT/Claude/Gemini/DeepSeek composers leaves the cursor fighting a left-aligned box.
- Browser extensions that patch bidi text with invisible control characters (`\u200F`, `\u2066`) or flipped arrows pollute your clipboard whenever you select text and press `Ctrl+C`.

---

## How It Works

**Arabic English LTR RTL Fixer** solves all six problems non-destructively at runtime:

1. **Hybrid Prose-Aware Scoring (`src/core/detector.js`):** Extracts meaningful prose while ignoring `<code>`, `<pre>`, math, SVGs, URLs, emails, file paths, and CLI flags; down-weights camelCase/ALL_CAPS technical identifiers, Title-Case nouns, and pure-English parenthesized glosses; and uses streaming hysteresis so live token-by-token responses never flicker.
2. **Non-Destructive Streaming Engine (`src/core/dom-fixer.js`):** Only sets `dir` and `data-bidi-*` attributes on existing elements — never injects wrapper `<span>` tags that break React/Angular/Svelte hydration.
3. **Plain-Text & KaTeX/MathJax Flow Arrow Fixing:** Mirrors right-pointing flow arrows (`→`, `⇒`, `➜`, `->`, `=>`, and standalone KaTeX `$\rightarrow$`) into left-pointing RTL arrows with invisible `\u200F` boundaries so `Spam ← ML` and `(زي GPT-4) ← DL` read naturally right-to-left while keeping real equations (`$z \ge 0 \implies +1$`) and code arrows (`(x) => x`) untouched.
4. **Unified Lists, Blockquotes & Tables:** Keeps RTL lists aligned on the right edge (rendering pure-English items inside RTL lists with `unicode-bidi: plaintext; text-align: right;` so bullets stay right while English stays unbroken left-to-right), mirrors physical list padding and blockquote borders while preserving the site's original border color/width, and scores tables with 2× header weighting.
5. **Live-Range Clean Copy (`Ctrl+C`):** Intercepts manual copy selections over transformed text nodes to strip invisible bidi marks (`\u200F`, `\u2066`, `\u2069`) and restore original arrows (`→`, `->`, `=>`) while preserving genuine `←` arrows untouched.
6. **Clean Revert:** Turning the extension off (globally or per site) restores every original `dir` attribute and original text node cleanly without needing a page reload.

---

## Key Features

- **Automatic Per-Block RTL/LTR Detection** across paragraphs, headings, lists, tables, blockquotes, and user prompt bubbles with live AI streaming support.
- **Strict LTR Isolation** for `<pre>` code blocks, inline `<code>`, URLs, `<kbd>`, and KaTeX/MathJax formulas.
- **Clean Copy-Paste (`Ctrl+C`)** restoring original text and arrows automatically.
- **Prompt-Input Box Auto-Direction** while typing in `<textarea>`, ProseMirror, Quill, and Shadow DOM composers (zero text mutation, full IME safety, plus `Ctrl+Shift+X` manual flip).
- **Manual Direction Overrides (`Auto | RTL | LTR`)** scoped per site or per tab (always preserving code/math LTR).
- **CSP-Safe Arabic Typography Studio (Opt-In):** System Arabic font presets (`Modern Sans`, `Classic Naskh`, `System UI`), comfortable line-height (`1.70`, `1.75`, `1.85`), subtle optical size boost (`106%`, `112%`), and `letter-spacing: 0` with live bilingual preview — zero external font CDNs.
- **Bilingual Interface (`English` & `العربية`)** for popup and Settings, with keyboard accessibility (`:focus-visible`, ARIA) and JSON settings export/import.
- **Zero Build Step:** Pure Vanilla JS/CSS — clone or download and load unpacked immediately.

---

## Supported AI Platforms

### 14 Built-in Platforms (Active Automatically)

| Platform | Domains | Notes |
| :--- | :--- | :--- |
| **ChatGPT** | `chatgpt.com`, `chat.openai.com` | Markdown responses, user bubbles & `#prompt-textarea` |
| **Google Gemini** | `gemini.google.com` | `message-content`, `user-query`, KaTeX & Quill composer |
| **Claude** | `claude.ai` | Responses, user messages & ProseMirror composer |
| **DeepSeek** | `chat.deepseek.com` | `.ds-markdown`, user bubbles & `#chat-input` |
| **Perplexity** | `perplexity.ai`, `www.perplexity.ai` | Answers, headings & composer |
| **Grok** | `grok.com`, `x.com/i/grok*` | Automatically activates on `/i/grok` via SPA route sync (leaves X timeline untouched) |
| **Microsoft Copilot** | `copilot.microsoft.com` | Supports open Shadow DOM via `adoptedStyleSheets` (+ `<style>` fallback) |
| **Poe** | `poe.com` | Bot & human bubbles + growing textarea |
| **Qwen Chat** | `chat.qwen.ai` | Markdown prose & composer |
| **Mistral Le Chat** | `chat.mistral.ai` | Messages & ProseMirror/textarea composer |
| **Kimi** | `kimi.com`, `www.kimi.com`, `kimi.moonshot.cn` | Chat segments & composer |
| **Google AI Studio** | `aistudio.google.com` | `ms-chat-turn` / `ms-text-chunk` & composer |
| **NotebookLM** | `notebooklm.google.com` | `chat-message` & composer |
| **T3 Chat** | `t3.chat` | Messages & `#chat-input` |

Plus **any custom website or local LLM frontend** via the one-click **Enable on this site** button!

---

## Installation Guide (All Browsers)

This extension requires **no Node build step** — you load the folder directly into your browser.

### Step 0: Download the Extension

Choose either method:

- **Option A — Git Clone (recommended for easy updates):**
  ```bash
  git clone https://github.com/zeyadkhaled121/RTL_LTR-fixer.git
  ```
- **Option B — Download ZIP:**
  1. Click the green **Code** button on this repository → **Download ZIP**.
  2. Extract the ZIP to a **permanent folder** on your computer (for example, `D:\RTL_LTR-fixer` on Windows or `~/Extensions/RTL_LTR-fixer` on macOS/Linux).
  > ⚠️ **Important:** Do not delete or move this folder after loading it — the browser reads the extension directly from that directory.

---

### Brave

1. Open Brave and navigate to `brave://extensions`.
2. Toggle **Developer mode** **ON** (top-right corner).
3. Click **Load unpacked** (top-left).
4. Select the extracted/cloned folder containing `manifest.json` (e.g., `RTL_LTR-fixer`) and click **Select Folder**.
5. *(Recommended)* Click the puzzle-piece **Extensions** icon next to the address bar and **Pin** **Arabic English LTR RTL fixer**.
6. **Refresh (`F5`)** any AI chat tabs that were already open.

---

### Google Chrome

*Requires Chrome 121+.*

1. Open Chrome and navigate to `chrome://extensions`.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** (top-left).
4. Select the `RTL_LTR-fixer` folder (the folder containing `manifest.json`).
5. Pin the extension from the toolbar puzzle icon and **refresh (`F5`)** any already-open AI tabs.

---

### Microsoft Edge

*Requires Edge 121+.*

1. Open Edge and navigate to `edge://extensions`.
2. Turn on **Developer mode** (toggle in the left sidebar).
3. Click **Load unpacked** (top bar).
4. Select the `RTL_LTR-fixer` folder containing `manifest.json`.
5. Click the **Extensions** icon on the toolbar to pin it, then **refresh (`F5`)** open AI tabs.

---

### Opera / Opera GX

1. Open Opera and navigate to `opera://extensions`.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select the `RTL_LTR-fixer` folder.
4. Click the cube **Extensions** icon in the toolbar to pin it, and **refresh (`F5`)** open AI tabs.

---

### Vivaldi & Arc

- **Vivaldi:** Open `vivaldi://extensions` → toggle **Developer mode** ON → click **Load unpacked** → select the `RTL_LTR-fixer` folder → refresh open tabs.
- **Arc:** Open `arc://extensions` (or **Extensions → Manage Extensions**) → toggle **Developer mode** ON → click **Load unpacked** → select the `RTL_LTR-fixer` folder → refresh open tabs.

---

### Mozilla Firefox (128+)

This repository uses MDN's cross-browser Manifest V3 format (`background.scripts` + `optional_host_permissions` + `browser_specific_settings.gecko`), so the **same `manifest.json`** works natively in Firefox 128+.

1. Open Firefox and navigate to `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…**.
3. Browse into the `RTL_LTR-fixer` folder and select **`manifest.json`**.
4. Pin the extension via the toolbar puzzle icon and **refresh (`F5`)** open AI tabs.

> **Note about Firefox Temporary Add-ons:** Firefox automatically removes unpacked temporary add-ons when you quit the browser (a Mozilla security rule for unsigned local add-ons). To keep it loaded permanently across restarts in Firefox, either:
> - Use **Firefox Developer Edition / Nightly** with `xpinstall.signatures.required` set to `false` in `about:config` and install a zipped `.xpi` of the folder, or
> - Self-sign the `.xpi` for personal use via [Mozilla Add-ons Developer Hub](https://addons.mozilla.org/developers/) (free unlisted signing).

---

### Bonus: Desktop App Mode for ChatGPT / Claude / Gemini

Standalone closed-source desktop apps (ChatGPT Desktop, Claude Desktop) do not load browser extensions. You can get an identical standalone desktop-app experience **with this extension running inside it**:

1. Install the extension in **Brave**, **Chrome**, or **Edge** using the steps above.
2. Open `chatgpt.com`, `claude.ai`, `gemini.google.com`, or your local OpenWebUI tab.
3. Click the browser menu (**≡** / **⋮**) → **Cast, save, and share** → **Install page as app…** *(or **Apps → Install this site as an app** in Edge)*.
4. Launch the new app from your Start Menu, Desktop, or Dock — it opens in a clean standalone window with **Arabic English LTR RTL Fixer** active automatically.

---

### How to Update After Pulling New Changes

1. Run `git pull` inside your `RTL_LTR-fixer` folder (or overwrite it with a freshly downloaded ZIP).
2. Open your browser's extensions page (`brave://extensions`, `chrome://extensions`, `edge://extensions`, or `about:debugging`).
3. Click the **Reload (↻)** button on **Arabic English LTR RTL fixer**.
4. Refresh (`F5`) your open AI tabs.

---

## Using Custom Sites (OpenWebUI, Localhost, Any Website)

Want to use the fixer on **OpenWebUI** (`http://localhost:3000`), **AnythingLLM**, **LibreChat**, **SillyTavern**, **HuggingChat**, or any bilingual blog/documentation site?

1. Open the website in your browser.
2. Click the **Arabic English LTR RTL fixer** toolbar icon.
3. Click **Enable on this site** and approve the single-site permission prompt.
4. The fixer activates **immediately without reloading the page** and stays enabled on future visits.
5. Remove any custom site anytime from the popup (`×`) or Settings, which also revokes its host permission cleanly.

---

## Controls, Typography Studio & Keyboard Shortcuts

### Popup Controls
- **Global Switch (top-right):** Turn fixing on/off across all sites (cleanly reverts the page when off).
- **⚙ Settings Button:** Opens the full **Options & Arabic Typography Studio** page.
- **Per-Site Switch:** Pause or resume fixing on just the current domain.
- **Direction Mode (`Auto | RTL | LTR`):** Override detection for **This site** (saved) or **This tab only** (session-only), while keeping code blocks and math strictly LTR.
- **Quick Toggles:** Fast access to **Prompt box auto-dir**, **Clean Copy (`Ctrl+C`)**, and **Arabic reading comfort**.
- **Re-scan page:** Re-evaluates dynamic content on demand.

### Arabic Typography Studio (Settings → ⚙)
- **Interface Language:** Switch between **Auto**, **English**, and **العربية** (full RTL Settings & Popup UI).
- **Arabic Font Presets (100% CSP-Safe, Local/System Fonts):** Keep host font, Modern Sans (`IBM Plex Sans Arabic / Cairo / SF Pro Arabic / Segoe UI`), Classic Naskh (`Noto Naskh Arabic / Geeza Pro / Amiri`), or System UI.
- **Line Height & Size Boost:** `1.70` / `1.75` / `1.85` line-height (prevents Arabic diacritic/tashkeel collisions), `100%` / `106%` / `112%` optical boost, and mandatory `letter-spacing: 0` with live bilingual preview.
- **Backup:** Export / import settings as JSON or reset defaults.

### Keyboard Shortcuts

| Action | Windows / Linux | macOS |
| :--- | :--- | :--- |
| Flip focused prompt box direction (in-page) | `Ctrl + Shift + X` | `Cmd + Shift + X` |
| Open extension popup | `Alt + Shift + B` | `Cmd + Shift + B` |
| Pause / resume on current site | `Alt + Shift + P` | `Cmd + Shift + P` |
| Cycle tab direction mode (`Auto → RTL → LTR`) | `Alt + Shift + R` | `Cmd + Shift + R` |

*(Global shortcuts are customizable anytime at `chrome://extensions/shortcuts`, `brave://extensions/shortcuts`, `edge://extensions/shortcuts`, or `about:addons` → ⚙ → Manage Extension Shortcuts in Firefox. Notice `Alt+Shift` alone is intentionally avoided so it never conflicts with Windows EN↔AR keyboard layout switching.)*

---

## Privacy & Permissions

- **100% Local Processing:** Zero analytics, zero tracking, zero external network requests, zero third-party font CDNs.
- **Minimal Permissions:**
  - `storage`: Saves your toggles, typography preferences, and custom site list locally/synced via browser storage.
  - `scripting` & `activeTab`: Registers persistent content scripts for custom sites you explicitly approve and injects immediately without a reload.
  - `host_permissions`: Restricted strictly to the 14 built-in AI platforms.
  - `optional_host_permissions`: Requested **only on-demand** for the specific website you click **Enable on this site** on.

---

## Project Structure & Running Tests

```text
RTL_LTR-fixer/
├── manifest.json                   # Cross-browser MV3 manifest (Chrome/Brave/Edge 121+ & Firefox 128+)
├── icons/                          # PNG icons (16, 32, 48, 128)
├── src/
│   ├── shared/
│   │   ├── ext-api.js              # Cross-browser API wrapper, serialized storage & match patterns
│   │   └── i18n.js                 # Bilingual EN / AR runtime UI dictionary
│   ├── core/
│   │   ├── detector.js             # Hybrid Arabic/English classifier, arrow/quote fixer & clean slice mapper
│   │   ├── site-registry.js        # 14 built-in AI platform adapters + generic custom-site adapter
│   │   ├── dom-fixer.js            # Streaming-safe DOM engine, KaTeX arrows, Clean Copy & Shadow DOM support
│   │   └── input-fixer.js          # Non-destructive prompt composer auto-direction & Ctrl+Shift+X handler
│   ├── content/
│   │   ├── bidi.css                # Scoped RTL/LTR logical rules & CSP-safe Arabic typography styles
│   │   └── main.js                 # Content entrypoint, live copy sanitizer, typography & SPA route sync
│   ├── background/
│   │   └── service-worker.js       # Serialized custom script sync, permissions recovery, tab modes & commands
│   ├── popup/                      # Bilingual accessible toolbar popup UI
│   └── options/                    # Full Settings page with live Arabic Typography Studio
└── tests/
    ├── detector.test.js            # Direction scoring, punctuation/path edge cases, arrow & copy slice tests
    ├── dom-fixer.test.js           # Streaming DOM, KaTeX arrows, list/table cohesion, Shadow DOM & revert tests
    ├── input-fixer.test.js         # Prompt composer auto-direction, IME safety & Ctrl+Shift+X tests
    ├── ext-api.test.js             # Serialized storage queue, sync/local fallback & i18n tests
    ├── service-worker.test.js      # Permissions lifecycle, dynamic registration, tab modes & commands tests
    ├── fixture.html                # Interactive visual test harness with streaming & prompt composer
    └── lecture-fixture.html        # Real-world bilingual university lecture + KaTeX + MCQ stress test
```

### Running the Automated Test Suite

Requires **Node.js 18+** (zero `npm install` needed):

```bash
node --test tests/detector.test.js tests/dom-fixer.test.js tests/input-fixer.test.js tests/ext-api.test.js tests/service-worker.test.js
```

You can also open `tests/fixture.html` or `tests/lecture-fixture.html` directly in your browser to inspect visual mixed-script rendering, live streaming simulation, and toggle/revert behavior.

---

## Troubleshooting

- **It didn't activate on a tab I already had open:** Press **`F5` (Refresh)** once after installing or reloading the extension, or click **Re-scan page** in the popup.
- **Custom site on `localhost:3000` (or another port):** Works seamlessly — per the Manifest V3 match-pattern spec, the extension automatically requests `http://localhost/*`, covering all local ports cleanly.
- **Want to verify Clean Copy is working:** Select a mixed Arabic/English sentence containing a mirrored arrow (like `Spam ← ML`), press `Ctrl+C`, and paste into Notepad or an IDE — invisible bidi marks are stripped and the original `Spam → ML` arrow is restored cleanly.
- **Brave/Chrome shows a small warning about `background.scripts` on `chrome://extensions`:** That key is intentionally included alongside `background.service_worker` per MDN's official cross-browser MV3 specification so the same single manifest loads in both Chromium and Firefox 128+ with zero build step. It is harmless and safely ignored by Chromium.

---

## License

MIT
