import shutil, sys

PATH = "screens/ArtisanDashboard.tsx"
BACKUP = PATH + ".bak_before_logout"

src = open(PATH, encoding="utf-8").read()
shutil.copyfile(PATH, BACKUP)

edits = [
    # 1. import Platform (for the web confirm, same as Profile)
    ("  RefreshControl,\n", "  Platform,\n  RefreshControl,\n"),

    # 2. get logoutArtisan from the same auth context Profile uses
    (
        "const { refreshArtisanData } = useAuth();",
        "const { refreshArtisanData, logoutArtisan } = useAuth();",
    ),

    # 3. ONE logout handler, same confirm + same logoutArtisan as Profile
    (
        "  const onRefresh = async () => {",
        """  // Same logout as the Profile page: confirm, then logoutArtisan().
  // Then go back to the home page.
  const confirmLogout = () => {
    const doLogout = async () => {
      stopBeep();
      if (snoozeTimer.current) clearTimeout(snoozeTimer.current);
      try { await logoutArtisan(); } catch (e) { console.warn("[Logout] failed:", e); }
      router.replace("/");
    };
    if (Platform.OS === "web") {
      if (window.confirm("Are you sure you want to log out?")) doLogout();
      return;
    }
    Alert.alert("Logout", "Are you sure you want to log out?", [
      { text: "Cancel", style: "cancel" },
      { text: "Logout", style: "destructive", onPress: doLogout },
    ]);
  };

  const onRefresh = async () => {""",
    ),

    # 4. Drawer logout
    (
        "onLogout={() => { setShowDrawer(false); /* TODO: wire to your real logout, e.g. logoutArtisan() from useAuth() */ }}",
        "onLogout={() => { setShowDrawer(false); confirmLogout(); }}",
    ),

    # 5. Settings logout
    (
        "onLogout={() => { setShowSettings(false); /* TODO: wire to your real logout, e.g. logoutArtisan() from useAuth() */ }}",
        "onLogout={() => { setShowSettings(false); confirmLogout(); }}",
    ),
]

for old, new in edits:
    if src.count(old) != 1:
        print("ANCHOR NOT FOUND (or not unique). NOTHING CHANGED:\n", old[:90])
        shutil.copyfile(BACKUP, PATH)
        sys.exit(1)
    src = src.replace(old, new)

open(PATH, "w", encoding="utf-8").write(src)
print("Done. Backup saved at", BACKUP)
