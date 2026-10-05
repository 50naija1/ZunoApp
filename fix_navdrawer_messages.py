#!/usr/bin/env python3
"""
Fix for index.tsx: NavDrawer is a separate component and can't see
HomeScreen's setShowMessages directly — it needs to be passed in as a prop.

Run from inside your ZunoApp project folder:
    python fix_navdrawer_messages.py
"""

import os
import shutil
import datetime
import sys

TIMESTAMP = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")

OLD_SIGNATURE = '''function NavDrawer({ visible, onClose }: { visible: boolean; onClose: () => void }) {'''
NEW_SIGNATURE = '''function NavDrawer({ visible, onClose, onOpenMessages }: { visible: boolean; onClose: () => void; onOpenMessages: () => void }) {'''

OLD_ITEM = '''{ icon: "chatbubbles",        label: "Messages (Chat)",onPress: () => { onClose(); setShowMessages(true); } },'''
NEW_ITEM = '''{ icon: "chatbubbles",        label: "Messages (Chat)",onPress: () => { onClose(); onOpenMessages(); } },'''

OLD_RENDER = '''<NavDrawer visible={showDrawer} onClose={() => setShowDrawer(false)} />'''
NEW_RENDER = '''<NavDrawer visible={showDrawer} onClose={() => setShowDrawer(false)} onOpenMessages={() => setShowMessages(true)} />'''


def find_file():
    candidates = []
    for root, dirs, files in os.walk(os.getcwd()):
        dirs[:] = [d for d in dirs if d not in ("node_modules", ".git", ".expo")]
        if os.path.basename(root) == "app" and "index.tsx" in files:
            candidates.append(os.path.join(root, "index.tsx"))
    return candidates


def apply_replace(content, old, new, label):
    if old not in content:
        print(f"ERROR: anchor not found for [{label}]. Nothing changed for this step.")
        return None
    if content.count(old) > 1:
        print(f"ERROR: anchor for [{label}] found more than once — aborting.")
        return None
    print(f"  OK: patched [{label}]")
    return content.replace(old, new, 1)


def main():
    candidates = find_file()
    if not candidates:
        print("ERROR: Could not find app/index.tsx.")
        sys.exit(1)
    path = candidates[0]
    print(f"Using: {path}")

    with open(path, "r", encoding="utf-8") as f:
        content = f.read()

    for old, new, label in [
        (OLD_SIGNATURE, NEW_SIGNATURE, "add onOpenMessages prop to NavDrawer"),
        (OLD_ITEM, NEW_ITEM, "use onOpenMessages() in Messages item"),
        (OLD_RENDER, NEW_RENDER, "pass onOpenMessages into NavDrawer render"),
    ]:
        content = apply_replace(content, old, new, label)
        if content is None:
            print("\nNo changes were saved — file left untouched.")
            sys.exit(1)

    backup_path = path + f".backup_{TIMESTAMP}"
    shutil.copy2(path, backup_path)
    print(f"\nBacked up to: {backup_path}")

    with open(path, "w", encoding="utf-8") as f:
        f.write(content)

    print("index.tsx fixed successfully. The Messages drawer item now works.")


if __name__ == "__main__":
    main()