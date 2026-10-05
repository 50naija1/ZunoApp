import AsyncStorage from "@react-native-async-storage/async-storage";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { AppState, AppStateStatus } from "react-native";
import { socketService } from "../services/socketService";

const API             = "https://zuno.ng/api";
const TOKEN_KEY        = "artisan_token";
const ARTISAN_ID_KEY   = "artisan_id"; // NEW: persisted separately so the socket
                                        // can reconnect on launch without depending
                                        // on a successful /api/artisan/me call
const ADMIN_TOKEN_KEY  = "admin_token"; // NEW: separate storage key, no collision with artisan

type AuthContextType = {
  artisanToken:       string | null;
  artisanData:        any;
  isLoadingAuth:      boolean;
  loginArtisan:       (token: string, data: any) => void;
  logoutArtisan:      () => void;
  refreshArtisanData: () => Promise<void>;

  // NEW: admin auth surface — parallel to artisan, does not touch it
  adminToken:  string | null;
  adminData:   any;
  loginAdmin:  (token: string, data: any) => Promise<void>;
  logoutAdmin: () => Promise<void>;
};

const AuthContext = createContext<AuthContextType>({
  artisanToken:       null,
  artisanData:        null,
  isLoadingAuth:      true,
  loginArtisan:       () => {},
  logoutArtisan:      () => {},
  refreshArtisanData: async () => {},

  // NEW
  adminToken:  null,
  adminData:   null,
  loginAdmin:  async () => {},
  logoutAdmin: async () => {},
});

