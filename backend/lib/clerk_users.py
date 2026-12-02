"""Look up a Clerk user's primary email (cached in memory)."""

import os
import time

import httpx

_cache: dict[str, tuple[str, float]] = {}


async def user_id_for_email(email: str) -> str:
    """Clerk user id for an email address, or "" if no such account."""
    async with httpx.AsyncClient(timeout=10) as client:
        r = await client.get(
            "https://api.clerk.com/v1/users",
            params={"email_address": email},
            headers={"Authorization": f"Bearer {os.environ.get('CLERK_SECRET_KEY', '')}", "User-Agent": "emergent-clerk-auth"},
        )
    if r.status_code != 200 or not r.json():
        return ""
    return r.json()[0]["id"]


async def user_email(user_id: str) -> str:
    hit = _cache.get(user_id)
    if hit and time.time() - hit[1] < 600:
        return hit[0]
    async with httpx.AsyncClient(timeout=10) as client:
        r = await client.get(
            f"https://api.clerk.com/v1/users/{user_id}",
            headers={"Authorization": f"Bearer {os.environ.get('CLERK_SECRET_KEY', '')}", "User-Agent": "emergent-clerk-auth"},
        )
    if r.status_code != 200:
        return ""
    u = r.json()
    primary = u.get("primary_email_address_id")
    email = next((e["email_address"] for e in u.get("email_addresses", []) if e.get("id") == primary), "")
    if not email and u.get("email_addresses"):
        email = u["email_addresses"][0]["email_address"]
    email = email.strip().lower()
    _cache[user_id] = (email, time.time())
    return email
