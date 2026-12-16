// GitHub Pages compatibility shim for the nested package location.
// The production site keeps one canonical Firebase config in /js.
// When this package is opened from /EmeraldGames-Account-Applications/public,
// resolve that same config rather than duplicating project credentials.
export { firebaseConfig } from "../../../js/firebase-config.js";