// FIX: fetchProfile now reports WHY it failed. Callers only force a logout
// on a genuine 401 (token is actually dead) — a network blip or a server
// hiccup returns ok:false, unauthorized:false and is just retried later,
// exactly like before.
type ProfileResult =
  | { ok: true; artisan: any }
  | { ok: false; unauthorized: boolean };

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [artisanToken,  setArtisanToken]  = useState<string | null>(null);
  const [artisanData,   setArtisanData]   = useState<any>(null);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);

  // NEW: admin state, separate from artisan state
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminData,  setAdminData]  = useState<any>(null);

  // Keep a ref so intervals/AppState handlers always have the latest token
  const tokenRef = useRef<string | null>(null);
  const adminTokenRef = useRef<string | null>(null); // NEW

  // ── Fetch fresh profile from /api/artisan/me ─────────────────────────────
  const fetchProfile = async (token: string): Promise<ProfileResult> => {
    try {
      const res = await fetch(`${API}/artisan/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) return { ok: false, unauthorized: true };
      if (!res.ok) return { ok: false, unauthorized: false };
      const data = await res.json();
      if (data.success && data.artisan) {
        setArtisanData(data.artisan);
        return { ok: true, artisan: data.artisan };
      }
      return { ok: false, unauthorized: false };
    } catch {
      return { ok: false, unauthorized: false };
    }
  };

  // ── Restore token + start socket on app launch ───────────────────────────
  useEffect(() => {
    (async () => {
      try {
        const saved = await AsyncStorage.getItem(TOKEN_KEY);
        if (saved) {
          tokenRef.current = saved;
          setArtisanToken(saved);

          // FIX: connect the socket immediately from the persisted id,
          // independent of whether /api/artisan/me below succeeds. A slow
          // or failing profile fetch can no longer leave the artisan's
          // socket disconnected for the whole session.
          const savedId = await AsyncStorage.getItem(ARTISAN_ID_KEY);
          if (savedId) {
            const idNum = Number(savedId);
            socketService.connect(Number.isNaN(idNum) ? savedId : idNum);
          }

          const result = await fetchProfile(saved);
          if (result.ok) {
            // Older stored sessions may predate ARTISAN_ID_KEY — backfill it
            // now and connect if we hadn't already been able to above.
            if (result.artisan?.id && !savedId) {
              await AsyncStorage.setItem(ARTISAN_ID_KEY, String(result.artisan.id));
              socketService.connect(result.artisan.id);
            }
          } else if (result.unauthorized) {
            // FIX: the token is genuinely dead — clear the session instead
            // of leaving the app looking logged in with a broken chat and
            // no data. Safe to call logoutArtisan() here: this callback only
            // runs after the whole component body has finished executing,
            // so every const below is already assigned by the time it fires.
            await logoutArtisan();
          }
          // else: some other (network/server) failure — leave the session as
          // is; the 60s interval and AppState refresh below will retry.
        }

        // NEW: restore admin session independently of artisan session
        const savedAdmin = await AsyncStorage.getItem(ADMIN_TOKEN_KEY);
        if (savedAdmin) {
          adminTokenRef.current = savedAdmin;
          setAdminToken(savedAdmin);
          // Admin data itself is small (id/username/role) and was stored at login,
          // so we just re-read it rather than calling a /me endpoint.
          const savedAdminData = await AsyncStorage.getItem(ADMIN_TOKEN_KEY + "_data");
          if (savedAdminData) {
            try {
              const parsed = JSON.parse(savedAdminData);
              setAdminData(parsed);
              if (parsed?.id) socketService.connectAdmin(parsed.id);
            } catch {}
          }
        }
      } catch {}
      setIsLoadingAuth(false);
    })();
  }, []);

  // ── Auto-refresh every 60 seconds to keep stats current ──────────────────
  // FIX: now also force-logs-out on a genuine 401, so a token that expires
  // mid-session gets cleaned up instead of failing silently forever.
  useEffect(() => {
    const interval = setInterval(async () => {
      if (tokenRef.current) {
        const result = await fetchProfile(tokenRef.current);
        if (!result.ok && result.unauthorized) {
          await logoutArtisan();
        }
      }
    }, 60000); // every 60 seconds

    return () => clearInterval(interval);
  }, []);

  // ── Refresh when app comes back to foreground ─────────────────────────────
  // FIX: same 401 → forced logout as above.
  useEffect(() => {
    const handleAppState = async (nextState: AppStateStatus) => {
      if (nextState === "active" && tokenRef.current) {
        const result = await fetchProfile(tokenRef.current);
        if (!result.ok && result.unauthorized) {
          await logoutArtisan();
        }
      }
    };
    const sub = AppState.addEventListener("change", handleAppState);
    return () => sub.remove();
  }, []);

  const refreshArtisanData = async () => {
    if (tokenRef.current) {
      const result = await fetchProfile(tokenRef.current);
      if (!result.ok && result.unauthorized) {
        await logoutArtisan();
      }
    }
  };

  // ── Login — connect socket immediately ───────────────────────────────────
  const loginArtisan = async (token: string, data: any) => {
    tokenRef.current = token;
    setArtisanToken(token);
    setArtisanData(data);
    await AsyncStorage.setItem(TOKEN_KEY, token);
    if (data?.id) {
      // FIX: persist the id so a future app restart can reconnect the
      // socket without waiting on /api/artisan/me first.
      await AsyncStorage.setItem(ARTISAN_ID_KEY, String(data.id));
      socketService.connect(data.id);
    }
    fetchProfile(token); // refresh in background
  };

  // ── Logout — disconnect socket ────────────────────────────────────────────
  const logoutArtisan = async () => {
    // Tell the backend to forget this device's push token, while we still
    // have the auth token needed to identify which artisan is logging out.
    // Best-effort: logout should not be blocked or delayed by a network call.
    if (tokenRef.current) {
      fetch(`${API}/artisan/logout`, {
        method: "POST",
        headers: { Authorization: `Bearer ${tokenRef.current}` },
      }).catch(() => {});
    }
    socketService.disconnect();
    tokenRef.current = null;
    setArtisanToken(null);
    setArtisanData(null);
    await AsyncStorage.removeItem(TOKEN_KEY);
    await AsyncStorage.removeItem(ARTISAN_ID_KEY); // FIX: keep this in sync with TOKEN_KEY
  };

  // NEW: Admin login — mirrors artisan login pattern, fully separate state
  const loginAdmin = async (token: string, data: any) => {
    adminTokenRef.current = token;
    setAdminToken(token);
    setAdminData(data);
    await AsyncStorage.setItem(ADMIN_TOKEN_KEY, token);
    await AsyncStorage.setItem(ADMIN_TOKEN_KEY + "_data", JSON.stringify(data));
    if (data?.id) {
      socketService.connectAdmin(data.id);
    }
  };

  // NEW: Admin logout — mirrors artisan logout pattern
  const logoutAdmin = async () => {
    socketService.disconnectAdmin();
    adminTokenRef.current = null;
    setAdminToken(null);
    setAdminData(null);
    await AsyncStorage.removeItem(ADMIN_TOKEN_KEY);
    await AsyncStorage.removeItem(ADMIN_TOKEN_KEY + "_data");
  };

  return (
    <AuthContext.Provider value={{
      artisanToken, artisanData, isLoadingAuth,
      loginArtisan, logoutArtisan, refreshArtisanData,
      // NEW
      adminToken, adminData, loginAdmin, logoutAdmin,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}