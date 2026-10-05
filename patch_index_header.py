#!/usr/bin/env python3
"""
Patch script for ZunoApp app/index.tsx — fixes the broken "/messages" route
by wiring in the new GuestMessagesScreen as a modal (same pattern artisan.tsx
already uses for its own MessagesScreen).

Run from inside your ZunoApp project folder in VS Code's terminal:
    python patch_guest_messages_wire.py
"""

import os
import shutil
import datetime
import sys

TIMESTAMP = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")

OLD_IMPORT = '''import BrowseAllSheet from "./BrowseAllSheet";'''
NEW_IMPORT = '''import BrowseAllSheet from "./BrowseAllSheet";
import GuestMessagesScreen from "../screens/GuestMessagesScreen";'''

OLD_STATE = '''const [showDrawer,     setShowDrawer]     = useState(false);
const [unreadCount,    setUnreadCount]    = useState(0);'''
NEW_STATE = '''const [showDrawer,     setShowDrawer]     = useState(false);
const [unreadCount,    setUnreadCount]    = useState(0);
const [showMessages,   setShowMessages]   = useState(false);'''

OLD_HEADER_BTN = '''<TouchableOpacity style={s.chatBtn} onPress={() => router.push("/messages")} activeOpacity={0.85}>'''
NEW_HEADER_BTN = '''<TouchableOpacity style={s.chatBtn} onPress={() => setShowMessages(true)} activeOpacity={0.85}>'''

OLD_DRAWER_ITEM = '''{ icon: "chatbubbles",        label: "Messages (Chat)",onPress: () => { onClose(); router.push("/messages"); } },'''
NEW_DRAWER_ITEM = '''{ icon: "chatbubbles",        label: "Messages (Chat)",onPress: () => { onClose(); setShowMessages(true); } },'''

OLD_RENDER = '''<NavDrawer visible={showDrawer} onClose={() => setShowDrawer(false)} />'''
NEW_RENDER = '''<NavDrawer visible={showDrawer} onClose={() => setShowDrawer(false)} />
      <GuestMessagesScreen visible={showMessages} onClose={() => setShowMessages(false)} />'''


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
        print(f"ERROR: anchor for [{label}] found more than once — aborting to avoid ambiguity.")
        return None
    print(f"  OK: patched [{label}]")
    return content.replace(old, new, 1)


def main():
    candidates = find_file()
    if not candidates:
        print("ERROR: Could not find app/index.tsx.")
        sys.exit(1)
    path = candidates[0] if len(candidates) == 1 else None
    if not path:
        for i, c in enumerate(candidates):
            print(f"  [{i}] {c}")
        choice = input("Enter the number of the correct one: ").strip()
        path = candidates[int(choice)]

    print(f"\nUsing: {path}")

    with open(path, "r", encoding="utf-8") as f:
        content = f.read()

    for old, new, label in [
        (OLD_IMPORT, NEW_IMPORT, "add GuestMessagesScreen import"),
        (OLD_STATE, NEW_STATE, "add showMessages state"),
        (OLD_HEADER_BTN, NEW_HEADER_BTN, "fix Chat button (header)"),
        (OLD_DRAWER_ITEM, NEW_DRAWER_ITEM, "fix Messages item (drawer)"),
        (OLD_RENDER, NEW_RENDER, "add GuestMessagesScreen render"),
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

    print("index.tsx patched successfully. The Chat button and drawer's Messages")
    print("item now open GuestMessagesScreen instead of the broken /messages route.")


if __name__ == "__main__":
    main()