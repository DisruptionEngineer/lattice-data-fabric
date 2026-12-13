"""Camoufox poster: loads a saved session and submits a Show HN post.

Usage:  python post.py hn       (after login.py hn has saved hn-state.json)

NOTE: selectors are best-effort and must be checked against the live page the
first time. If a field name differs, edit TITLE_SEL / URL_SEL / SUBMIT_SEL.
"""
import asyncio

from camoufox import Camoufox

TITLE = "Show HN: Lattice — an MCP gateway that keeps AI agents inside SaaS API quotas"
URL = "https://disruptionengineer.github.io/lattice-data-fabric/"

TITLE_SEL = 'input[name="title"]'
URL_SEL = 'input[name="url"]'
SUBMIT_SEL = 'input[type="submit"]'


async def main() -> None:
    async with Camoufox(headless=False, storage_state="hn-state.json") as context:
        page = await context.new_page()
        await page.goto("https://news.ycombinator.com/submit")
        await page.fill(TITLE_SEL, TITLE)
        await page.fill(URL_SEL, URL)
        print("[camoufox] filled title + url — review in the browser window, then press submit yourself.")
        # Pause: let the user press submit manually (safer than auto-submitting).
        await page.wait_for_timeout(600_000)
        print("[camoufox] done.")


asyncio.run(main())
