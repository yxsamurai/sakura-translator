# 🌸 Sakura Translator

A clean, minimal translation Chrome extension. Hover or select text on any webpage to instantly translate words and sentences — with dictionary-level detail for single words.

**[English](README_EN.md)** | **[中文](README_CN.md)** | **[日本語](README_JP.md)**

---

## ✨ Features

- 🖱️ **Hover / Select Translation** — Two selection modes: hover-auto-select or manual drag-select
- 🧠 **Smart Detection** — Automatically detects whether you selected a word or sentence
- 📖 **Dictionary Mode** — Single words get phonetics, parts of speech, definitions, and examples
- 💬 **Sentence Mode** — Sentences get clean, direct translations
- 🌍 **30+ Languages** — English, Chinese (Simplified/Traditional), Japanese, Korean, French, German, Spanish, and many more
- 🌙 **Dark Mode** — Automatically matches your system theme
- 🔧 **Configurable Hotkeys** — Customize modifier keys (Ctrl/Alt/Shift) for word and sentence selection
- 🤖 **AI-First Translation** — Uses a locally configured OpenAI-compatible endpoint (popup settings or gitignored `ai-config.local.js`), falling back to Google Translate / MyMemory when AI is unavailable

## Design System

The UI follows an Open Design-inspired `Modern Minimal + Soft Warm` direction. See `DESIGN.md` for the token source of truth, component rules, and anti-slop checklist.

## 🚀 Quick Start

1. Clone this repository
2. Run `node generate-icons.js`
3. Go to `chrome://extensions/` → Enable **Developer mode**
4. Click **Load unpacked** → Select this folder
5. Look for the **🌸** icon in your toolbar

## 📄 License

MIT
