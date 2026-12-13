"""Camoufox login helper: opens a visible browser, navigates to a site's login page,
waits for the user to log in manually, then saves the session for post.py.

Usage:  python login.py hn      (or: reddit)
"""
import asyncio
import sys

from camoufox import Camoufox

SITES = {
    "hn": {
        "login": "https://news.ycombinator.com/login",
        "home": "https://news.ycombinator.com/",
        "state": "hn-state.json",
    },
    "reddit": {
        "login": "https://www.reddit.com/login/",
        "home": "https://www.reddit.com/",
        "state": "reddit-state.json",
    },
}


async def main() -> None:
    site = sys.argv[1] if len(sys.argv) > 1 else "hn"
    cfg = SITES[site]
    async with Camoufox(headless=False) as context:
        page = await context.new_page()
        await page.goto(cfg["login"])
        print(f"[camoufox] opened {cfg['login']}")
        print("[camoufox] log in manually in the browser window. Waiting for you...")
        try:
            # Wait until the URL leaves the login page (user finished logging in).
            await page.wait_for_function(
                "location.href !== arguments[0]",
                arg=cfg["login"],
                timeout=600_000,
            )
        except Exception:
            print("[camoufox] timed out waiting for login; saving whatever state exists.")
        await context.storage_state(path=cfg["state"])
        print(f"[camoufox] saved session -> {cfg['state']}")


asyncio.run(main())
