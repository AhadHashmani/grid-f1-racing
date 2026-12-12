/** Device-wide driver profile. Signing in once applies to every game mode; no mode gates on it. */
export type Profile = { id: string; name: string };

const KEY = "grid.profile";
const CODE = /^[A-Za-z0-9_-]{8,32}$/;

function cleanName(value: string | null | undefined) {
  return (value ?? "").replace(/[^\p{L}\p{N} _.-]/gu, "").trim().slice(0, 24);
}

function read(): Profile | null {
  try {
    const data = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (data && CODE.test(data.id) && typeof data.name === "string") return { id: data.id, name: cleanName(data.name) || "Driver" };
  } catch { /* storage unavailable or corrupt */ }
  return null;
}

function write(profile: Profile) {
  try { localStorage.setItem(KEY, JSON.stringify(profile)); } catch { /* private mode */ }
}

function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 20);
}

let current: Profile | null = null;

/**
 * Returns the signed-in profile. A `?login=<code>` link (from the menu QR) signs this device in as
 * that profile; otherwise the stored profile is used, or a new one is created so every mode just works.
 */
export function loadProfile(): Profile {
  if (current) return current;
  const params = new URLSearchParams(location.search);
  const code = params.get("login");
  if (code && CODE.test(code)) {
    current = { id: code, name: cleanName(params.get("name")) || "Driver" };
    write(current);
    params.delete("login");
    params.delete("name");
    const query = params.toString();
    history.replaceState(null, "", location.pathname + (query ? `?${query}` : "") + location.hash);
    return current;
  }
  current = read() ?? { id: newCode(), name: "Driver" };
  write(current);
  return current;
}

export function renameProfile(name: string) {
  current = { ...loadProfile(), name: cleanName(name) || "Driver" };
  write(current);
  return current;
}

/** URL a phone opens (via the QR) to sign in as this same profile. */
export function loginUrl(profile = loadProfile()) {
  const url = new URL(location.href);
  url.search = "";
  url.hash = "";
  url.searchParams.set("login", profile.id);
  url.searchParams.set("name", profile.name);
  return url.toString();
}
