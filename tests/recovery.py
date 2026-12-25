"""Optional browser test. Run with Python Playwright against node serve.mjs."""
import json
import os
from playwright.sync_api import sync_playwright, expect


def test_recovery():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        # A fresh ephemeral context isolates all database writes from user profiles.
        page = browser.new_page(service_workers="block")
        page.goto(os.environ.get("GEJIAN_URL", "http://127.0.0.1:43178/"))
        page.locator(".song").first.wait_for()
        manage = page.get_by_role("button", name="曲库管理", exact=True)
        manage.click()
        with page.expect_download() as download:
            page.get_by_role("button", name="备份 JSON").click()
        data = json.loads(download.value.path().read_text(encoding="utf-8-sig"))
        data["songs"].append(dict(data["songs"][0], id="independent-copy"))
        page.evaluate("""async () => new Promise((resolve, reject) => {
            const request = indexedDB.open('gejian-library', 1)
            request.onsuccess = () => {
                const tx = request.result.transaction('library', 'readwrite')
                tx.objectStore('library').put('invalid', 'meta')
                tx.oncomplete = () => resolve(true)
                tx.onabort = () => reject(tx.error)
            }
        })""")
        page.reload()
        page.get_by_text("本机曲库无法读取", exact=False).wait_for()
        page.on("dialog", lambda dialog: dialog.accept())
        manage.click()
        page.locator('input[accept=".json"]').set_input_files({
            "name": "backup.json", "mimeType": "application/json",
            "buffer": json.dumps(data).encode()
        })
        page.get_by_text("已恢复到本机曲库").wait_for()
        page.reload()
        expect(page.locator(".song")).to_have_count(len(data["songs"]))
        browser.close()


if __name__ == "__main__":
    test_recovery()
