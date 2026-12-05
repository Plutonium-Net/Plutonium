// The verification page. It is deliberately dumb: it takes a link token from
// the URL, gets a human to pass the captcha, and hands both to the bot. Every
// decision that matters — expiry, single use, which role to grant — is made
// server-side, so none of this file is security-sensitive.
import { initializeApp, getApp, getApps } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, signInAnonymously } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

const config = window.VERIFY_CONFIG ?? {};
const STEPS = ["state-loading", "state-nolink", "state-ready", "state-result"];
const WIDGET_TIMEOUT_MS = 8000;
const WIDGET_STUCK_MS = 15000;
const SLOW_NOTICE_MS = 10000;
const linkToken = new URLSearchParams(window.location.search).get("t");

let widgetId = null;
let captchaToken = null;
let inFlight = false;
let authAttempt = null;

const el = (id) => document.getElementById(id);

function show(step) {
    for (const id of STEPS) {
        el(id).classList.toggle("hidden", id !== step);
    }
}

function result(title, body, options = {}) {
    el("result-title").textContent = title;
    el("result-body").textContent = body;
    el("retry").classList.toggle("hidden", options.retry === false);
    show("state-result");
}

// --- captcha ----------------------------------------------------------------
function renderWidget() {
    if (widgetId !== null || !window.turnstile || !linkToken) {
        return;
    }
    widgetId = window.turnstile.render("#captcha", {
        sitekey: config.turnstileSiteKey,
        theme: "dark",
        callback: (value) => {
            captchaToken = value;
            el("verify").disabled = false;
            el("captcha-hint").classList.add("hidden");
        },
        "expired-callback": () => {
            captchaToken = null;
            el("verify").disabled = true;
        },
        "error-callback": () => {
            captchaToken = null;
            el("verify").disabled = true;
            result("The human check could not load", "Cloudflare's widget failed to start, usually because of a content blocker. Reload the page with blockers disabled for this site.");
        },
    });
}

// Shown under the widget when it is present but hasn't produced a token, so a
// stuck check never looks like a dead button.
function showCaptchaHint(text) {
    const hint = el("captcha-hint");
    hint.textContent = text;
    hint.classList.remove("hidden");
}

// The widget has a token of its own, and tokens can only be checked once, so
// every attempt needs a fresh one.
function resetCaptcha() {
    captchaToken = null;
    el("verify").disabled = true;
    if (widgetId !== null && window.turnstile) {
        window.turnstile.reset(widgetId);
    }
}

// --- auth -------------------------------------------------------------------
// Anonymous sign-in gives the page an ID token the bot can verify. It says
// nothing about who you are: your Discord id comes from the link token alone.
async function anonymousIdToken() {
    if (!authAttempt) {
        authAttempt = (async () => {
            // initializeApp throws "duplicate-app" if it runs twice in one page
            // load, which is what a retry after a failed sign-in would do.
            const app = getApps().length > 0 ? getApp() : initializeApp(config.firebase);
            const auth = getAuth(app);
            const user = auth.currentUser ?? (await signInAnonymously(auth)).user;
            return user.getIdToken();
        })();
        // A failed sign-in shouldn't be cached, so a retry can succeed.
        authAttempt.catch(() => {
            authAttempt = null;
        });
    }
    return authAttempt;
}

// --- the one request --------------------------------------------------------
function botUrl() {
    return `${String(config.botBaseUrl).replace(/\/+$/, "")}/verify/complete`;
}

function report(status, payload) {
    const message = payload?.message;
    switch (status) {
        case 200:
            return result("You're verified", "Return to Discord. Your roles have been updated and the server is unlocked. You can close this tab.", { retry: false });
        case 401:
            return result("This page could not authenticate with the bot", "The bot rejected this page's credentials. If you operate this site, verify that the Firebase project is correct, that anonymous sign-in is enabled, and that the bot's VERIFY_FIREBASE_PROJECT_ID matches the same project.");
        case 403:
            return result("The human check did not pass", message ?? "Complete the challenge again, then select Verify.");
        case 404:
            return result("This link is not valid", message ?? "Links are personal and work only for the account they were issued to. Request a new link from the verification channel in Discord.");
        case 409:
            return result("This link has already been used", message ?? "Each link works once. Select Verify me in Discord to request a new link. If you have already passed the check, your roles are already set.");
        case 410:
            return result("This link has expired", message ?? "Links are valid for 15 minutes. Select Verify me in Discord and return promptly.");
        case 429:
            return result("Too many attempts", message ?? "This connection has made too many attempts. Wait a minute, then try again.");
        case 502:
            return result("Verified, but roles were not applied", message ?? "The check passed, but the bot could not change your roles. This usually means its own role sits too low in the role list. Contact an administrator, then try this link again.");
        case 503:
            return result("The bot is temporarily unavailable", message ?? "The bot's storage is unavailable right now. Try again in a few minutes.");
        default:
            return result(`Unexpected response (${status})`, message ?? "Something went wrong. Try again, or ask for help in Discord.");
    }
}

