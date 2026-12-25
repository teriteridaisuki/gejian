"""End-to-end verification for Gejian v1.1.0.
Run against: node serve.mjs (or set TEST_PORT to an isolated port).
Covers editor, storage migration, v1.0.0 <-> v1.1.0 version switching,
v2 corruption recovery, plain Japanese import, SW cache cleanup, offline
fallback, responsive viewports, and standalone release ZIPs.
"""
import json
import os
import shutil
import socket
import subprocess
import tempfile
import time
import urllib.request
import zipfile
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

READER_DIR = Path(__file__).resolve().parent.parent
RELEASES_DIR = READER_DIR.parent / "releases"
RELEASE_V1_0 = RELEASES_DIR / "v1.0.0"
RELEASE_V1_1 = RELEASES_DIR / "v1.1.0"

PORT = int(os.environ.get("TEST_PORT", "43199"))
BASE_URL = f"http://127.0.0.1:{PORT}/"


def find_free_port():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def wait_for_server(url, timeout=10.0):
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1) as r:
                if r.status == 200:
                    return True
        except Exception:
            time.sleep(0.15)
    raise RuntimeError(f"Server did not become ready at {url}")


def start_switchable_static_server(initial_root: Path, port: int):
    js = """
const http = require('http'), fs = require('fs'), path = require('path');
let root = process.argv[1];
const port = Number(process.argv[2]);
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8'
};
http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1:' + port);
  if (url.pathname === '/__switch') {
    root = url.searchParams.get('dir');
    res.writeHead(200);
    return res.end(root);
  }
  const p = decodeURIComponent(url.pathname);
  const f = path.join(root, p === '/' ? 'index.html' : p.slice(1));
  if (!fs.existsSync(f) || !fs.statSync(f).isFile()) {
    res.writeHead(404);
    return res.end();
  }
  res.writeHead(200, {
    'Content-Type': mime[path.extname(f)] || 'application/octet-stream',
    'Cache-Control': 'no-store'
  });
  fs.createReadStream(f).pipe(res);
}).listen(port, '127.0.0.1', () => console.log('READY'));
"""
    proc = subprocess.Popen(
        ["node", "-e", js, str(initial_root), str(port)],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    wait_for_server(f"http://127.0.0.1:{port}/")
    return proc


def switch_static_root(port: int, new_root: Path):
    q = urllib.parse.quote(str(new_root))
    with urllib.request.urlopen(f"http://127.0.0.1:{port}/__switch?dir={q}") as r:
        assert r.status == 200


def test_server_hardening():
    req = urllib.request.Request(BASE_URL, method="HEAD")
    with urllib.request.urlopen(req) as r:
        assert r.status == 200
        assert r.read() == b""
        assert "text/html" in r.headers.get("Content-Type", "")

    req_font = urllib.request.Request(BASE_URL + "mincho.woff2", method="HEAD")
    with urllib.request.urlopen(req_font) as r:
        assert r.status == 200
        assert "font/woff2" in r.headers.get("Content-Type", "")

    req_post = urllib.request.Request(BASE_URL, method="POST")
    try:
        urllib.request.urlopen(req_post)
        raise AssertionError("POST should return 405")
    except urllib.error.HTTPError as e:
        assert e.code == 405

    try:
        urllib.request.urlopen(BASE_URL + "%2e%2e/package.json")
        raise AssertionError("Traversal should be rejected")
    except urllib.error.HTTPError as e:
        assert e.code in (400, 403, 404)

    env = dict(os.environ, PORT=str(PORT))
    p = subprocess.run(
        ["node", "serve.mjs"],
        cwd=str(READER_DIR),
        env=env,
        capture_output=True,
        text=True,
        encoding="utf-8",
        timeout=5,
    )
    assert p.returncode != 0
    assert "占用" in p.stderr
    print("[PASS] serve.mjs hardening & EADDRINUSE message")


def test_editor_filter_scroll_and_menu(browser):
    ctx = browser.new_context(service_workers="block", viewport={"width": 1280, "height": 800})
    page = ctx.new_page()
    page.goto(BASE_URL)
    page.locator(".song").first.wait_for()
    initial_count = page.locator(".song").count()
    assert initial_count >= 2

    page.wait_for_function("""async () => {
        await document.fonts.ready;
        return [...document.fonts].some(f => f.family.includes('Mincho') && f.status === 'loaded');
    }""")
    print("[PASS] mincho.woff2 loaded via document.fonts")

    page.get_by_role("button", name="整理").click()
    page.get_by_role("button", name="歌单一", exact=True).click()
    page.get_by_role("button", name="保存", exact=True).click()
    page.get_by_text("已保存歌曲分类").wait_for()

    page.locator(".groupRow button", has_text="歌单一").first.click()
    expect(page.locator(".song")).to_have_count(1)
    first_title = page.locator("h1").inner_text()

    page.evaluate("() => { const el = document.querySelector('.paper'); el.scrollTop = 180; }")
    before_scroll = page.evaluate("() => document.querySelector('.paper').scrollTop")

    page.get_by_role("button", name="编辑", exact=True).click()
    editor = page.locator(".editor")
    editor.wait_for()
    page.keyboard.press("Escape")
    expect(editor).to_have_count(0)

    page.get_by_role("button", name="编辑", exact=True).click()
    editor.wait_for()
    preview_words = editor.locator(".preview .word.clickable")
    if preview_words.count() > 1:
        preview_words.nth(1).click()
        expect(preview_words.nth(1)).to_have_class("word clickable picked")

    kana_input = editor.locator("label", has_text="上方假名").locator("input").first
    orig_input = editor.locator("label", has_text="原文字片").locator("input").first
    for idx in range(preview_words.count()):
        preview_words.nth(idx).click()
        if kana_input.input_value().strip():
            break
    kana_before = kana_input.input_value()
    assert kana_before, "Expected at least one word with kana"
    orig_input.focus()
    orig_input.evaluate("el => el.setSelectionRange(0, el.value.length)")
    editor.get_by_role("button", name="分字", exact=True).first.click()
    assert kana_input.input_value() == kana_before, "Full-select split must not clear kana"
    editor.get_by_text("不能全选整个字片", exact=False).wait_for()

    lines_before = editor.locator(".lines button").count()
    editor.get_by_role("button", name="上方插句").click()
    assert editor.locator(".lines button").count() == lines_before + 1
    editor.get_by_role("button", name="下方插句").click()
    assert editor.locator(".lines button").count() == lines_before + 2
    editor.get_by_role("button", name="插入分段").click()
    assert editor.locator(".lines button").count() == lines_before + 3
    editor.get_by_role("button", name="删除本行").click()
    editor.get_by_role("button", name="删除本行").click()
    editor.get_by_role("button", name="删除本行").click()
    assert editor.locator(".lines button").count() == lines_before

    dialogs = []
    def handle_dismiss(d):
        dialogs.append(d.message)
        d.dismiss()
    page.on("dialog", handle_dismiss)
    page.get_by_role("button", name="下方插句").click()
    page.keyboard.press("Escape")
    assert dialogs and "放弃未保存" in dialogs[-1]
    page.remove_listener("dialog", handle_dismiss)
    editor.get_by_role("button", name="删除本行").click()

    editor.get_by_role("button", name="保存歌曲").click()
    expect(editor).to_have_count(0)
    assert page.locator(".crumb").inner_text().strip() == "歌单一"
    assert page.locator("h1").inner_text() == first_title
    after_scroll = page.evaluate("() => document.querySelector('.paper').scrollTop")
    assert abs(after_scroll - before_scroll) <= 5, f"Scroll lost: {before_scroll} -> {after_scroll}"

    page.get_by_role("button", name="歌曲操作").click()
    expect(page.locator(".popover.more")).to_have_count(1)
    page.locator("aside .brand").click()
    expect(page.locator(".popover.more")).to_have_count(0)

    page.locator(".nav", has_text="我的曲库").click()
    expect(page.locator(".song")).to_have_count(initial_count)
    second_title = page.locator(".song").nth(1).locator(".songname").inner_text().split("\n")[0]
    page.locator(".song").first.click()
    page.on("dialog", lambda d: d.accept())
    page.get_by_role("button", name="歌曲操作").click()
    page.get_by_role("button", name="从曲库移除").click()
    expect(page.locator(".song")).to_have_count(initial_count - 1)
    assert page.locator("h1").inner_text() == second_title

    ctx.close()
    print("[PASS] Editor, filter/scroll retention, menu close, adjacent selection")


def test_plain_japanese_import_no_false_positive(browser):
    ctx = browser.new_context(service_workers="block", viewport={"width": 1280, "height": 800})
    page = ctx.new_page()
    page.goto(BASE_URL)
    page.locator(".song").first.wait_for()

    samples = ["君［LOVE］", "A｜B", "花［A］／私", "君［仮］／私"]
    page.get_by_role("button", name="导入歌词").click()
    editor = page.locator(".editor")
    editor.wait_for()
    editor.get_by_role("button", name="普通日文").click()
    editor.get_by_placeholder("歌名").fill("全角原文测试")
    editor.get_by_label("导入文本").fill("\n".join(samples))
    editor.get_by_role("button", name="校验并编辑").click()
    expect(editor.locator(".error")).to_have_count(0)
    editor.get_by_role("button", name="保存歌曲").click()
    expect(editor).to_have_count(0)

    page.reload()
    page.get_by_text("全角原文测试").first.wait_for()
    page.locator(".song", has_text="全角原文测试").first.click()
    expect(page.locator("h1")).to_have_text("全角原文测试")
    expect(page.locator(".paper .roman")).to_have_count(0)
    rendered_lines = page.locator(".paper .verse").evaluate_all(
        "els => els.map(el => el.querySelector('.words')?.innerText.trim())"
    )
    assert rendered_lines == samples, f"Expected literal lines {samples}, got {rendered_lines}"
    # Each line must remain a single word (no false-positive splitting).
    word_counts = page.locator(".paper .verse").evaluate_all(
        "els => els.map(el => el.querySelectorAll('.word').length)"
    )
    assert word_counts == [1, 1, 1, 1], f"Unexpected word splits: {word_counts}"

    # Re-open editor -> 编辑全文 -> validate -> save without changing anything
    page.get_by_role("button", name="编辑", exact=True).click()
    editor = page.locator(".editor")
    editor.wait_for()
    editor.get_by_role("button", name="编辑全文").click()
    editor.get_by_role("button", name="校验并编辑").click()
    expect(editor.locator(".error")).to_have_count(0)
    editor.get_by_role("button", name="保存歌曲").click()
    expect(editor).to_have_count(0)

    page.reload()
    page.locator(".song", has_text="全角原文测试").first.click()
    expect(page.locator(".paper .roman")).to_have_count(0)
    after_lines = page.locator(".paper .verse").evaluate_all(
        "els => els.map(el => el.querySelector('.words')?.innerText.trim())"
    )
    assert after_lines == samples, f"Full-text roundtrip mutated lines: {after_lines}"
    after_counts = page.locator(".paper .verse").evaluate_all(
        "els => els.map(el => el.querySelectorAll('.word').length)"
    )
    assert after_counts == [1, 1, 1, 1], f"Full-text roundtrip split words: {after_counts}"

    ctx.close()
    print("[PASS] Plain Japanese import & full-text re-edit preserve fullwidth characters")


def test_legacy_migration_and_multitab_conflict(browser):
    ctx = browser.new_context(service_workers="block")
    page = ctx.new_page()
    page.goto(BASE_URL)
    page.locator(".song").first.wait_for()

    page.get_by_role("button", name="曲库管理", exact=True).click()
    with page.expect_download() as dl:
        page.get_by_role("button", name="备份 JSON").click()
    backup_text = dl.value.path().read_text(encoding="utf-8-sig")

    page.evaluate("""async (raw) => new Promise((resolve, reject) => {
        const req = indexedDB.open('gejian-library', 1)
        req.onsuccess = () => {
            const tx = req.result.transaction('library', 'readwrite')
            const store = tx.objectStore('library')
            store.clear()
            store.put({ data: raw, rev: 3 }, 'state')
            tx.oncomplete = () => resolve(true)
            tx.onabort = () => reject(tx.error)
        }
    })""", backup_text)

    page.reload()
    page.locator(".song").first.wait_for()
    info = page.evaluate("""async () => new Promise((resolve) => {
        const req = indexedDB.open('gejian-library', 1)
        req.onsuccess = () => {
            const tx = req.result.transaction('library', 'readonly')
            const store = tx.objectStore('library')
            const kr = store.getAllKeys()
            const mr = store.get('meta')
            tx.oncomplete = () => resolve({ keys: kr.result, meta: mr.result })
        }
    })""")
    keys = info["keys"]
    assert "meta" in keys and "prefs" in keys and "previous" in keys and "migration-backup-v1" in keys
    assert "state" in keys, "Legacy 'state' should be preserved for safe rollback"
    assert info["meta"].get("schemaVersion") == 2
    assert any(k.startswith("song:") for k in keys)

    page2 = ctx.new_page()
    page2.goto(BASE_URL)
    page2.locator(".song").first.wait_for()

    page.get_by_role("button", name="收藏", exact=True).click()
    page.wait_for_timeout(300)

    page2.get_by_role("button", name="收藏", exact=True).click()
    page2.get_by_text("另一窗口修改了曲库", exact=False).wait_for()

    ctx.close()
    print("[PASS] v1.0.0 migration (schemaVersion=2 + backup preserved) & multi-tab conflict")


def test_version_roundtrip_v1_0_and_v1_1(browser):
    import urllib.parse
    assert (RELEASE_V1_0 / "gejian-web.zip").exists(), "Missing releases/v1.0.0/gejian-web.zip"
    assert (RELEASE_V1_1 / "gejian-web.zip").exists(), "Missing releases/v1.1.0/gejian-web.zip"

    tmp_v10 = Path(tempfile.mkdtemp(prefix="gejian-v10-"))
    tmp_v11 = Path(tempfile.mkdtemp(prefix="gejian-v11-"))
    port = find_free_port()
    proc = None
    try:
        with zipfile.ZipFile(RELEASE_V1_0 / "gejian-web.zip") as z:
            z.extractall(tmp_v10)
        with zipfile.ZipFile(RELEASE_V1_1 / "gejian-web.zip") as z:
            z.extractall(tmp_v11)

        proc = start_switchable_static_server(tmp_v10, port)
        url = f"http://127.0.0.1:{port}/"
        ctx = browser.new_context(service_workers="block", viewport={"width": 1280, "height": 800})
        page = ctx.new_page()

        # 1. Open v1.0.0 (2 songs) and add a personal song (3 songs)
        page.goto(url)
        page.locator(".song").first.wait_for()
        assert page.locator(".song").count() == 2

        page.get_by_role("button", name="导入歌词").click()
        editor = page.locator(".editor")
        editor.get_by_role("button", name="普通日文").click()
        editor.get_by_placeholder("歌名").fill("个人保留测试")
        editor.get_by_label("导入文本").fill("君に届け")
        editor.get_by_role("button", name="校验并编辑").click()
        editor.get_by_role("button", name="保存歌曲").click()
        expect(page.locator(".song")).to_have_count(3)

        # 2. Switch to v1.1.0 -> migrates cleanly, keeps 3 songs and creates migration-backup-v1
        switch_static_root(port, tmp_v11)
        page.goto(url)
        expect(page.locator(".song")).to_have_count(3)
        page.get_by_text("个人保留测试").first.wait_for()
        backup_before = page.evaluate("""async () => new Promise((resolve) => {
            const req = indexedDB.open('gejian-library', 1)
            req.onsuccess = () => {
                const tx = req.result.transaction('library', 'readonly')
                const gr = tx.objectStore('library').get('migration-backup-v1')
                gr.onsuccess = () => resolve(gr.result)
            }
        })""")
        assert backup_before is not None and "个人保留测试" in backup_before["data"]

        # 3. Switch back to v1.0.0 -> even if v1.0.0 overwrites legacy 'state' with only 2 songs
        switch_static_root(port, tmp_v10)
        page.goto(url)
        page.locator(".song").first.wait_for()
        # Simulate v1.0.0 overwriting legacy 'state' with a 2-song payload (worst case).
        page.evaluate("""async () => new Promise((resolve, reject) => {
            const req = indexedDB.open('gejian-library', 1)
            req.onsuccess = () => {
                const tx = req.result.transaction('library', 'readwrite')
                const store = tx.objectStore('library')
                const gr = store.get('state')
                gr.onsuccess = () => {
                    const obj = JSON.parse(gr.result.data)
                    obj.songs = obj.songs.filter(s => !s.txt.includes('个人保留测试'))
                    store.put({ data: JSON.stringify(obj), rev: gr.result.rev + 10 }, 'state')
                }
                tx.oncomplete = () => resolve(true)
                tx.onabort = () => reject(tx.error)
            }
        })""")

        # 4. Return to v1.1.0 -> MUST still have all 3 songs and untouched migration-backup-v1!
        switch_static_root(port, tmp_v11)
        page.goto(url)
        expect(page.locator(".song")).to_have_count(3)
        page.get_by_text("个人保留测试").first.wait_for()
        backup_after = page.evaluate("""async () => new Promise((resolve) => {
            const req = indexedDB.open('gejian-library', 1)
            req.onsuccess = () => {
                const tx = req.result.transaction('library', 'readonly')
                const gr = tx.objectStore('library').get('migration-backup-v1')
                gr.onsuccess = () => resolve(gr.result)
            }
        })""")
        assert backup_after == backup_before, "migration-backup-v1 must never be overwritten"

        ctx.close()
        print("[PASS] v1.0.0 <-> v1.1.0 roundtrip preserves all personal songs & migration backup")
    finally:
        if proc:
            proc.terminate()
            proc.wait(timeout=5)
        shutil.rmtree(tmp_v10, ignore_errors=True)
        shutil.rmtree(tmp_v11, ignore_errors=True)


def test_v2_corruption_recovery(browser):
    ctx = browser.new_context(service_workers="block", viewport={"width": 1280, "height": 800})
    page = ctx.new_page()
    page.goto(BASE_URL)
    page.locator(".song").first.wait_for()
    initial_count = page.locator(".song").count()

    # Export valid backup first
    page.get_by_role("button", name="曲库管理", exact=True).click()
    with page.expect_download() as dl:
        page.get_by_role("button", name="备份 JSON").click()
    valid_backup = dl.value.path().read_text(encoding="utf-8-sig")
    data = json.loads(valid_backup)
    data["songs"].append(dict(data["songs"][0], id="restored-copy"))

    # Case 1: Corrupt 'prefs' -> library loads cleanly, resets prefs to defaults, keeps all songs
    page.evaluate("""async () => new Promise((resolve, reject) => {
        const req = indexedDB.open('gejian-library', 1)
        req.onsuccess = () => {
            const tx = req.result.transaction('library', 'readwrite')
            tx.objectStore('library').put({ theme: 999, bad: true }, 'prefs')
            tx.oncomplete = () => resolve(true)
            tx.onabort = () => reject(tx.error)
        }
    })""")
    page.reload()
    expect(page.locator(".song")).to_have_count(initial_count)
    page.get_by_text("阅读设置异常，已自动恢复默认设置", exact=False).wait_for()

    # Case 2: Corrupt a single 'song:*' entry -> other songs remain readable
    page.evaluate("""async () => new Promise((resolve, reject) => {
        const req = indexedDB.open('gejian-library', 1)
        req.onsuccess = () => {
            const tx = req.result.transaction('library', 'readwrite')
            const store = tx.objectStore('library')
            const mr = store.get('meta')
            mr.onsuccess = () => {
                const meta = mr.result
                const firstId = meta.songIds[0]
                store.put('broken-song-record', 'song:' + firstId)
            }
            tx.oncomplete = () => resolve(true)
            tx.onabort = () => reject(tx.error)
        }
    })""")
    page.reload()
    expect(page.locator(".song")).to_have_count(initial_count - 1)
    page.get_by_text("损坏歌曲记录已跳过", exact=False).wait_for()

    # Case 3: Corrupt 'meta' -> enters recovery mode, valid JSON backup restores cleanly
    page.evaluate("""async () => new Promise((resolve, reject) => {
        const req = indexedDB.open('gejian-library', 1)
        req.onsuccess = () => {
            const tx = req.result.transaction('library', 'readwrite')
            tx.objectStore('library').put('corrupt-meta', 'meta')
            tx.oncomplete = () => resolve(true)
            tx.onabort = () => reject(tx.error)
        }
    })""")
    page.reload()
    page.get_by_text("本机曲库无法读取", exact=False).wait_for()
    page.on("dialog", lambda d: d.accept())
    page.get_by_role("button", name="曲库管理", exact=True).click()
    page.locator('input[accept=".json"]').set_input_files({
        "name": "backup.json",
        "mimeType": "application/json",
        "buffer": json.dumps(data).encode(),
    })
    page.get_by_text("已恢复到本机曲库").wait_for()
    page.reload()
    expect(page.locator(".song")).to_have_count(len(data["songs"]))

    # Valid JSON can still fail validation. A single recovery tab must be
    # allowed to replace these records without a spurious cross-tab conflict.
    for broken in ("groups", "legacy"):
        page.evaluate("""broken => new Promise((resolve, reject) => {
            const req = indexedDB.open('gejian-library', 1)
            req.onsuccess = () => {
                const tx = req.result.transaction('library', 'readwrite')
                const store = tx.objectStore('library')
                if (broken === 'groups') {
                    const meta = store.get('meta')
                    meta.onsuccess = () => store.put({...meta.result, groups: [null]}, 'meta')
                } else {
                    store.delete('meta')
                    store.put({data: '{}', rev: 5}, 'state')
                }
                tx.oncomplete = () => resolve(true)
                tx.onabort = () => reject(tx.error)
            }
        })""", broken)
        page.reload()
        page.get_by_text("本机曲库无法读取", exact=False).wait_for()
        page.get_by_role("button", name="曲库管理", exact=True).click()
        page.locator('input[accept=".json"]').set_input_files({
            "name": "backup.json", "mimeType": "application/json",
            "buffer": json.dumps(data).encode(),
        })
        page.get_by_text("已恢复到本机曲库").wait_for(timeout=5000)
        page.reload()
        expect(page.locator(".song")).to_have_count(len(data["songs"]))

    # Case 4: Healthy v2 library ignores corrupted legacy 'state'
    page.evaluate("""async () => new Promise((resolve, reject) => {
        const req = indexedDB.open('gejian-library', 1)
        req.onsuccess = () => {
            const tx = req.result.transaction('library', 'readwrite')
            tx.objectStore('library').put({ data: 'invalid-json', rev: 99 }, 'state')
            tx.oncomplete = () => resolve(true)
            tx.onabort = () => reject(tx.error)
        }
    })""")
    page.reload()
    expect(page.locator(".song")).to_have_count(len(data["songs"]))
    assert page.get_by_text("本机曲库无法读取", exact=False).count() == 0

    # Case 5: Two recovery tabs -> Tab A restores & adds a song, Tab B's stale forceReset must be rejected
    page.evaluate("""async () => new Promise((resolve, reject) => {
        const req = indexedDB.open('gejian-library', 1)
        req.onsuccess = () => {
            const tx = req.result.transaction('library', 'readwrite')
            tx.objectStore('library').put('corrupt-meta-2', 'meta')
            tx.oncomplete = () => resolve(true)
            tx.onabort = () => reject(tx.error)
        }
    })""")
    page.reload()
    page.get_by_text("本机曲库无法读取", exact=False).wait_for()
    page_b = ctx.new_page()
    page_b.goto(BASE_URL)
    page_b.get_by_text("本机曲库无法读取", exact=False).wait_for()

    # Tab A restores backup and adds one more song
    page.get_by_role("button", name="曲库管理", exact=True).click()
    page.locator('input[accept=".json"]').set_input_files({
        "name": "backup.json",
        "mimeType": "application/json",
        "buffer": json.dumps(data).encode(),
    })
    page.get_by_text("已恢复到本机曲库").wait_for()
    page.get_by_role("button", name="导入歌词").click()
    ed = page.locator(".editor")
    ed.get_by_role("button", name="普通日文").click()
    ed.get_by_placeholder("歌名").fill("恢复后新增")
    ed.get_by_label("导入文本").fill("新しい歌")
    ed.get_by_role("button", name="校验并编辑").click()
    ed.get_by_role("button", name="保存歌曲").click()
    expected_after_a = len(data["songs"]) + 1
    expect(page.locator(".song")).to_have_count(expected_after_a)

    # Tab B (still in stale recovery mode) tries to restore -> must be rejected with conflict message
    b_alerts = []
    def handle_b_dialog(d):
        if d.type == "alert":
            b_alerts.append(d.message)
        d.accept()
    page_b.on("dialog", handle_b_dialog)
    page_b.get_by_role("button", name="曲库管理", exact=True).click()
    page_b.locator('input[accept=".json"]').set_input_files({
        "name": "stale-backup.json",
        "mimeType": "application/json",
        "buffer": json.dumps(data).encode(),
    })
    page_b.wait_for_timeout(600)
    assert any("另一窗口" in m for m in b_alerts), f"Expected conflict alert in Tab B, got {b_alerts}"

    # Refresh confirms Tab A's newly added song survived
    page.reload()
    expect(page.locator(".song")).to_have_count(expected_after_a)
    page.get_by_text("恢复后新增").first.wait_for()

    ctx.close()
    print("[PASS] v2 corruption recovery (prefs, bad song, corrupt meta, healthy v2 vs corrupt state, dual-tab recovery conflict)")


def test_sw_cleanup_and_offline(browser):
    ctx = browser.new_context(viewport={"width": 1280, "height": 800})
    page = ctx.new_page()

    page.goto(BASE_URL + "font-license.txt")
    page.evaluate("""async () => {
        await caches.open('gejian-v7-library');
        await caches.open('unrelated-app-v1');
    }""")

    page.goto(BASE_URL)
    page.locator(".song").first.wait_for()
    page.wait_for_function("""async () => {
        const reg = await navigator.serviceWorker.ready;
        return !!reg.active;
    }""")
    page.wait_for_timeout(500)
    cache_keys = page.evaluate("() => caches.keys()")
    assert "gejian-v8-library" in cache_keys, f"Expected gejian-v8-library in {cache_keys}"
    assert "gejian-v7-library" not in cache_keys, f"Old cache should be cleaned: {cache_keys}"
    assert "unrelated-app-v1" in cache_keys, f"Unrelated cache must be preserved: {cache_keys}"

    page.wait_for_function("() => !!navigator.serviceWorker.controller")

    ctx.set_offline(True)
    for path in ["/", "/?test=1", "/index.html"]:
        page.goto(BASE_URL.rstrip("/") + path)
        page.locator(".song").first.wait_for()
    ctx.close()
    print("[PASS] SW old-cache cleanup & offline fallback for /, /?test=1, /index.html")


def test_responsive_viewports(browser):
    for width, height in [(1280, 800), (430, 932), (390, 844), (360, 780)]:
        ctx = browser.new_context(service_workers="block", viewport={"width": width, "height": height})
        page = ctx.new_page()
        page.goto(BASE_URL)
        page.locator("h1").wait_for()
        overflow = page.evaluate("() => document.documentElement.scrollWidth > window.innerWidth + 1")
        assert not overflow, f"Horizontal overflow detected at {width}x{height}"
        if width <= 760:
            page.get_by_role("button", name="曲库").click()
            page.locator(".song").first.wait_for()
            overflow_drawer = page.evaluate("() => document.documentElement.scrollWidth > window.innerWidth + 1")
            assert not overflow_drawer, f"Drawer horizontal overflow at {width}x{height}"
        ctx.close()
    print("[PASS] Responsive viewports (1280, 430, 390, 360) without horizontal overflow")


def test_release_zips(browser):
    tmp_local = tempfile.mkdtemp(prefix="gejian-local-")
    proc_local = None
    try:
        with zipfile.ZipFile(RELEASE_V1_1 / "gejian-local.zip") as z:
            names = z.namelist()
            assert "dist/mincho.woff2" in names
            assert "dist/leaf.svg" not in names
            assert "dist/mincho.woff" not in names
            z.extractall(tmp_local)
        port = find_free_port()
        env = dict(os.environ, PORT=str(port))
        proc_local = subprocess.Popen(["node", "serve.mjs"], cwd=tmp_local, env=env)
        url = f"http://127.0.0.1:{port}/"
        wait_for_server(url)
        ctx = browser.new_context(service_workers="block")
        page = ctx.new_page()
        page.goto(url)
        page.locator(".song").first.wait_for()
        assert page.locator(".song").count() >= 2
        ctx.close()
    finally:
        if proc_local:
            proc_local.terminate()
            proc_local.wait(timeout=5)
        shutil.rmtree(tmp_local, ignore_errors=True)

    tmp_web = tempfile.mkdtemp(prefix="gejian-web-")
    proc_web = None
    try:
        with zipfile.ZipFile(RELEASE_V1_1 / "gejian-web.zip") as z:
            names = z.namelist()
            assert "index.html" in names
            assert "mincho.woff2" in names
            assert "leaf.svg" not in names
            assert "mincho.woff" not in names
            z.extractall(tmp_web)
        port = find_free_port()
        proc_web = start_switchable_static_server(Path(tmp_web), port)
        url = f"http://127.0.0.1:{port}/"
        ctx = browser.new_context(service_workers="block")
        page = ctx.new_page()
        page.goto(url)
        page.locator(".song").first.wait_for()
        assert page.locator(".song").count() >= 2
        ctx.close()
    finally:
        if proc_web:
            proc_web.terminate()
            proc_web.wait(timeout=5)
        shutil.rmtree(tmp_web, ignore_errors=True)

    print("[PASS] Standalone gejian-local.zip and gejian-web.zip verified")


def main():
    test_server_hardening()
    with sync_playwright() as p:
        browser = p.chromium.launch()
        try:
            test_editor_filter_scroll_and_menu(browser)
            test_plain_japanese_import_no_false_positive(browser)
            test_legacy_migration_and_multitab_conflict(browser)
            test_version_roundtrip_v1_0_and_v1_1(browser)
            test_v2_corruption_recovery(browser)
            test_sw_cleanup_and_offline(browser)
            test_responsive_viewports(browser)
            test_release_zips(browser)
        finally:
            browser.close()
    print("ALL E2E v1.1.0 CHECKS PASSED")


if __name__ == "__main__":
    main()
