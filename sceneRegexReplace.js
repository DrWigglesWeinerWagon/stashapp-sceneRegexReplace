/*
 * Scene Regex Replace
 * Version: 0.2.1
 *
 * Changelog
 *   0.2.1  Guard against the script being run twice (Stash can re-run plugin scripts).
 *   0.2.0  Toolbar placement next to SceneTagger, case escapes (\U \L \E \u \l),
 *          Preset dropdown (Title Case etc.), "u" flag, link-based scene detection.
 *   0.1.0  Initial version.
 */
(function () {
  "use strict";

  // Stash can re-run plugin scripts while it polls tasks; running twice would stack page observers.
  if (window.__sceneRegexReplaceLoaded) return;
  window.__sceneRegexReplaceLoaded = true;

  const VERSION = "0.2.1";
  const BTN_ID = "srr-open-button";

  const FIELDS = [
    { key: "title", label: "Title", type: "string" },
    { key: "code", label: "Studio Code", type: "string" },
    { key: "details", label: "Details", type: "string" },
    { key: "director", label: "Director", type: "string" },
    { key: "urls", label: "URLs", type: "list" },
  ];

  // Presets fill in Find / Replace with / Flags. Field checkboxes are left alone.
  const PRESETS = [
    {
      name: "Title Case",
      pattern: "\\p{L}[\\p{L}\\p{N}']*",
      replacement: "\\u\\L$&",
      flags: "gu",
    },
    {
      name: "Capitalize words (keep existing capitals)",
      pattern: "(?<![\\p{L}\\p{N}'])\\p{Ll}",
      replacement: "\\u$&",
      flags: "gu",
    },
    {
      name: "Lowercase small words (run after Title Case)",
      pattern: "(?<=\\S\\s)(A|An|And|As|At|But|By|For|In|Nor|Of|On|Or|The|To)(?=\\s)",
      replacement: "\\l$1",
      flags: "g",
    },
  ];

  const baseURL = (() => {
    let b = document.querySelector("base")?.getAttribute("href") || "/";
    if (!b.endsWith("/")) b += "/";
    return b;
  })();

  async function gql(query, variables) {
    const res = await fetch(baseURL + "graphql", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables }),
    });
    const json = await res.json();
    if (json.errors && json.errors.length) {
      throw new Error(json.errors.map((e) => e.message).join("; "));
    }
    return json.data;
  }

  // ---------- tiny DOM helper ----------
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === "class") el.className = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (v === true) el.setAttribute(k, "");
      else if (v !== false && v != null) el.setAttribute(k, v);
    }
    for (const c of children.flat()) {
      if (c == null) continue;
      el.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    }
    return el;
  }

  // ---------- page scraping ----------
  function onScenesList() {
    return /\/scenes\/?$/.test(location.pathname);
  }

  // Finds every link to a specific scene (/scenes/<id>) on the page, whatever
  // the view mode (grid, wall, table), and records whether its card/row is ticked.
  function getEntries() {
    const root = document.querySelector("#root") || document.body;
    const map = new Map();
    root.querySelectorAll('a[href*="/scenes/"]').forEach((a) => {
      if (a.closest("#srr-overlay, nav, .navbar")) return;
      const m = (a.getAttribute("href") || "").match(/\/scenes\/(\d+)(?:[/?#]|$)/);
      if (!m) return;
      const id = parseInt(m[1], 10);
      const box = a.closest(".scene-card, .grid-card, .wall-item, tr");
      const selected = !!(box && box.querySelector('input[type="checkbox"]:checked'));
      const prev = map.get(id);
      map.set(id, selected || !!(prev && prev));
    });
    return map;
  }

  function getSceneIds(onlySelected) {
    const entries = Array.from(getEntries().entries());
    return entries.filter(([, sel]) => !onlySelected || sel).map(([id]) => id);
  }

  function diagnostics() {
    return (
      `scene links: ${document.querySelectorAll('a[href*="/scenes/"]').length}, ` +
      `.scene-card: ${document.querySelectorAll(".scene-card").length}, ` +
      `path: ${location.pathname}`
    );
  }

  // ---------- regex logic ----------
  function buildRegex(pattern, flags) {
    return new RegExp(pattern, flags);
  }

  // Replacement with Perl-style case escapes:
  //   \U upper-case until \E, \L lower-case until \E,
  //   \u upper-case next character, \l lower-case next character.
  // Also supports $1.., $&, $<name>, $`, $' and $$ like normal JS replacement.
  function applyReplace(str, re, tpl) {
    if (!/\\[ULEul]/.test(tpl)) return str.replace(re, tpl);
    return str.replace(re, (...args) => {
      let groups;
      if (args[args.length - 1] !== null && typeof args[args.length - 1] === "object") groups = args.pop();
      const input = args.pop();
      const offset = args.pop();
      const match = args[0];
      const caps = args.slice(1);

      let out = "";
      let mode = null;
      let once = null;
      const emit = (text) => {
        for (const ch of text) {
          let c = ch;
          if (mode === "U") c = ch.toUpperCase();
          else if (mode === "L") c = ch.toLowerCase();
          if (once) {
            c = once === "u" ? ch.toUpperCase() : ch.toLowerCase();
            once = null;
          }
          out += c;
        }
      };

      for (let i = 0; i < tpl.length; ) {
        const c = tpl[i];
        if (c === "\\" && i + 1 < tpl.length) {
          const n = tpl[i + 1];
          if (n === "U" || n === "L") { mode = n; i += 2; continue; }
          if (n === "E") { mode = null; i += 2; continue; }
          if (n === "u" || n === "l") { once = n; i += 2; continue; }
          if (n === "\\") { emit("\\"); i += 2; continue; }
        } else if (c === "$" && i + 1 < tpl.length) {
          const n = tpl[i + 1];
          if (n === "$") { emit("$"); i += 2; continue; }
          if (n === "&") { emit(match); i += 2; continue; }
          if (n === "`") { emit(input.slice(0, offset)); i += 2; continue; }
          if (n === "'") { emit(input.slice(offset + match.length)); i += 2; continue; }
          const d = tpl.slice(i + 1).match(/^\d{1,2}/);
          if (d) {
            let num = d[0];
            if (num.length === 2 && parseInt(num, 10) > caps.length) num = num[0];
            const k = parseInt(num, 10);
            if (k >= 1 && k <= caps.length) { emit(caps[k - 1] ?? ""); i += 1 + num.length; continue; }
          }
          const g = tpl.slice(i + 1).match(/^<([^>]+)>/);
          if (g && groups) { emit(groups[g[1]] ?? ""); i += g[0].length + 1; continue; }
        }
        emit(c);
        i++;
      }
      return out;
    });
  }

  function computeChanges(scenes, fields, re, replacement) {
    const out = [];
    for (const s of scenes) {
      const patch = {};
      const diffs = [];
      for (const f of fields) {
        if (f.type === "list") {
          const before = s[f.key] || [];
          const after = before.map((v) => applyReplace(v, re, replacement));
          if (JSON.stringify(before) !== JSON.stringify(after)) {
            patch[f.key] = after;
            diffs.push({ label: f.label, before: before.join("\n"), after: after.join("\n") });
          }
        } else {
          const before = s[f.key];
          if (before == null || before === "") continue;
          const after = applyReplace(before, re, replacement);
          if (after !== before) {
            patch[f.key] = after;
            diffs.push({ label: f.label, before, after });
          }
        }
      }
      if (diffs.length) out.push({ scene: s, patch, diffs });
    }
    return out;
  }

  function sceneLabel(s) {
    if (s.title) return s.title;
    const p = s.files && s.files[0] && s.files[0].path;
    if (p) return p.split(/[\\/]/).pop();
    return "Scene #" + s.id;
  }

  // ---------- modal ----------
  function openModal() {
    if (document.getElementById("srr-overlay")) return;

    const allCount = getSceneIds(false).length;
    const selCount = getSceneIds(true).length;
    let changes = [];

    const fieldBoxes = FIELDS.map((f) => ({
      f,
      input: h("input", { type: "checkbox", checked: f.key === "title" }),
    }));
    const pattern = h("input", { type: "text", class: "form-control", placeholder: "Regular expression, e.g. \\s*\\[.*?\\]$" });
    const replacement = h("input", { type: "text", class: "form-control", placeholder: "Replacement, e.g. $1 or \\u\\L$& (\\U \\L \\E \\u \\l change case; empty deletes)" });
    const flagBoxes = ["g", "i", "m", "s", "u"].map((fl) => ({
      fl,
      input: h("input", { type: "checkbox", checked: fl === "g" }),
    }));
    const onlySel = h("input", { type: "checkbox", checked: selCount > 0 });
    const presetSel = h(
      "select",
      { class: "form-control srr-preset", onchange: applyPreset },
      h("option", { value: "" }, "Custom"),
      PRESETS.map((p, i) => h("option", { value: String(i) }, p.name))
    );

    function applyPreset() {
      if (presetSel.value === "") return;
      const p = PRESETS[parseInt(presetSel.value, 10)];
      pattern.value = p.pattern;
      replacement.value = p.replacement;
      flagBoxes.forEach((b) => (b.input.checked = p.flags.includes(b.fl)));
      invalidate();
    }
    const status = h("div", { class: "srr-status" });
    const preview = h("div", { class: "srr-preview" });
    const applyBtn = h("button", { class: "btn btn-danger", disabled: true, onclick: doApply }, "Apply");
    const previewBtn = h("button", { class: "btn btn-primary", onclick: doPreview }, "Preview");

    function close() {
      overlay.remove();
    }

    function invalidate() {
      changes = [];
      applyBtn.disabled = true;
      applyBtn.textContent = "Apply";
    }

    function getFlags() {
      return flagBoxes.filter((b) => b.input.checked).map((b) => b.fl).join("");
    }

    async function doPreview() {
      invalidate();
      preview.replaceChildren();
      status.textContent = "";
      const fields = fieldBoxes.filter((b) => b.input.checked).map((b) => b.f);
      if (!fields.length) return (status.textContent = "Select at least one field.");
      if (!pattern.value) return (status.textContent = "Enter a regular expression.");

      let re;
      try {
        re = buildRegex(pattern.value, getFlags());
      } catch (e) {
        return (status.textContent = "Invalid regex: " + e.message);
      }

      const ids = getSceneIds(onlySel.checked && selCount > 0);
      if (!ids.length) return (status.textContent = "No scenes found on this page. (" + diagnostics() + ")");

      previewBtn.disabled = true;
      status.textContent = `Loading ${ids.length} scene(s)…`;
      try {
        const data = await gql(
          `query ($ids: [Int!]) {
            findScenes(scene_ids: $ids, filter: { per_page: -1 }) {
              scenes { id title code details director urls files { path } }
            }
          }`,
          { ids }
        );
        const scenes = data.findScenes.scenes;
        changes = computeChanges(scenes, fields, re, replacement.value);
        status.textContent = `${changes.length} of ${scenes.length} scene(s) would change.`;
        renderPreview();
        applyBtn.disabled = changes.length === 0;
        applyBtn.textContent = `Apply to ${changes.length} scene(s)`;
      } catch (e) {
        status.textContent = "Error: " + e.message;
      } finally {
        previewBtn.disabled = false;
      }
    }

    function renderPreview() {
      preview.replaceChildren(
        ...changes.map((c) =>
          h(
            "div",
            { class: "srr-change" },
            h("div", { class: "srr-scene" }, sceneLabel(c.scene) + "  (#" + c.scene.id + ")"),
            c.diffs.map((d) =>
              h(
                "div",
                { class: "srr-diff" },
                h("span", { class: "srr-field" }, d.label),
                h("pre", { class: "srr-before" }, d.before),
                h("pre", { class: "srr-after" }, d.after)
              )
            )
          )
        )
      );
    }

    async function doApply() {
      if (!changes.length) return;
      applyBtn.disabled = true;
      previewBtn.disabled = true;
      let done = 0;
      const failed = [];
      for (const c of changes) {
        status.textContent = `Updating ${done + 1} / ${changes.length}…`;
        try {
          await gql(
            `mutation ($input: SceneUpdateInput!) { sceneUpdate(input: $input) { id } }`,
            { input: Object.assign({ id: String(c.scene.id) }, c.patch) }
          );
          done++;
        } catch (e) {
          failed.push(`#${c.scene.id}: ${e.message}`);
        }
      }
      status.replaceChildren(
        `Updated ${done} scene(s)` + (failed.length ? `, ${failed.length} failed.` : ". "),
        failed.length ? h("pre", {}, failed.join("\n")) : "",
        h("button", { class: "btn btn-secondary btn-sm", onclick: () => location.reload() }, "Reload page")
      );
      changes = [];
      previewBtn.disabled = false;
      applyBtn.textContent = "Apply";
    }

    [pattern, replacement, onlySel, ...fieldBoxes.map((b) => b.input), ...flagBoxes.map((b) => b.input)].forEach((el) =>
      el.addEventListener("input", invalidate)
    );

    [pattern, replacement, ...flagBoxes.map((b) => b.input)].forEach((el) =>
      el.addEventListener("input", () => {
        presetSel.value = "";
      })
    );

    const dialog = h(
      "div",
      { class: "srr-dialog", role: "dialog" },
      h("h4", {}, "Regex replace on loaded scenes"),
      h(
        "p",
        { class: "srr-muted" },
        `${allCount} scene(s) loaded on this page` + (selCount ? `, ${selCount} selected.` : ".")
      ),
      h(
        "div",
        { class: "srr-row srr-fields-row" },
        h("div", {}, h("strong", {}, "Fields"), fieldBoxes.map((b) => h("label", { class: "srr-inline" }, b.input, " " + b.f.label))),
        h("div", { class: "srr-preset-wrap" }, h("strong", {}, "Preset"), presetSel)
      ),
      h("div", { class: "srr-row" }, h("label", {}, "Find (regex)"), pattern),
      h("div", { class: "srr-row" }, h("label", {}, "Replace with"), replacement),
      h("div", { class: "srr-row" }, h("strong", {}, "Flags"), flagBoxes.map((b) => h("label", { class: "srr-inline" }, b.input, " " + b.fl))),
      selCount > 0 ? h("div", { class: "srr-row" }, h("label", { class: "srr-inline" }, onlySel, ` Only the ${selCount} selected scene(s)`)) : "",
      h("div", { class: "srr-buttons" }, previewBtn, applyBtn, h("button", { class: "btn btn-secondary", onclick: close }, "Close")),
      status,
      preview
    );

    const overlay = h("div", { id: "srr-overlay", onmousedown: (e) => e.target === overlay && close() }, dialog);
    document.body.appendChild(overlay);
    pattern.focus();
  }

  // ---------- button injection ----------
  // Where to put the button, tried in order. `position` is relative to the
  // element matched by `selector`: "before", "after", or "append" (as last child).
  // Edit/prepend your own entry here to pin the button next to another one,
  // e.g. { selector: "#some-other-plugin-button", position: "after" }.
  const ANCHORS = [
    // Right after the SceneTagger plugin's button, found by its label
    // ("Scene Tagger" or "Scene Tagger [ON]") so no toolbar selector is needed.
    {
      find: () =>
        Array.from(document.querySelectorAll("button")).find(
          (b) => b.id !== BTN_ID && /^\s*Scene Tagger/.test(b.textContent || "")
        ),
      position: "after",
    },
    // Same toolbar lookup chain SceneTagger uses, appended as the last child.
    { selector: ".filtered-list-toolbar.btn-toolbar", position: "append" },
    { selector: ".filtered-list-toolbar", position: "append" },
    { selector: ".btn-toolbar", position: "append" },
  ];

  function findAnchor() {
    for (const a of ANCHORS) {
      const el = a.find ? a.find() : document.querySelector(a.selector);
      if (el) return { el, position: a.position };
    }
    return null;
  }

  function placeButton(btn, anchor) {
    const { el, position } = anchor;
    if (position === "before") {
      if (btn.nextElementSibling === el) return;
      el.parentElement.insertBefore(btn, el);
    } else if (position === "after") {
      if (btn.previousElementSibling === el) return;
      el.after(btn);
    } else {
      if (btn.parentElement === el && el.lastElementChild === btn) return;
      el.appendChild(btn);
    }
    btn.classList.remove("srr-floating");
  }

  function ensureButton() {
    let btn = document.getElementById(BTN_ID);
    if (!onScenesList()) {
      if (btn) btn.remove();
      return;
    }
    if (!btn) {
      btn = h("button", { id: BTN_ID, class: "btn btn-secondary srr-toolbar-btn", title: "Regex replace on loaded scenes (v" + VERSION + ")", onclick: openModal }, "Regex Replace");
    }
    const anchor = findAnchor();
    if (anchor) {
      placeButton(btn, anchor);
    } else if (!btn.isConnected || !btn.classList.contains("srr-floating")) {
      btn.classList.add("srr-floating");
      document.body.appendChild(btn);
    }
  }

  let scheduled = false;
  new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      ensureButton();
    });
  }).observe(document.body, { childList: true, subtree: true });

  ensureButton();
})();
