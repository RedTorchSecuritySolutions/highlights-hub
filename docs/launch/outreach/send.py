#!/usr/bin/env python3
"""Send the three approved Highlights Hub outreach emails from reese-rtss@agentmail.to.

Approved by Eric on Discord on 2026-12-14 at 10:58 UTC. Run it once; it skips any
draft already marked SENT.
"""
import datetime
import json
import os
import re
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
KEY_FILE = os.path.expanduser("~/.config/rtss/agentmail.env")
DRAFTS = ["obsidian-rocks.md", "vaultpicks.md", "obsidian-mate.md"]
URL = "https://api.agentmail.to/v0/inboxes/reese-rtss@agentmail.to/messages/send"

key = next(
    line.split("=", 1)[1].strip()
    for line in open(KEY_FILE)
    if line.startswith("AGENTMAIL_API_KEY=")
)

for name in DRAFTS:
    path = os.path.join(HERE, name)
    text = open(path).read()
    if "Status: SENT" in text:
        print(f"{name}: already sent, skipping")
        continue

    to = re.search(r"^To: (\S+)", text, re.M).group(1)
    subject = re.search(r"^Subject: (.+)$", text, re.M).group(1)
    body = re.search(r"<!-- body -->\n(.*?)\n<!-- /body -->", text, re.S).group(1).strip()

    request = urllib.request.Request(
        URL,
        data=json.dumps({"to": [to], "subject": subject, "text": body}).encode(),
        headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"},
        method="POST",
    )
    try:
        response = urllib.request.urlopen(request, timeout=20)
        status = response.status
    except urllib.error.HTTPError as error:
        status = error.code
        print(f"{name}: FAILED {status} {error.read()[:200].decode()}")

    now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M")
    with open(os.path.join(HERE, "sent.log"), "a") as log:
        log.write(f"{now},{name},{to},{status}\n")

    if status == 200:
        marked = text.replace("Status: DRAFT, not sent.", f"Status: SENT {now} UTC (Eric approved 10:58).")
        open(path, "w").write(marked)
        print(f"{name}: sent to {to}")