function reportFailure(err) {
    const code = String(err?.code ?? "");
    // configuration-not-found is what an unconfigured project returns: no Anonymous
    // provider, or Identity Platform never set up for it.
    if (code === "auth/operation-not-allowed" || code === "auth/admin-restricted-operation" || code === "auth/configuration-not-found") {
        return result("Anonymous sign-in is disabled", `Firebase refused the anonymous sign-in (${code}). Enable Anonymous sign-in for the project under Authentication → Sign-in method → Anonymous, then try again.`);
    }
    if (code === "auth/unauthorized-domain") {
        return result("This domain is not authorized", "Add this hostname to the Firebase project's authorized domains under Authentication → Settings → Authorized domains, then reload.");
    }
    if (code.startsWith("auth/")) {
        return result("Could not sign in", `Firebase refused the anonymous sign-in (${code}). If you operate this site, verify the Firebase configuration in config.js.`);
    }
    return result("Could not reach the bot", "The request did not complete. Check your connection and try again. If you operate this site, verify that botBaseUrl in config.js is correct.");
}

async function submit() {
    if (inFlight) {
        return;
    }
    inFlight = true;
    const button = el("verify");
    button.disabled = true;
    button.textContent = "Verifying…";
    // The bot is a sleeping web service, so a first request can take close to a
    // minute. Say so rather than leaving a silent button, and never abort: the
    // answer still arrives, and the link stays valid.
    const slowNotice = window.setTimeout(() => {
        button.textContent = "Verifying… (a dormant bot can take up to a minute to respond)";
    }, SLOW_NOTICE_MS);
    try {
        const idToken = await anonymousIdToken();
        const response = await fetch(botUrl(), {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({ token: linkToken, captchaToken }),
        });
        const payload = await response.json().catch(() => null);
        report(response.status, payload);
        if (response.status === 200) {
            console.log("[verify] verification complete");
        }
    }
    catch (err) {
        reportFailure(err);
    }
    finally {
        inFlight = false;
        window.clearTimeout(slowNotice);
        button.textContent = "Verify";
        resetCaptcha();
    }
}

// --- boot -------------------------------------------------------------------
function boot() {
    if (!config.botBaseUrl) {
        result("This page is not configured", "Set botBaseUrl in config.js, then reload.", { retry: false });
        return;
    }
    if (!linkToken) {
        show("state-nolink");
        return;
    }
    el("link-hint").textContent = `Link ${linkToken.slice(0, 6)}…${linkToken.slice(-6)} · valid for 15 minutes · single use`;
    show("state-ready");
    if (window.__turnstileReady) {
        renderWidget();
    }
    // A blocked widget would otherwise leave a dead button with no explanation.
    window.setTimeout(() => {
        if (widgetId === null && !window.turnstile) {
            result("The human check could not load", "Cloudflare's widget never started, which is usually caused by a content blocker or a network filter. Reload with blockers disabled for this site.");
        }
    }, WIDGET_TIMEOUT_MS);

    // A widget that is present but has produced no token has usually failed its
    // handshake. Running it once more clears that; if it still hasn't appeared,
    // say so, because a dead Verify button explains nothing on its own.
    window.setTimeout(() => {
        if (captchaToken || widgetId === null || !window.turnstile) {
            return;
        }
        try {
            window.turnstile.reset(widgetId);
        }
        catch (err) {
            console.warn("[verify] could not re-run the captcha", err);
        }
        const readyVisible = !el("state-ready").classList.contains("hidden");
        if (readyVisible) {
            showCaptchaHint("The human check has not finished. If no challenge appeared, allow challenges.cloudflare.com for this site, then reload with blockers disabled.");
        }
    }, WIDGET_STUCK_MS);
}

window.__startVerificationWidget = renderWidget;
el("verify").addEventListener("click", submit);
el("retry").addEventListener("click", () => {
    show("state-ready");
    resetCaptcha();
});
boot();
