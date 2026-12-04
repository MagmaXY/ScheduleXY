import { serve } from "https://deno.land/std@0.177.0/http/server.ts";

const MOODLE_BASE = "https://lyceum.nstu.ru/sdo";
const LYCEUM_CLASSES_API = "https://lyceum.nstu.ru/info/api/schedule/classes";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json; charset=utf-8" },
  });
}

function base64UrlEncode(input: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < input.length; i++) {
    binary += String.fromCharCode(input[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function signJwt(payload: Record<string, unknown>, secret: string): Promise<string> {
  const header = { alg: "HS256", typ: "JWT" };
  const enc = new TextEncoder();
  const headerB64 = base64UrlEncode(enc.encode(JSON.stringify(header)));
  const payloadB64 = base64UrlEncode(enc.encode(JSON.stringify(payload)));
  const signingInput = `${headerB64}.${payloadB64}`;

  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuf = await crypto.subtle.sign("HMAC", key, enc.encode(signingInput));
  const sigB64 = base64UrlEncode(new Uint8Array(sigBuf));
  return `${signingInput}.${sigB64}`;
}

function extractCookies(headers: Headers, existing: Map<string, string>): void {
  const anyHeaders = headers as unknown as { getSetCookie?: () => string[] };
  const setCookies = typeof anyHeaders.getSetCookie === "function"
    ? anyHeaders.getSetCookie()
    : (headers.get("set-cookie") ? [headers.get("set-cookie")!] : []);

  for (const raw of setCookies) {
    const firstPart = raw.split(";")[0];
    const eqIdx = firstPart.indexOf("=");
    if (eqIdx > 0) {
      const name = firstPart.slice(0, eqIdx).trim();
      const val = firstPart.slice(eqIdx + 1).trim();
      if (name && val && val !== "deleted") {
        existing.set(name, val);
      }
    }
  }
}

function cookieHeader(cookies: Map<string, string>): string {
  return Array.from(cookies.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

async function fetchWithCookies(
  url: string,
  cookies: Map<string, string>,
  init: RequestInit = {}
): Promise<Response> {
  let currentUrl = url;
  let currentInit: RequestInit = { ...init, redirect: "manual" };

  for (let hop = 0; hop < 6; hop++) {
    const headers = new Headers(currentInit.headers || {});
    const cStr = cookieHeader(cookies);
    if (cStr) headers.set("Cookie", cStr);
    headers.set("User-Agent", "ScheduleXY-MoodleAuth/1.0");

    const res = await fetch(currentUrl, { ...currentInit, headers });
    extractCookies(res.headers, cookies);

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) return res;
      currentUrl = loc.startsWith("http") ? loc : new URL(loc, currentUrl).toString();
      currentInit = { method: "GET", redirect: "manual" };
      continue;
    }
    return res;
  }
  throw new Error("Too many redirects from Moodle");
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function detectClassAndRole(
  profileHtml: string,
  myHtml: string,
  validClasses: string[]
): { className: string | null; appRole: "student" | "teacher"; fullName: string | null; userId: string | null } {
  const userIdMatch =
    profileHtml.match(/user\/profile\.php\?id=(\d+)/i) ||
    myHtml.match(/user\/profile\.php\?id=(\d+)/i) ||
    myHtml.match(/data-userid="(\d+)"/i);
  const userId = userIdMatch ? userIdMatch[1] : null;

  const titleMatch = profileHtml.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const fullName = titleMatch ? stripHtml(titleMatch[1]).slice(0, 80) : null;

  const combinedText = `${stripHtml(profileHtml)} ${stripHtml(myHtml)}`;
  const isTeacher =
    /преподавател|учител|педагог|кафедр|редактировать курсы|создать курс|turn editing on|режим редактирования/i.test(
      profileHtml + " " + myHtml
    );

  // Count matches of known classes from Lyceum API (normalized)
  const counts = new Map<string, number>();
  const normalizedValid = new Set(validClasses.map((c) => c.trim()));

  // Match patterns like 10-3, 10–3, 9-1, 8а, 10-3 класс
  const regex = /\b((?:[5-9]|1[0-1])\s*[-–]\s*[1-9]\d?|(?:[5-9]|1[0-1])[а-яА-Яa-zA-Z])\b/g;
  for (const source of [stripHtml(profileHtml), stripHtml(myHtml)]) {
    let m: RegExpExecArray | null;
    while ((m = regex.exec(source)) !== null) {
      const candidate = m[1].replace(/\s+/g, "").replace("–", "-");
      if (normalizedValid.size === 0 || normalizedValid.has(candidate)) {
        counts.set(candidate, (counts.get(candidate) || 0) + 1);
      }
    }
  }

  let bestClass: string | null = null;
  let bestCount = 0;
  for (const [cls, cnt] of counts.entries()) {
    if (cnt > bestCount) {
      bestClass = cls;
      bestCount = cnt;
    }
  }

  return {
    className: bestClass,
    appRole: isTeacher && !bestClass ? "teacher" : (isTeacher ? "teacher" : "student"),
    fullName,
    userId,
  };
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const { username, password } = await req.json();
    if (!username || !password) {
      return jsonResponse({ error: "Введите логин и пароль СДО" }, 400);
    }

    const jwtSecret = Deno.env.get("JWT_SECRET") || Deno.env.get("SUPABASE_JWT_SECRET");
    if (!jwtSecret) {
      return jsonResponse({ error: "Сервер не настроен: отсутствует JWT_SECRET" }, 500);
    }

    const cookies = new Map<string, string>();

    // 1. Get login page & logintoken
    const loginPageRes = await fetchWithCookies(`${MOODLE_BASE}/login/index.php`, cookies);
    const loginHtml = await loginPageRes.text();
    const tokenMatch = loginHtml.match(/name="logintoken"\s+value="([^"]+)"/i);
    const loginToken = tokenMatch ? tokenMatch[1] : "";

    // 2. Submit Moodle login form
    const form = new URLSearchParams();
    form.set("username", String(username).trim());
    form.set("password", String(password));
    if (loginToken) form.set("logintoken", loginToken);

    const authRes = await fetchWithCookies(`${MOODLE_BASE}/login/index.php`, cookies, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
    const authHtml = await authRes.text();

    if (
      authRes.url.includes("/login/index.php") ||
      /loginerrors|invalidlogin|Неверный логин или пароль/i.test(authHtml)
    ) {
      return jsonResponse({ error: "Неверный логин или пароль СДО (Moodle)" }, 401);
    }

    // 3. Fetch profile & dashboard + valid classes list in parallel
    const [profileRes, myRes, classesRes] = await Promise.all([
      fetchWithCookies(`${MOODLE_BASE}/user/profile.php`, cookies),
      fetchWithCookies(`${MOODLE_BASE}/my/`, cookies),
      fetch(LYCEUM_CLASSES_API).catch(() => null),
    ]);

    const profileHtml = await profileRes.text();
    const myHtml = await myRes.text();
    let validClasses: string[] = [];
    if (classesRes && classesRes.ok) {
      try {
        const clsJson = await classesRes.json();
        if (Array.isArray(clsJson)) {
          validClasses = clsJson.map((x: { name?: string }) => x.name || "").filter(Boolean);
        }
      } catch {
        // ignore
      }
    }

    const { className, appRole, fullName, userId } = detectClassAndRole(
      profileHtml,
      myHtml,
      validClasses
    );

    if (!className && appRole !== "teacher") {
      return jsonResponse(
        {
          error:
            "Не удалось определить ваш класс в профиле/курсах СДО. Проверьте профиль в Moodle или обратитесь к администратору.",
        },
        422
      );
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const expSec = nowSec + 30 * 24 * 60 * 60; // 30 days

    const jwt = await signJwt(
      {
        sub: `moodle_${userId || username}`,
        aud: "authenticated",
        role: "authenticated",
        app_role: appRole,
        class_name: className || "",
        full_name: fullName || String(username),
        iat: nowSec,
        exp: expSec,
      },
      jwtSecret
    );

    return jsonResponse({
      token: jwt,
      class_name: className || "",
      app_role: appRole,
      full_name: fullName || String(username),
      expires_at: expSec * 1000,
    });
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : "Ошибка авторизации СДО" },
      500
    );
  }
});
