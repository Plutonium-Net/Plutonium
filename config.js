// Everything this page needs to know, and none of it is secret: the Firebase
// web config and a Turnstile *site* key are both public by design. The matching
// Turnstile *secret* lives only in the bot's environment.
window.VERIFY_CONFIG = {
    // Where the bot listens. Use "http://localhost:3000" while running it locally.
    botBaseUrl: "https://stelena.plutoniumnet.work",

    // Real site key for verify.plutoniumnet.work. A production site key only
    // renders on hostnames registered on that widget, so if the human check never
    // appears, check that list in the Cloudflare dashboard. Its matching secret
    // lives on the bot as TURNSTILE_SECRET_KEY — nothing in this file is secret.
    turnstileSiteKey: "0x4AAAAAAFYEcsFdDxgFjqxB",

    firebase: {
        apiKey: "AIzaSyB2B8nzInvinWSGZZ8nVbDXC2MUdpva0Xg",
        authDomain: "stelenaondiscord.firebaseapp.com",
        projectId: "stelenaondiscord",
        appId: "1:133931226614:web:6aa91a2a6e1c82778be3d7",
    },
};
