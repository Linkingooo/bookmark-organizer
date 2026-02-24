# CLAUDE.md

## Project Overview

Chrome bookmark organizer extension (MV3). Auto-classifies ~700 bookmarks into 14 themed folders using keyword matching on URL + title + original folder path. Supports search, drag-and-drop, duplicate detection, and domain-based grouping.

## File Structure

```
bookmark-organizer/
├── manifest.json    # MV3 manifest, permissions: bookmarks, tabs
├── background.js    # Service worker, opens index.html on icon click
├── index.html       # Main UI shell (topbar, sidebar, grid, overlays)
├── style.css        # Dark theme styles
├── app.js           # All logic (~700 lines)
└── README.md
```

## Architecture

- **Single-page app** opened as a Chrome tab via `chrome.runtime.getURL('index.html')`
- **No framework** — vanilla JS with DOM manipulation
- **State**: `state.currentFolderId`, `state.searchQuery`, `state.ctxTarget`
- **Data flow**: `chrome.bookmarks.getTree()` → flatten/categorize → render

## Key Functions in app.js

| Function | Purpose |
|----------|---------|
| `categorize(url, title, folderPath)` | Keyword-based classification into 14+ categories |
| `runAutoClassify()` | Main auto-organize flow: read → dedup → classify → clear → rebuild |
| `renderAll()` | Re-renders sidebar + breadcrumb + grid |
| `sortCurrent()` | Toggles between alpha sort and domain-group sort |
| `showDupes()` | Finds and displays duplicate bookmarks |
| `showModal(title, defaultVal)` | Generic modal with AbortController cleanup |
| `flattenUrls(node, folderPath)` | Recursively flattens bookmark tree to URL list |
| `getDomain(url)` | Extracts hostname without www prefix |

## Classification Logic

The `categorize()` function uses a priority chain — first match wins:
1. 常用 (common sites by URL)
2. 毕业设计 (thesis keywords)
3. 虚幻引擎 (Unreal, with sub-routing to Slate/plugins/rendering)
4. Unity开发
5. 图形渲染/* (17 sub-categories by graphics keywords)
6. 3D工具/* (Blender/Maya/etc)
7. 求职资源/*
8. 算法/游戏/生活/编程/工作/工具
9. 待整理 (fallback)

To add a new category: add keyword checks before the `return '待整理'` line, and add corresponding `mkf()` + `addBms()` calls in `runAutoClassify()`.

## Common Tasks

### Add a new classification category
1. Add keyword matching block in `categorize()` (before `return '待整理'`)
2. Add folder creation + bookmark insertion in `runAutoClassify()`
3. Update the folder preview in `index.html` `#auto-confirm` section

### Modify sorting behavior
- `addBms()` sorts by domain before inserting (auto-classify)
- `sortCurrent()` handles manual sort toggle (alpha ↔ domain)

### Change UI theme
- All colors are in `style.css`, uses a dark palette (#111318 background)

## Gotchas

- Chrome bookmarks API is async — all operations use `await`
- Bookmark bar ID is always `'1'`, Other bookmarks `'2'`, Mobile `'3'`
- `chrome.bookmarks.move()` throws if you try to move a folder into its own descendant — wrapped in try/catch
- Modal uses `AbortController` to prevent listener accumulation across multiple opens
- Toast uses `clearTimeout` to prevent rapid-fire display issues
