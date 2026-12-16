# Scene Regex Replace

A [Stash](https://github.com/stashapp/stash) UI plugin that applies a regular-expression find/replace to selected fields of the scenes loaded on the current **Scenes** page, with a preview before anything is written.

Version: **0.2.1**

## Features

- Adds a **Regex Replace** button to the Scenes list toolbar (placed next to the SceneTagger plugin's button if it is installed, otherwise appended to the toolbar, with a floating button as a last resort).
- Works on the scenes currently loaded on the page, or only on the scenes you have ticked if any are selected.
- Choose which fields to modify: **Title**, **Studio Code**, **Details**, **Director**, **URLs** (each URL is processed separately).
- JavaScript regular expressions with flags `g`, `i`, `m`, `s`, `u`.
- Replacement string supports `$1`…`$99`, `$&`, `$<name>`, `` $` ``, `$'`, `$$` plus Perl-style case escapes (see below), so case changes such as Title Case are possible.
- **Preset** dropdown that fills in Find / Replace / Flags for common jobs (Title Case, capitalize words, lowercase small words).
- **Preview** shows a before/after diff for every scene that would change. **Apply** is only enabled after a preview, and editing any input requires a new preview.
- Fields that are empty are skipped. Scenes where nothing changes are not touched.

## Requirements

- A recent Stash release with plugin UI support. The URLs field uses the scene `urls` list, so a version that has multiple scene URLs is needed.
- A modern browser (the presets use lookbehind and Unicode property escapes).

## Installation

1. Find your Stash config directory and its `plugins` folder (create it if it does not exist). For Docker, this is inside the volume mounted as `/root/.stash` (or your configured config path).
2. Copy these three files into a folder such as `plugins/sceneRegexReplace/`:
   - `sceneRegexReplace.yml`
   - `sceneRegexReplace.js`
   - `sceneRegexReplace.css`
3. In Stash, go to **Settings → Plugins** and click **Reload Plugins**.
4. Hard-refresh the browser (Ctrl+Shift+R) so the new script is loaded.

## Usage

1. Go to **Scenes** and (optionally) tick the scenes you want to change.
2. Click **Regex Replace**.
3. Tick the fields to modify, enter the **Find (regex)** and **Replace with** values, and set flags (or pick a **Preset**).
4. Click **Preview** and check the diff.
5. Click **Apply to N scene(s)**. When it finishes, use **Reload page** to see the updated values.

> There is no undo. Take a backup of your Stash database before making large changes.

### Replacement syntax

| Token | Meaning |
| --- | --- |
| `$1` … `$99` | Numbered capture group |
| `$<name>` | Named capture group |
| `$&` | Whole match |
| `` $` `` / `$'` | Text before / after the match |
| `$$` | A literal `$` |
| `\U` … `\E` | Upper-case everything until `\E` |
| `\L` … `\E` | Lower-case everything until `\E` |
| `\u` / `\l` | Upper-case / lower-case the next character only |
| `\\` | A literal backslash |

An empty replacement deletes the matches.

### Presets

| Preset | Find | Replace with | Flags |
| --- | --- | --- | --- |
| Title Case | `\p{L}[\p{L}\p{N}']*` | `\u\L$&` | `gu` |
| Capitalize words (keep existing capitals) | `(?<![\p{L}\p{N}'])\p{Ll}` | `\u$&` | `gu` |
| Lowercase small words (run after Title Case) | `(?<=\S\s)(A\|An\|And\|As\|At\|But\|By\|For\|In\|Nor\|Of\|On\|Or\|The\|To)(?=\s)` | `\l$1` | `g` |

For standard title casing, run **Title Case** first, then **Lowercase small words**. Selecting a preset does not change which fields are ticked. Editing Find, Replace or the flags by hand switches the dropdown back to *Custom*. The presets are defined in the `PRESETS` list at the top of `sceneRegexReplace.js` if you want to add your own.

### Examples

| Goal | Find | Replace with | Flags |
| --- | --- | --- | --- |
| Remove a trailing `[tag]` | `\s*\[[^\]]*\]\s*$` | *(empty)* | none |
| Collapse repeated spaces | `\s{2,}` | ` ` (one space) | `g` |
| Swap `Last, First` to `First Last` | `^(\w+),\s*(\w+)$` | `$2 $1` | none |
| Replace underscores with spaces | `_` | ` ` (one space) | `g` |
| Upper-case a studio code | `.+` | `\U$&` | none |

## Limitations

- Only the scenes **loaded on the current page** are affected. Change the page size or page through the list and reopen the dialog to pick up other scenes.
- Scenes are detected from the links to `/scenes/<id>` on the page, so the grid, wall and list views should work. The Tagger view is not a list page and is not supported.
- Changes are written with one `sceneUpdate` mutation per scene, so large batches take a moment.
- The toolbar selectors can change between Stash releases. If the button ends up floating at the bottom right, adjust the `ANCHORS` list at the top of the JS file.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Button does not appear | Reload plugins, then hard-refresh the browser. Check the browser console for errors. |
| "No scenes found on this page" | The message includes counts of the scene links found. Make sure the cards have finished loading. |
| "Invalid regex" | The message comes from the browser's regex engine; check escaping and flags. |
| Old behaviour after updating | Hard-refresh (Ctrl+Shift+R) to bypass the cached script. |

## Changelog

- **0.2.1**: Guard against the script being run twice.
- **0.2.0**: Toolbar placement next to SceneTagger, case escapes (`\U \L \E \u \l`), Preset dropdown, `u` flag, link-based scene detection.
- **0.1.0**: Initial version.

## License

Released under the MIT License.
