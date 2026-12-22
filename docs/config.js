// The settings of the site. Everything here is public. Never put a secret here.
//
// Firebase connection. Leave `firebase` as null to run Movi in demo mode (everything stays in
// this browser). Both values are public and are pasted from the Firebase console:
//   firebase:        Project settings → Your apps → Web app → the firebaseConfig object
//   appCheckSiteKey: App Check → the reCAPTCHA Enterprise site key
// The security rules in the backend repo protect the data, not these values.
//
// adsense: Google AdSense. While `client` is empty there are no ads anywhere. Setting it also switches the whole
//   site from TMDB posters (free only for a site without ads) to free pictures, and that needs the pages rebuilt, so
//   set it with `python3 tools/go_live.py --adsense ca-pub-...`, which does all of it, rather than by hand.
//   slots: ad unit IDs by ad space, for example { default: "1234567890" }. Without any, Auto ads place the ads.
window.MOVI_CONFIG = {
  firebase: {
    apiKey: "AIzaSyBS9L5-lAQXibNvtXDXDeBDRXVIWRIg7v0",
    authDomain: "combination-23e84.firebaseapp.com",
    projectId: "combination-23e84",
    storageBucket: "combination-23e84.firebasestorage.app",
    messagingSenderId: "102320113071",
    appId: "1:102320113071:web:d14b87d4e52a4f23181b5a",
  },
  appCheckSiteKey: "6LeG7S4uAAAAABOlsa7JG8j-B_Cy7d9EWDMP8iJH",
  adsense: { client: "", slots: {} },
};
