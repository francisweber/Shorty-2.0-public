const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const test = require("node:test");
const ROOT = path.resolve(__dirname, "../..");
const sass = require(path.join(ROOT, "docker/runtime/node_modules/sass"));
const INSPECTOR = path.join(ROOT, "src/core/inspector");
const FOUNDATION = path.join(ROOT, "src/core/project/grid-foundation/assets/styles");
const chromePath = process.env.SHORTY_CHROME_BIN || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const available = fs.existsSync(chromePath);

function htmlEscape(value) {
    return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function makeProject(temp, columns) {
    const styles = path.join(temp, `styles-${columns}`);
    fs.cpSync(FOUNDATION, styles, { recursive: true });
    fs.writeFileSync(path.join(styles, "_variables.scss"), `$grid: (columns: ${columns}, max-width: 1200px, gutter-x: 24px, gutter-y: 20px, padding-x: 16px, breakpoints: (md: (min-width: 700px, gutter-x: 32px), lg: (min-width: 1000px, gutter-x: 40px), custom-wide: (min-width: 1200px)));\n`);
    const css = sass.compile(path.join(styles, "base.scss"), { style: "expanded" }).css;
    const guide = `<div id="guide" class="container grid" data-guide-grid>
      <div id="auto-grid" class="grid">
        <div id="implicit-full"></div>
        <div id="auto-first" class="col-6 custom-wide-4"></div>
        <div id="auto-second" class="col-6 custom-wide-4"></div>
        <div id="responsive-full" class="col-4 start-3 md-full lg-3"></div>
      </div>
      <div id="valid" class="col-4 start-2"></div>
      <div id="full" class="col-2 start-3 full"></div>
      <div id="after-full" class="col-3 start-4"></div>
      <div id="auto" class="col-3 start-3 start-auto"></div>
      <div id="responsive" class="col-2 start-3 md-4 md-start-5 lg-start-auto"></div>
      <div id="outer-subgrid" class="subgrid col-6 start-4"><div id="nested-subgrid" class="subgrid"><div id="deep-child" class="col-2 start-2"></div></div></div>
      <div id="bad-grid" class="grid"><div id="bad-root-placement" class="col-2 start-${columns}"></div></div>
      <div id="bad-subgrid" class="subgrid col-6 start-4"><div class="subgrid"><div id="bad-subgrid-placement" class="col-3 start-5"></div></div></div>
      <article id="component"><div id="component-grid" class="grid"><div id="component-invalid" class="col-3 start-11"></div></div></article>
    </div>`;
    const preview = `<!doctype html><html lang="de"><head><meta charset="utf-8"><link rel="stylesheet" href="/styles-${columns}.css"><link rel="stylesheet" href="/showcase.css"><style>#shorty-guide .grid > *, #shorty-guide .subgrid > * { height: 18px; }</style></head><body><main id="shorty-guide">${guide}</main></body></html>`;
    return { css, preview };
}

function serve(assets) {
    return new Promise((resolve, reject) => {
        const server = http.createServer((request, response) => {
            const name = new URL(request.url, "http://localhost").pathname.slice(1);
            if (name === "index.html") { response.writeHead(200, { "content-type": "text/html" }); response.end(assets.html); return; }
            if (name === "styles-12.css" || name === "styles-16.css") { response.writeHead(200, { "content-type": "text/css" }); response.end(assets[name]); return; }
            const source = path.join(INSPECTOR, name);
            if (["inspector.css", "inspector.js", "state.js", "grid-diagnostics.js", "showcase.js", "showcase.css"].includes(name)) {
                response.writeHead(200, { "content-type": name.endsWith(".js") ? "text/javascript" : "text/css" });
                response.end(fs.readFileSync(source));
                return;
            }
            response.writeHead(404); response.end("not found");
        });
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
    });
}

function inspectorHtml(preview) {
    const srcdoc = htmlEscape(preview);
    return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="shorty-inspector-project" content="${"a".repeat(64)}"><link rel="stylesheet" href="/inspector.css"><script type="module" src="/inspector.js"></script></head><body><main class="preview"><iframe title="Komponentenvorschau" data-restoring srcdoc="${srcdoc}"></iframe></main><aside><button id="tab" type="button" aria-controls="panel" aria-expanded="false">Inspector</button><div class="panel" id="panel" hidden><header><h1>Inspector</h1><button id="pin" type="button">Pin</button></header><div class="modes"><button type="button" data-width="full" aria-pressed="true">Full</button><button type="button" data-width="768" aria-pressed="false">768</button><button type="button" data-width="390" aria-pressed="false">390</button></div><label><input id="frames" type="checkbox"> Konturen</label><label><input id="grid-overlay" type="checkbox" disabled> Grid-Overlay</label><section id="grid-diagnostics" aria-live="polite" hidden></section><div id="instances"></div><button id="reset" type="button">Reset</button><p id="count"></p></div></aside></body></html>`;
}

function cdpClient(wsUrl) {
    const socket = new WebSocket(wsUrl);
    let id = 0;
    const pending = new Map();
    socket.addEventListener("message", (event) => {
        const message = JSON.parse(event.data);
        if (message.id && pending.has(message.id)) {
            const { resolve, reject } = pending.get(message.id);
            pending.delete(message.id);
            if (message.error) reject(new Error(message.error.message)); else resolve(message);
        }
    });
    const ready = new Promise((resolve, reject) => {
        socket.addEventListener("open", resolve, { once: true });
        socket.addEventListener("error", reject, { once: true });
    });
    return {
        ready,
        close: () => socket.close(),
        send(method, params = {}) {
            return ready.then(() => new Promise((resolve, reject) => {
                const requestId = ++id;
                pending.set(requestId, { resolve, reject });
                socket.send(JSON.stringify({ id: requestId, method, params }));
            }));
        },
        async evaluate(expression) {
            const response = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
            if (response.result.exceptionDetails) throw new Error(response.result.exceptionDetails.text);
            return response.result.result.value;
        }
    };
}

async function waitFor(action, predicate, timeout = 10000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
        try { const result = await action(); if (predicate(result)) return result; } catch { /* Retry until ready. */ }
        await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error("Browser-Prüfung wartete zu lange auf den erwarteten Inspector-Zustand.");
}

test("Chrome Inspector diagnoses responsive Foundation grid and nested subgrid placement", {
    skip: !available && `Chrome Headless nicht gefunden: ${chromePath}`
}, async (context) => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "shorty-inspector-grid-"));
    const profile = path.join(temp, "chrome-profile");
    fs.mkdirSync(profile);
    const projects = Object.fromEntries([12, 16].map((columns) => [columns, makeProject(temp, columns)]));
    const assets = {
        ...Object.fromEntries([12, 16].map((columns) => [`styles-${columns}.css`, projects[columns].css])),
        get html() { return inspectorHtml(projects[12].preview); }
    };
    const { server, port } = await serve(assets);
    const chrome = spawn(chromePath, ["--headless=new", "--no-sandbox", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
    let client;
    context.after(async () => {
        client?.close();
        if (chrome.exitCode === null) {
            const exited = new Promise((resolve) => chrome.once("exit", resolve));
            chrome.kill("SIGTERM");
            await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 3000))]);
            if (chrome.exitCode === null) chrome.kill("SIGKILL");
        }
        await new Promise((resolve) => server.close(resolve));
        fs.rmSync(temp, { recursive: true, force: true });
    });
    const portFile = path.join(profile, "DevToolsActivePort");
    await waitFor(() => fs.existsSync(portFile), Boolean, 10000);
    const cdpPort = fs.readFileSync(portFile, "utf8").trim().split(/\s+/)[0];
    const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json();
    client = cdpClient(targets.find((target) => target.type === "page").webSocketDebuggerUrl);
    await client.send("Page.enable");
    await client.send("Runtime.enable");
    await client.send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
    await client.send("Page.navigate", { url: `http://127.0.0.1:${port}/index.html` });
    await waitFor(() => client.evaluate("document.readyState"), (ready) => ready === "complete");
    await waitFor(() => client.evaluate("document.querySelector('#grid-overlay')?.disabled === false"), Boolean);
    await client.evaluate("document.querySelector('#tab').click(); document.querySelector('#grid-overlay').click()");
    await waitFor(() => client.evaluate("document.querySelector('#grid-diagnostics').hidden === false"), Boolean);

    const initial = await client.evaluate(`(()=>{const frame=document.querySelector('iframe'),d=frame.contentDocument,s=d.defaultView.getComputedStyle(d.querySelector('#guide'));return {overlay:d.querySelector('#shorty-grid-overlay')?.style.gridTemplateColumns,expectedOverlay:s.gridTemplateColumns,tracks:s.gridTemplateColumns.split(/\\s+/).length,gap:s.columnGap,diag:document.querySelector('#grid-diagnostics').innerText,markers:d.querySelectorAll('.shorty-grid-diagnostic-marker').length}})()`);
    assert.equal(initial.tracks, 12);
    assert.equal(initial.gap, "40px");
    assert.equal(initial.overlay, initial.expectedOverlay);
    const placements = await client.evaluate(`(()=>{const d=document.querySelector('iframe').contentDocument,s=d.defaultView.getComputedStyle;return {full:[s(d.querySelector('#full')).gridColumnStart,s(d.querySelector('#full')).gridColumnEnd],after:[s(d.querySelector('#after-full')).gridColumnStart,s(d.querySelector('#after-full')).gridColumnEnd]}})()`);
    const autoRows = `(() => {
        const d = document.querySelector("iframe").contentDocument;
        const w = d.defaultView, first = d.querySelector("#auto-first"), second = d.querySelector("#auto-second");
        const full = w.getComputedStyle(d.querySelector("#implicit-full"));
        const reset = w.getComputedStyle(d.querySelector("#responsive-full"));
        return { row: first.offsetTop === second.offsetTop && first.offsetLeft < second.offsetLeft,
            auto: [w.getComputedStyle(first).gridColumnStart, w.getComputedStyle(first).gridColumnEnd],
            full: [full.gridColumnStart, full.gridColumnEnd], reset: [reset.gridColumnStart, reset.gridColumnEnd] };
    })()`;
    assert.deepEqual(await client.evaluate(autoRows), {
        row: true, auto: ["auto", "span 4"], full: ["1", "-1"], reset: ["auto", "span 3"]
    });
    assert.deepEqual(placements.full, ["1", "-1"]);
    assert.deepEqual(placements.after, ["4", "span 3"]);
    assert.match(initial.diag, /12 explizite Spalten, 1 zusätzliche implizite Spalte/);
    assert.match(initial.diag, /Start 12, Span 2 überschreitet das lokale Raster mit 12 Spalten/);
    assert.match(initial.diag, /Start 5, Span 3 überschreitet das lokale Raster mit 6 Spalten/);
    assert.doesNotMatch(initial.diag, /Start 11, Span 3/, "Komponenteninterne Grids außerhalb des markierten Foundation-Rasters bleiben unberührt");
    assert.ok(initial.markers >= 3);
    for (const id of ["auto-first", "auto-second"]) {
        const marker = await client.evaluate(`(() => {
            const d = document.querySelector("iframe").contentDocument;
            const top = d.querySelector("#${id}").getBoundingClientRect().top + "px";
            return [...d.querySelectorAll(".shorty-grid-diagnostic-marker.uncertain")].some(e => e.style.top === top);
        })()`);
        assert.equal(marker, false, "Die normale automatische Ausrichtung ist prüfbar.");
    }

    const responsive = [];
    for (const width of [699, 700, 999, 1000]) {
        await client.send("Emulation.setDeviceMetricsOverride", { width, height: 1000, deviceScaleFactor: 1, mobile: false });
        await waitFor(() => client.evaluate(`document.querySelector('iframe').contentWindow.innerWidth === ${width}`), Boolean);
        responsive.push(await client.evaluate(`(()=>{const d=document.querySelector('iframe').contentDocument,e=d.querySelector('#responsive'),s=d.defaultView.getComputedStyle(e);return [s.gridColumnStart,s.gridColumnEnd]})()`));
    }
    assert.deepEqual(responsive, [["3", "span 2"], ["5", "span 4"], ["5", "span 4"], ["auto", "span 4"]]);
    await client.send("Emulation.setDeviceMetricsOverride", { width: 768, height: 1000, deviceScaleFactor: 1, mobile: false });
    await waitFor(() => client.evaluate("document.querySelector('iframe').contentWindow.innerWidth === 768"), Boolean);
    assert.deepEqual(await client.evaluate(autoRows), {
        row: true, auto: ["auto", "span 6"], full: ["1", "-1"], reset: ["1", "-1"]
    });


    await client.send("Emulation.setDeviceMetricsOverride", { width: 500, height: 1000, deviceScaleFactor: 1, mobile: false });
    await waitFor(() => client.evaluate(`(()=>{const d=document.querySelector('iframe').contentDocument,g=d.querySelector('#guide'),s=d.defaultView.getComputedStyle(g),o=d.querySelector('#shorty-grid-overlay');return o?.style.left===(g.getBoundingClientRect().left+parseFloat(s.borderLeftWidth)+parseFloat(s.paddingLeft))+'px'})()`), Boolean);
    const narrow = await client.evaluate(`(()=>{const d=document.querySelector('iframe').contentDocument,g=d.querySelector('#guide'),s=d.defaultView.getComputedStyle(g),o=d.querySelector('#shorty-grid-overlay');return {gap:s.columnGap,left:o.style.left,expected:(g.getBoundingClientRect().left+parseFloat(s.borderLeftWidth)+parseFloat(s.paddingLeft))+'px',columns:o.children.length}})()`);
    assert.equal(narrow.gap, "24px");
    assert.equal(narrow.left, narrow.expected);
    assert.equal(narrow.columns, 12);
    const clipped = await client.evaluate(`(()=>{const d=document.querySelector('iframe').contentDocument,a=d.querySelector('#bad-subgrid'),e=d.querySelector('#bad-subgrid-placement');return {parentRight:a.getBoundingClientRect().right,itemRight:e.getBoundingClientRect().right}})()`);
    assert.ok(Math.abs(clipped.parentRight - clipped.itemRight) <= 1.25, "Browser begrenzt die fehlerhafte Subgrid-Platzierung an der lokalen Rastergrenze");

    await client.evaluate(`(()=>{const d=document.querySelector('iframe').contentDocument,e=d.querySelector('#bad-root-placement');e.className='col-2 start-1'})()`);
    await waitFor(() => client.evaluate("document.querySelector('#grid-diagnostics').innerText"), (text) => !text.includes("12 explizite Spalten, 1 zusätzliche implizite Spalte"));
    await waitFor(() => client.evaluate("document.querySelector('#grid-diagnostics').innerText"), (text) => !text.includes("Start 12, Span 2 überschreitet das lokale Raster mit 12 Spalten"));
    const unknown = await client.evaluate(`(()=>{const d=document.querySelector('iframe').contentDocument,e=d.querySelector('#bad-root-placement');e.className='col-2 start-auto';e.style.justifySelf='start';return true})()`);
    assert.equal(unknown, true);
    await waitFor(() => client.evaluate("document.querySelector('#grid-diagnostics').innerText"), (text) => text.includes("nicht eindeutig prüfbar"));

    await client.evaluate(`(()=>{const d=document.querySelector('iframe').contentDocument,g=d.querySelector('#bad-grid'),e=d.createElement('div');e.id='dynamic-invalid';e.className='col-2 start-12';g.append(e)})()`);
    await waitFor(() => client.evaluate("document.querySelector('#grid-diagnostics').innerText"), (text) => text.includes("Start 12, Span 2 überschreitet das lokale Raster mit 12 Spalten"));
    const countAfterAppend = await client.evaluate("document.querySelector('#grid-diagnostics').innerText");
    assert.match(countAfterAppend, /Start 12, Span 2/);

    const second = makeProject(temp, 16);
    assets["styles-16.css"] = second.css;
    await client.evaluate(`(()=>{const f=document.querySelector('iframe');const p=${JSON.stringify(second.preview)};f.srcdoc=p})()`);
    await waitFor(() => client.evaluate("document.querySelector('iframe').contentDocument?.querySelector('#guide')?.classList.contains('grid')"), Boolean);
    const sixteen = await client.evaluate(`(()=>{const d=document.querySelector('iframe').contentDocument,s=d.defaultView.getComputedStyle(d.querySelector('#guide'));return {count:s.gridTemplateColumns.split(/\\s+/).length,gap:s.columnGap}})()`);
    assert.equal(sixteen.count, 16);
    assert.equal(sixteen.gap, "24px");
    const sixteenDiagnostics = await waitFor(() => client.evaluate("document.querySelector('#grid-diagnostics').innerText"), (text) => text.includes("16 explizite Spalten"));
    assert.match(sixteenDiagnostics, /Start 16, Span 2 überschreitet das lokale Raster mit 16 Spalten/);
    assert.match(sixteenDiagnostics, /Start 5, Span 3 überschreitet das lokale Raster mit 6 Spalten/);
    // Showcase wrappers must not pull component-internal grids into the diagnostics.
    await client.evaluate(`(() => {
        const d = document.querySelector('iframe').contentDocument;
        d.querySelector('#guide').innerHTML = '<main><div class="grid"><div class="col-3 start-16"></div></div></main>';
    })()`);
    const empty = await waitFor(() => client.evaluate("document.querySelector('#grid-diagnostics').innerText"),
        (text) => text.includes("Keine Platzierungen geprüft"));
    assert.doesNotMatch(empty, /Keine Platzierungsfehler gefunden/);

});
