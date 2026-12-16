# 🌸 Sakura Translator

> A clean, minimal translation Chrome extension. Hover or select text on any webpage to instantly translate words and sentences.

**[中文](README_CN.md)** | **[日本語](README_JP.md)**

---

## ✨ Features

- **Hover / Select Translation** — Two selection modes to choose from:
  - **Hover Mode**: Just hover over text and press a modifier key to auto-select and translate
  - **Manual Mode**: Press the trigger key first, then drag to highlight text and translate
- **Smart Detection** — Automatically detects whether you selected a word or sentence
- **Dictionary Mode** — Single words get detailed dictionary-level translations with phonetics, parts of speech, definitions, and usage examples
- **Sentence Mode** — Sentences get clean, direct translations
- **30+ Languages** — English, Chinese (Simplified/Traditional), Japanese, Korean, French, German, Spanish, Portuguese, Russian, Arabic, Hindi, Italian, Dutch, Thai, Vietnamese, Indonesian, Malay, Turkish, Polish, Ukrainian, Swedish, Danish, Finnish, Norwegian, Greek, Czech, Romanian, and more
- **Dark Mode** — Automatically respects your system theme
- **Configurable Hotkeys** — Customize which modifier key (Ctrl / Alt / Shift) triggers word selection vs sentence selection, with automatic conflict prevention
- **Popup Translator** — Click the extension icon for a manual translation input box
- **AI-First Translation** — Uses a locally configured OpenAI-compatible endpoint (popup settings or gitignored `ai-config.local.js`) and falls back to Google Translate / MyMemory when AI is unavailable

## 📦 Installation

1. Clone or download this repository:
   ```bash
   git clone https://github.com/user/sakura-translator.git
   ```
2. Generate icons (one-time):
   ```bash
   node generate-icons.js
   ```
3. Open Chrome and navigate to `chrome://extensions/`
4. Enable **Developer mode** (top-right toggle)
5. Click **Load unpacked** and select this project folder
6. The extension is ready! Look for the **🌸** icon in your toolbar

## 🎯 Usage

### On-Page Translation (Hover Mode — Default)

1. **Hover** your mouse over any text on a webpage
2. Press **Ctrl** to select and translate the word under your cursor
3. Press **Alt** to select and translate the entire sentence
4. A floating popup appears with the translation
5. Press **Escape** or click elsewhere to dismiss

### On-Page Translation (Manual Mode)

1. Press and hold the modifier key first (default: **Ctrl**)
2. **Drag** to highlight text while holding the key
3. Release the mouse to open the translation popup
4. Selecting text first and pressing the key afterwards will not trigger translation, preventing accidental popups

### Popup Translation

1. Click the extension icon in the toolbar
2. Type or paste text in the input box
3. Press **Ctrl+Enter** or click **Translate**

### Settings

Click the ⚙️ gear icon in the popup to configure:
- **AI Translation** — Toggle AI-first translation and configure the model, base URL, and API key (empty fields fall back to `ai-config.local.js`)
- **Source / Target Language** — Choose from 30+ languages with a swap button
- **Selection Mode** — Switch between Hover Mode and Manual Mode
- **Hotkeys** — Customize modifier keys for word/sentence selection (keys are auto-prevented from conflicting)

All settings auto-save immediately.

## 🔌 APIs Used

| API | Purpose | Cost |
|-----|---------|------|
| AI (locally configured OpenAI-compatible endpoint) | Primary AI translation and dictionary data | Depends on provider |
| [Google Translate](https://translate.googleapis.com/) | Fallback translation with extended dictionary data | Free |
| [MyMemory](https://mymemory.translated.net/) | Final fallback translation | Free |

The API key can be entered in the popup settings (stored locally in `chrome.storage.local` and not synced) or placed in `ai-config.local.js` (copy `ai-config.example.js`; gitignored).

## Design System

The popup and in-page translation surfaces follow an Open Design-inspired `Modern Minimal + Soft Warm` direction. The source of truth is `DESIGN.md`, which defines `--od-*` tokens, component rules, and the anti-slop checklist.

## 📁 Project Structure

```
sakura-translator/
├── manifest.json           # Chrome Extension Manifest V3
├── background.js           # Service Worker (API calls, language routing)
├── content/
│   ├── content.js          # Content Script (selection detection, popup UI)
│   └── content.css         # Floating popup styling
├── popup/
│   ├── popup.html          # Extension popup page
│   ├── popup.js            # Popup logic & settings management
│   └── popup.css           # Popup styling
├── icons/
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
├── utils/
│   ├── detector.js         # Word vs Sentence detection
│   ├── translator.js       # Translation API abstraction
│   └── md5.js              # MD5 utility
├── tests/
│   ├── background.unit.spec.js
│   ├── detector.unit.spec.js
│   ├── md5.unit.spec.js
│   ├── content-script.spec.js
│   ├── popup-ui.spec.js
│   └── fixtures.js
├── playwright.config.js    # Test configuration
├── generate-icons.js       # Icon generator script
└── package.json
```

## 🧪 Testing

This project uses **Playwright** for both unit and end-to-end tests.

```bash
# Run all tests
npm test

# Unit tests only
npm run test:unit

# Extension e2e tests
npm run test:extension

# Popup UI tests only
npm run test:popup

# Content script tests only
npm run test:content
```

## 📄 License

MIT
